import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, test } from "@playwright/test";

const standaloneHtmlPath = resolve(
  import.meta.dirname,
  "../../apps/web/dist/standalone/librecue.html"
);
const standaloneFileUrl = pathToFileURL(standaloneHtmlPath).href;
const mcpServerEntryPath = resolve(import.meta.dirname, "../../packages/mcp-server/dist/index.js");

class SpawnedStdioMcpDriver {
  private readonly child;
  private readonly stdoutLines: string[] = [];
  private stderrLog = "";
  private nextId = 1;

  constructor(dataDir: string, port = 0) {
    this.child = spawn(process.execPath, [mcpServerEntryPath], {
      env: {
        ...process.env,
        OPENPROMPTER_DATA_DIR: dataDir,
        OPENPROMPTER_PORT: String(port)
      },
      stdio: ["pipe", "pipe", "pipe"]
    });

    let buf = "";
    this.child.stdout.setEncoding("utf8");
    this.child.stdout.on("data", (chunk: string) => {
      buf += chunk;
      let idx = buf.indexOf("\n");
      while (idx >= 0) {
        const line = buf.slice(0, idx).trim();
        buf = buf.slice(idx + 1);
        if (line) this.stdoutLines.push(line);
        idx = buf.indexOf("\n");
      }
    });

    this.child.stderr.setEncoding("utf8");
    this.child.stderr.on("data", (chunk: string) => {
      this.stderrLog += chunk;
    });
  }

  async init(): Promise<void> {
    await this.rpc("initialize", {
      protocolVersion: "2025-03-26",
      capabilities: {},
      clientInfo: { name: "playwright-mcp-e2e", version: "1.0.0" }
    });
    this.child.stdin.write(
      `${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`
    );
  }

  rpc<T = Record<string, unknown>>(
    method: string,
    params: Record<string, unknown> = {},
    timeoutMs = 8000
  ): Promise<T> {
    const id = this.nextId++;
    this.child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);

    return new Promise<T>((res, rej) => {
      const start = Date.now();
      const timer = setInterval(() => {
        for (const line of this.stdoutLines) {
          const parsed = JSON.parse(line) as {
            id?: number;
            result?: T;
            error?: { code: number; message: string };
          };
          if (parsed.id === id) {
            clearInterval(timer);
            if (parsed.error) {
              rej(new Error(`MCP RPC Error ${parsed.error.code}: ${parsed.error.message}`));
            } else {
              res(parsed.result as T);
            }
            return;
          }
        }
        if (Date.now() - start > timeoutMs) {
          clearInterval(timer);
          rej(new Error(`MCP stdio timeout (${method}). stderr=${this.stderrLog}`));
        }
      }, 25);
    });
  }

  async callTool<T = Record<string, unknown>>(
    name: string,
    args: Record<string, unknown> = {}
  ): Promise<T> {
    const res = await this.rpc<{
      isError?: boolean;
      structuredContent?: T;
      content?: Array<{ text?: string }>;
    }>("tools/call", { name, arguments: args });
    if (res.isError) {
      throw new Error(`Tool ${name} returned error: ${res.content?.[0]?.text ?? "unknown"}`);
    }
    return res.structuredContent as T;
  }

  close(): void {
    try {
      this.child.stdin.end();
      this.child.kill();
    } catch {
      // Ignorar
    }
  }

  async stopAndWaitExit(): Promise<void> {
    if (this.child.exitCode !== null) return;
    await new Promise<void>((res) => {
      const fallback = setTimeout(() => res(), 2500);
      this.child.once("exit", () => {
        clearTimeout(fallback);
        res();
      });
      this.close();
    });
  }
}

