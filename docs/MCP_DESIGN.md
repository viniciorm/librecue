# Diseño de Integración MCP y Puente de Estado Real

## 1. Problema Arquitectónico a Resolver

Un servidor MCP ejecutado localmente mediante `stdio` corre en un proceso **Node.js** lanzado por el asistente de IA (Google Antigravity, Claude Code, Claude Desktop, OpenAI Codex, Cursor o VS Code), mientras que el teleprompter y el motor de grabación corren dentro del **sandbox de un navegador web**.

Responder con datos simulados en memoria dentro del proceso MCP incumpliría el objetivo del producto: **ambos componentes deben compartir proyectos, guiones, configuraciones y estado real de sesión**.

---

## 2. Arquitectura de Sincronización: Almacén Local Canónico + Puente Loopback (`127.0.0.1`)

```mermaid
sequenceDiagram
    participant AI as Asistente IA (Cliente MCP)
    participant MCP as @openprompter/mcp-server (Node.js)
    participant FS as Almacén Local (~/.openprompter/projects/*.json)
    participant UI as App Web OpenPrompter (Navegador)

    AI->>MCP: stdio JSON-RPC: create_project / update_script
    MCP->>FS: Valida con Zod y persiste atómicamente (.tmp -> rename)
    MCP-->>UI: WebSocket push (ws://127.0.0.1:43110/ws) [estado actualizado]
    MCP-->>AI: Resultado estructurado validado

    Note over UI: Usuario edita un bloque en el navegador o activa dispositivos
    UI->>MCP: WebSocket sync (edición de guion / telemetría RecordingStatus)
    MCP->>FS: Actualiza proyecto canónico en disco

    AI->>MCP: stdio JSON-RPC: get_recording_status / estimate_duration
    MCP-->>AI: Estado vivo real (idle | devices_ready | recording, res real vs solicitada)
```

### Cómo operan los tres escenarios de uso

1. **Navegador cerrado cuando el asistente prepara la sesión:**
   - Las herramientas (`create_project`, `create_script`, `add_script_block`, `configure_recording`) leen y escriben sobre el almacén local validado (`~/.openprompter/projects/<id>.json`).
   - Cuando el asistente invoca `open_teleprompter`, el servidor MCP sirve la aplicación web compilada en `http://127.0.0.1:43110/?project=<id>#token=<ephemeral>` y solicita al sistema operativo abrir esa URL en el navegador predeterminado.
2. **Navegador abierto en paralelo con el asistente:**
   - La pestaña web mantiene una conexión WebSocket autenticada con `ws://127.0.0.1:43110/ws`.
   - Todo cambio hecho por el asistente se refleja al instante en pantalla (sin recargar ni apagar la cámara), y toda edición manual del usuario o cambio de estado (`devices_ready`, `recording`, `review`, FPS/resolución reales del sensor) se reporta en tiempo real al servidor MCP.
3. **Múltiples asistentes abiertos simultáneamente (p. ej. Antigravity + Claude Code):**
   - El primer proceso `openprompter-mcp` adquiere el puerto `127.0.0.1:43110` (modo *Bridge Leader*) y registra metadatos en `~/.openprompter/bridge.lock` (permisos `0600`).
   - Si un segundo cliente MCP inicia otro subproceso `stdio`, este detecta el puente activo y actúa como *Cliente Proxy* autenticado contra `127.0.0.1:43110`, evitando colisiones de puerto (`EADDRINUSE`) y condiciones de carrera sobre archivos.

---

## 3. Transportes MCP Evaluados

| Transporte | Prioridad | Uso recomendado | Seguridad |
| :--- | :--- | :--- | :--- |
| **`stdio`** (`StdioServerTransport`) | **Principal (Por defecto)** | Todos los asistentes locales (Antigravity, Claude Code, Claude Desktop, Codex, Cursor, VS Code). | Máxima seguridad: sin superficie de red MCP abierta; logs estrictamente en `stderr`. |
| **Streamable HTTP** (`127.0.0.1:<port>/mcp`) | **Secundario / Opcional (`--http`)** | Clientes locales que requieran transporte HTTP o depuración con MCP Inspector. | Enlazado **exclusivamente** a `127.0.0.1` por defecto, validación obligatoria de `Host`, `Origin` y cabecera `Authorization: Bearer <token>`. Nunca expuesto a `0.0.0.0` ni a Internet por defecto. |

---

## 4. Catálogo Implementado de Herramientas MCP (Fase 2 — 17 Herramientas)

Todas las entradas y salidas se validan en tiempo de compilación y ejecución mediante esquemas `zod` compartidos desde `@openprompter/core` (`packages/mcp-server/src/server.ts`):

