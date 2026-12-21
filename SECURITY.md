# Política de Seguridad y Privacidad (`SECURITY.md`)

## 1. Compromisos de Privacidad (Local-First)

1. **Sin captura remota ni oculta:** Ni el servidor MCP ni ninguna integración externa pueden encender la cámara, activar el micrófono o iniciar una grabación por su cuenta. La captura multimedia exige siempre acción directa (`event.isTrusted === true`) de la persona usuaria en el navegador.
2. **Datos y grabaciones locales:** Los guiones, configuraciones y grabaciones de audio/video se procesan y almacenan localmente en el dispositivo del usuario (`IndexedDB` / archivos locales descargados). El proyecto no envía grabaciones ni guiones a servidores externos ni incorpora telemetría invasiva.
3. **Liberación garantizada de hardware:** Todas las pistas de `MediaStream` (`audio` y `video`) se detienen explícitamente (`track.stop()`) cuando el usuario apaga los dispositivos, cambia a modo de solo lectura o cierra la página (`pagehide`).

---

## 2. Controles de Seguridad Arquitectónicos

- **Prevención de XSS e inyección en archivos importados:** Todos los proyectos y guiones importados (`.json`, `.md`, `.txt`) o recibidos desde herramientas MCP se validan estrictamente mediante esquemas `zod` y se insertan en el DOM usando `textContent` / APIs seguras (nunca `innerHTML` sin sanitizar).
- **Aislamiento del servidor MCP (`@openprompter/mcp-server`):**
  - No expone herramientas genéricas de lectura/escritura arbitraria en el sistema de archivos ni ejecución de comandos del sistema operativo.
  - Valida identificadores (`projectId`, `blockId`) para impedir ataques de *Path Traversal*.
- **Protección de servicios locales contra DNS Rebinding y CSRF:**
  - El puente local HTTP/WebSocket se enlaza exclusivamente a `127.0.0.1` (jamás a `0.0.0.0` por defecto).
  - Valida estrictamente la cabecera `Host` (`127.0.0.1:<port>` / `localhost:<port>`).
  - Valida la cabecera `Origin` contra orígenes locales autorizados.
  - Exige un token criptográfico efímero por sesión para toda mutación o suscripción de estado.

---

## 3. Limitaciones de Almacenamiento Local y Recuperación

- **Cuotas del navegador:** El almacenamiento en `IndexedDB` depende del espacio libre en disco y de la cuota asignada por cada navegador (y puede purgarse automáticamente en modo incógnito o bajo presión extrema de almacenamiento en móviles). Recomendamos descargar siempre las tomas definitivas al sistema de archivos tras finalizar cada grabación.
- **Ejecución bajo `file://`:** Algunos navegadores (Safari, Firefox con privacidad estricta o visores `content://` en móviles) restringen `IndexedDB`, `localStorage` o `getUserMedia` en archivos locales abiertos sin servidor. En esos casos, `openprompter.html` mantiene activo el modo de lectura/edición en memoria y permite exportar el guion manualmente a un archivo local.

---

## 4. Reporte Responsable de Vulnerabilidades

Si descubres una vulnerabilidad de seguridad (por ejemplo: XSS al importar guiones, evasión de origen en el puente local `127.0.0.1` o exposición involuntaria de rutas en el servidor MCP):

1. **No abras un Issue público** con detalles explotables.
2. Utiliza la función **Report a vulnerability** (GitHub Private Vulnerability Reporting / Security Advisories) en `https://github.com/viniciorm/openprompter/security/advisories` una vez publicado el repositorio, o contacta directamente al propietario de la cuenta `@viniciorm`.
