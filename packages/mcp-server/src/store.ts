import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve, sep } from "node:path";
import {
  type AspectRatioPreset,
  type CaptureMode,
  estimateProjectDuration,
  exportProjectToJson,
  importProjectFromJson,
  type LayoutMode,
  type Project,
  ProjectSchema,
  type SupportedLocale
} from "@openprompter/core";
import { hardenSecretFilePermissions } from "./auth.js";

const SAFE_ID_REGEX = /^[a-zA-Z0-9_-]{1,64}$/;

export class StoreError extends Error {
  readonly code: "INVALID_ID" | "NOT_FOUND" | "ALREADY_EXISTS" | "CONFLICT" | "VALIDATION_FAILED";

  constructor(
    code: "INVALID_ID" | "NOT_FOUND" | "ALREADY_EXISTS" | "CONFLICT" | "VALIDATION_FAILED",
    message: string
  ) {
    super(message);
    this.name = "StoreError";
    this.code = code;
  }
}

export interface ProjectSummaryItem {
  id: string;
  name: string;
  description?: string;
  locale: SupportedLocale;
  updatedAt: string;
  createdAt: string;
  blockCount: number;
  wordCount: number;
  estimatedSeconds: number;
  formattedDuration: string;
  layoutMode: LayoutMode;
  captureMode: CaptureMode;
  aspect: AspectRatioPreset;
}

export interface PaginatedProjectSummaries {
  projects: ProjectSummaryItem[];
  totalCount: number;
  nextCursor: string | null;
}

export interface BridgeLockInfo {
  pid: number;
  host: "127.0.0.1";
  port: number;
  token: string;
  startedAt: string;
}

export function assertSafeIdentifier(id: string, label = "projectId"): string {
  const trimmed = id.trim();
  if (!SAFE_ID_REGEX.test(trimmed)) {
    throw new StoreError(
      "INVALID_ID",
      `Invalid ${label} "${id}". Identifiers must match /^[a-zA-Z0-9_-]{1,64}$/ without path separators.`
    );
  }
  return trimmed;
}

export function summarizeProject(project: Project): ProjectSummaryItem {
  const duration = estimateProjectDuration(
    project.script.blocks,
    project.script.targetWordsPerMinute
  );
  return {
    id: project.id,
    name: project.name,
    ...(project.description ? { description: project.description } : {}),
    locale: project.script.locale,
    updatedAt: project.updatedAt,
    createdAt: project.createdAt,
    blockCount: project.script.blocks.length,
    wordCount: duration.total.wordCount,
    estimatedSeconds: duration.total.estimatedSeconds,
    formattedDuration: duration.total.formattedTime,
    layoutMode: project.teleprompter.layoutMode,
    captureMode: project.recordingConfig.mode,
    aspect: project.recordingConfig.aspect
  };
}

export function resolveDefaultDataDir(): string {
  const envDir = process.env.LIBRECUE_DATA_DIR?.trim() || process.env.OPENPROMPTER_DATA_DIR?.trim();
  if (envDir) {
    return resolve(envDir);
  }
  const librecueDir = resolve(homedir(), ".librecue");
  if (existsSync(librecueDir)) {
    return librecueDir;
  }
  // Preservar automáticamente proyectos, sesiones y bridge.secret existentes de OpenPrompter
  const legacyOpenPrompterDir = resolve(homedir(), ".openprompter");
  if (existsSync(legacyOpenPrompterDir)) {
    return legacyOpenPrompterDir;
  }
  return librecueDir;
}

/**
 * Almacén local canónico de proyectos (`~/.openprompter/projects/*.json`) utilizando
 * el formato de intercambio `openprompter.project.v1`, escrituras atómicas (`.tmp` -> `rename`)
 * y control de conflictos de concurrencia (`expectedUpdatedAt`).
 */
export class CanonicalProjectStore {
  readonly dataDir: string;
  readonly projectsDir: string;
  readonly bridgeLockPath: string;
  private readonly writeLocks = new Map<string, Promise<void>>();