| Herramienta | Entrada principal | Salida estructurada | Efectos secundarios |
| :--- | :--- | :--- | :--- |
| `create_project` | `name`, `description?`, `locale?`, `templateId?`, `targetWordsPerMinute?`, `layoutMode?` | `Project` creado + resumen | Crea `<projectId>.json` atómicamente en `~/.openprompter/projects/` y sincroniza pestañas conectadas. |
| `list_projects` | `limit?`, `cursor?` | `projects[]` (`id`, `name`, `blockCount`, `wordCount`, `formattedDuration`, `layoutMode`, `captureMode`, `aspect`), `totalCount`, `nextCursor` | Solo lectura. |
| `get_project` | `projectId` | `Project` completo + desglose `duration` | Solo lectura. |
| `create_script` | `projectId`, `title?`, `locale?`, `targetWordsPerMinute?`, `blocks[]`, `expectedUpdatedAt?` | `ScriptDocument` + `duration` por bloque y total | Persiste guion atómicamente y actualiza UI en vivo. |
| `get_script` | `projectId` | `ScriptDocument` + `duration` | Solo lectura. |
| `update_script` | `projectId`, `name?`, `description?`, `locale?`, `targetWordsPerMinute?`, `blockUpdate?`, `blocks?`, `expectedUpdatedAt?` | `ScriptDocument` actualizado + `duration` | Persiste cambios con detección de conflictos `CONFLICT` y sincroniza UI. |
| `add_script_block` | `projectId`, `title?`, `paragraphs?` / `text?`, `notes?`, `suggestedMode?`, `insertAfterBlockId?`, `index?`, `expectedUpdatedAt?` | `createdBlock`, `blockOrderIds`, `duration` | Inserta bloque en la posición solicitada y sincroniza UI. |
| `reorder_script_blocks` | `projectId`, `blockIds[]` (permutación exacta), `expectedUpdatedAt?` | Nuevo `blockOrder` | Reordena bloques validando integridad de IDs. |
| `estimate_duration` | `projectId?` o `blocks?` o `text?`, `wordsPerMinute?` | `DurationBreakdown` (`wordCount`, `estimatedSeconds`, `formattedTime`) | Solo lectura / cálculo puro (excluye títulos y notas escénicas según `UX-003`). |
| `list_layout_profiles` | `{}` | Los 6 modos (`auto`, `standard`, `notebook`, `mobile`, `desktop`, `hardware`) + perfiles predeterminados | Solo lectura. |
| `configure_teleprompter` | `projectId`, `layoutMode?`, `scrollSpeedPxPerSec?`, `fontSizePx?`, `lineHeight?`, `readingWidthPercent?`, `horizontalAlign?`, `horizontalOffsetPercent?`, `verticalOffsetPx?`, `guideTopPercent?`, `compactReadingMode?`, `mirrorHorizontal?`, `mirrorVertical?`, `showReadingGuide?`, `showPreview?`, `previewPosition?`, `showBlockTitles?`, `showBlockNotes?`, `continuousBlocks?` | `TeleprompterPreferences` actualizadas | Actualiza distribución y preferencias de lectura en disco y en vivo en el navegador sin interrumpir `MediaRecorder`. |
| `get_teleprompter_config` | `projectId` | `TeleprompterPreferences` actuales | Solo lectura. |
| `configure_recording` | `projectId`, `mode?` (`video` \| `audio` \| `silent` \| `prompter_only`), `aspect?`, `quality?`, `fps?`, `countdownSeconds?`, `mirrorPreview?`, `autoScrollOnRecord?` | `RecordingConfig` + `targetDimensions` (`width × height`) + `requiresUserAuthorizationInUi: true` | Actualiza parámetros sugeridos de captura (**rechaza cambios con `CONFLICT` si `state === "recording"` y jamás activa hardware**). |
| `get_recording_config` | `projectId` | `RecordingConfig` + `targetDimensions` | Solo lectura. |
| `open_teleprompter` | `projectId`, `blockId?`, `view?` (`studio` \| `prompter` \| `editor`), `openBrowser?` | `localUrl`, `browserLaunched`, `deliveredToConnectedTabs`, `requiresUserGestureForMedia: true` | Enfoca pestaña conectada por WebSocket o abre `http://127.0.0.1:<port>/?project=<id>&view=<view>#bridgeToken=<token>`. **No activa cámara ni micrófono.** |
| `get_recording_status` | `projectId?` | `ExtendedRecordingStatus` (`state`, `elapsedSeconds`, `bridgeConnected`, `connectedBrowserClients`, `bridgeRole`, `diagnostics`) | Solo lectura. |
| `export_project` | `projectId`, `format?` (`json` \| `markdown`) | `suggestedFilename`, `content` serializado | Solo lectura (sin escribir rutas arbitrarias en disco). |

