# Estado del Proyecto — LibreCue

- **Última actualización:** 2026-12-23
- **Fase actual:** **Public Beta `v0.2.2` activa y estable en `main` (`https://viniciorm.github.io/librecue/`)** · **Fase 3 (`D1` + `D2` + `D3`) implementada y verificada en rama aislada `feat/phase-3-screen-pip-captions`** (`D4` no iniciado hasta aprobación; pendiente validación física conjunta de `D1 + D2 + D3`).
- **Versiones y respaldos preservados:**
  - Respaldo privado íntegro pre-migración (`v0.1.0` `139B8C28...` y `v0.2.0` `CF2DC346...`) verificado fuera del repositorio público.
  - `v0.2.1` (**LibreCue Public Beta inicial** — `librecue.html` `7A0D8AB4...`, preservado en GitHub Releases).
  - `v0.2.2` (**LibreCue Public Beta actualizada** — aprobada manualmente por Vinicio con `BUG-003`, `BUG-004` y `UX-004`).
- **Versión pública en `main`:** `0.2.2` (el desarrollo de **Fase 3** continúa en la rama independiente `feat/phase-3-screen-pip-captions`).
- **Visibilidad del repositorio:** Público (`https://github.com/viniciorm/librecue` · GitHub Pages: `https://viniciorm.github.io/librecue/`)

---

## 1. Matriz Verificable de Entregables (Fases 0, 1 y 2)

