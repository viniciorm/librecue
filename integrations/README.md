# Integraciones MCP — OpenPrompter (Fase 2)

El servidor **`@openprompter/mcp-server`** utiliza el SDK oficial vigente (`@modelcontextprotocol/server` v2.6) sobre transporte local **`stdio`** y sincroniza el estado efectivo con la interfaz web a través de un puente autenticado enlazado exclusivamente a **`127.0.0.1`** (`OPENPROMPTER_PORT=43110` por defecto).

> **Independencia total:** Instalar o ejecutar el servidor MCP es **100 % opcional**. Tanto la aplicación web (`apps/web/dist/web/`) como el archivo único descargable (`openprompter.html`) funcionan completamente sin servidor MCP, sin claves API y sin conexión a Internet.

---

## 1. Instalación y Compilación Local (Windows, macOS y Linux)

Mientras el repositorio permanece privado antes del lanzamiento público (Fase 4), el servidor MCP se ejecuta localmente desde la compilación del monorepo (sin publicar todavía paquetes en npm):

### Requisitos
- **Node.js:** `>= 22.12.0` (verificado con Node `v24.11.0`)
- **pnpm:** `>= 10.0.0` (`pnpm@10.28.0`)

### Pasos (Windows PowerShell / macOS / Linux)
```bash
git clone https://github.com/viniciorm/openprompter.git
cd openprompter
pnpm install
pnpm run build
```

Esto genera:
- El ejecutable MCP ESM en `packages/mcp-server/dist/index.js`
- La aplicación web servida localmente por el puente en `apps/web/dist/web/`
- El archivo autónomo offline en `apps/web/dist/standalone/openprompter.html`

### Rutas de ejemplo para `<ABSOLUTE_PATH_TO_REPO>`
- **Windows:** `C:\\Users\\<usuario>\\Documents\\GitHub\\openprompter\\packages\\mcp-server\\dist\\index.js`
- **macOS:** `/Users/<usuario>/openprompter/packages/mcp-server/dist/index.js`
- **Linux:** `/home/<usuario>/openprompter/packages/mcp-server/dist/index.js`

*(Nota sobre distribución futura en Fase 4: una vez aprobado el nombre definitivo y publicado el paquete en npm, el comando podrá simplificarse a `npx -y @openprompter/mcp-server` o instalarse globalmente con `npm install -g @openprompter/mcp-server`).*

---

## 2. Configuraciones por Asistente

| Cliente / Asistente | Ruta de configuración en el sistema | Plantilla en este repositorio | Formato / Clave raíz |
| :--- | :--- | :--- | :--- |
| **Google Antigravity** | `~/.gemini/config/mcp_config.json` *(Windows: `%USERPROFILE%\.gemini\config\mcp_config.json`)* | [`integrations/antigravity/mcp_config.json`](./antigravity/mcp_config.json) | JSON (`mcpServers`) + Skill automática vía `.agents/skills.json` |
| **Claude Code** | `.mcp.json` (raíz del proyecto) o `~/.claude.json` | [`integrations/claude-code/.mcp.json`](./claude-code/.mcp.json) | JSON (`mcpServers`, `type: "stdio"`) o `claude mcp add` |
| **Claude Desktop** | macOS: `~/Library/Application Support/Claude/claude_desktop_config.json`<br/>Windows: `%APPDATA%\Claude\claude_desktop_config.json` | [`integrations/claude-desktop/claude_desktop_config.json`](./claude-desktop/claude_desktop_config.json) | JSON (`mcpServers`) |
| **OpenAI Codex** | `~/.codex/config.toml` o `.codex/config.toml` | [`integrations/codex/config.toml`](./codex/config.toml) | TOML (`[mcp_servers.openprompter]`) |
| **Cursor** | `.cursor/mcp.json` (proyecto) o `~/.cursor/mcp.json` | [`integrations/cursor/mcp.json`](./cursor/mcp.json) | JSON (`mcpServers`) |
| **VS Code (GitHub Copilot)** | `.vscode/mcp.json` (espacio de trabajo) | [`integrations/vscode/mcp.json`](./vscode/mcp.json) | JSON (`servers`, `type: "stdio"`) |

