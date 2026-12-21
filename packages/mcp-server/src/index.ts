#!/usr/bin/env node
import { pathToFileURL } from "node:url";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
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
  BridgeCoordinator,
  CanonicalProjectStore,
  createOpenPrompterMcpServer,
  MCP_SECURITY_POLICY,
  OPENPROMPTER_MCP_TOOLS,
  PLANNED_MCP_TOOLS,
  StoreError
};

async function startCli(): Promise<void> {
  const host = process.env.OPENPROMPTER_BIND_HOST?.trim() || MCP_SECURITY_POLICY.defaultBindHost;
  const port = Number(process.env.OPENPROMPTER_PORT || MCP_SECURITY_POLICY.defaultBridgePort);
  const dataDir = process.env.OPENPROMPTER_DATA_DIR?.trim() || undefined;

  const coordinator = new BridgeCoordinator({
    host,
    port,
    ...(dataDir ? { dataDir } : {})
  });

  await coordinator.init();

  process.stderr.write(
    `[openprompter-mcp] Ready over stdio (${OPENPROMPTER_MCP_TOOLS.length} tools) · bridge=${coordinator.getBaseUrl()} (role=${coordinator.getRole()})\n`
  );

  const stdioHandle = serveStdio(() => createOpenPrompterMcpServer(coordinator), {
    onerror: (err) => {
      process.stderr.write(`[openprompter-mcp] Transport error: ${err.message}\n`);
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
      `[openprompter-mcp] Fatal startup error: ${err instanceof Error ? err.message : String(err)}\n`
    );
    process.exit(1);
  });
}