| Componente / Entregable | Fase | Estado actual | Evidencia verificable |
| :--- | :---: | :--- | :--- |
| Auditoría completa de `CulturaGO-Teleprompter-D1.html` | Fase 0 | **Completado** | `docs/HTML_AUDIT.md` (original intacto en disco local y excluido en `.gitignore`) |
| Gestión de proyectos independientes y plantillas ES/EN | Fase 1 | **Verificado (`v0.1.0`)** | `packages/core/src/templates.ts`, `packages/core/test/core.test.ts` y `tests/e2e/phase1.spec.ts` |
| Bloques dinámicos (crear, renombrar, editar, duplicar, eliminar, reordenar) | Fase 1 | **Verificado (`v0.1.0`)** | `packages/core/src/project-ops.ts`, pruebas unitarias y E2E con persistencia tras recarga |
| Formato de intercambio `openprompter.project.v1` + Markdown/Texto + Flujo IA sin MCP | Fase 1 / 2 | **Verificado** | `docs/EXCHANGE_FORMAT.md`, `packages/core/src/importers.ts`, prueba E2E de intercambio Web ↔ `file://` y neutralización XSS |
| Teleprompter sin cámara (velocidad, tamaño, interlineado, ancho, espejo H/V, guía, pantalla completa, Wake Lock, ajuste manual sin saltos, atajos) | Fase 1 | **Verificado (`v0.1.0`)** | `apps/web/src/teleprompter-engine.ts` y prueba E2E comprobando `0` llamadas a `getUserMedia` |
| Grabación (`video`, `audio`, `silent`), selección de cámara/micrófono, vúmetro Web Audio, aspectos + recorte sin deformación, cuenta regresiva cancelable | Fase 1 | **Verificado (`v0.1.0`)** | `apps/web/src/recorder-engine.ts` (`0` cambios en Fase 2) y pruebas E2E de captura y reproducción |
| Diagnóstico transparente (`Solicitado` vs. `Sensor físico real` vs. `Salida efectiva`) + alerta de reescalado | Fase 1 | **Verificado (`v0.1.0`)** | `buildMediaDiagnostics` en `@openprompter/core` + prueba E2E verificando `upscale-warning` |
| Aislamiento de audio en vivo sin monitoreo por parlantes (`BUG-001`) + liberación al detener/cancelar | Fase 1 | **Verificado (Cerrado)** | Validado manualmente con hardware físico + prueba E2E `BUG-001 regression` |
| Lectura pegada al borde superior de cámara, guía ajustable, modo compacto y barra inferior plegable sin saltos (`UX-001`) | Fase 1 | **Verificado (`v0.1.0`)** | `ADR-011`, prueba E2E `UX-001 regression` (`0 px` de salto y persistencia) |
| Modos de lectura adaptativos (`Automático`, `Estándar`, `Notebook` `< 20 px`, `Celular`, `Escritorio`, `Teleprompter físico`) (`UX-002`) | Fase 1 | **Verificado (`v0.1.0`)** | `ADR-012`, `packages/core/src/layout-profiles.ts`, primera línea hablada a `10.0 px` del borde superior en `Notebook` |
| **Lectura continua sin interrupciones (`UX-003`)**: ocultar por defecto títulos (`showBlockTitles: false`) y notas escénicas (`showBlockNotes: false`) con `0 px` ocupados, cambio en vivo conservando posición lógica y exclusión de títulos/notas del conteo de palabras | Fase 2 | **Verificado** | `ADR-013`, `apps/web/src/app.ts`, `packages/core/test/core.test.ts` y `tests/e2e/phase2.spec.ts` |
| **Servidor MCP `@openprompter/mcp-server` (`stdio`)** con 17 herramientas validadas por Zod v4 (`inputSchema` + `outputSchema`), bloqueo de modificaciones del guion durante grabaciones activas y almacén canónico atómico `~/.openprompter/projects/*.json` | Fase 2 | **Verificado** | `ADR-014`, `ADR-016`, `packages/mcp-server/src/server.ts`, `packages/mcp-server/src/store.ts` y `packages/mcp-server/test/mcp-server.test.ts` |
| **Puente loopback `127.0.0.1` con sesiones revocables persistentes (`BUG-002`) y `ws-minimal.ts` RFC 6455 endurecido** (`bridge.secret` restringido en servidor + `sessions.json` con hashes `SHA-256` + `#pairCode` y `wsTicket` de un solo uso, reconexión automática tras reinicios MCP sin recargar ni cortar `MediaRecorder`, cola offline *fast-forward*, 5 estados UI y resolución explícita de conflictos) | Fase 2 | **Verificado** | `ADR-015`, `ADR-016`, `ADR-017`, `packages/mcp-server/src/auth.ts`, `packages/mcp-server/src/bridge.ts`, `apps/web/src/app.ts` y `tests/e2e/phase2.spec.ts` |
| **Agent Skill portable (`skills/openprompter/SKILL.md`)** + configuraciones para 6 clientes + **Demostraciones reales extremo a extremo en Google Antigravity y OpenAI Codex** | Fase 2 | **Verificado en Antigravity y Codex** | `.agents/skills.json`, `~/.codex/skills/openprompter`, `integrations/`, proyecto real `proj-b7f393f8-f55` (*«Presentación de OpenPrompter»*) sincronizado simultáneamente entre Antigravity, Codex y navegador (`connectedBrowserClients: 1`) |
| **Controles proporcionales de lectura y Modo ensayo antes de grabar (`BUG-003`, `BUG-004`, `UX-004`)** | Public Beta `v0.2.2` | **Verificado, publicado en `main` e integrado con `D1 + D2` en Fase 3** | `apps/web/src/app.ts`, `tests/e2e/hotfix-v022-reading-controls.spec.ts` (`0` llamadas a `MediaRecorder.start` durante ensayo) |
| Archivo único autónomo `librecue.html` (`0` CDNs, offline `file://`, `0` conexiones automáticas al puente MCP) | Fase 1 / 2 / `v0.2.2` / Fase 3 | **Verificado** | `scripts/verify-singlefile.mjs` + pruebas Playwright `file://` verificando `0` solicitudes a `127.0.0.1` ni al exterior |
| **Fase 3 `D1` — Grabación de pantalla (`screen_cam`, `screen_mic`, `screen_only` + audio de sistema opcional, adaptado a Modo ensayo `UX-004`)** | Fase 3 | **Implementado en rama `feat/phase-3-screen-pip-captions` (Pendiente validación física conjunta y FPS en segundo plano)** | `apps/web/src/recorder-engine.ts`, `tests/e2e/phase3-d1.spec.ts` y `docs/PHASE3_D1_D2_MANUAL_VALIDATION.md` |
| **Fase 3 `D2` — Cámara flotante configurable (`circle` / `rounded_rect`, 4 esquinas, 3 tamaños + `custom`, márgenes, ocultar/mover en vivo en ensayo y grabación sin cortar `MediaRecorder`, espejo independiente vista previa vs. grabación, MCP y `librecue.html`)** | Fase 3 | **Implementado en rama `feat/phase-3-screen-pip-captions` (Pendiente validación física conjunta)** | `packages/core/src/dimensions.ts`, `apps/web/src/recorder-engine.ts`, `apps/web/src/app.ts`, `tests/e2e/phase3-d2.spec.ts` |
| **Fase 3 `D3` — Teleprompter flotante para demostraciones (`Document PiP` + ventana compacta alternativa, motor único `TeleprompterEngine` sincronizado incluso con pestaña principal en segundo plano, controles `−/+`, `A−/A+`, `Modo ensayo` `UX-004`, aviso de captura `monitor` y soporte offline `librecue.html`)** | Fase 3 | **Implementado y verificado en `feat/phase-3-screen-pip-captions`** | `apps/web/src/floating-teleprompter.ts`, `apps/web/src/teleprompter-engine.ts`, `tests/e2e/phase3-d3.spec.ts` (`3/3` PASS) |
| Subtítulos SRT/VTT guiados por lectura (`D4`) y biblioteca local multi-toma | Fase 3 | **Pendiente (No iniciado hasta aprobación de `D3`)** | Registrado en `ROADMAP.md` |