### Parámetros de Sesión Preparados en `@openprompter/core` (`UX-002`)

Desde Fase 1 (`UX-002`), `ProjectSchema` (`TeleprompterPreferencesSchema` + `RecordingConfigSchema`) y los importadores JSON/Markdown ya exponen y validan todos los parámetros requeridos para que un asistente configure en una sola instrucción tanto el guion como el entorno de lectura y captura (p. ej. *"Prepara un guion de dos minutos y configura OpenPrompter para grabar desde un celular, en formato vertical, a 1080p y 30 FPS"*):

| Dominio | Parámetro en `@openprompter/core` | Clave Frontmatter IA | Valores permitidos |
| :--- | :--- | :--- | :--- |
| **Distribución** | `teleprompter.layoutMode` | `layout` | `"auto"` \| `"standard"` \| `"notebook"` \| `"mobile"` \| `"desktop"` \| `"hardware"` |
| **Captura** | `recordingConfig.mode` | `mode` | `"video"` \| `"audio"` \| `"silent"` *(o pestaña Solo Teleprompter sin hardware)* |
| **Formato** | `recordingConfig.aspect` | `aspect` | `"16:9"` \| `"9:16"` \| `"4:3"` \| `"3:4"` \| `"1:1"` \| `"21:9"` \| `"custom"` |
| **Resolución** | `recordingConfig.quality` | `quality` | `480` \| `720` \| `1080` \| `1440` \| `2160` |
| **Cuadros/s** | `recordingConfig.fps` | `fps` | `24` \| `30` \| `60` |
| **Velocidad** | `teleprompter.scrollSpeedPxPerSec` | `speed` | `4..160` (px/s) |
| **Tamaño texto** | `teleprompter.fontSizePx` | `font_size` | `18..84` (px) |
| **Ancho columna** | `teleprompter.readingWidthPercent` | `width` | `28..100` (%) |
| **Altura guía** | `teleprompter.guideTopPercent` | `guide` | `0..70` (% desde el borde superior útil) |
| **Posición H/V** | `horizontalAlign`, `horizontalOffsetPercent`, `verticalOffsetPx` | `align`, `vertical_offset` | `"left"` \| `"center"` \| `"right"`, `-35..35` %, `0..240` px |
| **Vista previa** | `showPreview`, `previewPosition` | `show_preview`, `preview_pos` | `boolean`, `"top-left"` \| `"top-right"` \| `"bottom-left"` \| `"bottom-right"` |

---

## 5. Controles de Seguridad y Privacidad del Servidor MCP

1. **Prohibición absoluta de grabación o escucha remota:**
   - No existe herramienta MCP ni mensaje interno WebSocket capaz de invocar `navigator.mediaDevices.getUserMedia()` ni `MediaRecorder.start()`.
   - En la interfaz web, los manejadores de activación de hardware e inicio de grabación verificarán `event.isTrusted === true` (gesto físico directo del usuario).
2. **Sin acceso arbitrario a archivos ni ejecución de comandos:**
   - Ninguna herramienta acepta rutas del sistema de archivos (`path`, `filePath`). Todos los identificadores (`projectId`, `blockId`) se validan con expresiones regulares estrictas (`^[a-zA-Z0-9_-]{1,64}$`) dentro del directorio aislado de datos de OpenPrompter.
3. **Protección contra DNS Rebinding y CSRF Local:**
   - El servidor HTTP/WebSocket del puente rechaza inmediatamente cualquier petición cuya cabecera `Host` no sea `127.0.0.1:<puerto>` o `localhost:<puerto>`.
   - Rechaza cualquier cabecera `Origin` ajena a `http://127.0.0.1:<puerto>` o `http://localhost:<puerto>`.
   - Requiere credencial criptográfica de sesión revocable (`256 bits`, canjeada una sola vez desde `#pairCode` en `POST /api/session/exchange` y almacenada en el servidor únicamente como hash `SHA-256` en `~/.openprompter/sessions.json`), manteniendo el secreto maestro `~/.openprompter/bridge.secret` (`0600` / ACL restringida `icacls`) confinado exclusivamente a procesos Node.js (nunca expuesto al navegador ni en URLs `http://` o `ws://`).

---

## 6. Manejo de Conflictos Concurrentes y Protección del Texto durante la Grabación

Para garantizar **cero sobrescrituras silenciosas** y **cero alteraciones no autorizadas del texto leído en cámara**, OpenPrompter aplica dos barreras complementarias:

1. **Barrera en `@openprompter/mcp-server` (`server.ts` + `store.ts`):**
   - **Timestamps estrictamente monótonos (`nextMonotonicTimestamp`):** Cada mutación incrementa garantizadamente `updatedAt` (incluso dentro del mismo milisegundo), haciendo determinista la validación `expectedUpdatedAt`.
   - **Bloqueo durante grabación o cuenta regresiva:** Si la telemetría viva del navegador reporta `state === "recording"` o `state === "countdown"` en el proyecto activo, el servidor rechaza con `[CONFLICT]` cualquier llamada a `create_script`, `update_script`, `add_script_block`, `reorder_script_blocks`, `configure_recording` o cambios de elementos textuales visibles (`showBlockTitles`, `showBlockNotes`, `continuousBlocks`).
   - **Bloqueo ante borrador local activo (`hasUnsyncedLocalEdits`):** Apenas el usuario escribe en un campo del navegador (incluso antes de cumplirse el *debounce* de `180 ms`), la pestaña notifica `hasUnsyncedLocalEdits: true` y el servidor MCP rechaza mutaciones concurrentes con `[CONFLICT]` pidiendo al asistente coordinar con el usuario.
2. **Barrera en el Navegador (`apps/web/src/app.ts`):**
   - Cada envío `client_project_updated` adjunta `expectedUpdatedAt` con la última revisión confirmada (`project_ack`). Si el servidor detecta una escritura intermedia, responde `sync_conflict` sin pisar ninguno de los dos estados.
   - Si llega un `project_upserted` remoto mientras el usuario está **grabando / en cuenta regresiva** (`reason = "recording"`) o mientras tiene **ediciones locales pendientes / divergencia offline** (`reason = "conflict"`), la interfaz **congela intacto el texto del usuario** y muestra el aviso no intrusivo `mcp-conflict-banner` con tres opciones explícitas:
     - **Conservar mi versión** (sincroniza la versión humana como canónica).
     - **Aplicar versión MCP** (adopta explícitamente la propuesta del asistente).
     - **Guardar copia local y aplicar MCP** (clona el trabajo local en un nuevo proyecto `"(Copia local)"` y aplica la versión MCP al proyecto original, con `0 %` de riesgo de pérdida).

---

## 7. Evaluación de `ws-minimal.ts` frente a Bibliotecas Externas (`ws`)

El módulo `packages/mcp-server/src/ws-minimal.ts` implementa el subconjunto exacto de RFC 6455 necesario para mensajería JSON UTF-8 sobre `127.0.0.1`, evitando añadir dependencias de red de terceros al servidor MCP. Sus límites de seguridad auditados y probados en `packages/mcp-server/test/mcp-server.test.ts` son:

| Control RFC 6455 / DoS | Límite aplicado en `ws-minimal.ts` y `bridge.ts` | Respuesta ante violación |
| :--- | :--- | :--- |
| Alcance de red y autenticación previa | Solo `127.0.0.1`, `Host` validado, `Origin` loopback y token Bearer de `256 bits` antes del handshake `101` | `401` / `403` y cierre TCP inmediato |
| Versión y clave de handshake | `Sec-WebSocket-Version === "13"` y `Sec-WebSocket-Key` base64 de 16 bytes (`/^[A-Za-z0-9+/]{22}==$/`) | `426 Upgrade Required` / `400 Bad Request` |
| Extensiones / compresión (`RSV1..3`) | No se negocia `permessage-deflate`; `RSV1 \| RSV2 \| RSV3` debe ser `0` (elimina vectores zip-bomb) | Cierre `1002 Protocol Error` |
| Enmascaramiento de cliente (§5.1) | Bit `MASK=1` obligatorio en toda trama entrante | Cierre `1002 Protocol Error` |
| Tramas de control (`0x08..0x0a`, §5.5) | Prohibida la fragmentación (`FIN=1`), `payload <= 125` bytes y códigos de cierre RFC 6455 válidos | Cierre `1002 Protocol Error` |
| Tipos de datos y fragmentación (§5.4) | Solo texto UTF-8 (`0x01`, `0x00`) con máquina de estados estricta; rechazo de binarios (`0x02`) y opcodes reservados | Cierre `1003 Unsupported Data` / `1002` |
| Integridad UTF-8 (§8.1) | `TextDecoder("utf-8", { fatal: true })` en texto y motivos de cierre | Cierre `1007 Invalid Payload Data` |
| Límites de memoria y concurrencia | Máximo `2 MB` por trama o mensaje fragmentado acumulado (`buffer` liberado al instante) y máximo `16` clientes WS simultáneos | Cierre `1009 Message Too Big` / `503` |
| Detección de sockets huérfanos | Latido `Ping` del servidor cada `25 s` (`unref()`) con cierre tras `2` intervalos sin respuesta | Cierre `1001 Going Away` |
