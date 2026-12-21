# Registro de Decisiones Técnicas (ADR) — OpenPrompter

## ADR-001: Evaluación del nombre «OpenPrompter» y creación de repositorio privado provisional

- **Fecha:** 2026-12-21
- **Estado:** Aceptada provisionalmente para Fase 0 (Pendiente de decisión final de marca antes de publicación en Fase 4)
- **Contexto:** Se propuso el nombre provisional `OpenPrompter` y el repositorio `https://github.com/viniciorm/openprompter`. Se auditó disponibilidad en GitHub, npm y DNS/tiendas de aplicaciones.
- **Hallazgos verificados:**
  - **Disponible:** `github.com/viniciorm/openprompter`, paquete npm `openprompter`, scope/paquetes `openprompter-mcp` / `@openprompter/*`, y dominios DNS `openprompter.org`, `openprompter.dev` y `openprompter.io` (sin registros DNS activos).
  - **Colisiones de ecosistema detectadas:**
    1. **Open Prompter (`openprompter.app` / `lelanddutcher/open-prompter`, MIT, App Store iOS/macOS):** Aplicación nativa para ecosistema Apple con lectura Markdown, seguimiento por voz y grabación con cámara.
    2. **OpenPrompter (`openprompter.com`):** Base de datos web de prompts para IA.
    3. **OpenPromptr (`trsdn/OpenPromptr`):** Utilidad macOS para espejado de monitores físicos de teleprompter.
    4. Doce repositorios menores en GitHub (0–1 estrellas) con variantes del nombre `OpenPrompter`, ninguno con integración MCP.
- **Decisión:** Crear el repositorio **privado** `viniciorm/openprompter` para desarrollar las Fases 0–3 sin bloqueo técnico, dado que tanto el repositorio personal como el nombre en npm están libres y GitHub permite renombrar repositorios privados sin fricción antes del lanzamiento público. Presentar a Vinicio y ChatGPT las opciones de mantener `OpenPrompter` (bajo `openprompter.org` / `.dev`) o adoptar un nombre sin colisión comercial en Apple App Store (p. ej. `PromptStage`, `LibreCue` o `ScriptStage`, todos libres en npm y `.dev`).

---

## ADR-002: Compilación unificada para Aplicación Web y Archivo Único `openprompter.html`

- **Fecha:** 2026-12-21
- **Estado:** Aceptada
- **Contexto:** El producto exige una versión descargable en un único archivo `openprompter.html` 100 % autónoma (sin CDNs, sin servidores, compartible por correo o WhatsApp) además de la aplicación web pública, evitando mantener dos bases de código divergentes.
- **Alternativas evaluadas:**
  1. *Dos implementaciones separadas (Vanilla HTML manual + SPA React/Next.js):* Descartada por alto riesgo de divergencia funcional y doble costo de mantenimiento.
  2. *Next.js / Astro con exportación estática:* Descartada porque su sistema de hidratación y división de rutas no está diseñado para empaquetarse limpiamente en un único archivo HTML ejecutable vía `file://`.
  3. *Vite + `vite-plugin-singlefile` desde un único proyecto TypeScript (`apps/web`):* Permite generar tanto `dist/web/` (modular) como `dist/standalone/openprompter.html` (todo el JS, CSS, iconos SVG e i18n incrustados inline) con verificación automatizada en CI (`scripts/verify-singlefile.mjs`).
- **Decisión:** Adoptar **Vite + `vite-plugin-singlefile`** con doble modo de compilación (`--mode web` y `--mode singlefile`) y validación obligatoria en GitHub Actions.

---

## ADR-003: Minimalismo en la capa de interfaz de usuario

