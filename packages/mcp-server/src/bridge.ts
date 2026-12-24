import { execFile } from "node:child_process";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import {
  createServer,
  type Server as HttpServer,
  type IncomingMessage,
  type ServerResponse
} from "node:http";
import { extname, resolve, sep } from "node:path";
import { validateHostHeader } from "@modelcontextprotocol/server";
import {
  type MediaStreamDiagnostics,
  MediaStreamDiagnosticsSchema,
  type Project,
  ProjectSchema,
  type RecordingStatus,
  SessionStateEnum
} from "@openprompter/core";
import { z } from "zod";
import { BridgeAuthManager, type VerifiedAuthPrincipal } from "./auth.js";
import { MCP_SECURITY_POLICY } from "./contracts.js";
import {
  assertSafeIdentifier,
  CanonicalProjectStore,
  type PaginatedProjectSummaries,
  StoreError
} from "./store.js";
import { acceptWebSocketUpgrade, type MinimalWsConnection } from "./ws-minimal.js";

export type BrowserWorkspaceView = "prompter" | "studio" | "editor";

export interface BrowserOpenResult {
  url: string;
  browserLaunched: boolean;
  deliveredToConnectedTabs: number;
  connectedBrowserClients: number;
  requiresUserGestureForMedia: true;
}

export interface ExtendedRecordingStatus extends RecordingStatus {
  connectedBrowserClients: number;
  bridgeRole: "leader" | "proxy";
  bridgePort: number;
  hasUnsyncedLocalEdits?: boolean;
}

export interface OpenPrompterBackend {
  getRole(): "leader" | "proxy";
  getPort(): number;
  getToken(): string;
  getBaseUrl(): string;
  listProjects(params?: { limit?: number; cursor?: string }): Promise<PaginatedProjectSummaries>;
  getProject(projectId: string): Promise<Project>;
  createProject(project: Project): Promise<Project>;
  saveProject(
    project: Project,
    options?: { expectedUpdatedAt?: string; preventOverwriteExisting?: boolean }
  ): Promise<Project>;
  mutateProject(
    projectId: string,
    mutator: (current: Project) => Project,
    options?: { expectedUpdatedAt?: string }
  ): Promise<Project>;
  getRecordingStatus(projectId?: string): Promise<ExtendedRecordingStatus>;
  requestBrowserOpen(params: {
    projectId: string;
    blockId?: string;
    view: BrowserWorkspaceView;
    openSystemBrowser: boolean;
  }): Promise<BrowserOpenResult>;
  close(): Promise<void>;
}

export class BridgeSecurityError extends Error {
  readonly statusCode: number;

  constructor(statusCode: number, message: string) {
    super(message);
    this.name = "BridgeSecurityError";
    this.statusCode = statusCode;
  }
}

const ClientStatusPayloadSchema = z.object({
  state: SessionStateEnum,
  activeProjectId: z.string().max(64).nullable(),
  activeBlockId: z.string().max(64).nullable(),
  elapsedSeconds: z.number().nonnegative(),
  diagnostics: MediaStreamDiagnosticsSchema.nullable(),
  hasUnsyncedLocalEdits: z.boolean().optional()
});

const InboundWsMessageSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("client_project_updated"),
    project: ProjectSchema,
    expectedUpdatedAt: z.string().optional(),
    forceOverwrite: z.boolean().optional()
  }),
  z.object({
    type: z.literal("client_status_updated"),
    status: ClientStatusPayloadSchema
  }),
  z.object({
    type: z.literal("ping")
  })
]);

const MIME_BY_EXT: Readonly<Record<string, string>> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon"
};

export function assertLoopbackBindHost(host: string): "127.0.0.1" {
  const normalized = host.trim();
  if (normalized !== "127.0.0.1") {
    throw new BridgeSecurityError(
      403,
      `Refusing to bind OpenPrompter bridge to "${host}". For local-first security, only "127.0.0.1" is permitted.`
    );
  }
  return "127.0.0.1";
}

export function verifyTokenConstantTime(
  candidate: string | null | undefined,
  expected: string
): boolean {
  if (!candidate || typeof candidate !== "string") return false;
  const a = Buffer.from(candidate.trim(), "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function isAllowedLoopbackOrigin(
  originHeader: string | undefined,
  boundPort: number
): boolean {
  // Peticiones no-navegador (p. ej. proxy Node local) no envían cabecera Origin y se autentican por Bearer token.
  // Los navegadores SIEMPRE envían Origin en fetch POST/PUT/DELETE y en WebSocket Upgrade.
  if (originHeader === undefined) {
    return true;
  }
  const trimmed = originHeader.trim();
  return trimmed === `http://127.0.0.1:${boundPort}` || trimmed === `http://localhost:${boundPort}`;
}

function resolveWebDistDirectory(explicitDir?: string): string {
  if (explicitDir) return resolve(explicitDir);
  const envDir =
    process.env.LIBRECUE_WEB_DIST_DIR?.trim() || process.env.OPENPROMPTER_WEB_DIST_DIR?.trim();
  if (envDir) return resolve(envDir);

  // Funciona tanto desde packages/mcp-server/dist como desde packages/mcp-server/src en tests
  const candidateFromPkg = resolve(import.meta.dirname, "../../../apps/web/dist/web");
  if (existsSync(candidateFromPkg)) {
    return candidateFromPkg;
  }
  return resolve(process.cwd(), "apps/web/dist/web");
}

function launchSystemBrowserToLoopback(urlStr: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(urlStr);
  } catch {
    return false;
  }

  // Guardia estricta: jamás invocar el lanzador del SO con URLs ajenas a http://127.0.0.1:<port>
  if (parsed.protocol !== "http:" || parsed.hostname !== "127.0.0.1" || !parsed.port) {
    throw new BridgeSecurityError(403, "Refused to launch non-loopback URL in system browser.");
  }

  const safeHref = parsed.href;
  try {
    if (process.platform === "win32") {
      const child = execFile("rundll32.exe", ["url.dll,FileProtocolHandler", safeHref], {
        windowsHide: true
      });
      child.unref();
      return true;
    }
    if (process.platform === "darwin") {
      const child = execFile("open", [safeHref]);
      child.unref();
      return true;
    }
    const child = execFile("xdg-open", [safeHref]);
    child.unref();
    return true;
  } catch {
    return false;
  }
}

