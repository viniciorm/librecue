# Estado del Proyecto — OpenPrompter

- **Última actualización:** 2026-12-21
- **Fase actual:** **Fase 1 completada (Teleprompter genérico, grabación transparente y `openprompter.html` autónomo)** en rama `feat/phase-1-teleprompter` — En espera de revisión de Pull Request y autorización para iniciar Fase 2.
- **Versión:** `0.2.0-phase1` (Pre-release privado)
- **Visibilidad del repositorio:** Privado (`https://github.com/viniciorm/openprompter`)

---

## 1. Matriz Verificable de Entregables (Fases 0 y 1)

| Componente / Entregable | Fase | Estado actual | Evidencia verificable |
| :--- | :---: | :--- | :--- |
| Auditoría completa de `CulturaGO-Teleprompter-D1.html` | Fase 0 | **Completado** | `docs/HTML_AUDIT.md` (original intacto en disco local y excluido en `.gitignore`) |
| Gestión de proyectos independientes y plantillas ES/EN | Fase 1 | **Verificado** | `packages/core/src/templates.ts`, `packages/core/test/core.test.ts` y `tests/e2e/phase1.spec.ts` |
| Bloques dinámicos (crear, renombrar, editar, duplicar, eliminar, reordenar) | Fase 1 | **Verificado** | `packages/core/src/project-ops.ts`, pruebas unitarias y E2E con persistencia tras recarga |
| Formato de intercambio `openprompter.project.v1` + Markdown/Texto + Flujo IA sin MCP | Fase 1 | **Verificado** | `docs/EXCHANGE_FORMAT.md`, `packages/core/src/importers.ts`, prueba E2E de intercambio Web ↔ `file://` y neutralización XSS |
| Teleprompter sin cámara (velocidad, tamaño, interlineado, ancho, espejo H/V, guía, pantalla completa, Wake Lock, ajuste manual sin saltos, atajos) | Fase 1 | **Verificado** | `apps/web/src/teleprompter-engine.ts` y prueba E2E comprobando `0` llamadas a `getUserMedia` |
| Grabación (`video`, `audio`, `silent`), selección de cámara/micrófono, vúmetro Web Audio, aspectos + recorte sin deformación, cuenta regresiva cancelable | Fase 1 | **Verificado** | `apps/web/src/recorder-engine.ts` y pruebas E2E de captura y reproducción en `<video>` y `<audio>` |
| Diagnóstico transparente (`Solicitado` vs. `Sensor físico real` vs. `Salida efectiva`) + alerta de reescalado | Fase 1 | **Verificado** | `buildMediaDiagnostics` en `@openprompter/core` + prueba E2E verificando `upscale-warning` |
| Aislamiento de audio en vivo sin monitoreo por parlantes (`BUG-001`) + liberación al detener/cancelar | Fase 1 | **Verificado (Cerrado)** | Validado manualmente con hardware físico + prueba E2E `BUG-001 regression` |
| Lectura pegada al borde superior de cámara, guía ajustable, modo compacto y barra inferior plegable sin saltos (`UX-001`) | Fase 1 | **Verificado** | `ADR-011`, prueba E2E `UX-001 regression` (`0 px` de salto, `<= 12 px` bajo tira superior y persistencia) |
| Modos de lectura adaptativos (`Automático`, `Estándar`, `Notebook` `< 20 px`, `Celular` vertical/horizontal, `Escritorio`, `Teleprompter físico`), perfiles dispositivo/proyecto y parámetros MCP/IA (`UX-002`) | Fase 1 | **Verificado** | `ADR-012`, `packages/core/src/layout-profiles.ts`, primera línea hablada a `10.0 px` del borde superior en `Notebook`, continuidad lógica por párrafo y pruebas E2E multi-navegador |
| Recuperación de grabación interrumpida con verificación real de reproducibilidad (`verifyMediaBlobPlayable`) y confirmación explícita de guardado | Fase 1 | **Verificado** | `apps/web/src/storage.ts` y prueba E2E de recarga abrupta en mitad de grabación |
| Archivo único autónomo `openprompter.html` (`~238 KB` / `~64 KB` gzip, 0 CDNs, offline `file://`) + descarga desde Web | Fase 1 | **Verificado** | `scripts/verify-singlefile.mjs` + prueba Playwright `context.setOffline(true)` sobre `file://` con `0` solicitudes externas |
| Internacionalización Español / Inglés persistente | Fase 1 | **Verificado** | `apps/web/src/i18n.ts` + prueba E2E de cambio de idioma |
| Servidor MCP operativo (`@openprompter/mcp-server`) y puente `127.0.0.1` | Fase 2 | **Pendiente** | Contratos en `packages/mcp-server/src/contracts.ts` y diseño en `docs/MCP_DESIGN.md` |
| Biblioteca histórica multi-toma, subtítulos SRT/VTT, grabación de pantalla, PiP | Fase 3 | **Postergado** | Registrado en `ROADMAP.md` |