- **Fecha:** 2026-12-21
- **Estado:** Aceptada
- **Contexto:** Todo byte del runtime de UI se incrusta dentro de `openprompter.html`. Frameworks pesados incrementan innecesariamente el archivo descargable y la complejidad.
- **Decisión:** Mantener `@openprompter/core` libre de cualquier framework de UI y construir `apps/web` con TypeScript modular + CSS nativo (Custom Properties, sin Tailwind/CDN), utilizando manipulación DOM tipada o Preact (~4 KB) únicamente si la gestión declarativa de listas dinámicas de bloques aporta simplicidad neta en Fase 1, manteniendo el tamaño total de `openprompter.html` por debajo de 150 KB.

---

## ADR-004: Adopción del SDK oficial modular de MCP v2 (`@modelcontextprotocol/server`)

- **Fecha:** 2026-12-21
- **Estado:** Aceptada
- **Contexto:** El ecosistema TypeScript de Model Context Protocol evolucionó desde el paquete monolítico `@modelcontextprotocol/sdk` (rama v1.x, actualmente en mantenimiento) hacia paquetes modulares v2 (`@modelcontextprotocol/server` v2.6.0 y `@modelcontextprotocol/core` v2.6.0).
- **Decisión:** Utilizar `@modelcontextprotocol/server` (`^2.6.0`) junto con `zod` (`^4.0.0`), priorizando `stdio` como transporte predeterminado y evaluando Streamable HTTP exclusivamente sobre loopback autenticado (`127.0.0.1`).

---

## ADR-005: Sincronización de estado real entre MCP y Navegador mediante Puente Loopback (`127.0.0.1`)

- **Fecha:** 2026-12-21
- **Estado:** Aceptada
- **Contexto:** El servidor MCP (`stdio` en Node.js) y la aplicación web (sandbox del navegador) no comparten memoria ni acceso directo a `IndexedDB`.
- **Alternativas evaluadas:**
  1. *Herramientas MCP con estado simulado o aislado de la web:* Rechazada expresamente por los requisitos del proyecto.
  2. *File System Access API manual en cada sesión:* Rechazada por soporte incompleto en Firefox/Safari y fricción constante de permisos manuales.
  3. *Almacén local canónico (`~/.openprompter/`) + Puente HTTP/WebSocket local en `127.0.0.1` embebido en `@openprompter/mcp-server` que sirve la misma UI web en el mismo origen:* Permite operar tanto con el navegador cerrado como sincronizar cambios bidireccionales en vivo con el navegador abierto, en un Contexto Seguro (`http://127.0.0.1`) compatible con cámara/micrófono en todos los navegadores.
- **Decisión:** Implementar la alternativa 3 en Fase 2, protegida con validación estricta de `Host`, `Origin`, token efímero de 256 bits y elección Líder/Proxy para soportar múltiples clientes MCP simultáneos.

---

## ADR-006: Frontera inquebrantable de autorización humana para Cámara y Micrófono

- **Fecha:** 2026-12-21
- **Estado:** Aceptada
- **Decisión:** Ninguna herramienta MCP ni evento de red podrá activar `getUserMedia` ni iniciar `MediaRecorder`. El encendido de cámara/micrófono y el inicio de grabación requerirán siempre un evento de interfaz con `event.isTrusted === true` ejecutado por la persona usuaria.

---

## ADR-007: Persistencia resiliente en cascada y protección contra pérdida de grabaciones

- **Fecha:** 2026-12-21
- **Estado:** Aceptada
- **Decisión:**
  1. Implementar un adaptador de almacenamiento con degradación elegante (`IndexedDB` → `localStorage` → `Memoria + exportación JSON asistida`) para garantizar funcionamiento incluso bajo restricciones estrictas de `file://`.
  2. Persistir fragmentos (`chunks`) de `MediaRecorder` incrementalmente en `IndexedDB` cuando esté disponible en Fase 1, evitando pérdidas por agotamiento de RAM en tomas largas y permitiendo recuperación tras cierres accidentales.

---

## ADR-008: Portabilidad de Agent Skills bajo especificación abierta `agentskills.io`

