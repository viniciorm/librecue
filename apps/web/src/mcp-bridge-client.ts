import {
  type MediaStreamDiagnostics,
  type Project,
  ProjectSchema,
  type SessionState
} from "@openprompter/core";

export type BridgeNavigationView = "prompter" | "studio" | "editor";

export type McpConnectionState = "inactive" | "connected" | "reconnecting" | "disconnected";

export interface McpBridgeClientCallbacks {
  onConnectionStateChange: (state: McpConnectionState) => void;
  onReconnectedSyncRequested: () => Promise<void>;
  onRemoteProjectUpsert: (project: Project, source?: "mcp" | "browser") => void;
  onProjectAck: (params: { projectId: string; updatedAt: string }) => void;
  onRemoteSyncConflict: (params: {
    projectId: string;
    serverProject: Project;
    message: string;
  }) => void;
  onRemoteNavigate: (params: {
    projectId: string;
    blockId?: string;
    view: BridgeNavigationView;
  }) => void;
}

export interface BrowserLiveTelemetry {
  state: SessionState;
  activeProjectId: string | null;
  activeBlockId: string | null;
  elapsedSeconds: number;
  diagnostics: MediaStreamDiagnostics | null;
  hasUnsyncedLocalEdits?: boolean;
}

interface PersistedMcpSessionRecord {
  version: 1;
  sessionId?: string;
  sessionToken?: string;
  disconnectedManually?: boolean;
}

const PERSISTED_SESSION_KEY = "openprompter.mcp.session.v1";
const LEGACY_SESSION_TOKEN_KEY = "openprompter.mcp.bridgeToken";

/**
 * Cliente local-first de sincronización con `@openprompter/mcp-server` (`127.0.0.1`).
 *
 * REGLAS ESTRICTAS DE SEGURIDAD Y AUTONOMÍA (`BUG-002`):
 * 1. En `openprompter.html` (`file://`), dominios externos o servidores locales donde NUNCA se ha
 *    emparejado una sesión MCP, el estado es `"inactive"` y realiza **cero** solicitudes HTTP/WebSocket.
 * 2. Nunca almacena ni recibe el secreto maestro `bridge.secret`: canjea por única vez un `#pairCode`
 *    efímero (`POST /api/session/exchange`) por una credencial de sesión individualmente revocable
 *    (`sess-<id>.<secret>`) persistida en `localStorage` del origen loopback `http://127.0.0.1:<port>`.
 * 3. Al abrir el WebSocket solicita un ticket efímero de un solo uso (`POST /api/session/ws-ticket`)
 *    para no exponer el `sessionToken` en URLs `ws://`.
 * 4. Sobrevive a reinicios completos del proceso MCP e inactividad prolongada reconectando
 *    automáticamente en segundo plano y al despertar la pestaña (`focus`, `visibilitychange`, `online`).
 */
export class McpBridgeClient {
  private readonly callbacks: McpBridgeClientCallbacks;
  private pendingPairCode: string | null = null;
  private sessionId: string | null = null;
  private sessionToken: string | null = null;
  private disconnectedManually = false;
  private loopbackEligible = false;

  private initialNavigation: {
    projectId?: string;
    blockId?: string;
    view?: BridgeNavigationView;
  } = {};

  private ws: WebSocket | null = null;
  private state: McpConnectionState = "inactive";
  private destroyed = false;
  private connectingInFlight = false;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempt = 0;
  private lastKnownTelemetry: BrowserLiveTelemetry | null = null;
  private lifecycleListenersAttached = false;

  constructor(callbacks: McpBridgeClientCallbacks) {
    this.callbacks = callbacks;
  }

