# Integraciones MCP — LibreCue (`v0.2.1` Public Beta)

El servidor MCP de **LibreCue** (paquete interno `@openprompter/mcp-server`, 100 % retrocompatible con proyectos `openprompter.project.v1` y almacenes `~/.openprompter/`) utiliza el SDK oficial vigente (`@modelcontextprotocol/server` v2.6) sobre transporte local **`stdio`** y sincroniza el estado efectivo con la interfaz web a través de un puente autenticado enlazado exclusivamente a **`127.0.0.1`** (`LIBRECUE_PORT=43110` / `OPENPROMPTER_PORT=43110` por defecto).

> **Independencia total:** Instalar o ejecutar el servidor MCP es **100 % opcional**. Tanto la aplicación web (`apps/web/dist/web/`) como el archivo único descargable (`librecue.html`) funcionan completamente sin servidor MCP, sin claves API y sin conexión a Internet.

---

## 1. Instalación y Compilación Local (Windows, macOS y Linux)

While running from source during the Public Beta (`v0.2.0`, prior to publishing standalone packages to npm), the MCP server runs locally from the compiled monorepo:

### Requisitos
- **Node.js:** `>= 22.12.0` (verificado con Node `v24.11.0`)
- **pnpm:** `>= 10.0.0` (`pnpm@10.28.0`)

### Pasos (Windows PowerShell / macOS / Linux)
```bash
git clone https://github.com/viniciorm/librecue.git
cd librecue
pnpm install
pnpm run build
```

Esto genera:
- El ejecutable MCP ESM en `packages/mcp-server/dist/index.js`
- La aplicación web servida localmente por el puente en `apps/web/dist/web/`
- El archivo autónomo offline en `apps/web/dist/standalone/librecue.html`

### Rutas de ejemplo para `<ABSOLUTE_PATH_TO_REPO>`
- **Windows:** `C:\\Users\\<usuario>\\Documents\\GitHub\\librecue\\packages\\mcp-server\\dist\\index.js`
- **macOS:** `/Users/<usuario>/librecue/packages/mcp-server/dist/index.js`
- **Linux:** `/home/<usuario>/librecue/packages/mcp-server/dist/index.js`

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
| **OpenAI Codex (Desktop & CLI)** | **Verificada** | Validada en sesión interactiva real de `OpenAI.Codex v26.1201.5006.0` (`codex-cli 0.174.0-alpha.17`) coexistiendo en modo Líder/Proxy (`127.0.0.1:43110`) con Google Antigravity y navegador (`connectedBrowserClients: 1`): lectura de los 5 bloques de `proj-b7f393f8-f55` (`01:46`) y cambio de `scrollSpeedPxPerSec` (`28` → `30 px/s`, rev. `2026-12-21T20:42:54.710Z`). | Segundo cliente asistente verificado extremo a extremo sobre el mismo almacén `~/.openprompter` y Junction `~/.codex/skills/openprompter`. |
| **Clientes remotos en la nube sin puente local** | **No compatible por diseño** | Política `MCP_SECURITY_POLICY.defaultBindHost = "127.0.0.1"`. | Por privacidad local-first, el servidor MCP no expone túneles públicos; para asistentes web en la nube se utiliza la **Agent Skill sin MCP** (importación Markdown/JSON en `openprompter.html`). |

---

## 4. Guía Paso a Paso para Probar la Integración desde OpenAI Codex

Cuando tengas instalado **OpenAI Codex CLI** (`npm install -g @openai/codex` o binario oficial `codex`), puedes conectar Codex al mismo almacén canónico `~/.openprompter/projects/` (incluso en paralelo con Antigravity gracias al coordinador **Líder/Proxy** en `127.0.0.1:43110`):

### Opción A — Registro rápido por CLI de Codex
En **PowerShell (Windows)**:
```powershell
codex mcp add openprompter --env OPENPROMPTER_BIND_HOST=127.0.0.1 --env OPENPROMPTER_PORT=43110 -- node "<ABSOLUTE_PATH_TO_REPO>\packages\mcp-server\dist\index.js"
```

En **macOS / Linux**:
```bash
codex mcp add openprompter --env OPENPROMPTER_BIND_HOST=127.0.0.1 --env OPENPROMPTER_PORT=43110 -- node "/ruta/absoluta/a/openprompter/packages/mcp-server/dist/index.js"
```

