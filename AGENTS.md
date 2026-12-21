# Guía Operativa para Agentes de IA (`AGENTS.md`)

Este documento define las reglas técnicas, restricciones arquitectónicas y estándares de verificación que todo agente de codificación (Google Antigravity, Claude Code, OpenAI Codex, Cursor, GitHub Copilot u otros) **debe cumplir sin excepción** al trabajar en este repositorio.

---

## 1. Reglas Inquebrantables del Proyecto

1. **Cero referencias o datos heredados de TRAMA / CulturaGO / Stellar:**
   - El archivo local `CulturaGO-Teleprompter-D1.html` es solo referencia funcional local. **Jamás** debe eliminarse del disco local del autor, ni agregarse a Git, ni copiarse sus textos de pitch dentro de código, pruebas, plantillas o documentación pública.
2. **Base de código única para Web y HTML autónomo (`openprompter.html`):**
   - Toda funcionalidad esencial de teleprompter y grabación en `apps/web` debe compilar tanto en modo web modular (`dist/web/`) como en archivo único offline (`dist/standalone/openprompter.html`) sin CDNs, sin fuentes externas y sin llamadas remotas obligatorias.
   - Antes de dar por terminada cualquier tarea en `apps/web` o `packages/core`, ejecuta siempre `pnpm run verify` (que incluye `scripts/verify-singlefile.mjs`).
3. **Independencia respecto de IA y MCP:**
   - Ninguna función principal de lectura, edición, importación/exportación o grabación puede requerir claves API, conexión a Internet ni que `@openprompter/mcp-server` esté en ejecución.
4. **Frontera estricta de privacidad sobre Cámara y Micrófono:**
   - **Prohibido** exponer herramientas MCP, endpoints locales o mensajes WebSocket capaces de activar `getUserMedia` o iniciar `MediaRecorder` sin intervención física directa (`event.isTrusted === true`) del usuario en la interfaz del navegador.
   - **Prohibido** exponer herramientas MCP con acceso arbitrario a rutas del sistema de archivos o ejecución de comandos de shell.
5. **Veracidad basada en evidencia:**
   - Nunca declares una característica o integración con un cliente MCP como «implementada» o «verificada» en `README.md` o `docs/PROJECT_STATUS.md` sin pruebas automatizadas o evidencia reproducible que lo respalde.
6. **Transparencia en parámetros multimedia:**
   - La interfaz y los diagnósticos deben distinguir siempre entre resolución/FPS **solicitados** (`RecordingConfig`) y resolución/FPS **obtenidos realmente** del dispositivo (`MediaStreamTrack.getSettings()` / `videoWidth` × `videoHeight`).

---

## 2. Convenciones Técnicas y Comandos

- **Gestor de paquetes:** `pnpm` (`pnpm@10.28.0`). No generes `package-lock.json` ni `yarn.lock`.
- **Validación integral antes de cada commit:**
  ```bash
  pnpm run verify
  ```
- **Seguridad XSS:** Renderiza guiones y contenidos importados usando nodos DOM seguros (`textContent`, `replaceChildren`) y validación estricta con `zod` (`@openprompter/core`). Nunca inyectes entradas del usuario ni respuestas MCP mediante `innerHTML`.
- **Logs en servidor MCP (`stdio`):** En `packages/mcp-server`, `stdout` está reservado exclusivamente para mensajes JSON-RPC del protocolo MCP. Todo log operativo debe escribirse en `process.stderr`.
- **Red local:** Todo servidor o puente HTTP/WebSocket local debe enlazarse por defecto a `127.0.0.1` (nunca `0.0.0.0`) y validar `Host`, `Origin` y token de sesión.

---

## 3. Documentación Viva a Mantener Actualizada

Al cerrar cada entregable o cambio arquitectónico relevante, actualiza según corresponda:

- `docs/PROJECT_STATUS.md` (estado real y evidencias)
- `docs/DECISIONS.md` (nuevos ADRs o cambios de diseño)
- `docs/ARCHITECTURE.md` / `docs/MCP_DESIGN.md`
- `ROADMAP.md` y `CHANGELOG.md`