  /**
   * Inspecciona `window.location` de forma síncrona en la primera línea de arranque (0 llamadas de red)
   * y limpia inmediatamente `#pairCode` o `#bridgeToken` de la barra de direcciones.
   */
  discoverFromLocation(): {
    active: boolean;
    initialProjectId?: string;
    initialBlockId?: string;
    initialView?: BridgeNavigationView;
  } {
    if (typeof window === "undefined") {
      return { active: false };
    }

    const { protocol, hostname, port, pathname, search, hash } = window.location;
    this.loopbackEligible =
      protocol === "http:" &&
      (hostname === "127.0.0.1" || hostname === "localhost") &&
      Boolean(port);

    if (!this.loopbackEligible) {
      return { active: false };
    }

    const searchParams = new URLSearchParams(search);
    const qProj = searchParams.get("project")?.trim() || undefined;
    const qBlock = searchParams.get("block")?.trim() || undefined;
    const qViewRaw = searchParams.get("view")?.trim();
    const qView: BridgeNavigationView | undefined =
      qViewRaw === "studio" || qViewRaw === "prompter" || qViewRaw === "editor"
        ? qViewRaw
        : undefined;

    this.initialNavigation = {
      ...(qProj ? { projectId: qProj } : {}),
      ...(qBlock ? { blockId: qBlock } : {}),
      ...(qView ? { view: qView } : {})
    };

    // 1. Extraer y purgar inmediatamente #pairCode (o #bridgeToken legado de pruebas) de location.hash
    if (hash && hash.length > 1) {
      const hashParams = new URLSearchParams(hash.slice(1));
      const pairCandidate = hashParams.get("pairCode")?.trim();
      const legacyTokenCandidate = hashParams.get("bridgeToken")?.trim();

      if (pairCandidate && pairCandidate.length >= 32) {
        this.pendingPairCode = pairCandidate;
        this.disconnectedManually = false;
        hashParams.delete("pairCode");
      } else if (legacyTokenCandidate && legacyTokenCandidate.length >= 32) {
        this.sessionToken = legacyTokenCandidate;
        this.disconnectedManually = false;
        hashParams.delete("bridgeToken");
      }

      if (pairCandidate || legacyTokenCandidate) {
        const remainingHash = hashParams.toString();
        const cleanUrl = `${pathname}${search}${remainingHash ? `#${remainingHash}` : ""}`;
        try {
          window.history.replaceState(null, "", cleanUrl);
        } catch {
          // Ignorar si history está restringido
        }
      }
    }

    // 2. Cargar credencial revocable persistida en localStorage si no llegó un nuevo token directo
    const persisted = this.loadPersistedSession();
    if (!this.pendingPairCode && !this.sessionToken && persisted) {
      if (persisted.disconnectedManually) {
        this.disconnectedManually = true;
      } else if (persisted.sessionToken && persisted.sessionToken.length >= 32) {
        this.sessionId = persisted.sessionId ?? null;
        this.sessionToken = persisted.sessionToken;
      }
    }

    // Limpiar cualquier clave legada en sessionStorage
    try {
      window.sessionStorage?.removeItem(LEGACY_SESSION_TOKEN_KEY);
    } catch {
      // Ignorar
    }

    const hasConfiguredSession =
      Boolean(this.pendingPairCode) || Boolean(this.sessionToken) || this.disconnectedManually;

    if (!hasConfiguredSession) {
      return { active: false };
    }

    if (this.disconnectedManually) {
      this.setState("disconnected");
    } else {
      this.setState("reconnecting");
    }

    this.attachBrowserWakeListeners();

    return {
      active: !this.disconnectedManually,
      ...(this.initialNavigation.projectId
        ? { initialProjectId: this.initialNavigation.projectId }
        : {}),
      ...(this.initialNavigation.blockId ? { initialBlockId: this.initialNavigation.blockId } : {}),
      ...(this.initialNavigation.view ? { initialView: this.initialNavigation.view } : {})
    };
  }

  getConnectionState(): McpConnectionState {
    return this.state;
  }

  isLoopbackOrigin(): boolean {
    return this.loopbackEligible;
  }

