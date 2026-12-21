import {
  type CaptureMode,
  type DeviceLayoutProfilesMap,
  DeviceLayoutProfilesMapSchema,
  type FloatingCameraPreferences,
  FloatingCameraPreferencesSchema,
  importProjectFromJson,
  type LayoutMode,
  LayoutModeSchema,
  type Project,
  type SupportedLocale,
  SupportedLocaleSchema
} from "@openprompter/core";

export type StorageBackendKind = "indexeddb" | "localstorage" | "memory";

export interface StoredTakeMeta {
  takeId: string;
  projectId: string;
  projectName: string;
  blockId: string | null;
  blockTitle: string;
  mode: CaptureMode;
  aspectLabel: string;
  mimeType: string;
  filename: string;
  startedAt: string;
  durationSeconds: number;
  width: number;
  height: number;
  completed: boolean;
  downloadTriggered: boolean;
  confirmedSaved: boolean;
  chunkCount: number;
}

export interface RecoveredTakeResult {
  meta: StoredTakeMeta;
  blob: Blob;
  playable: boolean;
  wasInterrupted: boolean;
}

export interface AppPreferences {
  locale: SupportedLocale;
  activeProjectId: string | null;
  preferredLayoutMode: LayoutMode;
  deviceProfiles: DeviceLayoutProfilesMap;
  floatingCameraDefaults?: FloatingCameraPreferences;
}

const DB_NAME = "openprompter_local_v1";
const DB_VERSION = 1;
const LS_PROJECTS_KEY = "openprompter.projects.v1";
const LS_PREFS_KEY = "openprompter.prefs.v1";

function isQuotaError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  return (
    err.name === "QuotaExceededError" ||
    err.name === "NS_ERROR_DOM_QUOTA_REACHED" ||
    /quota/i.test(err.message)
  );
}

/**
 * Comprueba de forma real si un contenedor multimedia reconstruido (`Blob`)
 * puede decodificar metadatos válidos en el navegador actual antes de prometer recuperación.
 */
export async function verifyMediaBlobPlayable(
  blob: Blob,
  mode: CaptureMode,
  timeoutMs = 3500
): Promise<boolean> {
  if (!blob || blob.size < 32 || typeof document === "undefined") {
    return false;
  }

  return new Promise<boolean>((resolve) => {
    const el = document.createElement(mode === "audio" ? "audio" : "video");
    el.preload = "metadata";
    el.defaultMuted = true;
    el.muted = true;
    el.volume = 0;
    const objectUrl = URL.createObjectURL(blob);
    let settled = false;

    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      el.removeAttribute("src");
      try {
        el.load();
      } catch {
        // Ignorar limpieza en entornos sin decodificador
      }
      URL.revokeObjectURL(objectUrl);
      resolve(ok);
    };

    const timer = setTimeout(() => finish(false), timeoutMs);

    el.onloadedmetadata = () => {
      if (el.error) {
        finish(false);
        return;
      }
      if (mode !== "audio" && el instanceof HTMLVideoElement) {
        finish(el.videoWidth > 0 && el.videoHeight > 0);
        return;
      }
      finish(el.readyState >= 1);
    };

    el.onerror = () => finish(false);
    el.src = objectUrl;
  });
}

export class LocalStorageEngine {
  private db: IDBDatabase | null = null;
  private backend: StorageBackendKind = "memory";
  private memoryProjects = new Map<string, Project>();
  private memoryPrefs: AppPreferences = {
    locale: "es",
    activeProjectId: null,
    preferredLayoutMode: "auto",
    deviceProfiles: {}
  };
  private quotaWarning = false;
  private onQuotaWarning?: () => void;

  setQuotaWarningListener(listener: () => void): void {
    this.onQuotaWarning = listener;
  }

  getBackendKind(): StorageBackendKind {
    return this.backend;
  }

  hasQuotaWarning(): boolean {
    return this.quotaWarning;
  }

  private flagQuotaWarning(): void {
    this.quotaWarning = true;
    this.onQuotaWarning?.();
  }

  async init(): Promise<StorageBackendKind> {
    if (typeof indexedDB !== "undefined") {
      try {
        this.db = await this.openIndexedDb();
        this.backend = "indexeddb";
        return this.backend;
      } catch {
        this.db = null;
      }
    }

    if (this.canUseWindowLocalStorage()) {
      this.backend = "localstorage";
      return this.backend;
    }

    this.backend = "memory";
    return this.backend;
  }

  private canUseWindowLocalStorage(): boolean {
    try {
      if (typeof window === "undefined" || !window.localStorage) return false;
      const probeKey = "__openprompter_probe__";
      window.localStorage.setItem(probeKey, "1");
      window.localStorage.removeItem(probeKey);
      return true;
    } catch {
      return false;
    }
  }