- **Fecha:** 2026-12-21
- **Estado:** Aceptada
- **Decisión:** Estructurar `skills/openprompter/SKILL.md` siguiendo el estándar abierto `agentskills.io` (frontmatter YAML con `name`, `description`, `license`, `compatibility`, `metadata`), compatible de forma nativa con Google Antigravity, Claude Code, OpenAI Codex y asistentes compatibles, funcionando tanto con el servidor MCP como sin él (generación de guiones JSON/Markdown listos para importar en `openprompter.html`).

---

## ADR-009: Implementación de Fase 1 en TypeScript modular puro sin framework y verificación real de contenedores recuperados

- **Fecha:** 2026-12-21
- **Estado:** Aceptada e implementada en `feat/phase-1-teleprompter`
- **Contexto:** Tras aprobar Fase 0, se priorizó TypeScript modular sin framework (reservando Preact solo si resultaba indispensable) y se exigió no asumir que un clic en Descargar equivale a archivo guardado ni prometer recuperación de grabaciones sin comprobar que el contenedor multimedia es reproducible.
- **Decisiones técnicas aplicadas:**
  1. **Cero framework de UI:** Se implementó un helper DOM seguro contra XSS (`apps/web/src/dom.ts` basado exclusivamente en `createElement` y `textContent`) y actualización directa de nodos reactivos para cronómetro, vúmetro de micrófono y sliders tipográficos. Esto evitó conflictos entre Virtual DOM y `scrollTop` de alta frecuencia / `HTMLCanvasElement.captureStream()`, manteniendo `openprompter.html` en ~195 KB (~56 KB gzip, incluyendo `zod` completo embebido para validación offline).
  2. **Confirmación explícita de guardado de toma:** Dado que `<a download>` no notifica si el usuario canceló el diálogo del sistema operativo, el estado distingue `downloadTriggered` de `confirmedSaved`. Mientras `confirmedSaved === false`, se mantiene el aviso de toma pendiente, se solicita confirmación antes de sobrescribir con una nueva toma y se activa `beforeunload`.
  3. **Puerta de verificación de reproducibilidad (`verifyMediaBlobPlayable`):** Al reconstruir fragmentos de una grabación interrumpida desde `IndexedDB`, se carga el `Blob` en un elemento multimedia aislado verificando `loadedmetadata`, ausencia de `MediaError` y dimensiones válidas antes de presentarlo como grabación reproducible; si el contenedor quedó truncado/ilegible, se informa con honestidad ofreciendo descarga binaria para reparación externa o descarte explícito.
  4. **Nombre provisional:** Se conserva `OpenPrompter` durante Fase 1–3 y se registra `LibreCue` como candidato preferente para la evaluación previa al lanzamiento público en Fase 4.

---

## ADR-010: Aislamiento estricto entre Captura, Vista Previa, Análisis de Señal y Reproducción (Corrección BUG-001)

- **Fecha:** 2026-12-21
- **Estado:** Aceptada e implementada en `feat/phase-1-teleprompter`
- **Contexto:** En pruebas manuales de aceptación de Fase 1 se detectó `BUG-001`: al activar dispositivos en modo con micrófono, la voz del usuario se reproducía en tiempo real por los parlantes del computador.
- **Causa raíz identificada:**
  1. En el estándar WHATWG HTML, asignar el atributo `setAttribute("muted", "")` sobre un `<video>` creado dinámicamente establece `defaultMuted = true`, pero no garantiza `videoElement.muted = true` en tiempo de ejecución.
  2. `RecorderEngine.activateDevices()` asignaba el `MediaStream` completo (`video` + `audio`) a `this.sourceVideo.srcObject` para extraer cuadros hacia el `<canvas>` de vista previa, provocando que `sourceVideo.play()` enviara la pista del micrófono a la salida de audio del sistema.