---

## 2. Matriz de Integraciones MCP (Evidencia Verificable vs. Documentada)

Cumpliendo la regla de veracidad basada en evidencia (`AGENTS.md`), se diferencia estrictamente lo probado en ejecución real frente a lo documentado:

| Cliente / Asistente | Archivo de configuración | Estado real | Evidencia |
| :--- | :--- | :--- | :--- |
| **Google Antigravity** | `integrations/antigravity/mcp_config.json` + `.agents/skills.json` | **Integración verificada** | Descubrimiento real de las 17 herramientas MCP y de la Skill `openprompter`; ejecución real del flujo completo (*«Presentación de OpenPrompter»*, `proj-b7f393f8-f55`, 4 bloques, 198 palabras / `01:35`, `Notebook`, `9:16` `1080p` `30 FPS`, lectura compacta, `UX-003`) y sincronización WebSocket activa con el navegador (`connectedBrowserClients: 1`, `state: "idle"`). |
| **Cliente oficial MCP SDK (`stdio`)** | `@modelcontextprotocol/client` (`StdioClientTransport` + `InMemoryTransport`) | **Integración verificada** | Suite automatizada `packages/mcp-server/test/mcp-server.test.ts` (proceso hijo Node real por `stdio`, coexistencia Líder/Proxy, edición con navegador cerrado, conflictos `expectedUpdatedAt` y rechazo de ataques de seguridad). |
| **Cursor** | `integrations/cursor/mcp.json` | **Documentada / Pendiente de prueba interactiva** | Binario detectado en el equipo, esquema `mcpServers` oficial preparado; no se invocó sesión interactiva del IDE propietario desde CI. |
| **VS Code (GitHub Copilot Agent Mode)** | `integrations/vscode/mcp.json` | **Documentada / Pendiente de prueba interactiva** | Binario detectado en el equipo, esquema `servers` (`type: "stdio"`) oficial preparado; pendiente de prueba manual interactiva. |
| **Claude Code** | `integrations/claude-code/.mcp.json` | **Documentada / Pendiente de pruebas** | CLI `claude` no instalado en la máquina de desarrollo actual; configuración oficial preparada. |
| **Claude Desktop** | `integrations/claude-desktop/claude_desktop_config.json` | **Documentada / Pendiente de pruebas** | Configuración oficial preparada; pendiente de validación manual en cliente de escritorio. |
| **OpenAI Codex (Desktop App + CLI)** | `integrations/codex/config.toml` (`~/.codex/config.toml` + `~/.codex/skills/openprompter`) | **Integración verificada** | Validada manualmente en sesión interactiva real de Codex coexistiendo en modo Líder/Proxy (`127.0.0.1:43110`) con Google Antigravity y el navegador abierto (`connectedBrowserClients: 1`): lectura de los 5 bloques (`01:46`) y actualización de `scrollSpeedPxPerSec` de `28` → `30 px/s` conservando `Notebook` (rev. `2026-12-21T20:42:54.710Z`, confirmada en vivo desde Antigravity). |
| **Clientes remotos / Cloud sin acceso local** | N/A (`127.0.0.1` exclusivo) | **No compatible con MCP local (compatible vía Skill / JSON / Markdown)** | Por diseño de seguridad local-first el servidor no expone puertos a Internet; estos asistentes usan `skills/openprompter/SKILL.md` para generar archivos importables en `openprompter.html`. |

