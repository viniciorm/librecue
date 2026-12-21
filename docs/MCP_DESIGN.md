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

## 4. Catálogo Inicial de Herramientas MCP (Fase 2)

Todas las entradas y salidas se validan mediante esquemas `zod` compartidos desde `@openprompter/core`:

| Herramienta | Entrada principal | Salida | Efectos secundarios |
| :--- | :--- | :--- | :--- |
| `create_project` | `name`, `description?`, `locale?`, `templateId?` | `Project` creado | Crea `<id>.json` en almacén local y notifica UI conectada. |
| `list_projects` | `limit?`, `cursor?` | Lista resumida (`id`, `name`, `updatedAt`, `blockCount`, `estimatedSeconds`) | Solo lectura. |
| `get_project` | `projectId` | `Project` completo | Solo lectura. |
| `create_script` | `projectId`, `title`, `blocks`, `targetWordsPerMinute?` | `ScriptDocument` | Reemplaza/inicializa el guion del proyecto y sincroniza UI. |
| `get_script` | `projectId` | `ScriptDocument` + estimación de duración | Solo lectura. |
| `update_script` | `projectId`, `title?`, `targetWordsPerMinute?`, `blocks?` | `ScriptDocument` actualizado | Persiste cambios de guion y actualiza teleprompter activo. |
| `add_script_block` | `projectId`, `title`, `paragraphs`, `index?`, `notes?`, `suggestedMode?` | `ScriptBlock` insertado + orden resultante | Inserta bloque en la posición indicada y sincroniza UI. |
| `reorder_script_blocks` | `projectId`, `blockIds` (permutación exacta) | Nuevo orden de bloques | Reordena bloques validando integridad de IDs. |
| `estimate_duration` | `projectId` o `text`/`blocks`, `wordsPerMinute?` | `DurationEstimate` (`wordCount`, `estimatedSeconds`, `formattedTime` por bloque y total) | Solo lectura / cálculo puro. |
| `configure_recording` | `projectId`, `RecordingConfig` parcial (`mode`, `aspect`, `quality`, `fps`, `countdownSeconds`, `mirrorPreview`, `autoScrollOnRecord`) y `TeleprompterPreferences` parcial (`layoutMode`, `scrollSpeedPxPerSec`, `fontSizePx`, `readingWidthPercent`, `guideTopPercent`, `horizontalAlign`, `verticalOffsetPx`, `previewPosition`, `showPreview`, `compactReadingMode`, `mirrorHorizontal`, `mirrorVertical`) | Configuración resultante + dimensiones pares calculadas | Actualiza configuración de lectura y captura sugerida en proyecto y UI (**nunca activa cámara/micrófono**; cambios de captura bloqueados si `state === "recording"`, mientras que los ajustes de lectura pueden aplicarse en vivo). |
| `get_recording_config` | `projectId` | `RecordingConfig` + `TeleprompterPreferences` actual + dimensiones calculadas | Solo lectura. |
| `open_teleprompter` | `projectId`, `blockId?`, `layoutMode?`, `readOnlyMode?`, `fullscreenHint?` | URL local abierta y estado de conexión del navegador | Abre o enfoca la vista del proyecto en el navegador local (`http://127.0.0.1:<port>`). **No activa cámara ni inicia grabación.** |
| `get_recording_status` | `projectId?` | `RecordingStatus` (`state`, `elapsedSeconds`, `bridgeConnected`, `diagnostics` real vs solicitado) | Solo lectura. |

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
   - Rechaza cualquier cabecera `Origin` ajena a `http://127.0.0.1:<puerto>` (salvo emparejamiento explícito autorizado por el usuario con código único).
   - Requiere token criptográfico aleatorio (`256 bits`) generado al arrancar la sesión local.