---

## 3. Matriz Honesta de Verificación de Integraciones

Se diferencia estrictamente entre integraciones **verificadas mediante ejecución real**, **documentadas con validación de protocolo** y **pendientes de prueba en cliente propietario**:

| Cliente / Entorno | Estado actual | Evidencia reproducible | Notas técnicas |
| :--- | :--- | :--- | :--- |
| **Google Antigravity** | **Verificada** | Configurada en `~/.gemini/config/mcp_config.json`, Skill autodescubierta vía `.agents/skills.json` y flujo completo de 9 pasos ejecutado contra `@openprompter/mcp-server` real + navegador sincronizado en `127.0.0.1:43110`. | Primer cliente MCP verificado extremo a extremo en Windows. |
| **Cliente Oficial MCP SDK / Inspector (`stdio` JSON-RPC)** | **Verificada** | Pruebas automatizadas `packages/mcp-server/test/mcp-server.test.ts` y `tests/e2e/phase2.spec.ts` sobre subproceso real `node dist/index.js` + Playwright WebSocket. | Verifica las 17 herramientas, esquemas Zod, ausencia de contaminación en `stdout` y multi-cliente Líder/Proxy. |
| **Cursor** | **Documentada / Pendiente de prueba interactiva** | Binario `cursor` detectado en el equipo; plantilla validada en `integrations/cursor/mcp.json`. | Requiere apertura interactiva de sesión de chat en Cursor UI por el usuario. |
| **VS Code (GitHub Copilot)** | **Documentada / Pendiente de prueba interactiva** | Binario `code` detectado en el equipo; plantilla `.vscode/mcp.json` con soporte `${workspaceFolder}` validada. | Requiere sesión autenticada de GitHub Copilot Chat en VS Code UI. |
| **Claude Code** | **Documentada / Pendiente de pruebas** | Plantilla `.mcp.json` validada conforme a documentación oficial de Claude Code (`type: "stdio"`). | El binario CLI `claude` no está instalado en esta estación Windows de pruebas. |
| **Claude Desktop** | **Documentada / Pendiente de pruebas** | Plantilla `claude_desktop_config.json` validada conforme al esquema oficial `mcpServers`. | Requiere aplicación de escritorio Claude Desktop instalada. |
| **OpenAI Codex** | **Documentada / Pendiente de pruebas** | Plantilla TOML `[mcp_servers.openprompter]` validada conforme a especificación de `~/.codex/config.toml`. | El binario CLI `codex` no está instalado en esta estación Windows de pruebas. |
| **Clientes remotos en la nube sin puente local** | **No compatible por diseño** | Política `MCP_SECURITY_POLICY.defaultBindHost = "127.0.0.1"`. | Por privacidad local-first, el servidor MCP no expone túneles públicos; para asistentes web en la nube se utiliza la **Agent Skill sin MCP** (importación Markdown/JSON en `openprompter.html`). |

---

## 4. Controles de Seguridad Comunes

1. **`stdio` limpio y aislado:** Todo registro operativo va a `process.stderr`; `stdout` transporta únicamente mensajes JSON-RPC 2.0.
2. **Loopback exclusivo (`127.0.0.1`):** El servidor rechaza arrancar si `OPENPROMPTER_BIND_HOST` es distinto de `127.0.0.1` (p. ej. `0.0.0.0`), valida `Host` contra DNS Rebinding, valida `Origin` contra CSRF y exige token aleatorio de 256 bits en `/api/*` y `/ws`.
3. **Control humano obligatorio de cámara y micrófono:** Ninguna herramienta MCP activa `getUserMedia` ni inicia `MediaRecorder`. `open_teleprompter` deja la interfaz preparada para que la persona usuaria revise los parámetros y autorice físicamente la grabación.
