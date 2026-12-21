import { createHash } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";

const WS_MAGIC_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
const DEFAULT_MAX_FRAME_BYTES = 2 * 1024 * 1024; // 2 MB

export interface MinimalWsConnection {
  readonly id: string;
  sendText(payload: string): void;
  close(code?: number, reason?: string): void;
  isOpen(): boolean;
}

export interface UpgradeWsHandlers {
  onMessage: (conn: MinimalWsConnection, text: string) => void;
  onClose?: (conn: MinimalWsConnection) => void;
}

function encodeWsFrame(opcode: number, payload: Buffer): Buffer {
  const len = payload.length;
  let header: Buffer;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payload]);
}

/**
 * Implementación RFC 6455 ligera y sin dependencias externas para conexiones
 * WebSocket de texto sobre loopback (`127.0.0.1`), con límite estricto de 2 MB por trama.
 */
export function acceptWebSocketUpgrade(
  req: IncomingMessage,
  socket: Duplex,
  head: Buffer,
  id: string,
  handlers: UpgradeWsHandlers,
  maxFrameBytes = DEFAULT_MAX_FRAME_BYTES
): MinimalWsConnection | null {
  const key = req.headers["sec-websocket-key"];
  const upgrade = req.headers.upgrade;
  if (typeof key !== "string" || !key.trim() || upgrade?.toLowerCase() !== "websocket") {
    socket.write("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
    socket.destroy();
    return null;
  }

  const acceptHash = createHash("sha1").update(`${key.trim()}${WS_MAGIC_GUID}`).digest("base64");

  socket.write(
    [
      "HTTP/1.1 101 Switching Protocols",
      "Upgrade: websocket",
      "Connection: Upgrade",
      `Sec-WebSocket-Accept: ${acceptHash}`,
      "\r\n"
    ].join("\r\n")
  );

  let open = true;
  let buffer: Buffer<ArrayBufferLike> = head.length > 0 ? Buffer.from(head) : Buffer.alloc(0);
  let fragmentBuffers: Buffer<ArrayBufferLike>[] = [];
  let fragmentBytes = 0;

  const closeSocketCleanly = () => {
    if (!open) return;
    open = false;
    handlers.onClose?.(conn);
    socket.end();
    socket.destroy();
  };

  const conn: MinimalWsConnection = {
    id,
    isOpen: () => open,
    sendText: (text: string) => {
      if (!open || socket.destroyed) return;
      const buf = Buffer.from(text, "utf8");
      socket.write(encodeWsFrame(0x01, buf));
    },
    close: (code = 1000, reason = "") => {
      if (!open) return;
      if (!socket.destroyed) {
        const reasonBuf = Buffer.from(reason.slice(0, 120), "utf8");
        const payload = Buffer.alloc(2 + reasonBuf.length);
        payload.writeUInt16BE(code, 0);
        reasonBuf.copy(payload, 2);
        socket.write(encodeWsFrame(0x08, payload));
      }
      closeSocketCleanly();
    }
  };

  const processBuffer = () => {
    while (open && buffer.length >= 2) {
      const firstByte = buffer[0] ?? 0;
      const secondByte = buffer[1] ?? 0;
      const fin = (firstByte & 0x80) !== 0;
      const opcode = firstByte & 0x0f;
      const masked = (secondByte & 0x80) !== 0;
      let payloadLen = secondByte & 0x7f;
      let offset = 2;

      if (!masked) {
        // RFC 6455 §5.1: El servidor debe rechazar tramas de cliente sin máscara
        conn.close(1002, "Client frames must be masked");
        return;
      }

      if (payloadLen === 126) {
        if (buffer.length < 4) return;
        payloadLen = buffer.readUInt16BE(2);
        offset = 4;
      } else if (payloadLen === 127) {
        if (buffer.length < 10) return;
        const bigLen = buffer.readBigUInt64BE(2);
        if (bigLen > BigInt(maxFrameBytes)) {
          conn.close(1009, "Frame exceeds 2MB safety limit");
          return;
        }
        payloadLen = Number(bigLen);
        offset = 10;
      }

      if (payloadLen > maxFrameBytes || fragmentBytes + payloadLen > maxFrameBytes) {
        conn.close(1009, "Payload exceeds 2MB safety limit");
        return;
      }

      const totalFrameBytes = offset + 4 + payloadLen;
      if (buffer.length < totalFrameBytes) {
        return;
      }

      const maskKey = buffer.subarray(offset, offset + 4);
      const encoded = buffer.subarray(offset + 4, totalFrameBytes);
      const decoded = Buffer.alloc(payloadLen);
      for (let i = 0; i < payloadLen; i++) {
        decoded[i] = (encoded[i] ?? 0) ^ (maskKey[i & 3] ?? 0);
      }

      buffer = buffer.subarray(totalFrameBytes);

      if (opcode === 0x08) {
        // Close
        conn.close(1000);
        return;
      }
      if (opcode === 0x09) {
        // Ping -> Pong
        if (open && !socket.destroyed) {
          socket.write(encodeWsFrame(0x0a, decoded));
        }
        continue;
      }
      if (opcode === 0x0a) {
        // Pong
        continue;
      }

      if (opcode === 0x01 || opcode === 0x00) {
        fragmentBuffers.push(decoded);
        fragmentBytes += decoded.length;
        if (fin) {
          const fullText = Buffer.concat(fragmentBuffers).toString("utf8");
          fragmentBuffers = [];
          fragmentBytes = 0;
          handlers.onMessage(conn, fullText);
        }
      }
    }
  };

  socket.on("data", (chunk: Buffer) => {
    buffer = buffer.length === 0 ? chunk : Buffer.concat([buffer, chunk]);
    if (buffer.length > maxFrameBytes + 64) {
      conn.close(1009, "Buffer limit exceeded");
      return;
    }
    processBuffer();
  });

  socket.on("error", () => {
    closeSocketCleanly();
  });

  socket.on("close", () => {
    closeSocketCleanly();
  });

  if (buffer.length > 0) {
    processBuffer();
  }

  return conn;
}
