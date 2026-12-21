/**
 * Contratos arquitectónicos iniciales (Fase 0) de las herramientas MCP de OpenPrompter.
 *
 * IMPORTANTE (Regla de seguridad e integridad):
 * - Ninguna herramienta MCP puede activar cámara/micrófono ni iniciar grabación sin gesto físico (`isTrusted`) del usuario en la interfaz web.
 * - La implementación completa conectada al estado vivo vía Local Loopback Sync Bridge corresponde a la Fase 2 del Roadmap.
 */
export const PLANNED_MCP_TOOLS = [
  "create_project",
  "list_projects",
  "get_project",
  "create_script",
  "get_script",
  "update_script",
  "add_script_block",
  "reorder_script_blocks",
  "estimate_duration",
  "configure_recording",
  "get_recording_config",
  "open_teleprompter",
  "get_recording_status"
] as const;

export type OpenPrompterMcpToolName = (typeof PLANNED_MCP_TOOLS)[number];

export interface SecurityPolicy {
  readonly allowRemoteCaptureStart: false;
  readonly allowArbitraryFilesystemAccess: false;
  readonly allowShellCommandExecution: false;
  readonly defaultBindHost: "127.0.0.1";
}

export const MCP_SECURITY_POLICY: SecurityPolicy = {
  allowRemoteCaptureStart: false,
  allowArbitraryFilesystemAccess: false,
  allowShellCommandExecution: false,
  defaultBindHost: "127.0.0.1"
};
