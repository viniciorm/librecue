import {
  type MediaStreamDiagnostics,
  type Project,
  ProjectSchema,
  type SessionState
} from "@openprompter/core";

export type BridgeNavigationView = "prompter" | "studio" | "editor";

export interface McpBridgeClientCallbacks {
  onConnectionChange: (connected: boolean) => void;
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

const SESSION_TOKEN_STORAGE_KEY = "openprompter.mcp.bridgeToken";

/**
 * Cliente opcional de sincronización local con `@openprompter/mcp-server`.
 *
 * REGLA ESTRICTA DE AISLAMIENTO Y AUTONOMÍA:
 * - Si la aplicación se abre desde `openprompter.html` (`file://`), en un dominio público HTTPS
 *   o en un servidor local SIN `#bridgeToken=<token>` (ni sesión previa autenticada en esa pestaña),
 *   `discoverFromLocation()` devuelve `{ active: false }` y este cliente NO realiza NINGUNA conexión HTTP ni WebSocket.
 */
export class McpBridgeClient {
  private readonly callbacks: McpBridgeClientCallbacks;
  private token: string | null = null;
  private initialNavigation: {
    projectId?: string;
    blockId?: string;
    view?: BridgeNavigationView;
  } = {};
  private ws: WebSocket | null = null;
  private connected = false;
  private destroyed = false;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempt = 0;
  private lastKnownTelemetry: BrowserLiveTelemetry | null = null;

  constructor(callbacks: McpBridgeClientCallbacks) {
    this.callbacks = callbacks;
  }

  /**
   * Inspecciona `window.location` sin realizar llamadas de red.
   * Extrae y limpia `#bridgeToken=...` de la barra de direcciones si está en `http://127.0.0.1` o `http://localhost`.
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
    const isLoopbackHttp =
      protocol === "http:" &&
      (hostname === "127.0.0.1" || hostname === "localhost") &&
      Boolean(port);

    if (!isLoopbackHttp) {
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

    let discoveredToken: string | null = null;
    if (hash && hash.length > 1) {
      const hashParams = new URLSearchParams(hash.slice(1));
      const candidate = hashParams.get("bridgeToken")?.trim();
      if (candidate && candidate.length >= 32) {
        discoveredToken = candidate;
        try {
          window.sessionStorage?.setItem(SESSION_TOKEN_STORAGE_KEY, candidate);
        } catch {
          // Ignorar si sessionStorage está restringido
        }
        hashParams.delete("bridgeToken");
        const remainingHash = hashParams.toString();
        const cleanUrl = `${pathname}${search}${remainingHash ? `#${remainingHash}` : ""}`;
        try {
          window.history.replaceState(null, "", cleanUrl);
        } catch {
          // Ignorar
        }
      }
    }

    if (!discoveredToken) {
      try {
        const stored = window.sessionStorage?.getItem(SESSION_TOKEN_STORAGE_KEY)?.trim();
        if (stored && stored.length >= 32) {
          discoveredToken = stored;
        }
      } catch {
        // Ignorar
      }
    }

    if (!discoveredToken) {
      return { active: false };
    }

    this.token = discoveredToken;
    this.initialNavigation = {
      ...(qProj ? { projectId: qProj } : {}),
      ...(qBlock ? { blockId: qBlock } : {}),
      ...(qView ? { view: qView } : {})
    };

    return {
      active: true,
      ...(this.initialNavigation.projectId
        ? { initialProjectId: this.initialNavigation.projectId }
        : {}),
      ...(this.initialNavigation.blockId ? { initialBlockId: this.initialNavigation.blockId } : {}),
      ...(this.initialNavigation.view ? { initialView: this.initialNavigation.view } : {})
    };
  }

  isActiveSession(): boolean {
    return this.token !== null;
  }

  isConnected(): boolean {
    return this.connected;
  }

  async fetchCanonicalProjects(): Promise<Project[]> {
    if (!this.token || typeof window === "undefined") return [];
    try {
      const res = await fetch("/api/projects?full=1", {
        headers: {
          Authorization: `Bearer ${this.token}`
        }
      });
      if (!res.ok) return [];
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
      return [];
    }
  }

  connectWebSocket(): void {
    if (
      !this.token ||
      this.destroyed ||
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

    const wsUrl = `ws://${window.location.host}/ws?token=${encodeURIComponent(this.token)}`;
    let socket: WebSocket;
    try {
      socket = new WebSocket(wsUrl);
    } catch {
      this.scheduleReconnect();
      return;
    }

    this.ws = socket;

    socket.onopen = () => {
      this.reconnectAttempt = 0;
      this.setConnectedState(true);
      if (this.lastKnownTelemetry) {
        this.pushStatusUpdate(this.lastKnownTelemetry);
      }
    };

    socket.onmessage = (ev) => {
      if (typeof ev.data !== "string") return;
      this.handleInboundMessage(ev.data);
    };

    socket.onerror = () => {
      // onclose gestionará la reconexión exponencial
    };

    socket.onclose = () => {
      if (this.ws === socket) {
        this.ws = null;
      }
      this.setConnectedState(false);
      if (!this.destroyed) {
        this.scheduleReconnect();
      }
    };
  }

  pushProjectUpdate(
    project: Project,
    options?: { expectedUpdatedAt?: string; forceOverwrite?: boolean }
  ): boolean {
    if (!this.token || !this.ws || this.ws.readyState !== WebSocket.OPEN) {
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
    if (!this.token || !this.ws || this.ws.readyState !== WebSocket.OPEN) {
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
    this.setConnectedState(false);
  }

  private setConnectedState(next: boolean): void {
    if (this.connected === next) return;
    this.connected = next;
    this.callbacks.onConnectionChange(next);
  }

  private scheduleReconnect(): void {
    if (this.destroyed || this.reconnectTimer || !this.token) return;
    const delayMs = Math.min(5000, 400 * 2 ** Math.min(4, this.reconnectAttempt));
    this.reconnectAttempt += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.fetchCanonicalProjects().then((projects) => {
        for (const p of projects) {
          this.callbacks.onRemoteProjectUpsert(p, "mcp");
        }
      });
      this.connectWebSocket();
    }, delayMs);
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