- **Decisión arquitectónica:**
  1. ** Separación física de `MediaStream` por propósito:**
     - *Vista previa de video (`sourceVideo`):* Recibe únicamente `new MediaStream(stream.getVideoTracks())` (cero pistas de audio) y fuerza `defaultMuted = true`, `muted = true` y `volume = 0`.
     - *Análisis de nivel / vúmetro (`AudioContext`):* Recibe `new MediaStream(stream.getAudioTracks())` conectado únicamente `MediaStreamAudioSourceNode → AnalyserNode` (extremo muerto, prohibida cualquier conexión a `audioContext.destination` por defecto).
     - *Grabación (`MediaRecorder`):* Recibe las pistas crudas intactas (`outputStream`), preservando el 100 % de la calidad del audio grabado.
     - *Reproducción (`Revisar toma`):* Se habilita únicamente sobre el `Blob` finalizado tras liberar por completo los dispositivos de captura (`track.stop()`) y desconectar/cerrar el `AudioContext` (`disconnect()` + `close()`), evitando también bloqueos de perfil Bluetooth (HFP vs A2DP).
  2. **Monitoreo futuro:** En caso de añadir monitoreo por auriculares en una fase futura, deberá implementarse mediante un nodo `GainNode` explícito desconectado por defecto (`opt-in` del usuario).

---

## ADR-011: Distribución de grabación con lectura pegada al borde superior y controles inferiores superpuestos sin saltos (UX-001)

- **Fecha:** 2026-12-21
- **Estado:** Aceptada e implementada en `feat/phase-1-teleprompter`
- **Contexto:** Durante pruebas reales de grabación (`UX-001`), la barra intermedia de ajustes tipográficos y el espaciado superior desplazaban el texto hacia la mitad de la pantalla, alejando la mirada de la cámara física.
- **Decisión:**
  1. Mantener en la franja superior exclusivamente la vista previa en la esquina superior izquierda (`132 × 76 px`), `REC`, cronómetro, vúmetro, pausa de lectura y detención.
  2. Trasladar los ajustes de lectura durante la grabación a un contenedor inferior plegable con posicionamiento absoluto (`recording-bottom-dock`) manipulado directamente en el DOM (`hidden` + `applyLiveTeleprompterPrefs` sin invocar `render()`), garantizando `0 px` de salto en `scrollTop` y cero interrupción en `MediaRecorder` (sin modificar `recorder-engine.ts`).
  3. Incorporar ajuste vertical persistente de la guía (`guideTopPercent`) y modo de columna compacta (`compactReadingMode`) en `TeleprompterPreferencesSchema`.

---

## ADR-012: Sistema de Modos de Lectura Adaptativos, Perfiles de Dos Niveles y Teleprompter al Ras de la Cámara (UX-002)