test.describe("UX-003 — Continuous Uninterrupted Reading (Titles & Stage Notes Hidden by Default, 0px Space, Live Toggle)", () => {
  test("hides block titles & stage notes by default (0px vertical space), preserves them in editor, toggles them live without losing logical reading position, and persists preferences", async ({
    page
  }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto("/");

    // 1. Verificar que títulos y notas escénicas siguen presentes y editables en el Editor de guion
    await expect(page.getByTestId("script-block-card").first()).toBeVisible();
    await page.getByTestId("block-title-input").first().fill("1. Escena Inicial con Nota");
    await page
      .getByTestId("script-block-card")
      .first()
      .locator('input[type="text"]')
      .nth(1)
      .fill("Mirar fijo a la lente superior sin bajar la vista");

    const multiParagraphs = Array.from(
      { length: 14 },
      (_, i) => `Párrafo hablado continuo número ${i + 1} con separación natural de discurso.`
    ).join("\n\n");
    await page.getByTestId("block-textarea").first().fill(multiParagraphs);

    // 2. Ir a Solo Teleprompter: por defecto NO existen divisores de título ni notas escénicas en el DOM (0 px ocupados)
    await page.getByTestId("tab-prompter").click();
    await expect(page.locator(".prompter-block-divider")).toHaveCount(0);
    await expect(page.locator(".prompter-cue")).toHaveCount(0);

    // Verificar ritmo natural entre párrafos consecutivos incluso en la frontera entre el bloque 1 y el bloque 2
    const naturalGapCheck = await page.evaluate(() => {
      const paras = Array.from(document.querySelectorAll<HTMLElement>(".prompter-paragraph"));
      const p13 = paras[13]; // Último párrafo del bloque 1
      const p14 = paras[14]; // Primer párrafo del bloque 2
      if (!p13 || !p14) return null;
      return Math.round(p14.getBoundingClientRect().top - p13.getBoundingClientRect().bottom);
    });
    expect(naturalGapCheck).not.toBeNull();
    expect(naturalGapCheck ?? 999).toBeGreaterThanOrEqual(16);
    expect(naturalGapCheck ?? 999).toBeLessThanOrEqual(48);

    // 3. Desplazar al párrafo 10, activar títulos y notas en vivo y comprobar que no se pierde la posición lógica del párrafo 10
    const targetParaKey = await page.evaluate(() => {
      const scroller = document.querySelector('[data-testid="prompter-scroller"]') as HTMLElement;
      const p10 = scroller.querySelectorAll<HTMLElement>("[data-para-key]")[10];
      if (!p10) return null;
      scroller.scrollTop = p10.offsetTop - 16;
      scroller.dispatchEvent(new Event("scroll"));
      return p10.dataset.paraKey ?? null;
    });
    expect(targetParaKey).not.toBeNull();

    const drawer = page.getByTestId("recording-controls-drawer");
    if (await drawer.isHidden()) {
      await page.getByTestId("toggle-recording-controls-btn").click();
    }

    await page.getByTestId("prompter-show-titles-toggle").check();
    await expect(page.locator(".prompter-block-divider").first()).toBeVisible();

    await page.getByTestId("prompter-show-notes-toggle").check();
    await expect(page.locator(".prompter-cue").first()).toBeVisible();

    const anchorAfterEnabling = await page.evaluate((key) => {
      const node = document.querySelector<HTMLElement>(`[data-para-key="${key}"]`);
      return node ? Math.round(node.getBoundingClientRect().top) : 9999;
    }, targetParaKey);
    expect(Math.abs(anchorAfterEnabling - 16)).toBeLessThan(28);

    // Volver a ocultar notas y comprobar persistencia de títulos visibles tras recarga
    await page.getByTestId("prompter-show-notes-toggle").uncheck();
    await expect(page.locator(".prompter-cue")).toHaveCount(0);
    await page.waitForTimeout(300);

    await page.reload();
    await page.getByTestId("tab-prompter").click();
    await expect(page.locator(".prompter-block-divider").first()).toBeVisible();
    await expect(page.locator(".prompter-cue")).toHaveCount(0);
  });

  test("standalone librecue.html and unauthenticated Web UI never initiate automatic MCP network or WebSocket connections", async ({
    page
  }) => {
    const bridgeAttempts: string[] = [];
    page.on("request", (req) => {
      const u = req.url();
      if (u.includes("/api/") || u.includes(":43110")) {
        bridgeAttempts.push(u);
      }
    });
    page.on("websocket", (ws) => {
      bridgeAttempts.push(ws.url());
    });

    // 1. Aplicación web estándar sin #bridgeToken
    await page.goto("/");
    await expect(page.getByTestId("mcp-sync-badge")).toHaveCount(0);
    await page.waitForTimeout(350);
    expect(bridgeAttempts).toEqual([]);

    // 2. Archivo HTML autónomo vía file://
    await page.goto(standaloneFileUrl);
    await expect(page.locator("h1.brand-title")).toHaveText("LibreCue");
    await expect(page.getByTestId("mcp-sync-badge")).toHaveCount(0);
    await page.getByTestId("tab-prompter").click();
    await expect(page.locator(".prompter-block-divider")).toHaveCount(0);
    await expect(page.locator(".prompter-cue")).toHaveCount(0);
    await page.waitForTimeout(350);
    expect(bridgeAttempts).toEqual([]);
  });
});