---

## 3. Conteo Exacto de Pruebas Automatizadas y Matriz de Compatibilidad (Cierre Fase 2)

- **Linter / Formato (`Biome`):** **PASS (`0` errores, `0` advertencias en 42 archivos TypeScript/CSS/JSON).**
- **Verificación estricta de tipos (`TypeScript 7`, 3 paquetes):** **PASS (`@openprompter/core`, `@openprompter/mcp-server`, `@openprompter/web`).**
- **Pruebas unitarias y de integración MCP (`Vitest`):** **23 ejecutadas · 23 aprobadas · 0 omitidas · 0 fallidas** (`16` en `packages/core/test/core.test.ts` + `7` suites integrales en `packages/mcp-server/test/mcp-server.test.ts`, incluyendo persistencia/revocación de sesiones entre reinicios `BUG-002`, bloqueo durante grabación, conflicto de borrador sucio e invariantes RFC 6455).
- **Auditoría del HTML autónomo (`scripts/verify-singlefile.mjs`):** **PASS** (`267.39 KB` / `71.06 KB` gzip, `0` referencias externas, `0` menciones heredadas).
- **Matriz E2E (`Playwright`, 7 entornos × 17 especificaciones = 119 casos totales):** **95 ejecutadas y aprobadas · 24 omitidas · 0 fallidas.** *(Las 24 pruebas omitidas corresponden exclusivamente a las 8 especificaciones que requieren captura multimedia sintética exclusiva de Chromium en `firefox-desktop`, `webkit-desktop` y `mobile-ios` —8 × 3 = 24—; jamás se contabilizan como aprobadas).*

| Plataforma / Navegador | Motor probado | Proyectos, Bloques, `UX-003` e Import/Export | Sincronización MCP `127.0.0.1` y Frontera Humana | Modo Solo Teleprompter y `file://` Offline (`0` red / `0` MCP) | Captura Multimedia, `BUG-001`, Diagnóstico y Recuperación | Limitaciones pendientes de hardware físico |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Google Chrome (Escritorio)** | Binario real (`channel: "chrome"`) | **Verificado (PASS)** | **Verificado (PASS)** | **Verificado (PASS)** | **Verificado (PASS)** | Validado manualmente en notebook Windows por Vinicio (`BUG-001`, `UX-001`, `UX-002`, `UX-003`, `BUG-002` y bloqueo MCP en grabación activa). |
| **Microsoft Edge (Escritorio)** | Binario real (`channel: "msedge"`) | **Verificado (PASS)** | **Verificado (PASS)** | **Verificado (PASS)** | **Verificado (PASS)** | Automatizado sobre binario real de Edge con stream simulado. |
| **Mozilla Firefox (Escritorio)** | Gecko (`Playwright Firefox 162`) | **Verificado (PASS)** | **Verificado (PASS)** | **Verificado (PASS)** | **Parcial (Errores verificados; `MediaRecorder` omitido en CI)** | Requiere prueba manual con cámara/micrófono físico en Firefox. |
| **Safari (macOS)** | WebKit (`Playwright WebKit 27.2`) | **Verificado (PASS)** | **Verificado (PASS)** | **Verificado (PASS)** | **Parcial (Degradación verificada; `MediaRecorder` omitido en CI)** | Requiere validación manual en un Mac físico antes de lanzamiento público. |
| **Android (Chrome Móvil)** | Chromium Mobile Emulation (`Pixel 7`) | **Verificado (PASS)** | **Verificado (PASS)** | **Verificado (PASS)** | **Verificado (PASS)** | Requiere validación en teléfono Android físico antes de Fase 4. |
| **iOS (Safari iPhone)** | WebKit Mobile Emulation (`iPhone 14`) | **Verificado (PASS)** | **Verificado (PASS)** | **Verificado (PASS)** | **Omitido en CI (sin stream sintético WebKit)** | Requiere validación en iPhone físico antes de Fase 4. |

