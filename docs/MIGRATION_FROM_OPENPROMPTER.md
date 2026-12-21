# Guía de Migración: de OpenPrompter (`v0.1.0` / `v0.2.0`) a LibreCue (`v0.2.1+`)

A partir de la versión preliminar **`v0.2.1` (Public Beta)**, el proyecto adopta **`LibreCue`** como identidad definitiva (*"Your words. Your voice. Your freedom."* / *"Tus palabras. Tu voz. Tu libertad."*), mantendo al 100 % la compatibilidad con todos los proyectos, preferencias, tomas locales y sesiones MCP creadas durante las versiones internas `v0.1.0` y `v0.2.0`.

---

## 1. Qué Cambia y Qué se Conserva sin Pérdida de Datos

| Componente | Cambio visible en `v0.2.1` | Garantía de retrocompatibilidad |
| :--- | :--- | :--- |
| **Nombre del producto y repositorio** | **`LibreCue`** (`https://github.com/viniciorm/librecue`) | GitHub redirige enlaces si se accede tras el renombrado. Licencia **MIT** y autoría intactas. |
| **Archivo HTML autónomo offline** | **`librecue.html`** (`apps/web/dist/standalone/librecue.html`) | El botón *Descargar HTML offline* busca `./librecue.html` (con respaldo a `./openprompter.html`). |
| **Formato de intercambio JSON** | Exporta `.librecue.json` con sobre canónico `"format": "openprompter.project.v1"` | El importador de LibreCue valida tanto `"openprompter.project.v1"` como `"librecue.project.v1"`, garantizando intercambio bidireccional sin fricción con `v0.1.0` y `v0.2.0`. |
| **Proyectos, preferencias y grabaciones en navegador** | Sin pérdida ni necesidad de reimportar | Se conservan las claves internas de almacenamiento local (`IndexedDB` `openprompter_local_v1` y `localStorage` `openprompter.*`) para que ningún usuario pierda guiones, perfiles por dispositivo, tomas activas ni sesiones MCP emparejadas. |
| **Almacén canónico y sesiones del servidor MCP** | Nuevas instalaciones usan `~/.librecue/` (`LIBRECUE_DATA_DIR`, `LIBRECUE_PORT`, `LIBRECUE_BIND_HOST`) | Si en el equipo ya existe `~/.openprompter/` (y no existe `~/.librecue/`), el servidor MCP **detecta y reutiliza automáticamente `~/.openprompter/`** conservando todos los proyectos, `bridge.secret` y `sessions.json`. También siguen aceptándose las variables `OPENPROMPTER_*`. |
| **Identificadores internos del monorepo y herramientas MCP** | El servidor se anuncia como `name: "librecue"`, `version: "0.2.1"` y expone el binario `librecue-mcp` | Se conservan temporalmente los nombres internos de workspace (`@openprompter/core`, `@openprompter/mcp-server`, `@openprompter/web`), los **17 nombres exactos de herramientas MCP** y el alias `skills/openprompter/SKILL.md` junto a `skills/librecue/SKILL.md`. |

---

## 2. Si Ya Tenías Configurado el Servidor MCP en Antigravity o Codex

1. **No necesitas migrar tus proyectos locales:** al actualizar y ejecutar `pnpm run build`, el servidor seguirá leyendo automáticamente tu carpeta `~/.openprompter/projects/` existente y respetará tu sesión emparejada en `http://127.0.0.1:43110`.
2. **Si cambiaste el nombre de la carpeta local del repositorio** (por ejemplo, a `librecue`), actualiza únicamente la ruta a `packages/mcp-server/dist/index.js` en:
   - **Google Antigravity:** `~/.gemini/config/mcp_config.json`
   - **OpenAI Codex:** `~/.codex/config.toml` (y opcionalmente apunta el enlace simbólico de Skill a `skills/librecue`)
3. **Migración manual opcional de carpeta de datos (solo si deseas renombrar `~/.openprompter` a `~/.librecue`):**
   - Cierra tus asistentes MCP y mueve `~/.openprompter` a `~/.librecue` (`Move-Item "$HOME\.openprompter" "$HOME\.librecue"` en PowerShell o `mv ~/.openprompter ~/.librecue` en macOS/Linux). LibreCue detectará `~/.librecue` automáticamente en el siguiente arranque.