interface ClientTabTelemetry {
  state: RecordingStatus["state"];
  activeProjectId: string | null;
  activeBlockId: string | null;
  elapsedSeconds: number;
  diagnostics: MediaStreamDiagnostics | null;
  hasUnsyncedLocalEdits: boolean;
  updatedAtMs: number;
}

const MAX_CONCURRENT_WS_CLIENTS = 16;
const PAIR_EXCHANGE_WINDOW_MS = 60_000;
const MAX_FAILED_PAIR_ATTEMPTS_PER_WINDOW = 15;

/**
 * Servidor Líder del Puente Loopback (`127.0.0.1`):
 * - Sirve la interfaz web compilada en el mismo origen (`http://127.0.0.1:<port>`).
 * - Protege contra DNS Rebinding (`Host`), CSRF (`Origin`) y accesos sin token (`256 bits`).
 * - Sincroniza en tiempo real proyectos y estado de sesión con pestañas del navegador vía WebSocket
 *   y atiende a procesos MCP secundarios en modo Proxy.
 */
export class LoopbackBridgeLeader {
  readonly store: CanonicalProjectStore;
  readonly auth: BridgeAuthManager;
  readonly host = "127.0.0.1" as const;
  readonly webDistDir: string;
  private readonly requestedPort: number;
  private boundPort = 0;
  private httpServer: HttpServer | null = null;
  private readonly wsClients = new Map<string, MinimalWsConnection>();
  private readonly wsSessionByConnId = new Map<string, string | null>();
  private readonly tabTelemetry = new Map<string, ClientTabTelemetry>();
  private readonly failedPairExchangeAtMs: number[] = [];
  private readonly allowBrowserLaunch: boolean;

  constructor(options: {
    store: CanonicalProjectStore;
    auth?: BridgeAuthManager;
    port?: number;
    token?: string;
    webDistDir?: string;
    allowBrowserLaunch?: boolean;
  }) {
    this.store = options.store;
    this.auth =
      options.auth ??
      new BridgeAuthManager(
        this.store.dataDir,
        options.token ? { explicitToken: options.token } : undefined
      );
    this.requestedPort = options.port ?? MCP_SECURITY_POLICY.defaultBridgePort;
    this.webDistDir = resolveWebDistDirectory(options.webDistDir);
    this.allowBrowserLaunch = options.allowBrowserLaunch ?? true;
  }

  get token(): string {
    return this.auth.getInternalIpcToken();
  }

  getPort(): number {
    return this.boundPort;
  }

  getBaseUrl(): string {
    return `http://127.0.0.1:${this.boundPort}`;
  }

  getConnectedBrowserCount(): number {
    return this.wsClients.size;
  }

  async start(): Promise<number> {
    await this.store.ensureDirectories();
    await this.auth.init();

    const srv = createServer((req, res) => {
      void this.handleHttpRequest(req, res);
    });

    srv.on("upgrade", (req, socket, head) => {
      void this.handleWsUpgrade(req, socket, head).catch(() => {
        socket.destroy();
      });
    });

    await new Promise<void>((resolvePromise, rejectPromise) => {
      srv.once("error", rejectPromise);
      srv.listen(this.requestedPort, this.host, () => {
        srv.removeListener("error", rejectPromise);
        resolvePromise();
      });
    });

    const addr = srv.address();
    if (!addr || typeof addr === "string") {
      srv.close();
      throw new Error("Failed to determine bound loopback TCP port.");
    }

    this.httpServer = srv;
    this.boundPort = addr.port;

    await this.store.writeBridgeLock({
      pid: process.pid,
      host: "127.0.0.1",
      port: this.boundPort,
      token: this.token,
      startedAt: new Date().toISOString()
    });

    return this.boundPort;
  }

  async close(): Promise<void> {
    for (const client of this.wsClients.values()) {
      client.close(1001, "Bridge shutting down");
    }
    this.wsClients.clear();
    this.wsSessionByConnId.clear();
    this.tabTelemetry.clear();

    if (this.httpServer) {
      const srv = this.httpServer;
      this.httpServer = null;
      await new Promise<void>((res) => srv.close(() => res()));
    }
    await this.store.removeBridgeLockIfOwned(process.pid);
  }

  getAggregatedRecordingStatus(projectId?: string): ExtendedRecordingStatus {
    let best: ClientTabTelemetry | null = null;
    const priority: Record<RecordingStatus["state"], number> = {
      recording: 5,
      countdown: 4,
      devices_ready: 3,
      review: 2,
      idle: 1
    };

    let anyUnsyncedForProject = false;
    for (const item of this.tabTelemetry.values()) {
      if (projectId && item.activeProjectId && item.activeProjectId !== projectId) {
        continue;
      }
      if (item.hasUnsyncedLocalEdits && (!projectId || item.activeProjectId === projectId)) {
        anyUnsyncedForProject = true;
      }
      if (
        !best ||
        priority[item.state] > priority[best.state] ||
        item.updatedAtMs > best.updatedAtMs
      ) {
        best = item;
      }
    }

    return {
      state: best?.state ?? "idle",
      activeProjectId: best?.activeProjectId ?? projectId ?? null,
      activeBlockId: best?.activeBlockId ?? null,
      elapsedSeconds: best?.elapsedSeconds ?? 0,
      bridgeConnected: this.wsClients.size > 0,
      diagnostics: best?.diagnostics ?? null,
      connectedBrowserClients: this.wsClients.size,
      bridgeRole: "leader",
      bridgePort: this.boundPort,
      hasUnsyncedLocalEdits: anyUnsyncedForProject
    };
  }