---

## 4. Registro de Aceptación Manual de Fase 2

| Hito / Prueba de Aceptación | Estado | Evidencia verificable |
| :--- | :--- | :--- |
| **Demostración real extremo a extremo desde Google Antigravity** (`Presentación de OpenPrompter`, `proj-b7f393f8-f55`, `Notebook`, `9:16` `1080p` `30 FPS`, lectura compacta y `UX-003`) | **Aprobado manualmente** | Creado exclusivamente por MCP sin activar cámara/micrófono automáticamente (`state: "idle"`). |
| **Sincronización en vivo MCP → Navegador sin recargar** (inserción del 5.º bloque `blk-b260fa50-50a`) | **Aprobado manualmente** | Aparición inmediata del 5.º bloque y duración `01:46` en la pestaña abierta en `127.0.0.1:43110`. |
| **`BUG-002` — Persistencia de sesiones revocables y sincronización Navegador → MCP tras reconexión** | **Validado y Cerrado** | Edición manual en navegador (*«Construyamos juntos.»*, rev. `2026-12-21T19:12:26.291Z`) preservada sin pérdida y leída vía MCP (`bridgeConnected: true`, `hasUnsyncedLocalEdits: false`). |
| **Protección del guion hablado durante grabación activa con cámara física** (`1280×720` @ `30 FPS`, `elapsedSeconds: 26`) | **Aprobado manualmente** | Intento de `update_script` sobre `blk-51f9a92f-3f4` rechazado con `[CONFLICT]` por el servidor MCP; texto en pantalla y revisión `2026-12-21T19:12:26.291Z` confirmados 100 % intactos. |
| **Integración y convivencia simultánea con OpenAI Codex** (`OpenAI.Codex v26.1201.5006.0` + `codex-cli 0.174.0-alpha.17`) | **Aprobado manualmente (Verificada)** | Ejecución interactiva real desde Codex sobre `proj-b7f393f8-f55` en paralelo con Antigravity y navegador (`connectedBrowserClients: 1`, `hasUnsyncedLocalEdits: false`): lectura de 5 bloques (`01:46`) y ajuste de `scrollSpeedPxPerSec` de `28` → `30 px/s` (rev. `2026-12-21T20:42:54.710Z` confirmada cruzadamente desde Antigravity). |

---

## 5. Pendientes Obligatorios Previos al Lanzamiento Público

1. **Pruebas reales en clientes MCP adicionales:** Validar interactivamente las integraciones documentadas en **Claude Code**, **Claude Desktop**, **Cursor** y **VS Code**.
2. **Validación en hardware móvil y Apple físico:** Ejecutar pruebas manuales de cámara, micrófono, `Wake Lock`, `Fullscreen` y almacenamiento sobre dispositivos físicos **Android**, **iOS** y **macOS**.
3. **Revisión independiente de seguridad MCP:** Auditoría externa del servidor `@openprompter/mcp-server`, `ws-minimal.ts` y `BridgeAuthManager` antes de abrir el repositorio o publicar paquetes en npm.
4. **Confirmación visual final de `UX-003` en toma completa:** Validación visual de principio a fin durante una grabación completa hablada con lectura continua.
5. **Definición del nombre definitivo del producto:** Decisión final entre `OpenPrompter` y `LibreCue` antes del despliegue público y publicación en npm (Fase 4).

---

## 6. Decisiones Vigentes para Siguientes Fases

1. **Repositorio privado y sin publicación npm todavía:** Ambos se mantienen privados/locales hasta completar la Fase 3 y los 5 pendientes previos al lanzamiento público.
2. **Privacidad y control humano inquebrantables:** Ninguna herramienta MCP ni mensaje WebSocket puede invocar `getUserMedia`, iniciar `MediaRecorder` ni alterar el texto hablado durante una grabación activa sin confirmación explícita del usuario.
3. **Fase 3 sin código iniciado:** En espera de revisión y aprobación de la propuesta técnica (grabación de pantalla, cámara flotante, teleprompter para demos de software y subtítulos).