- **Fecha:** 2026-12-21
- **Estado:** Aceptada e implementada en `feat/phase-1-teleprompter`
- **Contexto:** Aunque `UX-001` eliminó la barra intermedia de ajustes, la tira superior de estado (`.hud-top-strip`, ~94 px) y los divisores/notas sobre el primer párrafo seguían dejando la primera línea hablada a ~140–170 px del borde superior del viewport, haciendo perceptible en notebooks que el usuario miraba ligeramente hacia abajo. Simultáneamente, se requería soportar teléfonos móviles (vertical/horizontal con áreas seguras), monitores de escritorio con webcams descentradas y equipos de teleprompter físico con cristal reflectante desde una única base de código y sin tocar el motor de captura (`recorder-engine.ts`).
- **Decisión:**
  1. **Seis modos de distribución ortogonales a la captura (`LayoutMode`):** `auto` (heurística no invasiva basada solo en dimensiones del viewport y `(pointer: coarse)`, sin fingerprinting ni suposiciones sobre la lente física), `standard` (conserva `UX-001`), `notebook` (lienzo fijo desde `y = 0`, omisión de divisor superior sobre el primer bloque hablado, primera línea a `10 px < 20 px` del borde superior, columna estrecha centrada y controles/vista previa `132×76` flotantes en corredores laterales simétricos `>= 188 px` con `0 px` de superposición), `mobile` (barra táctil inferior `>= 44 px` en vertical y riel lateral en horizontal respetando `env(safe-area-inset-*)`, independiente del aspecto de grabación), `desktop` (alineación horizontal/vertical y esquina de vista previa configurables) y `hardware` (fondo `#000000`, espejo H/V y ocultación total de controles).
  2. **Arquitectura de perfiles Dispositivo vs. Proyecto:** `AppPreferences.deviceProfiles` guarda las personalizaciones locales de cada modo en el dispositivo (con restauración a valores predeterminados en un clic), mientras `Project.teleprompter` conserva las preferencias del proyecto y `openprompter.project.v1` / Markdown frontmatter transportan parámetros listos para Agent Skills y la futura Fase 2 MCP sin activar nunca hardware automáticamente.
  3. **Continuidad lógica del guion (`LogicalReadingBookmark`) y Pantalla completa sobre `documentElement`:** Anclaje por `[data-para-key]` + proporción interna del párrafo al cambiar de modo o rotar pantalla en vivo sin interrumpir `MediaRecorder`, e invocación de `document.documentElement.requestFullscreen()` para que iniciar o detener grabaciones nunca cierre el modo pantalla completa.

---

## ADR-013: Lectura Continua sin Interrupciones Ocultando Títulos y Notas Escénicas por Defecto (UX-003)

- **Fecha:** 2026-12-21
- **Estado:** Aceptada e implementada en `feat/phase-2-mcp`
- **Contexto:** Durante las pruebas manuales del Modo Notebook (`v0.1.0`) se observó que los divisores de título de bloque (`.prompter-block-divider`), las notas escénicas (`.prompter-cue`) y sus márgenes asociados provocaban pausas visuales involuntarias en mitad del discurso.
- **Decisión:**
  1. Conservar títulos de bloques y notas escénicas íntegros en el **Editor de guion** y en el modelo `ScriptBlockSchema`.
  2. Incorporar dos opciones booleanas independientes en `TeleprompterPreferencesSchema` y `LayoutProfileSchema` —`showBlockTitles` y `showBlockNotes`— configuradas en **`false` por defecto** en los cinco perfiles de distribución.
  3. Cuando están ocultos, omitir por completo la creación de sus nodos DOM (ocupando **`0.0 px`** de espacio vertical) para que los párrafos hablados consecutivos fluyan con separación natural uniforme (`0.8em`), permitiendo alternarlos en vivo sin perder `LogicalReadingBookmark` y excluyéndolos siempre del conteo de palabras pronunciadas en `estimateProjectDuration`.

---

## ADR-014: Implementación del Servidor MCP (`stdio`) con Coordinador Líder/Proxy en `127.0.0.1` y Aislamiento de Red del HTML Autónomo (Fase 2)

