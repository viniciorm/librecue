# Integraciones MCP — OpenPrompter

> **Estado de validación actual (Fase 0):** **Documentadas (Diseño y Plantillas)**.
> Ninguna integración se declara como *Verificada en cliente real* hasta completar la implementación del servidor MCP y ejecutar pruebas extremo a extremo con cada cliente en la **Fase 2**.

## Matriz de Estado de Integraciones

| Cliente / Asistente | Transporte principal | Archivo de configuración de referencia | Estado en Fase 0 | Fase de verificación real |
| :--- | :--- | :--- | :--- | :--- |
| **Google Antigravity** | `stdio` (y Plugin opcional) | `integrations/antigravity/mcp_config.json` | Documentada (No verificada aún) | Fase 2 |
| **Claude Code** | `stdio` (`.mcp.json`) | `integrations/claude-code/.mcp.json` | Documentada (No verificada aún) | Fase 2 |
| **Claude Desktop** | `stdio` | `integrations/claude-desktop/claude_desktop_config.json` | Documentada (No verificada aún) | Fase 2 |
| **OpenAI Codex** | `stdio` (`config.toml`) | `integrations/codex/config.toml` | Documentada (No verificada aún) | Fase 2 |
| **Cursor** | `stdio` (`.cursor/mcp.json`) | `integrations/cursor/mcp.json` | Documentada (No verificada aún) | Fase 2 |
| **VS Code (GitHub Copilot)** | `stdio` (`.vscode/mcp.json`) | `integrations/vscode/mcp.json` | Documentada (No verificada aún) | Fase 2 |

## Reglas de Seguridad Comunes a Todos los Clientes

1. **Transporte local prioritario (`stdio`):** El cliente inicia `openprompter-mcp` como subproceso local bajo los permisos del usuario; toda salida de diagnóstico se escribe exclusivamente en `stderr` para no corromper JSON-RPC en `stdout`.
2. **Puente con la aplicación web (`127.0.0.1`):** El servidor MCP sincroniza proyectos y estado con la interfaz web exclusivamente en `127.0.0.1` (nunca `0.0.0.0`), validando cabeceras `Host`, `Origin` y token efímero de sesión.
3. **Privacidad de hardware inquebrantable:** El asistente puede preparar proyectos, guiones y parámetros de grabación, pero **jamás** puede activar cámara, micrófono ni iniciar una grabación sin acción explícita del usuario en la interfaz del navegador.