  private openIndexedDb(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
      let req: IDBOpenDBRequest;
      try {
        req = indexedDB.open(DB_NAME, DB_VERSION);
      } catch (err) {
        reject(err);
        return;
      }

      const timer = setTimeout(() => {
        reject(new Error("IndexedDB open timed out"));
      }, 2500);

      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains("projects")) {
          db.createObjectStore("projects", { keyPath: "id" });
        }
        if (!db.objectStoreNames.contains("preferences")) {
          db.createObjectStore("preferences");
        }
        if (!db.objectStoreNames.contains("take_meta")) {
          db.createObjectStore("take_meta", { keyPath: "slot" });
        }
        if (!db.objectStoreNames.contains("take_chunks")) {
          const store = db.createObjectStore("take_chunks", {
            keyPath: ["takeId", "index"]
          });
          store.createIndex("by_take", "takeId", { unique: false });
        }
      };

      req.onsuccess = () => {
        clearTimeout(timer);
        resolve(req.result);
      };

      req.onerror = () => {
        clearTimeout(timer);
        reject(req.error ?? new Error("IndexedDB failed to open"));
      };

      req.onblocked = () => {
        clearTimeout(timer);
        reject(new Error("IndexedDB blocked"));
      };
    });
  }

  private normalizePreferences(
    raw: Partial<AppPreferences> | undefined,
    defaultLocale: SupportedLocale
  ): AppPreferences {
    const loc = SupportedLocaleSchema.safeParse(raw?.locale);
    const mode = LayoutModeSchema.safeParse(raw?.preferredLayoutMode);
    const profiles = DeviceLayoutProfilesMapSchema.safeParse(raw?.deviceProfiles);
    const floatingCam = FloatingCameraPreferencesSchema.safeParse(raw?.floatingCameraDefaults);
    return {
      locale: loc.success ? loc.data : defaultLocale,
      activeProjectId: typeof raw?.activeProjectId === "string" ? raw.activeProjectId : null,
      preferredLayoutMode: mode.success ? mode.data : "auto",
      deviceProfiles: profiles.success ? profiles.data : {},
      ...(floatingCam.success ? { floatingCameraDefaults: floatingCam.data } : {})
    };
  }

  async loadPreferences(defaultLocale: SupportedLocale): Promise<AppPreferences> {
    if (this.backend === "indexeddb" && this.db) {
      try {
        const raw = await this.idbGet<Partial<AppPreferences>>("preferences", "app");
        if (raw) {
          return this.normalizePreferences(raw, defaultLocale);
        }
      } catch {
        // Fallback
      }
    }

    if (this.backend === "localstorage") {
      try {
        const text = window.localStorage.getItem(LS_PREFS_KEY);
        if (text) {
          const parsed = JSON.parse(text) as Partial<AppPreferences>;
          return this.normalizePreferences(parsed, defaultLocale);
        }
      } catch {
        // Fallback
      }
    }

    return { ...this.memoryPrefs, locale: defaultLocale };
  }

  async savePreferences(prefs: AppPreferences): Promise<void> {
    this.memoryPrefs = { ...prefs };

    if (this.backend === "indexeddb" && this.db) {
      try {
        await this.idbPut("preferences", prefs, "app");
        return;
      } catch (err) {
        if (isQuotaError(err)) this.flagQuotaWarning();
      }
    }

    if (this.backend === "localstorage") {
      try {
        window.localStorage.setItem(LS_PREFS_KEY, JSON.stringify(prefs));
      } catch (err) {
        if (isQuotaError(err)) this.flagQuotaWarning();
      }
    }
  }

  async loadProjects(): Promise<Project[]> {
    const valid: Project[] = [];

    if (this.backend === "indexeddb" && this.db) {
      try {
        const items = await this.idbGetAll<unknown>("projects");
        for (const item of items) {
          try {
            valid.push(importProjectFromJson(JSON.stringify(item)));
          } catch {
            // Ignorar registros corruptos aislados sin romper el arranque
          }
        }
        valid.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
        return valid;
      } catch {
        // Fallback
      }
    }

    if (this.backend === "localstorage") {
      try {
        const raw = window.localStorage.getItem(LS_PROJECTS_KEY);
        if (raw) {
          const list = JSON.parse(raw) as unknown[];
          if (Array.isArray(list)) {
            for (const item of list) {
              try {
                valid.push(importProjectFromJson(JSON.stringify(item)));
              } catch {
                // Ignorar entrada dañada
              }
            }
          }
        }
        valid.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
        return valid;
      } catch {
        // Fallback
      }
    }

    return [...this.memoryProjects.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async saveProject(project: Project): Promise<void> {
    this.memoryProjects.set(project.id, project);

    if (this.backend === "indexeddb" && this.db) {
      try {
        await this.idbPut("projects", project);
        return;
      } catch (err) {
        if (isQuotaError(err)) this.flagQuotaWarning();
      }
    }

    if (this.backend === "localstorage") {
      try {
        const existing = await this.loadProjects();
        const map = new Map(existing.map((p) => [p.id, p]));
        map.set(project.id, project);
        window.localStorage.setItem(LS_PROJECTS_KEY, JSON.stringify([...map.values()]));
      } catch (err) {
        if (isQuotaError(err)) this.flagQuotaWarning();
      }
    }
  }

  async deleteProject(projectId: string): Promise<void> {
    this.memoryProjects.delete(projectId);

    if (this.backend === "indexeddb" && this.db) {
      try {
        await this.idbDelete("projects", projectId);
        return;
      } catch {
        // Continuar
      }
    }

    if (this.backend === "localstorage") {
      try {
        const existing = await this.loadProjects();
        const filtered = existing.filter((p) => p.id !== projectId);
        window.localStorage.setItem(LS_PROJECTS_KEY, JSON.stringify(filtered));
      } catch {
        // Continuar
      }
    }
  }

  // =========================================================================
  // PERSISTENCIA INCREMENTAL Y RECUPERACIÓN VERIFICADA DE LA TOMA ACTIVA
  // =========================================================================

  async initActiveTakeSession(meta: StoredTakeMeta): Promise<void> {
    if (this.backend !== "indexeddb" || !this.db) return;
    try {
      await this.clearActiveTakeStorage();
      await this.idbPut("take_meta", { slot: "active", ...meta });
    } catch (err) {
      if (isQuotaError(err)) this.flagQuotaWarning();
    }
  }

  async appendActiveTakeChunk(takeId: string, index: number, chunk: Blob): Promise<boolean> {
    if (this.backend !== "indexeddb" || !this.db) return false;
    try {
      await this.idbPut("take_chunks", { takeId, index, blob: chunk });
      const current = await this.idbGet<StoredTakeMeta & { slot: string }>("take_meta", "active");
      if (current && current.takeId === takeId) {
        current.chunkCount = Math.max(current.chunkCount, index + 1);
        await this.idbPut("take_meta", current);
      }
      return true;
    } catch (err) {
      if (isQuotaError(err)) this.flagQuotaWarning();
      return false;
    }
  }

  async updateActiveTakeMeta(patch: Partial<StoredTakeMeta>): Promise<void> {
    if (this.backend !== "indexeddb" || !this.db) return;
    try {
      const current = await this.idbGet<StoredTakeMeta & { slot: string }>("take_meta", "active");
      if (!current) return;
      await this.idbPut("take_meta", { ...current, ...patch, slot: "active" });
    } catch (err) {
      if (isQuotaError(err)) this.flagQuotaWarning();
    }
  }

  async inspectStoredActiveTake(): Promise<RecoveredTakeResult | null> {
    if (this.backend !== "indexeddb" || !this.db) return null;
    try {
      const metaRecord = await this.idbGet<StoredTakeMeta & { slot: string }>(
        "take_meta",
        "active"
      );
      if (!metaRecord) return null;

      const allChunks = await this.idbGetAll<{ takeId: string; index: number; blob: Blob }>(
        "take_chunks"
      );
      const matching = allChunks
        .filter((c) => c.takeId === metaRecord.takeId && c.blob instanceof Blob)
        .sort((a, b) => a.index - b.index);

      if (matching.length === 0) {
        return null;
      }

      const blob = new Blob(
        matching.map((c) => c.blob),
        { type: metaRecord.mimeType || (metaRecord.mode === "audio" ? "audio/webm" : "video/webm") }
      );

      const playable = await verifyMediaBlobPlayable(blob, metaRecord.mode);
      const { slot: _slot, ...cleanMeta } = metaRecord;

      return {
        meta: cleanMeta,
        blob,
        playable,
        wasInterrupted: !cleanMeta.completed
      };
    } catch {
      return null;
    }
  }

  async clearActiveTakeStorage(): Promise<void> {
    if (this.backend !== "indexeddb" || !this.db) return;
    const db = this.db;
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(["take_meta", "take_chunks"], "readwrite");
      tx.objectStore("take_meta").clear();
      tx.objectStore("take_chunks").clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  // Helpers IndexedDB tipados
  private requireDb(): IDBDatabase {
    if (!this.db) {
      throw new Error("IndexedDB instance is not initialized");
    }
    return this.db;
  }

  private idbGet<T>(storeName: string, key: IDBValidKey): Promise<T | undefined> {
    const db = this.requireDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, "readonly");
      const req = tx.objectStore(storeName).get(key);
      req.onsuccess = () => resolve(req.result as T | undefined);
      req.onerror = () => reject(req.error);
    });
  }

  private idbGetAll<T>(storeName: string): Promise<T[]> {
    const db = this.requireDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, "readonly");
      const req = tx.objectStore(storeName).getAll();
      req.onsuccess = () => resolve((req.result as T[]) ?? []);
      req.onerror = () => reject(req.error);
    });
  }

  private idbPut(storeName: string, value: unknown, key?: IDBValidKey): Promise<void> {
    const db = this.requireDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, "readwrite");
      const store = tx.objectStore(storeName);
      if (key !== undefined) {
        store.put(value, key);
      } else {
        store.put(value);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  private idbDelete(storeName: string, key: IDBValidKey): Promise<void> {
    const db = this.requireDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, "readwrite");
      tx.objectStore(storeName).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(reqErrorFallback(tx));
    });
  }
}

function reqErrorFallback(tx: IDBTransaction): Error {
  return tx.error ?? new Error("IndexedDB transaction failed");
}