  broadcastProjectUpsert(
    project: Project,
    source: "mcp" | "browser",
    excludeConnId?: string
  ): void {
    const msg = JSON.stringify({
      type: "project_upserted",
      project,
      source
    });
    for (const [id, conn] of this.wsClients.entries()) {
      if (excludeConnId && id === excludeConnId) continue;
      conn.sendText(msg);
    }
  }

  async openInBrowser(params: {
    projectId: string;
    blockId?: string;
    view: BrowserWorkspaceView;
    openSystemBrowser: boolean;
  }): Promise<BrowserOpenResult> {
    // Verificar que el proyecto existe antes de abrirlo
    await this.store.getProject(params.projectId);

    const query = new URLSearchParams({
      project: params.projectId,
      view: params.view
    });
    if (params.blockId) {
      query.set("block", params.blockId);
    }

    const pairCode = await this.auth.issuePairingCode();
    const targetUrl = `http://127.0.0.1:${this.boundPort}/?${query.toString()}#pairCode=${pairCode}`;

    const navPayload = JSON.stringify({
      type: "navigate_project",
      projectId: params.projectId,
      ...(params.blockId ? { blockId: params.blockId } : {}),
      view: params.view
    });

    let delivered = 0;
    for (const conn of this.wsClients.values()) {
      if (conn.isOpen()) {
        conn.sendText(navPayload);
        delivered += 1;
      }
    }

    let browserLaunched = false;
    if (params.openSystemBrowser && this.allowBrowserLaunch && delivered === 0) {
      browserLaunched = launchSystemBrowserToLoopback(targetUrl);
    }

    return {
      url: targetUrl,
      browserLaunched,
      deliveredToConnectedTabs: delivered,
      connectedBrowserClients: this.wsClients.size,
      requiresUserGestureForMedia: true
    };
  }

  private extractBearerOrHeaderToken(req: IncomingMessage): string | null {
    const auth = req.headers.authorization;
    if (typeof auth === "string" && auth.startsWith("Bearer ")) {
      return auth.slice("Bearer ".length).trim();
    }
    const headerTok = req.headers["x-librecue-token"] ?? req.headers["x-openprompter-token"];
    if (typeof headerTok === "string") {
      return headerTok.trim();
    }
    return null;
  }

