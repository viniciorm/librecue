# Política de Seguridad y Privacidad (`SECURITY.md`)

## 1. Compromisos de Privacidad (Local-First)

1. **Sin captura remota ni oculta:** Ni el servidor MCP (`@openprompter/mcp-server`) ni ninguna integración externa pueden encender la cámara, activar el micrófono o iniciar una grabación por su cuenta. La captura multimedia exige siempre acción física directa (`event.isTrusted === true`) de la persona usuaria en el navegador.
2. **Datos y grabaciones locales:** Los guiones, configuraciones y grabaciones de audio/video se procesan y almacenan localmente en el dispositivo del usuario (`IndexedDB` / `~/.openprompter/projects/*.json` / archivos locales descargados). OpenPrompter no envía grabaciones ni guiones a servidores externos, no exige cuentas ni claves API y no incorpora telemetría ni rastreadores.
3. **Cero conexiones automáticas en el HTML autónomo (`openprompter.html`):** El archivo único descargable contiene todo el HTML, CSS y JavaScript en línea, no depende de CDNs ni fuentes externas y realiza **cero conexiones de red automáticas** cuando se abre desde `file://` o en un dominio web estático público.
4. **Liberación garantizada de hardware y audio sin retorno involuntario (`BUG-001`):** Todas las pistas de `MediaStream` (`audio` y `video`) se detienen explícitamente (`track.stop()`) cuando el usuario apaga los dispositivos, cambia a modo de solo lectura o cierra la página (`pagehide`). El analizador de vúmetro (`AnalyserNode`) jamás se conecta a `audioContext.destination` y la vista previa de video opera exclusivamente sobre pistas de video mudas.

---

## 2. Controles de Seguridad Arquitectónicos (`v0.2.0`)

- **Prevención de XSS e inyección en archivos importados y mensajes MCP:** Todos los proyectos y guiones importados (`.json`, `.md`, `.txt`) o recibidos desde herramientas MCP se validan estrictamente mediante esquemas `zod` (`@openprompter/core`, con límites de longitud y cantidad de bloques) y se insertan en el DOM usando `textContent` y `replaceChildren` (nunca `innerHTML` con datos de usuario o IA).
- **Aislamiento del servidor MCP (`@openprompter/mcp-server`):**
  - Opera localmente sobre transporte `stdio` oficial (`@modelcontextprotocol/server`), reservando `stdout` exclusivamente a mensajes JSON-RPC 2.0.
  - No expone herramientas genéricas de lectura/escritura arbitraria en el sistema de archivos ni ejecución de comandos del sistema operativo.
  - Valida identificadores (`projectId`, `blockId`) mediante expresión regular estricta (`assertSafeIdentifier`) para impedir ataques de *Path Traversal*, y escribe proyectos en disco de forma atómica (`write-temp-fsync-rename`).
  - **Bloqueo del guion durante grabación activa:** Si el usuario se encuentra en cuenta regresiva o grabando (`countdown` / `recording`), el servidor rechaza con `[CONFLICT]` cualquier herramienta MCP que intente mutar el texto hablado, el orden de bloques, la visibilidad de títulos/notas o los parámetros de captura.
  - **Protección contra sobrescrituras silenciosas:** Tanto el almacén canónico como el navegador verifican `expectedUpdatedAt` y `hasUnsyncedLocalEdits`, presentando opciones explícitas de resolución (`Conservar mi versión`, `Aplicar versión MCP` o `Guardar copia local y aplicar MCP`).
- **Defensa multicapa del puente local (`127.0.0.1`):**
  - **Enlace exclusivo a loopback:** Rechaza arrancar en `0.0.0.0` o interfaces externas (`assertLoopbackBindHost("127.0.0.1")`).
  - **Anti-DNS Rebinding:** Valida `Host` (`127.0.0.1` / `localhost`) en todas las peticiones HTTP y `Upgrade` WebSocket.
  - **Anti-CSRF y aislamiento Cross-Origin:** Valida `Origin`, rechaza `Sec-Fetch-Site: cross-site`, exige `Content-Type: application/json` en toda mutación HTTP (`POST`/`PUT`) y emite cabeceras `Content-Security-Policy`, `Cross-Origin-Resource-Policy: same-origin`, `Cross-Origin-Opener-Policy: same-origin` y `X-Frame-Options: DENY`.
  - **Credenciales de sesión revocables en dos niveles (`ADR-017`):**
    - El secreto maestro `~/.openprompter/bridge.secret` (256 bits CSPRNG, permisos `0600` POSIX / `icacls` restringido al usuario actual en Windows) nunca se envía al navegador.
    - Las pestañas locales se emparejan mediante un `#pairCode` efímero de un solo uso (con límite anti-fuerza bruta `429` tras 15 intentos fallidos/minuto) para obtener una credencial de sesión revocable almacenada únicamente como hash `SHA-256` en `~/.openprompter/sessions.json`, y abren el canal WebSocket con un `wsTicket` de un solo uso (TTL 20 s).
    - El usuario puede revocar su sesión desde la interfaz (`✕ Desconectar`) o rotar el secreto maestro y revocar todas las sesiones mediante `node packages/mcp-server/dist/index.js --revoke-sessions`.
  - **Endurecimiento RFC 6455 (`ws-minimal.ts`, `ADR-015`):** Límite de 16 clientes concurrentes, tamaño máximo de trama de `1 MiB`, exigencia de máscara cliente-a-servidor, rechazo de bits `RSV1..3` no negociados (`1002`), rechazo de tramas binarias (`1003`) y decodificación UTF-8 estricta (`fatal: true` → `1007`).

---

## 3. Limitaciones de Almacenamiento Local y Recuperación

- **Cuotas del navegador:** El almacenamiento en `IndexedDB` depende del espacio libre en disco y de la cuota asignada por cada navegador (y puede purgarse automáticamente en modo incógnito o bajo presión extrema de almacenamiento en móviles). Recomendamos descargar siempre las tomas definitivas al sistema de archivos tras finalizar cada grabación.
- **Ejecución bajo `file://`:** Algunos navegadores (Safari, Firefox con privacidad estricta o visores `content://` en móviles) restringen `IndexedDB`, `localStorage` o `getUserMedia` en archivos locales abiertos sin servidor. En esos casos, `openprompter.html` mantiene activo el modo de lectura/edición en memoria y permite exportar el guion manualmente a un archivo local.

---

## 4. Reporte Responsable de Vulnerabilidades

Si descubres una vulnerabilidad de seguridad (por ejemplo: XSS al importar guiones, evasión de origen en el puente local `127.0.0.1` o exposición involuntaria de rutas en el servidor MCP):

1. **No abras un Issue público** con detalles explotables.
2. Utiliza la función **Report a vulnerability** (GitHub Private Vulnerability Reporting / Security Advisories) en `https://github.com/viniciorm/openprompter/security/advisories` o contacta directamente al mantenedor `@viniciorm`.
