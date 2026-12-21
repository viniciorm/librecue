#!/usr/bin/env node
import { pathToFileURL } from "node:url";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { BridgeAuthManager, hardenSecretFilePermissions } from "./auth.js";
import { BridgeCoordinator } from "./bridge.js";
import {
  MCP_SECURITY_POLICY,
  OPENPROMPTER_MCP_TOOLS,
  type OpenPrompterMcpToolName,
  PLANNED_MCP_TOOLS,
  type SecurityPolicy
} from "./contracts.js";
import { createOpenPrompterMcpServer } from "./server.js";
import { CanonicalProjectStore, StoreError } from "./store.js";

export type {
  BrowserOpenResult,
  BrowserWorkspaceView,
  ExtendedRecordingStatus,
  OpenPrompterBackend
} from "./bridge.js";
export type { OpenPrompterMcpToolName, SecurityPolicy };
export {
  BridgeAuthManager,
  BridgeCoordinator,
  CanonicalProjectStore,
  createOpenPrompterMcpServer,
  hardenSecretFilePermissions,
  MCP_SECURITY_POLICY,
  OPENPROMPTER_MCP_TOOLS,
  PLANNED_MCP_TOOLS,
  StoreError
};

async function startCli(): Promise<void> {
  const cliArgs = process.argv.slice(2);
  const host =
    process.env.LIBRECUE_BIND_HOST?.trim() ||
    process.env.OPENPROMPTER_BIND_HOST?.trim() ||
    MCP_SECURITY_POLICY.defaultBindHost;
  const port = Number(
    process.env.LIBRECUE_PORT ||
      process.env.OPENPROMPTER_PORT ||
      MCP_SECURITY_POLICY.defaultBridgePort
  );
  const dataDir =
    process.env.LIBRECUE_DATA_DIR?.trim() || process.env.OPENPROMPTER_DATA_DIR?.trim() || undefined;

  if (cliArgs.includes("--revoke-sessions")) {
    const store = new CanonicalProjectStore(dataDir);
    const auth = new BridgeAuthManager(store.dataDir);
    await auth.init();
    await auth.rotateMasterSecretAndRevokeAll();
    process.stderr.write(
      "[librecue-mcp] Rotated master secret and revoked all active browser sessions.\n"
    );
    process.exit(0);
  }

  if (cliArgs.includes("--print-pair-url")) {
    const store = new CanonicalProjectStore(dataDir);
    const auth = new BridgeAuthManager(store.dataDir);
    await auth.init();
    const pairCode = await auth.issuePairingCode();
    process.stderr.write(`http://127.0.0.1:${port}/#pairCode=${pairCode}\n`);
    process.exit(0);
  }

  const coordinator = new BridgeCoordinator({
    host,
    port,
    ...(dataDir ? { dataDir } : {})
  });

  await coordinator.init();

  process.stderr.write(
    `[librecue-mcp] Ready over stdio (${OPENPROMPTER_MCP_TOOLS.length} tools) · bridge=${coordinator.getBaseUrl()} (role=${coordinator.getRole()})\n`
  );

  const stdioHandle = serveStdio(() => createOpenPrompterMcpServer(coordinator), {
    onerror: (err) => {
      process.stderr.write(`[librecue-mcp] Transport error: ${err.message}\n`);
    }
  });

  let shuttingDown = false;
  const shutdown = async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    await stdioHandle.close().catch(() => undefined);
    await coordinator.close().catch(() => undefined);
    process.exit(0);
  };

  process.stdin.on("end", () => {
    void shutdown();
  });
  process.on("SIGINT", () => {
    void shutdown();
  });
  process.on("SIGTERM", () => {
    void shutdown();
  });
}

const invokedPath = process.argv[1];
if (invokedPath && import.meta.url === pathToFileURL(invokedPath).href) {
  startCli().catch((err) => {
    process.stderr.write(
      `[librecue-mcp] Fatal startup error: ${err instanceof Error ? err.message : String(err)}\n`
    );
    process.exit(1);
  });
}