  private applySecurityHeaders(res: ServerResponse): void {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; connect-src 'self' ws://127.0.0.1:* ws://localhost:*; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline';"
    );
  }

  private sendJson(res: ServerResponse, statusCode: number, body: unknown): void {
    this.applySecurityHeaders(res);
    const payload = JSON.stringify(body);
    res.writeHead(statusCode, {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Length": Buffer.byteLength(payload)
    });
    res.end(payload);
  }

  private async readJsonBody(req: IncomingMessage, maxBytes = 2 * 1024 * 1024): Promise<unknown> {
    const chunks: Buffer[] = [];
    let total = 0;
    for await (const chunk of req) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      total += buf.length;
      if (total > maxBytes) {
        throw new BridgeSecurityError(413, "Request body exceeds 2 MB safety limit.");
      }
      chunks.push(buf);
    }
    const raw = Buffer.concat(chunks).toString("utf8");
    if (!raw.trim()) return {};
    try {
      return JSON.parse(raw);
    } catch {
      throw new BridgeSecurityError(400, "Invalid JSON payload.");
    }
  }

  private async handleHttpRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    this.applySecurityHeaders(res);

    // 1. Protección obligatoria contra DNS Rebinding en TODAS las rutas
    const hostCheck = validateHostHeader(req.headers.host, ["127.0.0.1", "localhost"]);
    if (!hostCheck.ok) {
      this.sendJson(res, 403, {
        error: "FORBIDDEN_HOST",
        message: `Rejected Host header for DNS rebinding protection: ${hostCheck.message}`
      });
      return;
    }

    const rawPathOnly = (req.url ?? "/").split("?")[0] ?? "/";
    if (/(?:^|[/\\]|%2f|%5c)(?:\.\.|%2e\.|\.%2e|%2e%2e)(?:$|[/\\]|%2f|%5c)/i.test(rawPathOnly)) {
      this.sendJson(res, 403, {
        error: "FORBIDDEN",
        message: "Path traversal sequence rejected."
      });
      return;
    }

    const reqUrl = new URL(req.url ?? "/", `http://127.0.0.1:${this.boundPort}`);
    const pathname = reqUrl.pathname;
    const method = (req.method ?? "GET").toUpperCase();

    // 2. Rutas de API (/api/*) con validación obligatoria de Origin, Sec-Fetch-Site y Content-Type (defensa CSRF multicapa)
    if (pathname.startsWith("/api/")) {
      if (!isAllowedLoopbackOrigin(req.headers.origin, this.boundPort)) {
        this.sendJson(res, 403, {
          error: "FORBIDDEN_ORIGIN",
          message: "Cross-origin requests to local OpenPrompter bridge are forbidden."
        });
        return;
      }

      const secFetchSite = req.headers["sec-fetch-site"];
      if (typeof secFetchSite === "string" && secFetchSite.trim().toLowerCase() === "cross-site") {
        this.sendJson(res, 403, {
          error: "FORBIDDEN_FETCH_SITE",
          message: "Cross-site browser requests to local OpenPrompter bridge are forbidden."
        });
        return;
      }

      if (method === "POST" || method === "PUT") {
        const contentType = req.headers["content-type"];
        if (
          typeof contentType !== "string" ||
          !contentType.trim().toLowerCase().startsWith("application/json")
        ) {
          this.sendJson(res, 415, {
            error: "UNSUPPORTED_MEDIA_TYPE",
            message: "Mutating bridge API requests must declare Content-Type: application/json."
          });
          return;
        }
      }

      // 2a. Canje único de código de emparejamiento efímero (#pairCode -> credencial de sesión revocable) con límite anti-fuerza bruta
      if (method === "POST" && pathname === "/api/session/exchange") {
        const now = Date.now();
        while (
          this.failedPairExchangeAtMs.length > 0 &&
          now - (this.failedPairExchangeAtMs[0] ?? 0) > PAIR_EXCHANGE_WINDOW_MS
        ) {
          this.failedPairExchangeAtMs.shift();
        }
        if (this.failedPairExchangeAtMs.length >= MAX_FAILED_PAIR_ATTEMPTS_PER_WINDOW) {
          this.sendJson(res, 429, {
            error: "RATE_LIMITED",
            message: "Too many failed pairing attempts. Wait 60 seconds before retrying."
          });
          return;
        }

        try {
          const body = (await this.readJsonBody(req)) as { pairCode?: unknown };
          const pairCode = typeof body.pairCode === "string" ? body.pairCode : "";
          const ua =
            typeof req.headers["user-agent"] === "string" ? req.headers["user-agent"] : undefined;
          const issued = await this.auth.exchangePairingCode(pairCode, ua);
          if (!issued) {
            this.failedPairExchangeAtMs.push(Date.now());
            this.sendJson(res, 401, {
              error: "INVALID_PAIR_CODE",
              message: "Pairing code is invalid, expired, or has already been redeemed."
            });
            return;
          }
          this.sendJson(res, 200, issued);
        } catch (err) {
          this.sendJson(res, 400, {
            error: "BAD_REQUEST",
            message: err instanceof Error ? err.message : String(err)
          });
        }
        return;
      }

      const providedToken = this.extractBearerOrHeaderToken(req);
      const principal = await this.auth.verifyBearerToken(providedToken);
      if (!principal) {
        this.sendJson(res, 401, {
          error: "SESSION_REVOKED_OR_INVALID",
          message: "Missing, invalid, or revoked OpenPrompter loopback session credential."
        });
        return;
      }

      try {
        await this.routeAuthenticatedApi(method, pathname, reqUrl, req, res, principal);
      } catch (err) {
        if (err instanceof BridgeSecurityError) {
          this.sendJson(res, err.statusCode, { error: "SECURITY_ERROR", message: err.message });
          return;
        }
        if (err instanceof StoreError) {
          const codeMap: Record<StoreError["code"], number> = {
            INVALID_ID: 400,
            VALIDATION_FAILED: 400,
            NOT_FOUND: 404,
            ALREADY_EXISTS: 409,
            CONFLICT: 409
          };
          this.sendJson(res, codeMap[err.code], { error: err.code, message: err.message });
          return;
        }
        this.sendJson(res, 500, {
          error: "INTERNAL_ERROR",
          message: err instanceof Error ? err.message : String(err)
        });
      }
      return;
    }

    // 3. Archivos estáticos de la aplicación web compilada (solo lectura GET/HEAD)
    if (method !== "GET" && method !== "HEAD") {
      this.sendJson(res, 405, { error: "METHOD_NOT_ALLOWED", message: "Method not allowed." });
      return;
    }

    await this.serveWebStaticAsset(pathname, res);
  }

  disconnectSessionSockets(sessionId?: string): void {
    for (const [connId, conn] of this.wsClients.entries()) {
      const boundSession = this.wsSessionByConnId.get(connId);
      if (!sessionId || boundSession === sessionId) {
        conn.close(4001, "Session revoked");
      }
    }
  }

  private async routeAuthenticatedApi(
    method: string,
    pathname: string,
    reqUrl: URL,
    req: IncomingMessage,
    res: ServerResponse,
    principal: VerifiedAuthPrincipal
  ): Promise<void> {
    if (method === "GET" && pathname === "/api/health") {
      this.sendJson(res, 200, {
        ok: true,
        pid: process.pid,
        port: this.boundPort,
        connectedBrowserClients: this.wsClients.size
      });
      return;
    }

    if (method === "POST" && pathname === "/api/session/ws-ticket") {
      const sid =
        principal.kind === "browser_session" ? principal.sessionId : `ipc-${principal.kind}`;
      const ticket = this.auth.issueWsUpgradeTicket(sid);
      this.sendJson(res, 200, { ticket });
      return;
    }

    if (method === "POST" && pathname === "/api/session/revoke") {
      const body = (await this.readJsonBody(req)) as { revokeAll?: boolean };
      if (body.revokeAll && principal.kind !== "browser_session") {
        await this.auth.rotateMasterSecretAndRevokeAll();
        this.disconnectSessionSockets();
        await this.store.writeBridgeLock({
          pid: process.pid,
          host: "127.0.0.1",
          port: this.boundPort,
          token: this.token,
          startedAt: new Date().toISOString()
        });
        this.sendJson(res, 200, { ok: true, revokedAll: true });
        return;
      }
      if (principal.kind === "browser_session") {
        const revoked = await this.auth.revokeSession(principal.sessionId);
        this.disconnectSessionSockets(principal.sessionId);
        this.sendJson(res, 200, { ok: true, revoked, sessionId: principal.sessionId });
        return;
      }
      this.sendJson(res, 200, { ok: true, revoked: false });
      return;
    }

    if (method === "GET" && pathname === "/api/status") {
      const projectId = reqUrl.searchParams.get("projectId") ?? undefined;
      this.sendJson(res, 200, this.getAggregatedRecordingStatus(projectId));
      return;
    }

    if (method === "GET" && pathname === "/api/projects") {
      const full = reqUrl.searchParams.get("full") === "1";
      if (full) {
        const projects = await this.store.listAllProjects();
        this.sendJson(res, 200, { projects });
        return;
      }
      const limitParam = reqUrl.searchParams.get("limit");
      const cursorParam = reqUrl.searchParams.get("cursor") ?? undefined;
      const list = await this.store.listProjects({
        ...(limitParam ? { limit: Number(limitParam) } : {}),
        ...(cursorParam ? { cursor: cursorParam } : {})
      });
      this.sendJson(res, 200, list);
      return;
    }

    if (method === "POST" && pathname === "/api/projects") {
      const body = (await this.readJsonBody(req)) as {
        project?: unknown;
        preventOverwriteExisting?: boolean;
      };
      const saved = await this.store.saveProject(ProjectSchema.parse(body.project), {
        preventOverwriteExisting: body.preventOverwriteExisting ?? true
      });
      this.broadcastProjectUpsert(saved, "mcp");
      this.sendJson(res, 201, { project: saved });
      return;
    }

    const projectMatch = /^\/api\/projects\/([^/]+)$/.exec(pathname);
    if (projectMatch?.[1]) {
      const projectId = assertSafeIdentifier(decodeURIComponent(projectMatch[1]), "projectId");
      if (method === "GET") {
        const project = await this.store.getProject(projectId);
        this.sendJson(res, 200, { project });
        return;
      }
      if (method === "PUT") {
        const body = (await this.readJsonBody(req)) as {
          project?: unknown;
          expectedUpdatedAt?: string;
          source?: "mcp" | "browser";
        };
        const parsed = ProjectSchema.parse(body.project);
        if (parsed.id !== projectId) {
          throw new StoreError("INVALID_ID", "Project ID in body does not match URL parameter.");
        }
        const saved = await this.store.saveProject(parsed, {
          ...(body.expectedUpdatedAt ? { expectedUpdatedAt: body.expectedUpdatedAt } : {})
        });
        this.broadcastProjectUpsert(saved, body.source ?? "mcp");
        this.sendJson(res, 200, { project: saved });
        return;
      }
    }

    if (method === "POST" && pathname === "/api/open") {
      const body = (await this.readJsonBody(req)) as {
        projectId?: string;
        blockId?: string;
        view?: BrowserWorkspaceView;
        openSystemBrowser?: boolean;
      };
      const projectId = assertSafeIdentifier(String(body.projectId ?? ""), "projectId");
      const view: BrowserWorkspaceView =
        body.view === "studio" || body.view === "editor" ? body.view : "prompter";
      const result = await this.openInBrowser({
        projectId,
        ...(body.blockId ? { blockId: assertSafeIdentifier(body.blockId, "blockId") } : {}),
        view,
        openSystemBrowser: body.openSystemBrowser ?? true
      });
      this.sendJson(res, 200, result);
      return;
    }

    this.sendJson(res, 404, { error: "NOT_FOUND", message: `Unknown API route ${pathname}` });
  }

  private async serveWebStaticAsset(pathname: string, res: ServerResponse): Promise<void> {
    let decodedPathname: string;
    try {
      decodedPathname = decodeURIComponent(pathname);
    } catch {
      this.sendJson(res, 400, { error: "BAD_PATH", message: "Malformed URL path encoding." });
      return;
    }

    if (decodedPathname.includes("\0") || pathname.includes("\0")) {
      this.sendJson(res, 400, { error: "BAD_PATH", message: "Null bytes in URL path rejected." });
      return;
    }

    const relativeReq =
      decodedPathname === "/" ? "index.html" : decodedPathname.replace(/^[/\\]+/, "");
    const candidate = resolve(this.webDistDir, relativeReq);
    const rootWithSep = this.webDistDir.endsWith(sep)
      ? this.webDistDir
      : `${this.webDistDir}${sep}`;

    if (
      candidate !== resolve(this.webDistDir, "index.html") &&
      !candidate.startsWith(rootWithSep)
    ) {
      this.sendJson(res, 403, { error: "FORBIDDEN", message: "Static path traversal rejected." });
      return;
    }

    try {
      const st = await stat(candidate);
      if (st.isFile()) {
        const bytes = await readFile(candidate);
        const ext = extname(candidate).toLowerCase();
        const mime = MIME_BY_EXT[ext] ?? "application/octet-stream";
        res.writeHead(200, {
          "Content-Type": mime,
          "Content-Length": bytes.byteLength
        });
        res.end(bytes);
        return;
      }
    } catch {
      // Fallback a standalone librecue.html (o openprompter.html heredado) si index.html modular aún no ha sido compilado
      if (relativeReq === "index.html") {
        const librecueFallback = resolve(this.webDistDir, "../standalone/librecue.html");
        const legacyFallback = resolve(this.webDistDir, "../standalone/openprompter.html");
        const standaloneFallback = existsSync(librecueFallback) ? librecueFallback : legacyFallback;
        if (existsSync(standaloneFallback)) {
          const bytes = await readFile(standaloneFallback);
          res.writeHead(200, {
            "Content-Type": "text/html; charset=utf-8",
            "Content-Length": bytes.byteLength
          });
          res.end(bytes);
          return;
        }
      }
    }

    this.sendJson(res, 404, {
      error: "ASSET_NOT_FOUND",
      message:
        "Web UI asset not found. Run `pnpm run build` to build apps/web/dist/web before opening the browser UI."
    });
  }

  private async handleWsUpgrade(
    req: IncomingMessage,
    socket: Parameters<typeof acceptWebSocketUpgrade>[1],
    head: Buffer
  ): Promise<void> {
    const hostCheck = validateHostHeader(req.headers.host, ["127.0.0.1", "localhost"]);
    if (!hostCheck.ok) {
      socket.write("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
      socket.destroy();
      return;
    }

    if (!isAllowedLoopbackOrigin(req.headers.origin, this.boundPort)) {
      socket.write("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
      socket.destroy();
      return;
    }

    const wsFetchSite = req.headers["sec-fetch-site"];
    if (typeof wsFetchSite === "string" && wsFetchSite.trim().toLowerCase() === "cross-site") {
      socket.write("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
      socket.destroy();
      return;
    }

    const rawWsPathOnly = (req.url ?? "/").split("?")[0] ?? "/";
    if (/(?:^|[/\\]|%2f|%5c)(?:\.\.|%2e\.|\.%2e|%2e%2e)(?:$|[/\\]|%2f|%5c)/i.test(rawWsPathOnly)) {
      socket.write("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
      socket.destroy();
      return;
    }

    const reqUrl = new URL(req.url ?? "/", `http://127.0.0.1:${this.boundPort}`);
    if (reqUrl.pathname !== "/ws") {
      socket.write("HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n");
      socket.destroy();
      return;
    }

    let authenticatedSessionId: string | null = null;
    const ticketParam = reqUrl.searchParams.get("ticket");
    if (ticketParam) {
      const ticketSession = this.auth.consumeWsUpgradeTicket(ticketParam);
      if (!ticketSession) {
        socket.write("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n");
        socket.destroy();
        return;
      }
      authenticatedSessionId = ticketSession.startsWith("ipc-") ? null : ticketSession;
    } else {
      const tokenCandidate =
        reqUrl.searchParams.get("token") ?? this.extractBearerOrHeaderToken(req);
      const principal = await this.auth.verifyBearerToken(tokenCandidate);
      if (!principal) {
        socket.write("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n");
        socket.destroy();
        return;
      }
      authenticatedSessionId = principal.kind === "browser_session" ? principal.sessionId : null;
    }

    if (this.wsClients.size >= MAX_CONCURRENT_WS_CLIENTS) {
      socket.write("HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n");
      socket.destroy();
      return;
    }

    const clientId = `ws-${randomBytes(6).toString("hex")}`;
    const conn = acceptWebSocketUpgrade(req, socket, head, clientId, {
      onMessage: (c, rawText) => {
        void this.handleWsClientMessage(c, rawText);
      },
      onClose: (c) => {
        this.wsClients.delete(c.id);
        this.wsSessionByConnId.delete(c.id);
        this.tabTelemetry.delete(c.id);
      }
    });

    if (!conn) return;
    this.wsClients.set(clientId, conn);
    this.wsSessionByConnId.set(clientId, authenticatedSessionId);
    this.tabTelemetry.set(clientId, {
      state: "idle",
      activeProjectId: null,
      activeBlockId: null,
      elapsedSeconds: 0,
      diagnostics: null,
      hasUnsyncedLocalEdits: false,
      updatedAtMs: Date.now()
    });

    void this.store.listAllProjects().then((projects) => {
      if (!conn.isOpen()) return;
      conn.sendText(
        JSON.stringify({
          type: "bridge_hello",
          serverVersion: "0.2.2",
          activeProjectsCount: projects.length,
          status: this.getAggregatedRecordingStatus()
        })
      );
    });
  }

  private async handleWsClientMessage(conn: MinimalWsConnection, rawText: string): Promise<void> {
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawText);
    } catch {
      conn.sendText(JSON.stringify({ type: "bridge_error", error: "INVALID_JSON" }));
      return;
    }

    const check = InboundWsMessageSchema.safeParse(parsedJson);
    if (!check.success) {
      conn.sendText(
        JSON.stringify({
          type: "bridge_error",
          error: "INVALID_MESSAGE_SCHEMA"
        })
      );
      return;
    }

    const msg = check.data;
    if (msg.type === "ping") {
      conn.sendText(JSON.stringify({ type: "pong" }));
      return;
    }

    if (msg.type === "client_status_updated") {
      this.tabTelemetry.set(conn.id, {
        state: msg.status.state,
        activeProjectId: msg.status.activeProjectId,
        activeBlockId: msg.status.activeBlockId,
        elapsedSeconds: msg.status.elapsedSeconds,
        diagnostics: msg.status.diagnostics,
        hasUnsyncedLocalEdits: msg.status.hasUnsyncedLocalEdits ?? false,
        updatedAtMs: Date.now()
      });
      return;
    }

    if (msg.type === "client_project_updated") {
      try {
        const saved = await this.store.saveProject(
          msg.project,
          !msg.forceOverwrite && msg.expectedUpdatedAt
            ? { expectedUpdatedAt: msg.expectedUpdatedAt }
            : undefined
        );
        const existingTel = this.tabTelemetry.get(conn.id);
        if (existingTel && existingTel.activeProjectId === saved.id) {
          this.tabTelemetry.set(conn.id, {
            ...existingTel,
            hasUnsyncedLocalEdits: false,
            updatedAtMs: Date.now()
          });
        }
        this.broadcastProjectUpsert(saved, "browser", conn.id);
        conn.sendText(
          JSON.stringify({
            type: "project_ack",
            projectId: saved.id,
            updatedAt: saved.updatedAt
          })
        );
      } catch (err) {
        if (err instanceof StoreError && err.code === "CONFLICT") {
          const latest = await this.store.getProject(msg.project.id).catch(() => null);
          conn.sendText(
            JSON.stringify({
              type: "sync_conflict",
              projectId: msg.project.id,
              message: err.message,
              ...(latest ? { serverProject: latest } : {})
            })
          );
          return;
        }
        conn.sendText(
          JSON.stringify({
            type: "bridge_error",
            error: err instanceof Error ? err.message : String(err)
          })
        );
      }
    }
  }
}

/**
 * Coordinador Líder / Proxy para soportar múltiples clientes MCP simultáneos
 * (p. ej. Antigravity + Claude Code + Codex abiertos a la vez) compartiendo
 * exactamente el mismo almacén local y las mismas pestañas conectadas en `127.0.0.1`.
 */
export class BridgeCoordinator implements OpenPrompterBackend {
  private readonly store: CanonicalProjectStore;
  private readonly auth: BridgeAuthManager;
  private readonly preferredPort: number;
  private readonly webDistDir: string | undefined;
  private readonly allowBrowserLaunch: boolean;

  private leader: LoopbackBridgeLeader | null = null;
  private proxyInfo: { port: number; token: string } | null = null;

  constructor(options?: {
    dataDir?: string;
    store?: CanonicalProjectStore;
    host?: string;
    port?: number;
    webDistDir?: string;
    allowBrowserLaunch?: boolean;
  }) {
    assertLoopbackBindHost(options?.host ?? MCP_SECURITY_POLICY.defaultBindHost);
    this.store = options?.store ?? new CanonicalProjectStore(options?.dataDir);
    this.auth = new BridgeAuthManager(this.store.dataDir);
    this.preferredPort =
      options?.port ??
      Number(
        process.env.LIBRECUE_PORT ||
          process.env.OPENPROMPTER_PORT ||
          MCP_SECURITY_POLICY.defaultBridgePort
      );
    this.webDistDir = options?.webDistDir;
    this.allowBrowserLaunch = options?.allowBrowserLaunch ?? true;
  }

  async init(): Promise<void> {
    await this.store.ensureDirectories();
    await this.auth.init();

    // 1. Si existe un líder saludable registrado en bridge.json (cuando el puerto es fijo > 0), conectarse como Proxy
    if (this.preferredPort > 0) {
      const existingLock = await this.store.readBridgeLock();
      const candidateTok = existingLock?.token ?? this.auth.getInternalIpcToken();
      if (existingLock && (await this.probeLeaderHealth(existingLock.port, candidateTok))) {
        this.proxyInfo = { port: existingLock.port, token: candidateTok };
        return;
      }
      // Incluso si bridge.json desapareció pero un líder nuestro del mismo usuario escucha en preferredPort:
      if (await this.probeLeaderHealth(this.preferredPort, this.auth.getInternalIpcToken())) {
        this.proxyInfo = { port: this.preferredPort, token: this.auth.getInternalIpcToken() };
        return;
      }
    }

    // 2. Intentar iniciar como Líder en 127.0.0.1
    const candidateLeader = new LoopbackBridgeLeader({
      store: this.store,
      auth: this.auth,
      port: this.preferredPort,
      ...(this.webDistDir ? { webDistDir: this.webDistDir } : {}),
      allowBrowserLaunch: this.allowBrowserLaunch
    });

    try {
      await candidateLeader.start();
      this.leader = candidateLeader;
      this.proxyInfo = null;
      return;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code === "EADDRINUSE") {
        // Otro proceso acaba de adquirir el puerto: conectarse usando bridge.json o el token IPC derivado de bridge.secret
        await new Promise((r) => setTimeout(r, 80));
        const lock = await this.store.readBridgeLock();
        const tok = lock?.token ?? this.auth.getInternalIpcToken();
        const portToProbe = lock?.port ?? this.preferredPort;
        if (portToProbe > 0 && (await this.probeLeaderHealth(portToProbe, tok))) {
          this.proxyInfo = { port: portToProbe, token: tok };
          return;
        }
        // Si el puerto está ocupado por otra aplicación ajena en el sistema, usar un puerto efímero libre en 127.0.0.1
        const fallbackLeader = new LoopbackBridgeLeader({
          store: this.store,
          auth: this.auth,
          port: 0,
          ...(this.webDistDir ? { webDistDir: this.webDistDir } : {}),
          allowBrowserLaunch: this.allowBrowserLaunch
        });
        await fallbackLeader.start();
        this.leader = fallbackLeader;
        this.proxyInfo = null;
        return;
      }
      throw err;
    }
  }

  private async probeLeaderHealth(port: number, token: string): Promise<boolean> {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/health`, {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(800)
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  private async ensureActiveBackend(): Promise<void> {
    if (this.leader) return;
    if (
      this.proxyInfo &&
      (await this.probeLeaderHealth(this.proxyInfo.port, this.proxyInfo.token))
    ) {
      return;
    }
    this.proxyInfo = null;
    await this.init();
  }

  private async proxyRequest<T>(method: string, path: string, body?: unknown): Promise<T> {
    await this.ensureActiveBackend();
    if (this.leader) {
      throw new Error("Internal state: expected proxy mode");
    }
    const info = this.proxyInfo;
    if (!info) {
      throw new Error("Loopback bridge proxy could not connect to leader.");
    }

    const res = await fetch(`http://127.0.0.1:${info.port}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${info.token}`,
        ...(body !== undefined ? { "Content-Type": "application/json" } : {})
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {})
    });

    const data = (await res.json()) as Record<string, unknown>;
    if (!res.ok) {
      const code = String(data.error ?? "VALIDATION_FAILED");
      const msg = String(data.message ?? `Bridge HTTP ${res.status}`);
      if (
        code === "INVALID_ID" ||
        code === "NOT_FOUND" ||
        code === "ALREADY_EXISTS" ||
        code === "CONFLICT" ||
        code === "VALIDATION_FAILED"
      ) {
        throw new StoreError(code, msg);
      }
      throw new Error(msg);
    }
    return data as T;
  }

  getRole(): "leader" | "proxy" {
    return this.leader ? "leader" : "proxy";
  }

  getPort(): number {
    return this.leader ? this.leader.getPort() : (this.proxyInfo?.port ?? 0);
  }

  getToken(): string {
    return this.leader ? this.leader.token : (this.proxyInfo?.token ?? "");
  }

  getBaseUrl(): string {
    return `http://127.0.0.1:${this.getPort()}`;
  }

  async listProjects(params?: {
    limit?: number;
    cursor?: string;
  }): Promise<PaginatedProjectSummaries> {
    await this.ensureActiveBackend();
    if (this.leader) {
      return this.store.listProjects(params);
    }
    const qs = new URLSearchParams();
    if (params?.limit !== undefined) qs.set("limit", String(params.limit));
    if (params?.cursor) qs.set("cursor", params.cursor);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return this.proxyRequest<PaginatedProjectSummaries>("GET", `/api/projects${suffix}`);
  }

  async getProject(projectId: string): Promise<Project> {
    await this.ensureActiveBackend();
    if (this.leader) {
      return this.store.getProject(projectId);
    }
    const safeId = assertSafeIdentifier(projectId, "projectId");
    const res = await this.proxyRequest<{ project: Project }>(
      "GET",
      `/api/projects/${encodeURIComponent(safeId)}`
    );
    return ProjectSchema.parse(res.project);
  }

  async createProject(project: Project): Promise<Project> {
    await this.ensureActiveBackend();
    if (this.leader) {
      const saved = await this.store.saveProject(project, { preventOverwriteExisting: true });
      this.leader.broadcastProjectUpsert(saved, "mcp");
      return saved;
    }
    const res = await this.proxyRequest<{ project: Project }>("POST", "/api/projects", {
      project,
      preventOverwriteExisting: true
    });
    return ProjectSchema.parse(res.project);
  }

  async saveProject(
    project: Project,
    options?: { expectedUpdatedAt?: string; preventOverwriteExisting?: boolean }
  ): Promise<Project> {
    await this.ensureActiveBackend();
    if (this.leader) {
      const saved = await this.store.saveProject(project, options);
      this.leader.broadcastProjectUpsert(saved, "mcp");
      return saved;
    }
    if (options?.preventOverwriteExisting) {
      return this.createProject(project);
    }
    const res = await this.proxyRequest<{ project: Project }>(
      "PUT",
      `/api/projects/${encodeURIComponent(project.id)}`,
      {
        project,
        ...(options?.expectedUpdatedAt ? { expectedUpdatedAt: options.expectedUpdatedAt } : {}),
        source: "mcp"
      }
    );
    return ProjectSchema.parse(res.project);
  }

  async mutateProject(
    projectId: string,
    mutator: (current: Project) => Project,
    options?: { expectedUpdatedAt?: string }
  ): Promise<Project> {
    await this.ensureActiveBackend();
    if (this.leader) {
      const updated = await this.store.mutateProject(projectId, mutator, options);
      this.leader.broadcastProjectUpsert(updated, "mcp");
      return updated;
    }

    const maxAttempts = options?.expectedUpdatedAt ? 1 : 4;
    let lastErr: unknown;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const current = await this.getProject(projectId);
      if (options?.expectedUpdatedAt && current.updatedAt !== options.expectedUpdatedAt) {
        throw new StoreError(
          "CONFLICT",
          `Write conflict on project "${projectId}": expected updatedAt=${options.expectedUpdatedAt}, but store has updatedAt=${current.updatedAt}.`
        );
      }
      const next = ProjectSchema.parse(mutator(current));
      try {
        return await this.saveProject(next, { expectedUpdatedAt: current.updatedAt });
      } catch (err) {
        lastErr = err;
        if (err instanceof StoreError && err.code === "CONFLICT" && !options?.expectedUpdatedAt) {
          await new Promise((r) => setTimeout(r, 20 * (attempt + 1)));
          continue;
        }
        throw err;
      }
    }
    throw lastErr;
  }

  async getRecordingStatus(projectId?: string): Promise<ExtendedRecordingStatus> {
    await this.ensureActiveBackend();
    if (this.leader) {
      return this.leader.getAggregatedRecordingStatus(projectId);
    }
    const qs = projectId ? `?projectId=${encodeURIComponent(projectId)}` : "";
    const status = await this.proxyRequest<ExtendedRecordingStatus>("GET", `/api/status${qs}`);
    return {
      ...status,
      bridgeRole: "proxy"
    };
  }

  async requestBrowserOpen(params: {
    projectId: string;
    blockId?: string;
    view: BrowserWorkspaceView;
    openSystemBrowser: boolean;
  }): Promise<BrowserOpenResult> {
    await this.ensureActiveBackend();
    if (this.leader) {
      return this.leader.openInBrowser(params);
    }
    return this.proxyRequest<BrowserOpenResult>("POST", "/api/open", params);
  }

  async revokeAllSessions(): Promise<void> {
    await this.ensureActiveBackend();
    if (this.leader) {
      await this.auth.rotateMasterSecretAndRevokeAll();
      this.leader.disconnectSessionSockets();
      await this.store.writeBridgeLock({
        pid: process.pid,
        host: "127.0.0.1",
        port: this.leader.getPort(),
        token: this.leader.token,
        startedAt: new Date().toISOString()
      });
      return;
    }
    await this.proxyRequest("POST", "/api/session/revoke", { revokeAll: true });
  }

  async issueBrowserPairingCode(): Promise<string> {
    await this.auth.init();
    return this.auth.issuePairingCode();
  }

  async close(): Promise<void> {
    if (this.leader) {
      await this.leader.close();
      this.leader = null;
    }
    this.proxyInfo = null;
  }
}