### Opción B — Configuración declarativa en `~/.codex/config.toml` (Windows: `%USERPROFILE%\.codex\config.toml`)
```toml
[mcp_servers.openprompter]
command = "node"
args = ["<ABSOLUTE_PATH_TO_REPO>/packages/mcp-server/dist/index.js"]

[mcp_servers.openprompter.env]
OPENPROMPTER_BIND_HOST = "127.0.0.1"
OPENPROMPTER_PORT = "43110"
```

### Activar también la Agent Skill portable en Codex
- Si ejecutas `codex` **dentro de este repositorio**, Codex puede leer directamente `skills/openprompter/SKILL.md`.
- Para habilitarla globalmente en cualquier carpeta de trabajo de Codex, copia la carpeta `skills/openprompter` a `~/.codex/skills/openprompter` (en Windows: `%USERPROFILE%\.codex\skills\openprompter\SKILL.md`).

### Verificación rápida en Codex
1. Comprobar que el servidor aparece registrado:
   ```bash
   codex mcp list
   ```
2. Iniciar `codex` y enviar el siguiente prompt de prueba real sobre el proyecto existente:
   > *"Usa las herramientas MCP de openprompter para listar los proyectos disponibles, inspeccionar «Presentación de OpenPrompter», estimar su duración actual y añadir un bloque final breve de cierre de 15 segundos sin activar dispositivos."*

---

## 5. Instalación y Uso de la Agent Skill Portable (`skills/openprompter/SKILL.md`)

La Skill [`skills/openprompter/SKILL.md`](../skills/openprompter/SKILL.md) sigue el estándar abierto **Agent Skills (`agentskills.io`)** y funciona tanto en conjunto con `@openprompter/mcp-server` como de manera completamente independiente (generando JSON `openprompter.project.v1` o Markdown estructurado listo para pegar en `openprompter.html`):

- **Google Antigravity (Verificada):** Autodescubierta en este repositorio mediante [`.agents/skills.json`](../.agents/skills.json); para instalarla globalmente, vincular `skills/openprompter` dentro de `~/.gemini/config/skills/openprompter`.
- **OpenAI Codex Desktop & CLI (Verificada):** Disponible dentro del repositorio en `skills/openprompter/SKILL.md` o globalmente mediante Junction/copia en `~/.codex/skills/openprompter` (Windows: `New-Item -ItemType Junction -Path "$HOME\.codex\skills\openprompter" -Target "<REPO>\skills\openprompter"`).
- **Claude Code / Cursor / VS Code (Documentada):** Copiar o enlazar `skills/openprompter/SKILL.md` en `.claude/skills/openprompter/SKILL.md` o referenciarla en las reglas del proyecto.
- **Asistentes Web sin MCP (ChatGPT Web, Claude Web, Gemini Web):** Adjuntar `skills/openprompter/SKILL.md` en la conversación o usar el botón **«Pegar guion / IA → Copiar prompt sugerido»** dentro de `openprompter.html`.

---

## 6. Gestión de Sesiones, Revocación y Controles de Seguridad

1. **`stdio` limpio y aislado:** Todo registro operativo va a `process.stderr`; `stdout` transporta únicamente mensajes JSON-RPC 2.0.
2. **Loopback exclusivo (`127.0.0.1`) y sesiones revocables (`BUG-002`):** El servidor rechaza arrancar fuera de `127.0.0.1`, valida `Host` (DNS Rebinding) y `Origin` (CSRF), mantiene `~/.openprompter/bridge.secret` (`0600` / `icacls`) confinado al servidor Node y emite credenciales de sesión hasheadas (`SHA-256`) en `sessions.json` mediante `#pairCode` y `wsTicket` de un solo uso.
   - **Revocar sesión actual desde el navegador:** Botón **`✕ Desconectar`** en la barra superior.
   - **Rotar secreto maestro y revocar todas las sesiones por CLI:** `node packages/mcp-server/dist/index.js --revoke-sessions`
   - **Generar URL manual de emparejamiento por CLI:** `node packages/mcp-server/dist/index.js --print-pair-url`
3. **Control humano obligatorio y protección durante grabación:** Ninguna herramienta MCP activa `getUserMedia`, inicia `MediaRecorder` ni puede alterar sin confirmación explícita el texto que el usuario está leyendo durante una grabación activa (`recording` / `countdown`).