- **Fecha:** 2026-12-21
- **Estado:** Aceptada e implementada en `feat/phase-2-mcp`
- **Contexto:** La Fase 2 requiere conectar asistentes compatibles con MCP al estado efectivo de OpenPrompter (tanto con el navegador cerrado como en tiempo real con el navegador abierto), soportando múltiples clientes MCP simultáneos sin afectar la autonomía sin red de `openprompter.html`.
- **Decisión:**
  1. **Almacén canónico atómico (`CanonicalProjectStore`):** Persistir cada proyecto como `<projectId>.json` bajo `~/.openprompter/projects/` en formato `openprompter.project.v1` usando escritura temporal + `rename` atómico, validación estricta de identificadores (`/^[a-zA-Z0-9_-]{1,64}$/`) y control optimista de concurrencia (`expectedUpdatedAt`).
  2. **Puente `127.0.0.1` con elección Líder/Proxy (`BridgeCoordinator`):** El primer proceso MCP enlaza `127.0.0.1:43110` (sirviendo `apps/web/dist/web`, `/api/*` y WebSocket RFC 6455 `/ws` sin dependencias externas adicionales) y registra `bridge.json`; procesos MCP adicionales detectan al líder saludable y actúan como clientes Proxy autenticados con conmutación automática si el líder finaliza.
  3. **Separación limpia de 17 herramientas MCP:** Separar `configure_teleprompter` / `get_teleprompter_config` / `list_layout_profiles` de `configure_recording` / `get_recording_config` y añadir `export_project`, manteniendo bloqueados los cambios de captura mientras `state === "recording"` y exigiendo siempre `event.isTrusted === true` en el navegador para cámara, micrófono y grabación.
  4. **Cero conexiones automáticas en `openprompter.html`:** `McpBridgeClient` en `apps/web` solo se activa cuando el origen es `http://127.0.0.1:<port>` (o `localhost:<port>`) **y** recibe un `#bridgeToken=<256-bit>` explícito en el fragmento URL (limpiado inmediatamente con `history.replaceState`). Así, `openprompter.html` (`file://`) y cualquier despliegue web estático jamás intentan abrir sockets ni consultar puertos locales automáticamente.

---

## ADR-015: Justificación y Límites de Seguridad RFC 6455 de `ws-minimal.ts` frente a Bibliotecas Externas (`ws`)

- **Fecha:** 2026-12-21
- **Estado:** Aceptada e implementada en `feat/phase-2-mcp`
- **Contexto:** El puente loopback (`127.0.0.1:43110/ws`) requiere un canal WebSocket bidireccional de baja latencia entre el proceso Node.js del servidor MCP y las pestañas locales del navegador. Se evaluó incorporar la biblioteca `ws` (y sus complementos opcionales `bufferutil` / `utf-8-validate`) frente a mantener una implementación propia acotada de RFC 6455 en `packages/mcp-server/src/ws-minimal.ts`.
- **Decisión:** Conservar y endurecer `ws-minimal.ts` para el alcance estrictamente local (`127.0.0.1`) de la Fase 2, bajo los siguientes criterios técnicos y de seguridad:
  1. **Superficie mínima de cadena de suministro:** `@openprompter/mcp-server` mantiene únicamente 2 dependencias externas de ejecución (`@modelcontextprotocol/server` y `zod`), evitando arrastrar árboles adicionales o binarios nativos opcionales para un canal IPC local que solo transporta mensajes JSON UTF-8 pequeños (`< 2 MB`).
  2. **Eliminación deliberada de `permessage-deflate`:** Buena parte de la complejidad e historial de vulnerabilidades DoS/memoria en bibliotecas WebSocket generales proviene de la compresión `permessage-deflate` (bombas de descompresión y ataques de canal lateral). En loopback `127.0.0.1` la compresión no aporta beneficio de red y `ws-minimal.ts` rechaza cualquier bit `RSV1/RSV2/RSV3 !== 0` con código `1002`.
  3. **Invariantes RFC 6455 verificados por pruebas automatizadas:** `Sec-WebSocket-Version: 13` (`426`), `Sec-WebSocket-Key` base64 exacta de 16 bytes (`400`), máscara obligatoria cliente → servidor (`1002`), tramas de control no fragmentadas y `<= 125` bytes (`1002`), validación de códigos de cierre y UTF-8 fatal con `TextDecoder(..., { fatal: true })` (`1007`), rechazo de tramas binarias (`1003`), límite duro de `2 MB` por trama/mensaje fragmentado (`1009`), liberación inmediata de buffers consumidos, tope de `16` conexiones simultáneas (`503`) y latido `Ping/Pong` cada `25 s`.
  4. **Criterio explícito de migración futura:** Si en fases posteriores (Fase 3/4) se requiriera transporte binario de alta frecuencia, subprotocolos complejos o exposición fuera de loopback (actualmente prohibida por diseño), se migrará el transporte a `ws` o `undici`/WebSocket estándar del runtime.

