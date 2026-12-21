/**
 * Contratos oficiales de herramientas y políticas de seguridad del servidor MCP de OpenPrompter (Fase 2).
 *
 * IMPORTANTE (Regla inquebrantable de privacidad y control humano):
 * - Ninguna herramienta MCP, endpoint HTTP ni mensaje WebSocket puede activar cámara/micrófono
 *   ni iniciar grabación sin gesto físico (`event.isTrusted === true`) del usuario en el navegador.
 * - El puente local se enlaza exclusivamente a `127.0.0.1`.
 */
export const OPENPROMPTER_MCP_TOOLS = [
  "create_project",
  "list_projects",
  "get_project",
  "create_script",
  "get_script",
  "update_script",
  "add_script_block",
  "reorder_script_blocks",
  "estimate_duration",
  "configure_teleprompter",
  "get_teleprompter_config",
  "list_layout_profiles",
  "configure_recording",
  "get_recording_config",
  "open_teleprompter",
  "get_recording_status",
  "export_project"
] as const;

/** Alias retrocompatible con Fase 0 */
export const PLANNED_MCP_TOOLS = OPENPROMPTER_MCP_TOOLS;

export type OpenPrompterMcpToolName = (typeof OPENPROMPTER_MCP_TOOLS)[number];

export interface SecurityPolicy {
  readonly allowRemoteCaptureStart: false;
  readonly allowArbitraryFilesystemAccess: false;
  readonly allowShellCommandExecution: false;
  readonly defaultBindHost: "127.0.0.1";
  readonly defaultBridgePort: 43110;
}

export const MCP_SECURITY_POLICY: SecurityPolicy = {
  allowRemoteCaptureStart: false,
  allowArbitraryFilesystemAccess: false,
  allowShellCommandExecution: false,
  defaultBindHost: "127.0.0.1",
  defaultBridgePort: 43110
};