test.describe("Phase 2 — Live Bidirectional Sync Between Spawned MCP Server (stdio) and Browser UI", () => {
  test("prepares project over stdio MCP while browser is closed, opens authenticated 127.0.0.1 session without auto-starting camera, and syncs edits & status bidirectionally", async ({
    page,
    browserName
  }) => {
    test.skip(
      browserName !== "chromium",
      "Uses Chromium simulated MediaStream flags to verify live sensor telemetry back to MCP get_recording_status"
    );

    const tempDataDir = await mkdtemp(join(tmpdir(), "openprompter-e2e-mcp-"));
    const mcp = new SpawnedStdioMcpDriver(tempDataDir);

    try {
      await mcp.init();

      // 1. Con el navegador cerrado, preparar proyecto completo vía MCP stdio
      const created = await mcp.callTool<{ project: { id: string } }>("create_project", {
        name: "Proyecto Sincronizado MCP E2E",
        locale: "es",
        layoutMode: "notebook"
      });
      const projectId = created.project.id;

      await mcp.callTool("create_script", {
        projectId,
        targetWordsPerMinute: 135,
        blocks: [
          {
            title: "1. Apertura MCP",
            notes: "Nota oculta en lectura",
            paragraphs: ["Primer párrafo creado desde el servidor MCP con el navegador cerrado."]
          }
        ]
      });

      await mcp.callTool("configure_teleprompter", {
        projectId,
        layoutMode: "notebook",
        compactReadingMode: true,
        showBlockTitles: false,
        showBlockNotes: false
      });

      await mcp.callTool("configure_recording", {
        projectId,
        mode: "video",
        aspect: "9:16",
        quality: 1080,
        fps: 30
      });

      const opened = await mcp.callTool<{ localUrl: string }>("open_teleprompter", {
        projectId,
        view: "studio",
        openBrowser: false
      });

      // Espiar getUserMedia para demostrar que abrir una sesión preparada por MCP JAMÁS activa cámara/micrófono sola
      await page.addInitScript(() => {
        (window as unknown as { __gumCount: number }).__gumCount = 0;
        if (navigator.mediaDevices?.getUserMedia) {
          const orig = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
          navigator.mediaDevices.getUserMedia = async (c) => {
            (window as unknown as { __gumCount: number }).__gumCount += 1;
            return orig(c);
          };
        }
      });

      // 2. Abrir la URL local autenticada entregada por open_teleprompter
      await page.goto(opened.localUrl);

      // El código efímero #pairCode (o #bridgeToken) debe haberse limpiado inmediatamente de location.hash
      const hashAfterLoad = await page.evaluate(() => window.location.hash);
      expect(hashAfterLoad).not.toContain("pairCode");
      expect(hashAfterLoad).not.toContain("bridgeToken");

      // Insignia de sincronización MCP activa y configuración cargada
      await expect(page.getByTestId("mcp-sync-badge")).toBeVisible();
      await expect(page.getByTestId("layout-mode-select")).toHaveValue("notebook");
      await expect(page.getByTestId("aspect-select")).toHaveValue("9:16");
      await expect(page.getByTestId("quality-select")).toHaveValue("1080");
      await expect(page.getByTestId("fps-select")).toHaveValue("30");

      const gumBeforeUserClick = await page.evaluate(
        () => (window as unknown as { __gumCount: number }).__gumCount
      );
      expect(gumBeforeUserClick).toBe(0);

      // 3. Sincronización MCP -> Navegador en tiempo real: añadir bloque vía MCP y verlo aparecer en Editor sin recargar
      await page.getByTestId("tab-editor").click();
      await expect(page.getByTestId("script-block-card")).toHaveCount(1);

      await mcp.callTool("add_script_block", {
        projectId,
        title: "2. Bloque Push en Vivo",
        paragraphs: ["Este bloque llegó instantáneamente por WebSocket desde MCP."]
      });

      await expect(page.getByTestId("script-block-card")).toHaveCount(2);
      await expect(page.getByTestId("block-title-input").nth(1)).toHaveValue(
        "2. Bloque Push en Vivo"
      );

      // 4. Sincronización Navegador -> MCP en tiempo real: editar título en navegador y leerlo vía get_project en MCP
      await page.getByTestId("project-name-input").fill("Título Editado por Humano en Navegador");
      await expect
        .poll(
          async () => {
            const p = await mcp.callTool<{ project: { name: string } }>("get_project", {
              projectId
            });
            return p.project.name;
          },
          { timeout: 5000 }
        )
        .toBe("Título Editado por Humano en Navegador");

      // 5. Telemetría de hardware tras autorización humana: clic físico en Activar cámara/micrófono -> get_recording_status refleja devices_ready y sensor real
      await page.getByTestId("tab-studio").click();
      await page.getByTestId("enable-devices-btn").click();
      await expect(page.getByTestId("prepare-recording-btn")).toBeEnabled();

      await expect
        .poll(
          async () => {
            const st = await mcp.callTool<{
              state: string;
              bridgeConnected: boolean;
              diagnostics: { requested: { width: number; height: number } } | null;
            }>("get_recording_status", { projectId });
            return {
              state: st.state,
              connected: st.bridgeConnected,
              reqW: st.diagnostics?.requested.width ?? 0
            };
          },
          { timeout: 5000 }
        )
        .toEqual({
          state: "devices_ready",
          connected: true,
          reqW: 1080
        });

      // 6. Protección durante grabación activa: MCP NO puede modificar el texto que lee el usuario durante una grabación sin confirmación explícita
      await mcp.callTool("configure_recording", {
        projectId,
        countdownSeconds: 0
      });
      await expect(page.getByTestId("countdown-select")).toHaveValue("0");
      await page.getByTestId("prepare-recording-btn").click();
      await page.getByTestId("start-recording-btn").click();
      await expect(page.getByTestId("stop-recording-btn")).toBeVisible();

      await expect
        .poll(
          async () => {
            const st = await mcp.callTool<{ state: string }>("get_recording_status", { projectId });
            return st.state;
          },
          { timeout: 4000 }
        )
        .toBe("recording");

      // Intentar modificar el guion desde MCP en plena grabación -> debe fallar con [CONFLICT] y el texto en pantalla debe permanecer intacto
      await expect(
        mcp.callTool("update_script", {
          projectId,
          blocks: [
            {
              title: "Intrusión en plena toma",
              paragraphs: ["ESTE TEXTO NO DEBE APARECER MIENTRAS EL USUARIO GRABA."]
            }
          ]
        })
      ).rejects.toThrow(/CONFLICT/);

      await expect(page.locator(".prompter-paragraph").first()).toContainText(
        "Primer párrafo creado desde el servidor MCP con el navegador cerrado."
      );

      // Detener grabación y confirmar guardado de prueba para pasar a validar resolución explícita de conflicto simultáneo en el editor
      await page.waitForTimeout(600);
      await page.getByTestId("stop-recording-btn").click();
      await expect(page.getByTestId("review-take-panel")).toBeVisible();
      await page.getByTestId("confirm-take-saved-btn").click();

      // 7. Conflicto de edición simultánea sin sobrescritura silenciosa:
      // El usuario edita un bloque en el navegador mientras llega un cambio divergente sin haber sincronizado aún -> aparece mcp-conflict-banner y conserva el texto local
      await page.getByTestId("tab-editor").click();
      const firstTextarea = page.getByTestId("block-textarea").first();

      // Pausar temporalmente el envío para simular cruce en vuelo con una edición MCP simultánea
      await page.evaluate(() => {
        const origSend = WebSocket.prototype.send;
        (window as unknown as { __origWsSend: typeof origSend }).__origWsSend = origSend;
        WebSocket.prototype.send = function (data) {
          if (
            typeof data === "string" &&
            (data.includes("client_project_updated") || data.includes("client_status_updated"))
          ) {
            return;
          }
          return origSend.call(this, data);
        };
      });

      await firstTextarea.fill("Texto escrito por el humano que JAMÁS debe perderse en silencio.");

      // Mientras el cambio del humano aún no llegó al servidor, MCP escribe una versión distinta
      await mcp.callTool("update_script", {
        projectId,
        blocks: [
          {
            title: "1. Versión concurrente MCP",
            paragraphs: ["Versión propuesta simultáneamente por el asistente MCP."]
          }
        ]
      });

      // El navegador recibe project_upserted de MCP pero DETECTA el trabajo local sin sincronizar: NO sobrescribe el textarea y muestra el banner de resolución
      await expect(page.getByTestId("mcp-conflict-banner")).toBeVisible();
      await expect(firstTextarea).toHaveValue(
        "Texto escrito por el humano que JAMÁS debe perderse en silencio."
      );

      // Restaurar WebSocket y elegir «Guardar copia local y aplicar MCP» para comprobar que se conservan AMBAS versiones (0 % pérdida)
      await page.evaluate(() => {
        const orig = (window as unknown as { __origWsSend?: typeof WebSocket.prototype.send })
          .__origWsSend;
        if (orig) {
          WebSocket.prototype.send = orig;
        }
      });

      await page.getByTestId("mcp-conflict-fork-local").click();
      await expect(page.getByTestId("mcp-conflict-banner")).toHaveCount(0);
      await expect(page.getByTestId("block-textarea").first()).toHaveValue(
        "Versión propuesta simultáneamente por el asistente MCP."
      );

      // Verificar en el servidor MCP que existen ambos proyectos: el original con la versión MCP y la copia local con el texto del humano
      await expect
        .poll(
          async () => {
            const list = await mcp.callTool<{ projects: Array<{ name: string }> }>("list_projects");
            return list.projects.length;
          },
          { timeout: 5000 }
        )
        .toBe(2);
    } finally {
      await mcp.stopAndWaitExit();
      await rm(tempDataDir, { recursive: true, force: true }).catch(() => undefined);
    }
  });

  test("BUG-002 — survives full MCP process stop & restart without reload, preserves offline edits, keeps active recording uninterrupted on disconnect, supports multi-client Leader/Proxy, and handles session revocation & manual re-pair", async ({
    page,
    browserName
  }) => {
    test.skip(
      browserName !== "chromium",
      "Uses Chromium simulated MediaStream flags to verify active MediaRecorder survives MCP disconnect uninterrupted"
    );

    const tempDataDir = await mkdtemp(join(tmpdir(), "openprompter-bug002-"));
    // Reservar un puerto loopback libre fijo para detener y reiniciar el proceso MCP en el mismo origen http://127.0.0.1:<port>
    const net = await import("node:net");
    const fixedPort = await new Promise<number>((res, rej) => {
      const srv = net.createServer();
      srv.listen(0, "127.0.0.1", () => {
        const addr = srv.address();
        const p = typeof addr === "object" && addr ? addr.port : 0;
        srv.close(() => res(p));
      });
      srv.on("error", rej);
    });

    let mcp1: SpawnedStdioMcpDriver | null = new SpawnedStdioMcpDriver(tempDataDir, fixedPort);
    let mcp2: SpawnedStdioMcpDriver | null = null;
    let mcp3Proxy: SpawnedStdioMcpDriver | null = null;

    try {
      await mcp1.init();

      // 1 y 2. Crear proyecto mediante MCP y abrirlo en el navegador
      const created = await mcp1.callTool<{ project: { id: string } }>("create_project", {
        name: "Prueba Aceptación BUG-002",
        locale: "es",
        layoutMode: "notebook"
      });
      const projectId = created.project.id;

      await mcp1.callTool("create_script", {
        projectId,
        blocks: [
          {
            title: "1. Bloque Inicial",
            paragraphs: ["Texto original antes de apagar el proceso MCP."]
          }
        ]
      });

      await mcp1.callTool("configure_recording", {
        projectId,
        mode: "video",
        countdownSeconds: 0
      });

      const opened = await mcp1.callTool<{ localUrl: string }>("open_teleprompter", {
        projectId,
        view: "studio",
        openBrowser: false
      });

      await page.goto(opened.localUrl);
      await expect(page.getByTestId("mcp-sync-badge")).toHaveAttribute(
        "data-mcp-state",
        "connected"
      );

      // 9. Iniciar una grabación real y detener completamente el proceso MCP #1 en mitad de la grabación -> la grabación NO debe interrumpirse
      await page.getByTestId("enable-devices-btn").click();
      await page.getByTestId("prepare-recording-btn").click();
      await page.getByTestId("start-recording-btn").click();
      await expect(page.getByTestId("stop-recording-btn")).toBeVisible();
      await page.waitForTimeout(450);

      // 3. Detener completamente el proceso MCP #1 mientras MediaRecorder está grabando
      await mcp1.stopAndWaitExit();
      mcp1 = null;

      await page.waitForTimeout(550);
      // Confirmar que la grabación sigue activa sin interrupción pese a la caída total del servidor MCP
      await expect(page.getByTestId("stop-recording-btn")).toBeVisible();
      await page.getByTestId("stop-recording-btn").click();
      await expect(page.getByTestId("review-take-panel")).toBeVisible();
      await page.getByTestId("confirm-take-saved-btn").click();

      // El indicador de estado muestra explícitamente Reconectando MCP…
      await expect(page.getByTestId("mcp-sync-badge")).toHaveAttribute(
        "data-mcp-state",
        "reconnecting"
      );

      // 4. Modificar el guion desde el navegador mientras el servidor MCP sigue completamente apagado (y comprobar que el teleprompter sigue usable)
      await page.getByTestId("tab-editor").click();
      await page
        .getByTestId("block-textarea")
        .first()
        .fill("Texto modificado offline por el usuario mientras el proceso MCP estaba apagado.");

      await expect(page.getByTestId("mcp-pending-sync-badge")).toBeVisible();

      await page.getByTestId("tab-prompter").click();
      await expect(page.locator(".prompter-paragraph").first()).toContainText(
        "Texto modificado offline por el usuario mientras el proceso MCP estaba apagado."
      );
      await page.getByTestId("exit-immersive-btn").click();

      // 5 y 7. Reiniciar un nuevo proceso MCP #2 (Leader) y levantar en paralelo un segundo asistente MCP #3 (Proxy)
      mcp2 = new SpawnedStdioMcpDriver(tempDataDir, fixedPort);
      await mcp2.init();
      mcp3Proxy = new SpawnedStdioMcpDriver(tempDataDir, fixedPort);
      await mcp3Proxy.init();

      // 6. Verificar reconexión automática SIN recargar la página y sincronización íntegra de cambios pendientes hacia ambos asistentes MCP
      await expect(page.getByTestId("mcp-sync-badge")).toHaveAttribute(
        "data-mcp-state",
        "connected",
        { timeout: 7000 }
      );
      await expect(page.getByTestId("mcp-pending-sync-badge")).toHaveCount(0);

      await expect
        .poll(
          async () => {
            const fromProxy = await mcp3Proxy?.callTool<{
              project: { script: { blocks: Array<{ paragraphs: string[] }> } };
            }>("get_project", { projectId });
            return fromProxy?.project.script.blocks[0]?.paragraphs[0] ?? "";
          },
          { timeout: 5000 }
        )
        .toBe("Texto modificado offline por el usuario mientras el proceso MCP estaba apagado.");

      // 8. Revocación explícita de sesión desde la interfaz y nuevo emparejamiento manual sin recargar
      await page.getByTestId("mcp-revoke-btn").click();
      await expect(page.getByTestId("mcp-sync-badge")).toHaveAttribute(
        "data-mcp-state",
        "disconnected"
      );

      // Generar un nuevo enlace de emparejamiento desde el segundo asistente MCP y emparejar manualmente
      const rePairOpen = await mcp3Proxy.callTool<{ localUrl: string }>("open_teleprompter", {
        projectId,
        view: "editor",
        openBrowser: false
      });
      page.once("dialog", (d) => d.accept(rePairOpen.localUrl));
      await page.getByTestId("mcp-reconnect-btn").click();

      await expect(page.getByTestId("mcp-sync-badge")).toHaveAttribute(
        "data-mcp-state",
        "connected",
        { timeout: 5000 }
      );
    } finally {
      await mcp3Proxy?.stopAndWaitExit();
      await mcp2?.stopAndWaitExit();
      await mcp1?.stopAndWaitExit();
      await rm(tempDataDir, { recursive: true, force: true }).catch(() => undefined);
    }
  });
});