---

## ADR-016: Prevención de Sobrescrituras Silenciosas y Bloqueo del Texto Leído durante Grabaciones Activas

- **Fecha:** 2026-12-21
- **Estado:** Aceptada e implementada en `feat/phase-2-mcp`
- **Contexto:** Cuando una persona edita o graba un guion en el navegador mientras uno o varios asistentes MCP operan sobre el mismo proyecto, deben evitarse dos riesgos críticos: (a) que una edición simultánea sobrescriba en silencio el trabajo del usuario o del asistente, y (b) que el servidor MCP modifique el texto que el usuario está leyendo frente a la cámara en mitad de una grabación sin su confirmación explícita.
- **Decisión:** Implementar defensa en profundidad en **ambas capas**:
  1. **Bloqueo en servidor MCP (`assertSafeForMcpProjectMutation`):** Mientras cualquier pestaña conectada reporte `state === "recording"` o `state === "countdown"` sobre `projectId`, el servidor rechaza con `[CONFLICT]` toda mutación del texto o de la captura (`create_script`, `update_script`, `add_script_block`, `reorder_script_blocks`, `configure_recording`, y cambios de `showBlockTitles`/`showBlockNotes`/`continuousBlocks` en `configure_teleprompter`). Igualmente rechaza mutaciones si la pestaña reporta cambios locales sin sincronizar (`hasUnsyncedLocalEdits === true`).
  2. **Concurrencia optimista y retención no destructiva en el navegador (`OpenPrompterApp`):** El cliente web rastrea `lastSyncedRevisionByProject` y `dirtyBaseRevisionByProject`, enviando `expectedUpdatedAt` en cada guardado hacia el puente. Si se produce un cruce en vuelo (`sync_conflict`), una edición MCP concurrente sobre un borrador local sucio, una divergencia offline al reconectar o un evento remoto recibido durante `recording`/`countdown`, el navegador **nunca sobrescribe el proyecto activo**: retiene la versión entrante en `pendingRemoteDecisions` y presenta una barra explícita (`mcp-conflict-banner`, flotante en lectura inmersiva para no desplazar `0.0 px` la primera línea de `UX-002`) con tres acciones sin pérdida de datos: **Conservar mi versión**, **Aplicar versión MCP** o **Guardar copia local y aplicar MCP**.

---

## ADR-017: Causa Raíz Confirmada de `BUG-002` y Arquitectura de Credenciales de Sesión Revocables Persistentes entre Reinicios MCP

- **Fecha:** 2026-12-21
- **Estado:** Aceptada e implementada en `feat/phase-2-mcp`
- **Diagnóstico forense (Causa raíz confirmada vs. hipótesis iniciales):**
  - *Hipótesis iniciales:* (H1) que Antigravity había reiniciado el proceso `stdio` entre las `13:50` y las `16:13` invalidando el token en memoria, o (H2) que la edición se había hecho en `openprompter.html` (`file://`).
  - *Evidencia real comprobada:* La inspección del sistema (`Get-NetTCPConnection -LocalPort 43110`, `Win32_Process` y `~/.openprompter/bridge.json`) demostró que el proceso `PID 19716` seguía siendo el mismo iniciado a las `12:06:54`, escuchando en `127.0.0.1:43110` pero con `0` conexiones TCP activas. Se confirmaron tres causas raíz complementarias:
    1. **Credencial confinada a `window.sessionStorage` sin indicador `MCP desconectado`:** Al purgar el fragmento de la URL y guardar el token solo en `sessionStorage`, cualquier nueva pestaña o reapertura en `http://127.0.0.1:43110` arrancaba en modo inactivo sin aviso visual de desconexión.
    2. **Suspensión de WebSocket tras inactividad prolongada (~2 h 23 min) sin cola de sincronización persistente ni respaldo HTTP `PUT`:** Al editar con el socket cerrado o suspendido, `pushProjectUpdate` descartaba el envío sin registrar estado pendiente persistente.
    3. **Token de puente 100 % efímero en RAM (`bridge.ts:238`):** Confirmado en código: cada reinicio real del subproceso MCP generaba un token nuevo e invalidaba permanentemente (`401`) todas las sesiones previas del navegador.