  constructor(dataDir?: string) {
    this.dataDir = resolve(dataDir ?? resolveDefaultDataDir());
    this.projectsDir = resolve(this.dataDir, "projects");
    this.bridgeLockPath = resolve(this.dataDir, "bridge.json");
  }

  async ensureDirectories(): Promise<void> {
    await mkdir(this.projectsDir, { recursive: true, mode: 0o700 });
  }

  private resolveSafeProjectPath(projectId: string): string {
    const safeId = assertSafeIdentifier(projectId, "projectId");
    const candidate = resolve(this.projectsDir, `${safeId}.json`);
    const prefix = this.projectsDir.endsWith(sep) ? this.projectsDir : `${this.projectsDir}${sep}`;
    if (!candidate.startsWith(prefix)) {
      throw new StoreError("INVALID_ID", "Resolved project path escaped canonical directory.");
    }
    return candidate;
  }

  private async enqueueWrite<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.writeLocks.get(key) ?? Promise.resolve();
    let release!: () => void;
    const gate = new Promise<void>((res) => {
      release = res;
    });
    const chained = prev.then(() => gate);
    this.writeLocks.set(key, chained);

    await prev;
    try {
      return await fn();
    } finally {
      release();
      if (this.writeLocks.get(key) === chained) {
        this.writeLocks.delete(key);
      }
    }
  }

  private async atomicWriteUtf8(targetPath: string, content: string): Promise<void> {
    await this.ensureDirectories();
    const nonce = randomBytes(6).toString("hex");
    const tmpPath = `${targetPath}.${process.pid}.${nonce}.tmp`;
    await writeFile(tmpPath, content, { encoding: "utf8", mode: 0o600 });

    let lastErr: unknown;
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        await rename(tmpPath, targetPath);
        return;
      } catch (err) {
        lastErr = err;
        const code = (err as NodeJS.ErrnoException).code;
        if (code === "EPERM" || code === "EBUSY" || code === "EACCES") {
          await new Promise((r) => setTimeout(r, 25 * (attempt + 1)));
          continue;
        }
        break;
      }
    }
    await rm(tmpPath, { force: true }).catch(() => undefined);
    throw lastErr;
  }

  async exists(projectId: string): Promise<boolean> {
    const filePath = this.resolveSafeProjectPath(projectId);
    try {
      const st = await stat(filePath);
      return st.isFile();
    } catch {
      return false;
    }
  }

  async getProject(projectId: string): Promise<Project> {
    const filePath = this.resolveSafeProjectPath(projectId);
    let raw: string;
    try {
      raw = await readFile(filePath, "utf8");
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") {
        throw new StoreError("NOT_FOUND", `Project "${projectId}" was not found.`);
      }
      throw err;
    }
    return importProjectFromJson(raw, { assignNewId: false });
  }

  async saveProject(
    project: Project,
    options?: {
      expectedUpdatedAt?: string;
      preventOverwriteExisting?: boolean;
    }
  ): Promise<Project> {
    const parsed = ProjectSchema.safeParse(project);
    if (!parsed.success) {
      const msg = parsed.error.issues
        .slice(0, 4)
        .map((i) => `${i.path.join(".") || "root"}: ${i.message}`)
        .join("; ");
      throw new StoreError("VALIDATION_FAILED", `Invalid project payload: ${msg}`);
    }
    const valid = parsed.data;
    const filePath = this.resolveSafeProjectPath(valid.id);

    return this.enqueueWrite(valid.id, async () => {
      let existing: Project | null = null;
      try {
        const raw = await readFile(filePath, "utf8");
        existing = importProjectFromJson(raw, { assignNewId: false });
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== "ENOENT") {
          throw err;
        }
      }

      if (options?.preventOverwriteExisting && existing) {
        throw new StoreError(
          "ALREADY_EXISTS",
          `Project "${valid.id}" already exists. Use update tools or create a project with a new ID.`
        );
      }

      if (
        options?.expectedUpdatedAt &&
        existing &&
        existing.updatedAt !== options.expectedUpdatedAt
      ) {
        throw new StoreError(
          "CONFLICT",
          `Write conflict on project "${valid.id}": expected updatedAt=${options.expectedUpdatedAt}, but store has updatedAt=${existing.updatedAt}. Re-fetch the project with get_project before retrying.`
        );
      }

      const envelopeJson = exportProjectToJson(valid);
      await this.atomicWriteUtf8(filePath, envelopeJson);
      return valid;
    });
  }

  async mutateProject(
    projectId: string,
    mutator: (current: Project) => Project,
    options?: { expectedUpdatedAt?: string }
  ): Promise<Project> {
    const safeId = assertSafeIdentifier(projectId, "projectId");
    const filePath = this.resolveSafeProjectPath(safeId);

    return this.enqueueWrite(safeId, async () => {
      let current: Project;
      try {
        const raw = await readFile(filePath, "utf8");
        current = importProjectFromJson(raw, { assignNewId: false });
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === "ENOENT") {
          throw new StoreError("NOT_FOUND", `Project "${safeId}" was not found.`);
        }
        throw err;
      }

      if (options?.expectedUpdatedAt && current.updatedAt !== options.expectedUpdatedAt) {
        throw new StoreError(
          "CONFLICT",
          `Write conflict on project "${safeId}": expected updatedAt=${options.expectedUpdatedAt}, but store has updatedAt=${current.updatedAt}. Re-fetch with get_project before retrying.`
        );
      }

      const updated = ProjectSchema.parse(mutator(current));
      const envelopeJson = exportProjectToJson(updated);
      await this.atomicWriteUtf8(filePath, envelopeJson);
      return updated;
    });
  }

  async listAllProjects(): Promise<Project[]> {
    await this.ensureDirectories();
    const entries = await readdir(this.projectsDir, { withFileTypes: true });
    const projects: Project[] = [];

    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith(".json") || entry.name.endsWith(".tmp")) {
        continue;
      }
      const fullPath = join(this.projectsDir, entry.name);
      try {
        const raw = await readFile(fullPath, "utf8");
        const proj = importProjectFromJson(raw, { assignNewId: false });
        projects.push(proj);
      } catch (err) {
        process.stderr.write(
          `[openprompter-mcp] Skipping unreadable project file ${entry.name}: ${err instanceof Error ? err.message : String(err)}\n`
        );
      }
    }

    projects.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id));
    return projects;
  }

  async listProjects(params?: {
    limit?: number;
    cursor?: string;
  }): Promise<PaginatedProjectSummaries> {
    const all = await this.listAllProjects();
    const summaries = all.map(summarizeProject);
    const limit = Math.max(1, Math.min(100, params?.limit ?? 25));

    let startIndex = 0;
    if (params?.cursor) {
      const idx = summaries.findIndex((item) => item.id === params.cursor);
      if (idx >= 0) {
        startIndex = idx + 1;
      }
    }

    const page = summaries.slice(startIndex, startIndex + limit);
    const hasMore = startIndex + limit < summaries.length;
    const lastInPage = page[page.length - 1];

    return {
      projects: page,
      totalCount: summaries.length,
      nextCursor: hasMore && lastInPage ? lastInPage.id : null
    };
  }

  async writeBridgeLock(info: BridgeLockInfo): Promise<void> {
    await this.atomicWriteUtf8(this.bridgeLockPath, JSON.stringify(info, null, 2));
    await hardenSecretFilePermissions(this.bridgeLockPath);
  }

  async readBridgeLock(): Promise<BridgeLockInfo | null> {
    try {
      const raw = await readFile(this.bridgeLockPath, "utf8");
      const parsed = JSON.parse(raw) as Partial<BridgeLockInfo>;
      if (
        typeof parsed.pid === "number" &&
        parsed.host === "127.0.0.1" &&
        typeof parsed.port === "number" &&
        typeof parsed.token === "string" &&
        parsed.token.length >= 32
      ) {
        return parsed as BridgeLockInfo;
      }
      return null;
    } catch {
      return null;
    }
  }

  async removeBridgeLockIfOwned(pid = process.pid): Promise<void> {
    const current = await this.readBridgeLock();
    if (current && current.pid === pid) {
      await rm(this.bridgeLockPath, { force: true }).catch(() => undefined);
    }
  }
}
