import { createHash } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { Socket } from "node:net";
import type { Duplex } from "node:stream";

const WS_MAGIC_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
const SEC_WEBSOCKET_KEY_REGEX = /^[A-Za-z0-9+/]{22}==$/;
const DEFAULT_MAX_MESSAGE_BYTES = 2 * 1024 * 1024; // 2 MB máximo por trama o mensaje fragmentado
const MAX_CONTROL_FRAME_BYTES = 125; // RFC 6455 §5.5
const HEARTBEAT_INTERVAL_MS = 25_000;

const strictUtf8Decoder = new TextDecoder("utf-8", { fatal: true });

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

export interface WsSecurityOptions {
  maxMessageBytes?: number;
  heartbeatIntervalMs?: number;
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

function isValidCloseStatusCode(code: number): boolean {
  // RFC 6455 §7.4.1 / §7.4.2
  if (code < 1000 || code >= 5000) return false;
  if (code === 1004 || code === 1005 || code === 1006 || code === 1015) return false;
  if (code >= 1016 && code <= 2999) return false;
  return true;
}

/**
 * Implementación RFC 6455 endurecida y sin dependencias externas para sincronización JSON
 * exclusivamente sobre loopback (`127.0.0.1`).
 *
 * Controles de seguridad implementados:
 * - Verificación estricta de `Sec-WebSocket-Version: 13` y formato base64 de 16 bytes en `Sec-WebSocket-Key`.
 * - Sin extensión `permessage-deflate`: cualquier bit `RSV1/RSV2/RSV3 !== 0` cierra con `1002` (elimina vectores zip-bomb / CRIME).
 * - Rechazo obligatorio de tramas de cliente sin máscara (`1002`, RFC 6455 §5.1).
 * - Validación de tramas de control (`opcode >= 0x08`): prohibida la fragmentación (`FIN=1`) y `payload <= 125` bytes (`1002`).
 * - Máquina de estados estricta para fragmentación de texto (`0x01` / `0x00`) y rechazo de binarios (`1003`) u opcodes reservados (`1002`).
 * - Validación fatal de UTF-8 (`TextDecoder(..., { fatal: true })` -> `1007`, RFC 6455 §8.1).
 * - Límite duro de memoria por trama y mensaje acumulado (`2 MB` por defecto -> `1009`) y liberación inmediata de buffers consumidos.
 * - Latido `Ping`/`Pong` periódico para detectar conexiones huérfanas sin desconectar pestañas activas.
 */
export function acceptWebSocketUpgrade(
  req: IncomingMessage,
  socket: Duplex,
  head: Buffer,
  id: string,
  handlers: UpgradeWsHandlers,
  options?: number | WsSecurityOptions
): MinimalWsConnection | null {
  const maxMessageBytes =
    typeof options === "number" ? options : (options?.maxMessageBytes ?? DEFAULT_MAX_MESSAGE_BYTES);
  const heartbeatIntervalMs =
    typeof options === "object" && options?.heartbeatIntervalMs !== undefined
      ? options.heartbeatIntervalMs
      : HEARTBEAT_INTERVAL_MS;

  const upgrade = req.headers.upgrade;
  const version = req.headers["sec-websocket-version"];
  const key = req.headers["sec-websocket-key"];

  if (upgrade?.toLowerCase() !== "websocket") {
    socket.write("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
    socket.destroy();
    return null;
  }

  if (version !== "13") {
    socket.write(
      "HTTP/1.1 426 Upgrade Required\r\nSec-WebSocket-Version: 13\r\nConnection: close\r\n\r\n"
    );
    socket.destroy();
    return null;
  }

  if (typeof key !== "string" || !SEC_WEBSOCKET_KEY_REGEX.test(key.trim())) {
    socket.write("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
    socket.destroy();
    return null;
  }

  (socket as Socket).setNoDelay?.(true);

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
  let inFragmentedText = false;
  let missedPongs = 0;

  let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  if (heartbeatIntervalMs > 0) {
    heartbeatTimer = setInterval(() => {
      if (!open || socket.destroyed) return;
      if (missedPongs >= 2) {
        conn.close(1001, "Heartbeat timeout");
        return;
      }
      missedPongs += 1;
      socket.write(encodeWsFrame(0x09, Buffer.alloc(0)));
    }, heartbeatIntervalMs);
    heartbeatTimer.unref?.();
  }

  const closeSocketCleanly = () => {
    if (!open) return;
    open = false;
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
    buffer = Buffer.alloc(0);
    fragmentBuffers = [];
    fragmentBytes = 0;
    inFragmentedText = false;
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
      if (buf.byteLength > maxMessageBytes) {
        return;
      }
      socket.write(encodeWsFrame(0x01, buf));
    },
    close: (code = 1000, reason = "") => {
      if (!open) return;
      if (!socket.destroyed) {
        const reasonBuf = Buffer.from(reason, "utf8").subarray(0, 123);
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
      const rsvBits = firstByte & 0x70;
      const opcode = firstByte & 0x0f;
      const masked = (secondByte & 0x80) !== 0;
      let payloadLen = secondByte & 0x7f;
      let offset = 2;

      // RFC 6455 §5.2: Sin extensiones negociadas, RSV1/RSV2/RSV3 deben ser 0
      if (rsvBits !== 0) {
        conn.close(1002, "RSV bits must be 0 without negotiated extensions");
        return;
      }

      // RFC 6455 §5.1: Toda trama cliente -> servidor debe estar enmascarada
      if (!masked) {
        conn.close(1002, "Client frames must be masked");
        return;
      }

      const isControlFrame = (opcode & 0x08) !== 0;
      if (isControlFrame && (!fin || payloadLen > MAX_CONTROL_FRAME_BYTES)) {
        // RFC 6455 §5.5: Las tramas de control nunca pueden fragmentarse ni superar 125 bytes
        conn.close(1002, "Invalid control frame header");
        return;
      }

      if (payloadLen === 126) {
        if (buffer.length < 4) return;
        payloadLen = buffer.readUInt16BE(2);
        offset = 4;
      } else if (payloadLen === 127) {
        if (buffer.length < 10) return;
        const bigLen = buffer.readBigUInt64BE(2);
        // RFC 6455 §5.2: El bit más significativo de la longitud de 64 bits debe ser 0
        if ((bigLen & (1n << 63n)) !== 0n) {
          conn.close(1002, "Invalid 64-bit frame length");
          return;
        }
        if (bigLen > BigInt(maxMessageBytes)) {
          conn.close(1009, "Frame exceeds 2MB safety limit");
          return;
        }
        payloadLen = Number(bigLen);
        offset = 10;
      }

      if (
        payloadLen > maxMessageBytes ||
        (!isControlFrame && fragmentBytes + payloadLen > maxMessageBytes)
      ) {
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

      // Liberar inmediatamente el bloque consumido para no retener slabs en memoria
      buffer =
        totalFrameBytes === buffer.length
          ? Buffer.alloc(0)
          : Buffer.from(buffer.subarray(totalFrameBytes));

      if (isControlFrame) {
        if (opcode === 0x08) {
          // Close (RFC 6455 §5.5.1: payload 0 bytes o >= 2 bytes con código válido + UTF-8 válido)
          if (decoded.length === 1) {
            conn.close(1002, "Invalid close frame payload length");
            return;
          }
          if (decoded.length >= 2) {
            const closeCode = decoded.readUInt16BE(0);
            if (!isValidCloseStatusCode(closeCode)) {
              conn.close(1002, "Invalid close status code");
              return;
            }
            if (decoded.length > 2) {
              try {
                strictUtf8Decoder.decode(decoded.subarray(2));
              } catch {
                conn.close(1007, "Invalid UTF-8 in close reason");
                return;
              }
            }
          }
          conn.close(1000);
          return;
        }
        if (opcode === 0x09) {
          // Ping -> Pong
          missedPongs = 0;
          if (open && !socket.destroyed) {
            socket.write(encodeWsFrame(0x0a, decoded));
          }
          continue;
        }
        if (opcode === 0x0a) {
          // Pong
          missedPongs = 0;
          continue;
        }
        // Opcodes de control reservados 0x0b..0x0f
        conn.close(1002, "Reserved control opcode");
        return;
      }

      if (opcode === 0x02) {
        // El puente MCP solo acepta JSON UTF-8 en texto
        conn.close(1003, "Binary frames are not accepted on JSON control socket");
        return;
      }

      if (opcode !== 0x01 && opcode !== 0x00) {
        // Opcodes de datos reservados 0x03..0x07
        conn.close(1002, "Reserved data opcode");
        return;
      }

      // Máquina de estados de fragmentación RFC 6455 §5.4
      if (opcode === 0x00 && !inFragmentedText) {
        conn.close(1002, "Unexpected continuation frame");
        return;
      }
      if (opcode === 0x01 && inFragmentedText) {
        conn.close(1002, "New text frame started before previous fragmented message completed");
        return;
      }

      if (opcode === 0x01 && !fin) {
        inFragmentedText = true;
      }

      fragmentBuffers.push(decoded);
      fragmentBytes += decoded.length;

      if (fin) {
        const combined =
          fragmentBuffers.length === 1
            ? (fragmentBuffers[0] ?? Buffer.alloc(0))
            : Buffer.concat(fragmentBuffers);
        fragmentBuffers = [];
        fragmentBytes = 0;
        inFragmentedText = false;

        let fullText: string;
        try {
          fullText = strictUtf8Decoder.decode(combined);
        } catch {
          conn.close(1007, "Malformed UTF-8 text payload");
          return;
        }
        handlers.onMessage(conn, fullText);
      }
    }
  };

  socket.on("data", (chunk: Buffer) => {
    if (!open) return;
    if (buffer.length + chunk.length > maxMessageBytes + 64) {
      conn.close(1009, "Socket frame buffer limit exceeded");
      return;
    }
    buffer = buffer.length === 0 ? Buffer.from(chunk) : Buffer.concat([buffer, chunk]);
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
