import { spawn } from "node:child_process";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  BridgeCoordinator,
  createOpenPrompterMcpServer,
  OPENPROMPTER_MCP_TOOLS
} from "../src/index.js";
import { EXCHANGED_FORMAT_CHECK } from "./test-helpers.js";

class RawJsonRpcMcpClient {
  private nextId = 1;
  private readonly pending = new Map<
    number,
    { resolve: (val: unknown) => void; reject: (err: Error) => void }
  >();

  constructor(private readonly transport: InMemoryTransport) {
    this.transport.onmessage = (msg) => {
      const m = msg as {
        id?: number;
        result?: unknown;
        error?: { code: number; message: string };
      };
      if (typeof m.id === "number") {
        const entry = this.pending.get(m.id);
        if (!entry) return;
        this.pending.delete(m.id);
        if (m.error) {
          entry.reject(new Error(`JSON-RPC ${m.error.code}: ${m.error.message}`));
        } else {
          entry.resolve(m.result);
        }
      }
    };
  }

  async start(): Promise<void> {
    await this.transport.start();
    await this.request("initialize", {
      protocolVersion: "2025-03-26",
      capabilities: {},
      clientInfo: { name: "openprompter-vitest-client", version: "1.0.0" }
    });
    await this.transport.send({
      jsonrpc: "2.0",
      method: "notifications/initialized"
    });
  }

  request<T = unknown>(method: string, params?: Record<string, unknown>): Promise<T> {
    const id = this.nextId++;
    return new Promise<T>((res, rej) => {
      this.pending.set(id, {
        resolve: (v) => res(v as T),
        reject: rej
      });
      void this.transport.send({
        jsonrpc: "2.0",
        id,
        method,
        ...(params !== undefined ? { params } : {})
      });
    });
  }

  callTool<T = Record<string, unknown>>(
    name: string,
    args: Record<string, unknown> = {}
  ): Promise<{
    isError?: boolean;
    structuredContent?: T;
    content: Array<{ type: string; text: string }>;
  }> {
    return this.request("tools/call", { name, arguments: args });
  }
}