  hasCredentials(): boolean {
    return Boolean(this.sessionToken) || Boolean(this.pendingPairCode);
  }

  isActiveSession(): boolean {
    return this.state !== "inactive" && !this.disconnectedManually;
  }

  isConnected(): boolean {
    return this.state === "connected";
  }

  /**
   * Si existe un `#pairCode` pendiente, lo canjea por una credencial de sesión revocable.
   */
  async ensureSessionCredential(): Promise<boolean> {
    if (!this.loopbackEligible || this.disconnectedManually) {
      return false;
    }

    if (this.pendingPairCode) {
      const codeToRedeem = this.pendingPairCode;
      try {
        const res = await fetch("/api/session/exchange", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ pairCode: codeToRedeem })
        });
        if (res.ok) {
          const data = (await res.json()) as {
            sessionId?: string;
            sessionToken?: string;
          };
          if (data.sessionToken) {
            this.pendingPairCode = null;
            this.sessionId = data.sessionId ?? null;
            this.sessionToken = data.sessionToken;
            this.disconnectedManually = false;
            this.savePersistedSession({
              version: 1,
              ...(this.sessionId ? { sessionId: this.sessionId } : {}),
              sessionToken: this.sessionToken
            });
            return true;
          }
        } else if (res.status === 401) {
          // El código expiró o ya fue canjeado: conservar credencial previa si existía
          this.pendingPairCode = null;
          if (!this.sessionToken) {
            const fallback = this.loadPersistedSession();
            if (fallback?.sessionToken) {
              this.sessionId = fallback.sessionId ?? null;
              this.sessionToken = fallback.sessionToken;
              return true;
            }
            this.setState("disconnected");
            return false;
          }
        }
      } catch {
        // El servidor MCP puede estar reiniciándose; conservamos pendingPairCode para el siguiente intento
        return false;
      }
    }

    return Boolean(this.sessionToken);
  }

  /**
   * Permite emparejar manualmente pegando una URL de emparejamiento o un `pairCode` de 64 caracteres hex.
   */
  async pairWithCodeOrUrl(rawInput: string): Promise<boolean> {
    if (!this.loopbackEligible) return false;
    const trimmed = rawInput.trim();
    if (!trimmed) return false;

    let extractedCode = trimmed;
    const match = /pairCode=([a-f0-9]{64})/i.exec(trimmed);
    if (match?.[1]) {
      extractedCode = match[1];
    }

    if (!/^[a-f0-9]{64}$/i.test(extractedCode)) {
      return false;
    }

    this.pendingPairCode = extractedCode;
    this.disconnectedManually = false;
    this.reconnectAttempt = 0;
    this.setState("reconnecting");
    const ok = await this.ensureSessionCredential();
    if (ok) {
      await this.connectWebSocket();
      return true;
    }
    return false;
  }

  /**
   * Fuerza un intento inmediato de reconexión (botón manual «Reconectar» o despertar de pestaña).
   */
  async reconnectNow(): Promise<boolean> {
    if (!this.loopbackEligible || this.destroyed) return false;
    if (!this.sessionToken && !this.pendingPairCode) {
      return false;
    }
    this.disconnectedManually = false;
    this.reconnectAttempt = 0;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (!this.isConnected()) {
      this.setState("reconnecting");
    }
    await this.connectWebSocket();
    return this.isConnected();
  }

  /**
   * Desconecta y revoca permanentemente la credencial de sesión actual en el servidor y en el navegador.
   */
  async disconnectAndRevokeSession(): Promise<void> {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    const tok = this.sessionToken;
    this.pendingPairCode = null;
    this.sessionId = null;
    this.sessionToken = null;
    this.disconnectedManually = true;
    this.savePersistedSession({
      version: 1,
      disconnectedManually: true
    });

    if (this.ws) {
      const sock = this.ws;
      this.ws = null;
      try {
        sock.close(1000, "User disconnected session");
      } catch {
        // Ignorar
      }
    }

    this.setState("disconnected");

    if (tok && typeof window !== "undefined") {
      try {
        await fetch("/api/session/revoke", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${tok}`
          },
          body: JSON.stringify({})
        });
      } catch {
        // Si el servidor estaba apagado, la credencial local ya fue destruida
      }
    }
  }

  async fetchCanonicalProjects(): Promise<Project[] | null> {
    if (
      !(await this.ensureSessionCredential()) ||
      !this.sessionToken ||
      typeof window === "undefined"
    ) {
      return null;
    }
    try {
      const res = await fetch("/api/projects?full=1", {
        headers: {
          Authorization: `Bearer ${this.sessionToken}`
        }
      });
      if (res.status === 401) {
        this.handleRevokedOrUnauthorized();
        return null;
      }
      if (!res.ok) return null;
      const data = (await res.json()) as { projects?: unknown[] };
      if (!Array.isArray(data.projects)) return [];
      const valid: Project[] = [];
      for (const item of data.projects) {
        const parsed = ProjectSchema.safeParse(item);
        if (parsed.success) {
          valid.push(parsed.data);
        }
      }
      return valid;
    } catch {
      return null;
    }
  }

  /**
   * Sincroniza un proyecto por HTTP autenticado (`PUT /api/projects/:id` o `POST /api/projects`),
   * usado al reconectar tras desconexión/reinicio para vaciar cambios pendientes de forma determinista.
   */
  async putProjectHttp(
    project: Project,
    options?: { expectedUpdatedAt?: string; createIfMissing?: boolean }
  ): Promise<
    | { status: "saved"; project: Project }
    | { status: "conflict"; serverProject: Project | null; message: string }
    | { status: "offline" }
    | { status: "unauthorized" }
  > {
    if (!(await this.ensureSessionCredential()) || !this.sessionToken) {
      return { status: "offline" };
    }
    try {
      const res = await fetch(`/api/projects/${encodeURIComponent(project.id)}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.sessionToken}`
        },
        body: JSON.stringify({
          project,
          ...(options?.expectedUpdatedAt ? { expectedUpdatedAt: options.expectedUpdatedAt } : {}),
          source: "browser"
        })
      });

      if (res.status === 401) {
        this.handleRevokedOrUnauthorized();
        return { status: "unauthorized" };
      }

      if (res.status === 409) {
        const errBody = (await res.json().catch(() => ({}))) as { message?: string };
        const latestRes = await fetch(`/api/projects/${encodeURIComponent(project.id)}`, {
          headers: { Authorization: `Bearer ${this.sessionToken}` }
        }).catch(() => null);
        let serverProject: Project | null = null;
        if (latestRes?.ok) {
          const latestJson = (await latestRes.json().catch(() => ({}))) as { project?: unknown };
          const parsed = ProjectSchema.safeParse(latestJson.project);
          if (parsed.success) serverProject = parsed.data;
        }
        return {
          status: "conflict",
          serverProject,
          message: errBody.message ?? "Version conflict detected"
        };
      }

      if (!res.ok) {
        return { status: "offline" };
      }

      const data = (await res.json()) as { project?: unknown };
      const parsed = ProjectSchema.safeParse(data.project);
      return {
        status: "saved",
        project: parsed.success ? parsed.data : project
      };
    } catch {
      return { status: "offline" };
    }
  }

  async connectWebSocket(): Promise<void> {
    if (
      !this.loopbackEligible ||
      this.disconnectedManually ||
      this.destroyed ||
      this.connectingInFlight ||
      typeof window === "undefined" ||
      typeof WebSocket === "undefined"
    ) {
      return;
    }

    if (
      this.ws &&
      (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)
    ) {
      return;
    }

    this.connectingInFlight = true;
    try {
      const ready = await this.ensureSessionCredential();
      if (!ready || !this.sessionToken) {
        if (!this.disconnectedManually && this.pendingPairCode) {
          this.setState("reconnecting");
          this.scheduleReconnect();
        }
        return;
      }

      // Solicitar ticket efímero de un solo uso para no incluir sessionToken en la URL ws://
      let wsUrl: string | null = null;
      try {
        const ticketRes = await fetch("/api/session/ws-ticket", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${this.sessionToken}`
          },
          body: "{}"
        });
        if (ticketRes.status === 401) {
          this.handleRevokedOrUnauthorized();
          return;
        }
        if (ticketRes.ok) {
          const data = (await ticketRes.json()) as { ticket?: string };
          if (data.ticket) {
            wsUrl = `ws://${window.location.host}/ws?ticket=${encodeURIComponent(data.ticket)}`;
          }
        }
      } catch {
        // Servidor reiniciándose o apagado: programar siguiente reintento automático
        this.setState("reconnecting");
        this.scheduleReconnect();
        return;
      }

      if (!wsUrl) {
        this.setState("reconnecting");
        this.scheduleReconnect();
        return;
      }

      let socket: WebSocket;
      try {
        socket = new WebSocket(wsUrl);
      } catch {
        this.setState("reconnecting");
        this.scheduleReconnect();
        return;
      }

      this.ws = socket;

      socket.onopen = () => {
        this.reconnectAttempt = 0;
        this.setState("connected");
        void this.callbacks.onReconnectedSyncRequested().finally(() => {
          if (this.lastKnownTelemetry && this.isConnected()) {
            this.pushStatusUpdate(this.lastKnownTelemetry);
          }
        });
      };

      socket.onmessage = (ev) => {
        if (typeof ev.data !== "string") return;
        this.handleInboundMessage(ev.data);
      };

      socket.onerror = () => {
        // onclose gestiona la reconexión automática
      };

      socket.onclose = (ev) => {
        if (this.ws === socket) {
          this.ws = null;
        }
        if (ev.code === 4001) {
          // Sesión revocada explícitamente en el servidor
          this.handleRevokedOrUnauthorized();
          return;
        }
        if (!this.destroyed && !this.disconnectedManually) {
          this.setState("reconnecting");
          this.scheduleReconnect();
        }
      };
    } finally {
      this.connectingInFlight = false;
    }
  }

  pushProjectUpdate(
    project: Project,
    options?: { expectedUpdatedAt?: string; forceOverwrite?: boolean }
  ): boolean {
    if (!this.sessionToken || !this.ws || this.ws.readyState !== WebSocket.OPEN) {
      // Si la sesión está activa pero el socket cayó (p. ej. suspensión o reinicio), despertar reconexión
      if (this.isActiveSession() && !this.reconnectTimer && !this.connectingInFlight) {
        this.setState("reconnecting");
        this.scheduleReconnect(120);
      }
      return false;
    }
    this.ws.send(
      JSON.stringify({
        type: "client_project_updated",
        project,
        ...(options?.expectedUpdatedAt ? { expectedUpdatedAt: options.expectedUpdatedAt } : {}),
        ...(options?.forceOverwrite ? { forceOverwrite: true } : {})
      })
    );
    return true;
  }

  pushStatusUpdate(telemetry: BrowserLiveTelemetry): void {
    this.lastKnownTelemetry = telemetry;
    if (!this.sessionToken || !this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return;
    }
    this.ws.send(
      JSON.stringify({
        type: "client_status_updated",
        status: telemetry
      })
    );
  }

  destroy(): void {
    this.destroyed = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.close(1000, "Page unloading");
      } catch {
        // Ignorar
      }
      this.ws = null;
    }
  }

  private handleRevokedOrUnauthorized(): void {
    this.pendingPairCode = null;
    this.sessionId = null;
    this.sessionToken = null;
    this.disconnectedManually = true;
    this.savePersistedSession({
      version: 1,
      disconnectedManually: true
    });
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      const s = this.ws;
      this.ws = null;
      try {
        s.close(1000, "Unauthorized");
      } catch {
        // Ignorar
      }
    }
    this.setState("disconnected");
  }

  private setState(next: McpConnectionState): void {
    if (this.state === next) return;
    this.state = next;
    this.callbacks.onConnectionStateChange(next);
  }

  private scheduleReconnect(overrideDelayMs?: number): void {
    if (this.destroyed || this.disconnectedManually || this.reconnectTimer) return;
    if (!this.sessionToken && !this.pendingPairCode) return;

    const baseDelay =
      overrideDelayMs ?? Math.min(2500, 350 * 1.8 ** Math.min(5, this.reconnectAttempt));
    const jitter = Math.round(Math.random() * 120);
    this.reconnectAttempt += 1;

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.connectWebSocket();
    }, baseDelay + jitter);
  }

  private attachBrowserWakeListeners(): void {
    if (this.lifecycleListenersAttached || typeof window === "undefined") return;
    this.lifecycleListenersAttached = true;

    const wakeHandler = () => {
      if (this.destroyed || this.disconnectedManually) return;
      if (!this.isConnected() && (this.sessionToken || this.pendingPairCode)) {
        void this.reconnectNow();
      }
    };

    window.addEventListener("focus", wakeHandler);
    window.addEventListener("online", wakeHandler);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") {
        wakeHandler();
      }
    });
  }

  private loadPersistedSession(): PersistedMcpSessionRecord | null {
    if (typeof window === "undefined") return null;
    try {
      const raw = window.localStorage?.getItem(PERSISTED_SESSION_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as Partial<PersistedMcpSessionRecord>;
      if (parsed && parsed.version === 1) {
        return parsed as PersistedMcpSessionRecord;
      }
    } catch {
      // Ignorar si localStorage no está disponible
    }
    return null;
  }

  private savePersistedSession(record: PersistedMcpSessionRecord): void {
    if (typeof window === "undefined") return;
    try {
      window.localStorage?.setItem(PERSISTED_SESSION_KEY, JSON.stringify(record));
    } catch {
      // Ignorar si localStorage está lleno o restringido
    }
  }

  private handleInboundMessage(raw: string): void {
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return;
    }

    if (
      parsed.type === "project_ack" &&
      typeof parsed.projectId === "string" &&
      typeof parsed.updatedAt === "string"
    ) {
      this.callbacks.onProjectAck({
        projectId: parsed.projectId,
        updatedAt: parsed.updatedAt
      });
      return;
    }

    if (parsed.type === "project_upserted" && parsed.project) {
      const check = ProjectSchema.safeParse(parsed.project);
      if (check.success) {
        const src = parsed.source === "browser" ? "browser" : "mcp";
        this.callbacks.onRemoteProjectUpsert(check.data, src);
      }
      return;
    }

    if (
      parsed.type === "sync_conflict" &&
      typeof parsed.projectId === "string" &&
      parsed.serverProject
    ) {
      const check = ProjectSchema.safeParse(parsed.serverProject);
      if (check.success) {
        this.callbacks.onRemoteSyncConflict({
          projectId: parsed.projectId,
          serverProject: check.data,
          message: typeof parsed.message === "string" ? parsed.message : "Sync conflict detected"
        });
      }
      return;
    }

    if (parsed.type === "navigate_project" && typeof parsed.projectId === "string") {
      const viewRaw = parsed.view;
      const view: BridgeNavigationView =
        viewRaw === "studio" || viewRaw === "editor" ? viewRaw : "prompter";
      const blockId = typeof parsed.blockId === "string" ? parsed.blockId : undefined;
      this.callbacks.onRemoteNavigate({
        projectId: parsed.projectId,
        ...(blockId ? { blockId } : {}),
        view
      });
    }
  }
}