- **Decisión arquitectónica (superior a exponer `bridge.secret` al navegador):**
  1. **Secreto maestro exclusivo del servidor (`~/.openprompter/bridge.secret`):** 32 bytes CSPRNG escritos atómicamente con permisos restringidos al usuario del SO (`chmod 0600` en POSIX / `icacls` sin herencia en Windows). **Jamás se envía al navegador**; solo deriva por `HMAC-SHA256` la credencial IPC entre procesos Node (Líder ↔ Proxy).
  2. **Emparejamiento de un solo uso (`#pairCode`) y sesiones revocables hasheadas (`~/.openprompter/sessions.json`):** `open_teleprompter` emite un `pairCode` aleatorio de 256 bits válido por 5 minutos y un solo canje (`POST /api/session/exchange`), entregando al navegador una credencial revocable `sess-<id>.<secret>` guardada en `localStorage` del origen loopback, mientras el servidor almacena únicamente `SHA-256(secret)` en `sessions.json`.
  3. **Tickets efímeros WebSocket (`POST /api/session/ws-ticket`, TTL 20 s, un solo uso):** Evitan incluir `sessionToken` en URLs `ws://127.0.0.1:<port>/ws?ticket=...`.
  4. **Reconexión automática, cola offline y revocación explícita:** Reconexión automática tras reinicios del servidor o inactividad (`focus`, `visibilitychange`, `online`) sin recargar ni interrumpir `MediaRecorder`, sincronización *fast-forward* de ediciones offline (`openprompter.mcp.syncState.v1`), 5 estados visibles en UI (`MCP conectado`, `Reconectando MCP…`, `MCP desconectado`, `Cambios pendientes de sincronización`, `Conflicto de versiones`) y revocación inmediata individual (`POST /api/session/revoke`) o global (`--revoke-sessions`).

---

## ADR-018: Adopción definitiva de la identidad `LibreCue` (`v0.2.1`) con retrocompatibilidad sin pérdida de datos

- **Fecha:** 2026-12-21
- **Estado:** Aceptado e implementado (`v0.2.1` Public Beta)
- **Contexto:** La auditoría previa al lanzamiento público demostró que `OpenPrompter` presenta alta colisión en la categoría de teleprompters (`openprompter.app` en iOS y múltiples repositorios homónimos), mientras que **`LibreCue`** tiene cero colisiones funcionales en teleprompters/video, disponibilidad del 100 % en npm (`librecue`, `@librecue/*`) y dominios `.org` / `.dev` libres. Al mismo tiempo, era imprescindible no perder proyectos locales, grabaciones activas, preferencias ni sesiones MCP ya configuradas.
- **Decisión:**
  1. Adoptar **`LibreCue`** (*"Your words. Your voice. Your freedom."* / *"Tus palabras. Tu voz. Tu libertad."*) como identidad pública definitiva desde `v0.2.1`, renombrando el repositorio a `viniciorm/librecue` y generando el artefacto autónomo **`librecue.html`**.
  2. Mantener el sobre de exportación `"format": "openprompter.project.v1"` como formato canónico retrocompatible y aceptar también `"librecue.project.v1"` al importar.
  3. Conservar temporalmente las claves internas de `IndexedDB` / `localStorage`, los nombres de paquetes internos del workspace (`@openprompter/*`) y los 17 nombres de herramientas MCP, además de detectar automáticamente `~/.openprompter/` cuando exista en disco para garantizar cero pérdida de datos en instalaciones previas (`docs/MIGRATION_FROM_OPENPROMPTER.md`).
