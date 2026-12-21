import { execFile } from "node:child_process";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { chmod, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { userInfo } from "node:os";
import { join } from "node:path";

const PAIR_CODE_TTL_MS = 5 * 60_000; // 5 minutos, un solo uso
const WS_TICKET_TTL_MS = 20_000; // 20 segundos, un solo uso

export interface StoredBrowserSession {
  sessionId: string;
  tokenSha256: string;
  createdAt: string;
  lastSeenAt: string;
  label?: string;
}

interface SessionsRegistryFile {
  version: 1;
  sessions: Record<string, StoredBrowserSession>;
}

interface PendingPairCodeRecord {
  codeSha256: string;
  expiresAtMs: number;
}

interface PairingsFile {
  version: 1;
  pairings: PendingPairCodeRecord[];
}

interface PendingWsTicket {
  ticketSha256: string;
  sessionId: string;
  expiresAtMs: number;
}

function sha256Hex(input: string): string {
  return createHash("sha256").update(input, "utf8").digest("hex");
}

function constantTimeHexEquals(hexA: string, hexB: string): boolean {
  if (hexA.length !== hexB.length) return false;
  const a = Buffer.from(hexA, "utf8");
  const b = Buffer.from(hexB, "utf8");
  return timingSafeEqual(a, b);
}

/**
 * Restringe permisos de archivos sensibles al usuario actual del SO:
 * - POSIX (Linux / macOS): `chmod 0600` (y directorio `0700`).
 * - Windows (NTFS): `icacls` sin interpolación de shell eliminando herencia y
 *   concediendo acceso únicamente a `SYSTEM` (`*S-1-5-18`), `Administrators` (`*S-1-5-32-544`)
 *   y el usuario actual.
 */
export async function hardenSecretFilePermissions(filePath: string): Promise<void> {
  if (process.platform !== "win32") {
    await chmod(filePath, 0o600).catch(() => undefined);
    return;
  }

  let currentUsername = process.env.USERNAME?.trim();
  if (!currentUsername) {
    try {
      currentUsername = userInfo().username;
    } catch {
      currentUsername = undefined;
    }
  }
  if (!currentUsername) return;

  const userDomain = process.env.USERDOMAIN?.trim();
  const principal = userDomain ? `${userDomain}\\${currentUsername}` : currentUsername;

  await new Promise<void>((res) => {
    execFile(
      "icacls.exe",
      [
        filePath,
        "/inheritance:r",
        "/grant:r",
        "*S-1-5-18:(F)",
        "*S-1-5-32-544:(F)",
        `${principal}:(F)`
      ],
      { windowsHide: true, timeout: 4000 },
      () => res()
    );
  });
}

async function writeAtomicRestrictedFile(
  dirPath: string,
  targetPath: string,
  content: string
): Promise<void> {
  await mkdir(dirPath, { recursive: true, mode: 0o700 });
  const tmpPath = `${targetPath}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
  try {
    await writeFile(tmpPath, content, { encoding: "utf8", mode: 0o600 });
    await rename(tmpPath, targetPath);
    await hardenSecretFilePermissions(targetPath);
  } catch (err) {
    await rm(tmpPath, { force: true }).catch(() => undefined);
    throw err;
  }
}

export type VerifiedAuthPrincipal =
  { kind: "ipc_proxy" } | { kind: "browser_session"; sessionId: string } | { kind: "legacy_token" };

/**
 * Gestor criptográfico local de autenticación del puente MCP (`127.0.0.1`):
 *
 * 1. `bridge.secret` (256 bits CSPRNG): secreto maestro local en disco restringido al usuario del SO.
 *    NUNCA se envía al navegador ni aparece en URLs, logs o exportaciones.
 *    Se usa exclusivamente para derivar por HMAC la credencial IPC entre procesos Node (Líder <-> Proxy).
 * 2. `pairings.json`: códigos efímeros de emparejamiento de un solo uso (`#pairCode=...`, TTL 5 min),
 *    almacenados únicamente como hash SHA-256 para sobrevivir incluso si el proceso Líder se reinicia
 *    mientras el navegador está abriendo la pestaña.
 * 3. `sessions.json`: sesiones persistentes e individualmente revocables para pestañas del navegador
 *    (`sess-<id>.<secret>`), guardando en disco únicamente el hash SHA-256 del secreto. Sobreviven a
 *    reinicios de Antigravity/Codex/Node e inactividad de horas sin exponer `bridge.secret`.
 * 4. Tickets WebSocket efímeros en memoria (`wsTicket`, TTL 20 s, un solo uso) para que tampoco la URL
 *    `ws://127.0.0.1:<port>/ws?ticket=...` transporte credenciales de sesión reutilizables.
 */
export class BridgeAuthManager {
  private readonly dataDir: string;
  private readonly secretFilePath: string;
  private readonly sessionsFilePath: string;
  private readonly pairingsFilePath: string;
  private readonly explicitToken: string | undefined;

  private masterSecret = "";
  private ipcProxyToken = "";
  private readonly wsTickets = new Map<string, PendingWsTicket>();
  private writeChain: Promise<void> = Promise.resolve();

  constructor(dataDir: string, options?: { explicitToken?: string }) {
    this.dataDir = dataDir;
    this.secretFilePath = join(dataDir, "bridge.secret");
    this.sessionsFilePath = join(dataDir, "sessions.json");
    this.pairingsFilePath = join(dataDir, "pairings.json");
    this.explicitToken = options?.explicitToken;
  }

  private enqueueWrite<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.writeChain.then(fn, fn);
    this.writeChain = next.then(
      () => undefined,
      () => undefined
    );
    return next;
  }

  async init(): Promise<void> {
    await mkdir(this.dataDir, { recursive: true, mode: 0o700 });
    if (process.platform !== "win32") {
      await chmod(this.dataDir, 0o700).catch(() => undefined);
    }

    let loadedSecret = "";
    try {
      const raw = (await readFile(this.secretFilePath, "utf8")).trim();
      if (/^[a-f0-9]{64}$/i.test(raw)) {
        loadedSecret = raw.toLowerCase();
      }
    } catch {
      // Se generará uno nuevo
    }

    if (!loadedSecret) {
      loadedSecret = randomBytes(32).toString("hex");
      await writeAtomicRestrictedFile(this.dataDir, this.secretFilePath, `${loadedSecret}\n`);
    }

    this.masterSecret = loadedSecret;
    this.ipcProxyToken = createHmac("sha256", this.masterSecret)
      .update("openprompter-node-ipc-proxy-v1", "utf8")
      .digest("hex");
  }

  /**
   * Token interno exclusivo para comunicación Node <-> Node (Proxy -> Leader) y pruebas unitarias directas.
   * Nunca se inserta en URLs del navegador (las URLs del navegador usan `issuePairingCode()`).
   */
  getInternalIpcToken(): string {
    return this.explicitToken ?? this.ipcProxyToken;
  }

  /**
   * Emite un código de emparejamiento de un solo uso (256 bits, TTL 5 minutos) para `#pairCode=...`.
   */
  async issuePairingCode(): Promise<string> {
    const rawCode = randomBytes(32).toString("hex");
    const codeSha256 = sha256Hex(rawCode);
    const now = Date.now();

    await this.enqueueWrite(async () => {
      const current = await this.readPairingsFile();
      const active = current.pairings.filter((p) => p.expiresAtMs > now).slice(-31);
      active.push({
        codeSha256,
        expiresAtMs: now + PAIR_CODE_TTL_MS
      });
      await writeAtomicRestrictedFile(
        this.dataDir,
        this.pairingsFilePath,
        `${JSON.stringify({ version: 1, pairings: active }, null, 2)}\n`
      );
    });

    return rawCode;
  }

  /**
   * Canjea por única vez un `pairCode` válido por una credencial de sesión persistente y revocable.
   */
  async exchangePairingCode(
    candidateCode: string,
    userAgent?: string
  ): Promise<{ sessionId: string; sessionToken: string; createdAt: string } | null> {
    const trimmed = candidateCode.trim();
    if (!/^[a-f0-9]{64}$/i.test(trimmed)) {
      return null;
    }
    const candidateHash = sha256Hex(trimmed.toLowerCase());
    const now = Date.now();

    return this.enqueueWrite(async () => {
      const pairingsData = await this.readPairingsFile();
      let matchedIndex = -1;
      const validPairings: PendingPairCodeRecord[] = [];

      for (const item of pairingsData.pairings) {
        if (item.expiresAtMs <= now) continue;
        if (matchedIndex === -1 && constantTimeHexEquals(item.codeSha256, candidateHash)) {
          matchedIndex = validPairings.length;
          // No lo agregamos a validPairings: se quema inmediatamente en el primer canje
          continue;
        }
        validPairings.push(item);
      }

      if (matchedIndex === -1) {
        return null;
      }

      await writeAtomicRestrictedFile(
        this.dataDir,
        this.pairingsFilePath,
        `${JSON.stringify({ version: 1, pairings: validPairings }, null, 2)}\n`
      );

      const sessionId = `sess-${randomBytes(8).toString("hex")}`;
      const rawSessionSecret = randomBytes(32).toString("hex");
      const sessionToken = `${sessionId}.${rawSessionSecret}`;
      const nowIso = new Date().toISOString();

      const registry = await this.readSessionsFile();
      // Conservar máximo 32 sesiones activas para higiene local
      const entries = Object.values(registry.sessions).sort((a, b) =>
        a.lastSeenAt.localeCompare(b.lastSeenAt)
      );
      while (entries.length >= 32) {
        const oldest = entries.shift();
        if (oldest) {
          delete registry.sessions[oldest.sessionId];
        }
      }

      registry.sessions[sessionId] = {
        sessionId,
        tokenSha256: sha256Hex(rawSessionSecret),
        createdAt: nowIso,
        lastSeenAt: nowIso,
        ...(userAgent ? { label: userAgent.slice(0, 120) } : {})
      };

      await writeAtomicRestrictedFile(
        this.dataDir,
        this.sessionsFilePath,
        `${JSON.stringify(registry, null, 2)}\n`
      );

      return { sessionId, sessionToken, createdAt: nowIso };
    });
  }

  /**
   * Verifica un Bearer token (credencial de sesión revocable `sess-<id>.<secret>` o token IPC interno).
   * Lee `sessions.json` para respetar sesiones creadas antes de un reinicio o revocadas recientemente.
   */
  async verifyBearerToken(
    candidate: string | null | undefined
  ): Promise<VerifiedAuthPrincipal | null> {
    if (!candidate || typeof candidate !== "string") return null;
    const trimmed = candidate.trim();
    if (!trimmed) return null;

    // 1. Verificar token explícito de test si fue inyectado
    if (this.explicitToken && this.verifyConstantTimeRaw(trimmed, this.explicitToken)) {
      return { kind: "legacy_token" };
    }

    // 2. Verificar token IPC interno entre procesos Node (Proxy -> Leader)
    if (this.ipcProxyToken && this.verifyConstantTimeRaw(trimmed, this.ipcProxyToken)) {
      return { kind: "ipc_proxy" };
    }

    // 3. Verificar credencial de sesión revocable del navegador (`sess-<hex>.<secretHex>`)
    const dotIdx = trimmed.indexOf(".");
    if (dotIdx <= 0) return null;

    const sessionId = trimmed.slice(0, dotIdx);
    const rawSecret = trimmed.slice(dotIdx + 1);
    if (!/^sess-[a-f0-9]{16}$/i.test(sessionId) || !/^[a-f0-9]{64}$/i.test(rawSecret)) {
      return null;
    }

    const registry = await this.readSessionsFile();
    const record = registry.sessions[sessionId];
    if (!record) return null;

    const candidateHash = sha256Hex(rawSecret.toLowerCase());
    if (!constantTimeHexEquals(candidateHash, record.tokenSha256)) {
      return null;
    }

    return { kind: "browser_session", sessionId: record.sessionId };
  }

  /**
   * Emite un ticket efímero de 20 segundos y un solo uso para abrir `/ws?ticket=...`
   * sin exponer el `sessionToken` persistente en URLs de WebSocket.
   */
  issueWsUpgradeTicket(sessionId: string): string {
    const now = Date.now();
    for (const [id, entry] of this.wsTickets.entries()) {
      if (entry.expiresAtMs <= now) {
        this.wsTickets.delete(id);
      }
    }
    const ticketId = `wst-${randomBytes(8).toString("hex")}`;
    const rawSecret = randomBytes(24).toString("hex");
    this.wsTickets.set(ticketId, {
      ticketSha256: sha256Hex(rawSecret),
      sessionId,
      expiresAtMs: now + WS_TICKET_TTL_MS
    });
    return `${ticketId}.${rawSecret}`;
  }

  consumeWsUpgradeTicket(candidate: string | null | undefined): string | null {
    if (!candidate || typeof candidate !== "string") return null;
    const trimmed = candidate.trim();
    const dotIdx = trimmed.indexOf(".");
    if (dotIdx <= 0) return null;

    const ticketId = trimmed.slice(0, dotIdx);
    const rawSecret = trimmed.slice(dotIdx + 1);
    const entry = this.wsTickets.get(ticketId);
    if (!entry) return null;

    this.wsTickets.delete(ticketId);
    if (entry.expiresAtMs <= Date.now()) {
      return null;
    }
    if (!constantTimeHexEquals(sha256Hex(rawSecret), entry.ticketSha256)) {
      return null;
    }
    return entry.sessionId;
  }

  /**
   * Revoca permanentemente una sesión individual del navegador.
   */
  async revokeSession(sessionId: string): Promise<boolean> {
    return this.enqueueWrite(async () => {
      const registry = await this.readSessionsFile();
      if (!registry.sessions[sessionId]) {
        return false;
      }
      delete registry.sessions[sessionId];
      await writeAtomicRestrictedFile(
        this.dataDir,
        this.sessionsFilePath,
        `${JSON.stringify(registry, null, 2)}\n`
      );
      for (const [ticketId, entry] of this.wsTickets.entries()) {
        if (entry.sessionId === sessionId) {
          this.wsTickets.delete(ticketId);
        }
      }
      return true;
    });
  }

  /**
   * Rota el secreto maestro `bridge.secret` y revoca todas las sesiones y códigos de emparejamiento existentes.
   */
  async rotateMasterSecretAndRevokeAll(): Promise<void> {
    await this.enqueueWrite(async () => {
      const nextSecret = randomBytes(32).toString("hex");
      await writeAtomicRestrictedFile(this.dataDir, this.secretFilePath, `${nextSecret}\n`);
      await writeAtomicRestrictedFile(
        this.dataDir,
        this.sessionsFilePath,
        `${JSON.stringify({ version: 1, sessions: {} }, null, 2)}\n`
      );
      await writeAtomicRestrictedFile(
        this.dataDir,
        this.pairingsFilePath,
        `${JSON.stringify({ version: 1, pairings: [] }, null, 2)}\n`
      );
      this.wsTickets.clear();
      this.masterSecret = nextSecret;
      this.ipcProxyToken = createHmac("sha256", this.masterSecret)
        .update("openprompter-node-ipc-proxy-v1", "utf8")
        .digest("hex");
    });
  }

  private verifyConstantTimeRaw(aStr: string, bStr: string): boolean {
    const a = Buffer.from(aStr, "utf8");
    const b = Buffer.from(bStr, "utf8");
    if (a.length !== b.length) return false;
    return timingSafeEqual(a, b);
  }

  private async readSessionsFile(): Promise<SessionsRegistryFile> {
    try {
      const raw = await readFile(this.sessionsFilePath, "utf8");
      const parsed = JSON.parse(raw) as Partial<SessionsRegistryFile>;
      if (
        parsed &&
        parsed.version === 1 &&
        parsed.sessions &&
        typeof parsed.sessions === "object"
      ) {
        return { version: 1, sessions: { ...parsed.sessions } };
      }
    } catch {
      // Archivo inexistente o vacío
    }
    return { version: 1, sessions: {} };
  }

  private async readPairingsFile(): Promise<PairingsFile> {
    try {
      const raw = await readFile(this.pairingsFilePath, "utf8");
      const parsed = JSON.parse(raw) as Partial<PairingsFile>;
      if (parsed && parsed.version === 1 && Array.isArray(parsed.pairings)) {
        return { version: 1, pairings: [...parsed.pairings] };
      }
    } catch {
      // Archivo inexistente o vacío
    }
    return { version: 1, pairings: [] };
  }
}
