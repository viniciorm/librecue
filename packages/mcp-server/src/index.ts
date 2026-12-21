#!/usr/bin/env node
import { MCP_SECURITY_POLICY, PLANNED_MCP_TOOLS } from "./contracts.js";

export type { OpenPrompterMcpToolName, SecurityPolicy } from "./contracts.js";
export { MCP_SECURITY_POLICY, PLANNED_MCP_TOOLS };

if (import.meta.url === `file://${process.argv[1]}`) {
  process.stderr.write(
    `[openprompter-mcp] Phase 0 architectural scaffold loaded (${PLANNED_MCP_TOOLS.length} tool contracts planned for Phase 2; bind=${MCP_SECURITY_POLICY.defaultBindHost}).\n`
  );
}