---

## 2. Matriz de Compatibilidad Real y Conteo Exacto de Pruebas (Cierre `UX-002`)

- **Pruebas unitarias (`Vitest`, `@openprompter/core`):** **15 ejecutadas · 15 aprobadas · 0 omitidas · 0 fallidas.**
- **Matriz E2E (`Playwright`, 7 entornos × 13 especificaciones = 91 casos totales):** **73 ejecutadas y aprobadas · 18 omitidas · 0 fallidas.** *(Las 18 pruebas omitidas corresponden exclusivamente a las 6 pruebas de captura multimedia `MediaRecorder` con stream de hardware sintético en `firefox-desktop`, `webkit-desktop` y `mobile-ios` —6 × 3 = 18—, dado que los flags `--use-fake-device-for-media-stream` son exclusivos del motor Chromium en automatización headless; nunca se contabilizan como aprobadas).*

Se distingue explícitamente entre **ejecución automatizada real sobre binarios/motores**, **dispositivos multimedia simulados** y **hardware físico no disponible en el entorno de pruebas**:

| Plataforma / Navegador | Motor probado | Proyectos, Bloques, Import/Export e i18n | Modo Solo Teleprompter y `file://` Offline (0 red) | Captura Multimedia, Vúmetro, Diagnóstico y Recuperación | Tipo de evidencia / Limitaciones no comprobadas aún |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Google Chrome (Escritorio)** | Binario real instalado (`channel: "chrome"`) | **Verificado (PASS)** | **Verificado (PASS)** (`IndexedDB` activo en `http://` y `file://`) | **Verificado (PASS)** (`video/webm;codecs=vp9,opus`, audio y solo video reproducibles, recuperación verificada) | Automatizado con stream de hardware simulado de Chromium (`fake_device_0`). Pendiente prueba manual con webcam 4K física. |
| **Microsoft Edge (Escritorio)** | Binario real instalado (`channel: "msedge"`) | **Verificado (PASS)** | **Verificado (PASS)** | **Verificado (PASS)** (mismos 3 modos, diagnóstico de sensor y recuperación tras recarga) | Automatizado sobre binario real de Edge en Windows con dispositivos simulados. |
| **Mozilla Firefox (Escritorio)** | Gecko (`Playwright Firefox 162`) | **Verificado (PASS)** | **Verificado (PASS)** (`file://` offline operativo; manejo limpio de permisos denegados) | **Parcial (Manejo de errores verificado)** | Gecko en modo headless CI no expone los mismos flags Chromium de stream sintético para `MediaRecorder` completo; requiere validación manual con cámara/micrófono físico. |
| **Safari (macOS)** | WebKit (`Playwright WebKit 27.2`) | **Verificado (PASS)** | **Verificado (PASS)** (`file://` offline y degradación elegante verificada) | **Parcial (Degradación y errores verificados)** | Probado sobre motor WebKit en Windows; el contenedor `video/mp4` nativo de Safari macOS y hojas de permisos del sistema requieren prueba manual en un Mac físico. |
| **Android (Chrome Móvil)** | Chromium Mobile Emulation (`Pixel 7`, táctil, `390–412 px`) | **Verificado (PASS)** | **Verificado (PASS)** | **Verificado (PASS)** (sensor vertical `1080×1920` detectado sin reescalado, grabación y recuperación OK) | Emulación móvil automatizada con stream simulado. No se ha probado físicamente la apertura desde visores `content://` de WhatsApp en un teléfono Android real (documentada la alternativa HTTPS/PWA). |
| **iOS (Safari iPhone)** | WebKit Mobile Emulation (`iPhone 14`, táctil, `390×844`) | **Verificado (PASS)** | **Verificado (PASS)** | **No verificado en hardware real** | Emulación WebKit iOS verificada para UI adaptable, teleprompter offline y permisos denegados. Cámara frontal física, `Wake Lock` en iOS real y `MediaRecorder` MP4/AAC requieren iPhone físico. |

---

## 3. Decisiones Vigentes y Pendientes para Siguientes Fases

1. **Nombre provisional conservado:** Se mantiene `OpenPrompter` y el repositorio privado `viniciorm/openprompter`; `LibreCue` queda registrado como candidato preferente para evaluar antes del lanzamiento público en Fase 4.
2. **UI sin framework confirmada:** La arquitectura modular en TypeScript puro demostró alta mantenibilidad y excelente rendimiento de scroll/canvas sin requerir Preact.
3. **Biblioteca multi-toma:** Postergada para Fase 3; en Fase 1 se conserva y protege la toma activa/reciente con confirmación explícita de guardado.