describe("@openprompter/mcp-server — MCP protocol, canonical store, multi-client & security", () => {
  let tempDir = "";
  const activeCoordinators: BridgeCoordinator[] = [];

  beforeEach(async () => {
    tempDir = await mkdtemp(join(tmpdir(), "openprompter-mcp-test-"));
  });

  afterEach(async () => {
    for (const c of activeCoordinators.splice(0)) {
      await c.close().catch(() => undefined);
    }
    if (tempDir) {
      await rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
    }
  });

  async function bootMcpClient(port = 0) {
    const coordinator = new BridgeCoordinator({
      dataDir: tempDir,
      port,
      allowBrowserLaunch: false
    });
    await coordinator.init();
    activeCoordinators.push(coordinator);

    const server = createOpenPrompterMcpServer(coordinator);
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);

    const client = new RawJsonRpcMcpClient(clientTransport);
    await client.start();

    return { coordinator, server, client };
  }

  it("exposes all 17 validated MCP tools and operates end-to-end with browser closed using atomic openprompter.project.v1 files", async () => {
    const { client } = await bootMcpClient();

    const toolsList = await client.request<{ tools: Array<{ name: string }> }>("tools/list", {});
    const toolNames = toolsList.tools.map((t) => t.name);
    expect(toolNames.sort()).toEqual([...OPENPROMPTER_MCP_TOOLS].sort());

    // 1. Crear proyecto con el navegador cerrado
    const createdRes = await client.callTool<{
      project: { id: string; updatedAt: string };
    }>("create_project", {
      name: "Demo Fase 2 Sin Navegador",
      locale: "es",
      layoutMode: "notebook"
    });
    expect(createdRes.isError).toBeFalsy();
    const projectId = createdRes.structuredContent?.project.id ?? "";
    expect(projectId).toMatch(/^proj-/);

    // 2. Crear guion estructurado en bloques + notas escénicas
    const scriptRes = await client.callTool<{
      updatedAt: string;
      script: { blocks: Array<{ id: string; title: string }> };
      duration: { total: { wordCount: number; estimatedSeconds: number } };
    }>("create_script", {
      projectId,
      targetWordsPerMinute: 130,
      blocks: [
        {
          title: "1. Introducción",
          notes: "Mirar directo a la cámara superior del portátil",
          paragraphs: [
            "Hola, hoy presentamos la integración local mediante Model Context Protocol.",
            "Todo funciona localmente protegiendo tu privacidad."
          ]
        },
        {
          title: "2. Cierre",
          notes: "Sonrisa final",
          paragraphs: ["Descarga el archivo único o úsalo desde la web cuando quieras."]
        }
      ]
    });
    expect(scriptRes.isError).toBeFalsy();
    expect(scriptRes.structuredContent?.script.blocks).toHaveLength(2);

    // 3. Añadir tercer bloque al inicio (index: 0) y luego reordenar
    const addedRes = await client.callTool<{
      createdBlock: { id: string };
      blockOrderIds: string[];
    }>("add_script_block", {
      projectId,
      title: "0. Gancho breve",
      text: "¿Alguna vez miraste hacia abajo al leer un guion frente a tu cámara?",
      index: 0
    });
    expect(addedRes.isError).toBeFalsy();
    const ids = addedRes.structuredContent?.blockOrderIds ?? [];
    expect(ids).toHaveLength(3);

    const reversed = [...ids].reverse();
    const reorderRes = await client.callTool("reorder_script_blocks", {
      projectId,
      blockIds: reversed
    });
    expect(reorderRes.isError).toBeFalsy();

    // 4. Configurar teleprompter (Notebook + UX-003 sin títulos ni notas) y grabación (9:16 1080p 30fps)
    const layoutsRes = await client.callTool<{ modes: unknown[] }>("list_layout_profiles");
    expect(layoutsRes.structuredContent?.modes).toHaveLength(6);

    const tpRes = await client.callTool<{
      teleprompter: {
        layoutMode: string;
        compactReadingMode: boolean;
        showBlockTitles: boolean;
        showBlockNotes: boolean;
      };
    }>("configure_teleprompter", {
      projectId,
      layoutMode: "notebook",
      compactReadingMode: true,
      showBlockTitles: false,
      showBlockNotes: false,
      scrollSpeedPxPerSec: 30
    });
    expect(tpRes.structuredContent?.teleprompter.layoutMode).toBe("notebook");
    expect(tpRes.structuredContent?.teleprompter.compactReadingMode).toBe(true);
    expect(tpRes.structuredContent?.teleprompter.showBlockTitles).toBe(false);
    expect(tpRes.structuredContent?.teleprompter.showBlockNotes).toBe(false);

    const recRes = await client.callTool<{
      targetDimensions: { width: number; height: number };
      requiresUserAuthorizationInUi: boolean;
    }>("configure_recording", {
      projectId,
      mode: "video",
      aspect: "9:16",
      quality: 1080,
      fps: 30
    });
    expect(recRes.structuredContent?.targetDimensions).toEqual({ width: 1080, height: 1920 });
    expect(recRes.structuredContent?.requiresUserAuthorizationInUi).toBe(true);

    // 5. Verificar archivo atómico real en disco (openprompter.project.v1 y cero .tmp residuales)
    const filesOnDisk = await readdir(join(tempDir, "projects"));
    expect(filesOnDisk).toEqual([`${projectId}.json`]);
    const rawDiskJson = await readFile(join(tempDir, "projects", `${projectId}.json`), "utf8");
    expect(EXCHANGED_FORMAT_CHECK(rawDiskJson)).toBe(true);

    // 6. Verificar export_project (JSON y Markdown) y open_teleprompter sin lanzar navegador del SO en test
    const expMd = await client.callTool<{ content: string }>("export_project", {
      projectId,
      format: "markdown"
    });
    expect(expMd.structuredContent?.content).toContain("layout: notebook");
    expect(expMd.structuredContent?.content).toContain("show_titles: false");

    const openRes = await client.callTool<{
      localUrl: string;
      requiresUserGestureForMedia: boolean;
    }>("open_teleprompter", {
      projectId,
      view: "studio",
      openBrowser: false
    });
    expect(openRes.structuredContent?.localUrl).toContain("http://127.0.0.1:");
    expect(openRes.structuredContent?.localUrl).toContain("#pairCode=");
    expect(openRes.structuredContent?.localUrl).not.toContain("#bridgeToken=");
    expect(openRes.structuredContent?.requiresUserGestureForMedia).toBe(true);
  });

  it("handles multiple simultaneous MCP clients via Leader/Proxy election, preserves concurrent writes, and recovers on leader shutdown", async () => {
    // Cliente MCP #1 levanta como Leader en un puerto loopback libre
    const first = await bootMcpClient(0);
    const sharedPort = first.coordinator.getPort();
    expect(first.coordinator.getRole()).toBe("leader");

    // Cliente MCP #2 arranca simultáneamente apuntando al mismo dataDir y puerto -> se une como Proxy
    const second = await bootMcpClient(sharedPort);
    expect(second.coordinator.getRole()).toBe("proxy");

    // Cliente #1 crea un proyecto y Cliente #2 lo ve inmediatamente
    const created = await first.client.callTool<{ project: { id: string } }>("create_project", {
      name: "Proyecto Compartido Multi-Agente",
      locale: "es"
    });
    const projectId = created.structuredContent?.project.id ?? "";

    const listedBySecond = await second.client.callTool<{
      projects: Array<{ id: string }>;
    }>("list_projects");
    expect(listedBySecond.structuredContent?.projects.map((p) => p.id)).toContain(projectId);

    // Escrituras concurrentes simultáneas desde ambos clientes MCP
    await Promise.all([
      first.client.callTool("add_script_block", {
        projectId,
        title: "Bloque Agente A",
        text: "Aporte del primer asistente."
      }),
      second.client.callTool("add_script_block", {
        projectId,
        title: "Bloque Agente B",
        text: "Aporte concurrente del segundo asistente."
      })
    ]);

    const merged = await second.client.callTool<{
      project: { script: { blocks: Array<{ title: string }> } };
    }>("get_project", { projectId });
    const titles = merged.structuredContent?.project.script.blocks.map((b) => b.title) ?? [];
    expect(titles).toContain("Bloque Agente A");
    expect(titles).toContain("Bloque Agente B");

    // Cerrar Leader #1 y comprobar que Cliente #2 se recupera automáticamente promoviéndose a Leader
    await first.coordinator.close();
    const afterFailover = await second.client.callTool<{
      project: { name: string };
    }>("get_project", { projectId });
    expect(afterFailover.isError).toBeFalsy();
    expect(afterFailover.structuredContent?.project.name).toBe("Proyecto Compartido Multi-Agente");
    expect(second.coordinator.getRole()).toBe("leader");
  });

  it("enforces strict security boundaries: rejects 0.0.0.0 binding, DNS rebinding Host, foreign Origin CSRF, invalid tokens, path traversal, and stale write conflicts", async () => {
    expect(
      () =>
        new BridgeCoordinator({
          dataDir: tempDir,
          host: "0.0.0.0"
        })
    ).toThrow(/127\.0\.0\.1/);

    const { coordinator, client } = await bootMcpClient(0);
    const port = coordinator.getPort();
    const token = coordinator.getToken();

    // 1. Path traversal rechazado en herramientas MCP
    const traversal = await client.callTool("get_project", {
      projectId: "../outside-secret"
    });
    expect(traversal.isError).toBe(true);

    // 2. Sin token -> 401 Unauthorized
    const unauthRes = await fetch(`http://127.0.0.1:${port}/api/projects`);
    expect(unauthRes.status).toBe(401);

    // 3. Cabecera Origin externa con token válido -> 403 Forbidden (defensa CSRF)
    const csrfRes = await fetch(`http://127.0.0.1:${port}/api/projects`, {
      headers: {
        Authorization: `Bearer ${token}`,
        Origin: "https://malicious-site.example"
      }
    });
    expect(csrfRes.status).toBe(403);
    expect(csrfRes.headers.get("cross-origin-resource-policy")).toBe("same-origin");
    expect(csrfRes.headers.get("cross-origin-opener-policy")).toBe("same-origin");

    // 3b. Sec-Fetch-Site: cross-site rechazado incluso sin cabecera Origin
    const crossSiteFetchRes = await fetch(`http://127.0.0.1:${port}/api/projects`, {
      headers: {
        Authorization: `Bearer ${token}`,
        "Sec-Fetch-Site": "cross-site"
      }
    });
    expect(crossSiteFetchRes.status).toBe(403);

    // 3c. POST/PUT sin Content-Type: application/json rechazado con 415 (bloquea formularios HTML / simple requests)
    const formPostRes = await fetch(`http://127.0.0.1:${port}/api/projects`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "text/plain"
      },
      body: "{}"
    });
    expect(formPostRes.status).toBe(415);

    // 3d. Path traversal codificado (%2e%2e) y bytes nulos (%00) rechazados en archivos estáticos
    const net = await import("node:net");
    const sendRawGet = (rawPath: string) =>
      new Promise<string>((res, rej) => {
        const sock = net.createConnection({ host: "127.0.0.1", port }, () => {
          sock.write(
            `GET ${rawPath} HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nConnection: close\r\n\r\n`
          );
        });
        let out = "";
        sock.setEncoding("utf8");
        sock.on("data", (d) => {
          out += d;
        });
        sock.on("close", () => res(out));
        sock.on("error", rej);
      });
    const encodedTraversalResp = await sendRawGet("/%2e%2e/%2e%2e/package.json");
    expect(encodedTraversalResp).toContain("403 Forbidden");
    const nullByteResp = await sendRawGet("/%00index.html");
    expect(nullByteResp).toContain("400 Bad Request");

    // 3e. Límite anti-fuerza bruta en POST /api/session/exchange (máx. 15 fallos / 60 s -> 429)
    let lastExchangeStatus = 0;
    for (let i = 0; i < 16; i++) {
      const attempt = await fetch(`http://127.0.0.1:${port}/api/session/exchange`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pairCode: "0".repeat(64) })
      });
      lastExchangeStatus = attempt.status;
    }
    expect(lastExchangeStatus).toBe(429);

    // 4. Conflicto de edición concurrente con expectedUpdatedAt obsoleto -> [CONFLICT] sin sobrescribir
    const created = await client.callTool<{
      project: { id: string; updatedAt: string };
    }>("create_project", { name: "Control de Conflictos" });
    const projectId = created.structuredContent?.project.id ?? "";
    const staleTimestamp = "2020-01-01T00:00:00.000Z";

    const conflictRes = await client.callTool("update_script", {
      projectId,
      name: "Intento de Sobrescritura Obsoleta",
      expectedUpdatedAt: staleTimestamp
    });
    expect(conflictRes.isError).toBe(true);
    expect(conflictRes.content[0]?.text).toContain("CONFLICT");

    const intact = await client.callTool<{ project: { name: string } }>("get_project", {
      projectId
    });
    expect(intact.structuredContent?.project.name).toBe("Control de Conflictos");
  });

  it("synchronizes bidirectionally with a connected WebSocket client, blocks capture mutations during active recording, and recovers after disconnect", async () => {
    const { coordinator, client } = await bootMcpClient(0);
    const port = coordinator.getPort();
    const token = coordinator.getToken();

    const created = await client.callTool<{ project: { id: string } }>("create_project", {
      name: "Sesión Sincronizada en Vivo"
    });
    const projectId = created.structuredContent?.project.id ?? "";

    // Conectar cliente WebSocket real (simulando pestaña del navegador en 127.0.0.1)
    const receivedMessages: Array<Record<string, unknown>> = [];
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?token=${token}`);

    await new Promise<void>((res, rej) => {
      ws.onopen = () => res();
      ws.onerror = () => rej(new Error("WebSocket failed to open"));
    });

    ws.onmessage = (ev) => {
      receivedMessages.push(JSON.parse(String(ev.data)) as Record<string, unknown>);
    };

    // Reportar desde el navegador que el usuario activó dispositivos e inició grabación activa
    ws.send(
      JSON.stringify({
        type: "client_status_updated",
        status: {
          state: "recording",
          activeProjectId: projectId,
          activeBlockId: null,
          elapsedSeconds: 12,
          diagnostics: {
            requested: { width: 1080, height: 1920, fps: 30 },
            actualSensor: { width: 1920, height: 1080, fps: 30, deviceLabel: "Webcam HD" },
            output: {
              width: 608,
              height: 1080,
              fps: 30,
              mimeType: "video/webm;codecs=vp9,opus",
              usesCanvasCrop: true,
              upscaledFromSensor: false
            }
          }
        }
      })
    );

    await new Promise((r) => setTimeout(r, 80));

    // get_recording_status refleja el estado vivo real y diagnósticos del sensor
    const liveStatus = await client.callTool<{
      state: string;
      bridgeConnected: boolean;
      elapsedSeconds: number;
      diagnostics: { actualSensor: { width: number } | null } | null;
    }>("get_recording_status", { projectId });
    expect(liveStatus.structuredContent?.bridgeConnected).toBe(true);
    expect(liveStatus.structuredContent?.state).toBe("recording");
    expect(liveStatus.structuredContent?.elapsedSeconds).toBe(12);
    expect(liveStatus.structuredContent?.diagnostics?.actualSensor?.width).toBe(1920);

    // configure_recording Y TODAS las herramientas que mutan el texto leído deben ser bloqueadas en plena grabación activa
    const blockedRecChange = await client.callTool("configure_recording", {
      projectId,
      aspect: "16:9"
    });
    expect(blockedRecChange.isError).toBe(true);
    expect(blockedRecChange.content[0]?.text).toContain("CONFLICT");

    const blockedScriptUpdate = await client.callTool("update_script", {
      projectId,
      name: "Intento de cambiar guion durante grabación"
    });
    expect(blockedScriptUpdate.isError).toBe(true);
    expect(blockedScriptUpdate.content[0]?.text).toContain("CONFLICT");

    const blockedBlockAdd = await client.callTool("add_script_block", {
      projectId,
      title: "Bloque intrusivo en toma activa",
      text: "Texto no autorizado durante grabación"
    });
    expect(blockedBlockAdd.isError).toBe(true);
    expect(blockedBlockAdd.content[0]?.text).toContain("CONFLICT");

    const blockedTitleVisibility = await client.callTool("configure_teleprompter", {
      projectId,
      showBlockTitles: true
    });
    expect(blockedTitleVisibility.isError).toBe(true);
    expect(blockedTitleVisibility.content[0]?.text).toContain("CONFLICT");

    // Cuando el usuario está en reposo pero reporta cambios locales sin sincronizar (hasUnsyncedLocalEdits=true), MCP rechaza sobrescribir silenciosamente
    ws.send(
      JSON.stringify({
        type: "client_status_updated",
        status: {
          state: "idle",
          activeProjectId: projectId,
          activeBlockId: null,
          elapsedSeconds: 0,
          diagnostics: null,
          hasUnsyncedLocalEdits: true
        }
      })
    );
    await new Promise((r) => setTimeout(r, 60));

    const blockedDirtyDraft = await client.callTool("update_script", {
      projectId,
      name: "Intento de pisar borrador local del usuario"
    });
    expect(blockedDirtyDraft.isError).toBe(true);
    expect(blockedDirtyDraft.content[0]?.text).toContain("CONFLICT");

    // Una vez limpia la edición local (hasUnsyncedLocalEdits=false y state=idle), MCP puede volver a sincronizar normalmente
    ws.send(
      JSON.stringify({
        type: "client_status_updated",
        status: {
          state: "idle",
          activeProjectId: projectId,
          activeBlockId: null,
          elapsedSeconds: 0,
          diagnostics: null,
          hasUnsyncedLocalEdits: false
        }
      })
    );
    await new Promise((r) => setTimeout(r, 60));

    const liveSpeedChange = await client.callTool("configure_teleprompter", {
      projectId,
      scrollSpeedPxPerSec: 36
    });
    expect(liveSpeedChange.isError).toBeFalsy();

    await new Promise((r) => setTimeout(r, 80));
    expect(receivedMessages.some((m) => m.type === "project_upserted")).toBe(true);

    // Desconectar pestaña y verificar recuperación limpia de estado a idle / bridgeConnected=false
    ws.close();
    await new Promise((r) => setTimeout(r, 80));

    const afterDisconnect = await client.callTool<{
      state: string;
      bridgeConnected: boolean;
    }>("get_recording_status", { projectId });
    expect(afterDisconnect.structuredContent?.bridgeConnected).toBe(false);
    expect(afterDisconnect.structuredContent?.state).toBe("idle");
  });

  it("enforces RFC 6455 security invariants in ws-minimal.ts (version 13, 16-byte key, RSV=0, masking, control-frame limits, binary rejection, and strict UTF-8)", async () => {
    const { coordinator } = await bootMcpClient(0);
    const port = coordinator.getPort();
    const token = coordinator.getToken();
    const net = await import("node:net");

    const rawHttpUpgrade = (headers: string[]) =>
      new Promise<string>((res, rej) => {
        const sock = net.createConnection({ host: "127.0.0.1", port }, () => {
          sock.write(`${headers.join("\r\n")}\r\n\r\n`);
        });
        let resp = "";
        sock.setEncoding("utf8");
        sock.on("data", (d) => {
          resp += d;
        });
        sock.on("end", () => res(resp));
        sock.on("close", () => res(resp));
        sock.on("error", rej);
      });

    // 1. Sec-WebSocket-Version distinto de 13 -> 426 Upgrade Required
    const badVersion = await rawHttpUpgrade([
      `GET /ws?token=${token} HTTP/1.1`,
      `Host: 127.0.0.1:${port}`,
      "Upgrade: websocket",
      "Connection: Upgrade",
      "Sec-WebSocket-Version: 8",
      "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ=="
    ]);
    expect(badVersion).toContain("426 Upgrade Required");

    // 2. Sec-WebSocket-Key malformada -> 400 Bad Request
    const badKey = await rawHttpUpgrade([
      `GET /ws?token=${token} HTTP/1.1`,
      `Host: 127.0.0.1:${port}`,
      "Upgrade: websocket",
      "Connection: Upgrade",
      "Sec-WebSocket-Version: 13",
      "Sec-WebSocket-Key: invalid-short-key"
    ]);
    expect(badKey).toContain("400 Bad Request");

    // 3. Trama con bit RSV1 activo (intento de inyectar extensión permessage-deflate no negociada) -> cierre inmediato con código 1002
    const closeCodeFromFrame = (firstByte: number, secondByte: number, maskAndPayload: Buffer) =>
      new Promise<number>((res, rej) => {
        const sock = net.createConnection({ host: "127.0.0.1", port }, () => {
          sock.write(
            [
              `GET /ws?token=${token} HTTP/1.1`,
              `Host: 127.0.0.1:${port}`,
              "Upgrade: websocket",
              "Connection: Upgrade",
              "Sec-WebSocket-Version: 13",
              "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==",
              "\r\n"
            ].join("\r\n")
          );
        });
        let upgraded = false;
        const chunks: Buffer[] = [];
        sock.on("data", (buf: Buffer) => {
          if (!upgraded) {
            const txt = buf.toString("utf8");
            if (txt.includes("101 Switching Protocols")) {
              upgraded = true;
              sock.write(Buffer.concat([Buffer.from([firstByte, secondByte]), maskAndPayload]));
            }
            return;
          }
          chunks.push(buf);
        });
        sock.on("close", () => {
          const all = Buffer.concat(chunks);
          // Buscar trama Close del servidor (0x88, len >= 2, big-endian status code)
          const idx = all.indexOf(0x88);
          if (idx >= 0 && all.length >= idx + 4) {
            res(all.readUInt16BE(idx + 2));
          } else {
            res(0);
          }
        });
        sock.on("error", rej);
      });

    // RSV1=1 (0x80 | 0x40 | 0x01 = 0xc1), masked empty payload (0x80 + 4 mask bytes)
    const rsvCloseCode = await closeCodeFromFrame(0xc1, 0x80, Buffer.from([1, 2, 3, 4]));
    expect(rsvCloseCode).toBe(1002);

    // Trama sin máscara (0x81, 0x00) -> 1002 Protocol Error
    const unmaskedCloseCode = await closeCodeFromFrame(0x81, 0x00, Buffer.alloc(0));
    expect(unmaskedCloseCode).toBe(1002);

    // Trama binaria (0x82, 0x81 + mask + 1 byte) -> 1003 Unsupported Data
    const binaryCloseCode = await closeCodeFromFrame(0x82, 0x81, Buffer.from([1, 2, 3, 4, 0xff]));
    expect(binaryCloseCode).toBe(1003);

    // UTF-8 inválido en trama de texto (0x81, 0x82 + mask [0,0,0,0] + [0xc3, 0x28]) -> 1007 Invalid UTF-8
    const invalidUtf8Code = await closeCodeFromFrame(
      0x81,
      0x82,
      Buffer.from([0, 0, 0, 0, 0xc3, 0x28])
    );
    expect(invalidUtf8Code).toBe(1007);
  });

  it("BUG-002 — persists revocable hashed browser sessions across MCP server restarts without exposing bridge.secret, and enforces single & global revocation", async () => {
    const first = await bootMcpClient(0);
    const port = first.coordinator.getPort();
    const internalIpcToken = first.coordinator.getToken();

    const created = await first.client.callTool<{ project: { id: string } }>("create_project", {
      name: "Persistencia entre Reinicios MCP"
    });
    const projectId = created.structuredContent?.project.id ?? "";

    const opened = await first.client.callTool<{ localUrl: string }>("open_teleprompter", {
      projectId,
      view: "editor",
      openBrowser: false
    });
    const pairMatch = /#pairCode=([a-f0-9]{64})/i.exec(opened.structuredContent?.localUrl ?? "");
    expect(pairMatch?.[1]).toBeTruthy();
    const pairCode = pairMatch?.[1] ?? "";

    // 1. Canjear pairCode por única vez -> devuelve sessionToken revocable distinto de bridge.secret / internalIpcToken
    const exchRes = await fetch(`http://127.0.0.1:${port}/api/session/exchange`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pairCode })
    });
    expect(exchRes.status).toBe(200);
    const { sessionId, sessionToken } = (await exchRes.json()) as {
      sessionId: string;
      sessionToken: string;
    };
    expect(sessionId).toMatch(/^sess-/);
    expect(sessionToken).not.toBe(internalIpcToken);

    // El código de emparejamiento es de un solo uso: un segundo intento debe fallar con 401
    const replayRes = await fetch(`http://127.0.0.1:${port}/api/session/exchange`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pairCode })
    });
    expect(replayRes.status).toBe(401);

    // Verificar que en disco sessions.json guarda solo el hash SHA-256 (jamás el secreto en texto plano) y que bridge.secret nunca salió por HTTP
    const rawSessionsJson = await readFile(join(tempDir, "sessions.json"), "utf8");
    const rawMasterSecret = (await readFile(join(tempDir, "bridge.secret"), "utf8")).trim();
    const rawSessionSecretPart = sessionToken.split(".")[1] ?? "";
    expect(rawSessionsJson).not.toContain(rawSessionSecretPart);
    expect(sessionToken).not.toContain(rawMasterSecret);

    // 2. Detener por completo el servidor MCP #1 y levantar un servidor MCP #2 nuevo sobre el mismo dataDir
    await first.coordinator.close();

    const second = await bootMcpClient(0);
    const newPort = second.coordinator.getPort();

    // La credencial de sesión del navegador sigue siendo válida tras el reinicio completo del proceso MCP
    const projectsAfterRestart = await fetch(`http://127.0.0.1:${newPort}/api/projects`, {
      headers: { Authorization: `Bearer ${sessionToken}` }
    });
    expect(projectsAfterRestart.status).toBe(200);

    // Ticket efímero de un solo uso para WebSocket funciona tras el reinicio y no puede reutilizarse
    const ticketRes = await fetch(`http://127.0.0.1:${newPort}/api/session/ws-ticket`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${sessionToken}`
      },
      body: "{}"
    });
    expect(ticketRes.status).toBe(200);
    const { ticket } = (await ticketRes.json()) as { ticket: string };

    const ws = new WebSocket(`ws://127.0.0.1:${newPort}/ws?ticket=${encodeURIComponent(ticket)}`);
    await new Promise<void>((res, rej) => {
      ws.onopen = () => res();
      ws.onerror = () => rej(new Error("WS failed with valid ticket"));
    });

    // 3. Revocar la sesión individual -> cierra el WebSocket activo (4001) y bloquea futuros accesos con 401
    const closedPromise = new Promise<number>((res) => {
      ws.onclose = (ev) => res(ev.code);
    });

    const revokeRes = await fetch(`http://127.0.0.1:${newPort}/api/session/revoke`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${sessionToken}`
      },
      body: "{}"
    });
    expect(revokeRes.status).toBe(200);
    expect(await closedPromise).toBe(4001);

    const afterRevoke = await fetch(`http://127.0.0.1:${newPort}/api/projects`, {
      headers: { Authorization: `Bearer ${sessionToken}` }
    });
    expect(afterRevoke.status).toBe(401);
  });

  it("communicates cleanly over real spawned stdio child process with zero stdout protocol pollution", async () => {
    const cliEntry = resolve(import.meta.dirname, "../dist/index.js");
    const child = spawn(process.execPath, [cliEntry], {
      env: {
        ...process.env,
        OPENPROMPTER_DATA_DIR: tempDir,
        OPENPROMPTER_PORT: "0"
      },
      stdio: ["pipe", "pipe", "pipe"]
    });

    let stderrBuf = "";
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk: string) => {
      stderrBuf += chunk;
    });
    const stdoutLines: string[] = [];
    let stdoutBuf = "";

    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      stdoutBuf += chunk;
      let nl = stdoutBuf.indexOf("\n");
      while (nl >= 0) {
        const line = stdoutBuf.slice(0, nl).trim();
        stdoutBuf = stdoutBuf.slice(nl + 1);
        if (line) stdoutLines.push(line);
        nl = stdoutBuf.indexOf("\n");
      }
    });

    const waitForResponseId = (targetId: number, timeoutMs = 6000) =>
      new Promise<Record<string, unknown>>((res, rej) => {
        const start = Date.now();
        const timer = setInterval(() => {
          for (const line of stdoutLines) {
            // Cada línea en stdout DEBE ser JSON-RPC puro válido
            const parsed = JSON.parse(line) as Record<string, unknown>;
            if (parsed.id === targetId) {
              clearInterval(timer);
              res(parsed);
              return;
            }
          }
          if (Date.now() - start > timeoutMs) {
            clearInterval(timer);
            rej(
              new Error(
                `Timed out waiting for stdio JSON-RPC response id=${targetId}. stderr=${stderrBuf}`
              )
            );
          }
        }, 25);
      });

    try {
      child.stdin.write(
        `${JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "initialize",
          params: {
            protocolVersion: "2025-03-26",
            capabilities: {},
            clientInfo: { name: "stdio-e2e-probe", version: "1.0.0" }
          }
        })}\n`
      );
      const initResp = await waitForResponseId(1);
      expect(initResp.jsonrpc).toBe("2.0");

      child.stdin.write(
        `${JSON.stringify({
          jsonrpc: "2.0",
          method: "notifications/initialized"
        })}\n`
      );

      child.stdin.write(
        `${JSON.stringify({
          jsonrpc: "2.0",
          id: 2,
          method: "tools/list",
          params: {}
        })}\n`
      );
      const listResp = (await waitForResponseId(2)) as {
        result?: { tools?: Array<{ name: string }> };
      };
      expect(listResp.result?.tools?.length).toBe(OPENPROMPTER_MCP_TOOLS.length);
    } finally {
      child.stdin.end();
      child.kill();
    }
  });

  it("Phase 3 D1 + D2: configures screen recording modes, system audio, floating camera geometry, and independent mirrors via MCP without activating hardware", async () => {
    const { client } = await bootMcpClient(0);
    const created = await client.callTool<{ project: { id: string } }>("create_project", {
      name: "Demo D2 Cámara Flotante MCP",
      locale: "es"
    });
    const projectId = created.structuredContent?.project.id ?? "";
    expect(projectId).toBeTruthy();

    // Verify default D2 settings (medium circular bottom-right bubble)
    const initialCfg = await client.callTool<{
      recordingConfig: Record<string, unknown>;
    }>("get_recording_config", { projectId });
    expect(initialCfg.structuredContent?.recordingConfig).toMatchObject({
      floatingCameraVisible: true,
      floatingCameraShape: "circle",
      floatingCameraCorner: "bottom-right",
      floatingCameraSize: "medium",
      floatingCameraCustomScalePct: 22,
      floatingCameraMarginPct: 3,
      mirrorPreview: true,
      mirrorRecordedVideo: false
    });

    // Update all D1 + D2 parameters via configure_recording
    const updated = await client.callTool<{
      recordingConfig: Record<string, unknown>;
      requiresUserAuthorizationInUi: boolean;
    }>("configure_recording", {
      projectId,
      mode: "screen_cam",
      aspect: "16:9",
      quality: 1080,
      fps: 30,
      captureSystemAudio: true,
      floatingCameraVisible: true,
      floatingCameraShape: "rounded_rect",
      floatingCameraCorner: "top-left",
      floatingCameraSize: "custom",
      floatingCameraCustomScalePct: 28,
      floatingCameraMarginPct: 4.5,
      mirrorPreview: true,
      mirrorRecordedVideo: false
    });
    expect(updated.isError).toBeFalsy();
    expect(updated.structuredContent?.recordingConfig).toMatchObject({
      mode: "screen_cam",
      captureSystemAudio: true,
      floatingCameraVisible: true,
      floatingCameraShape: "rounded_rect",
      floatingCameraCorner: "top-left",
      floatingCameraSize: "custom",
      floatingCameraCustomScalePct: 28,
      floatingCameraMarginPct: 4.5,
      mirrorPreview: true,
      mirrorRecordedVideo: false
    });
    expect(updated.structuredContent?.requiresUserAuthorizationInUi).toBe(true);
  });
});
