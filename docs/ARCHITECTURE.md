# Arquitectura del Sistema — OpenPrompter

## 1. Principios Arquitectónicos

1. **Local-First y Privacidad por Diseño:** Cero cuentas obligatorias, cero claves API, cero telemetría invasiva y cero subida de grabaciones o guiones a servidores externos.
2. **Independencia Total de IA:** Todas las funciones esenciales de teleprompter y grabación operan al 100 % sin asistentes de IA, sin MCP y sin conexión a Internet.
3. **Base de Código Única para Cuatro Modalidades de Distribución:** Prohibido mantener bifurcaciones manuales entre la aplicación web y el archivo `openprompter.html` descargable.
4. **Minimalismo y Bajo Peso:** Prioridad absoluta a APIs estándar de la plataforma Web (MediaStream, MediaRecorder, Canvas, IndexedDB, Screen Wake Lock, Fullscreen) con dependencias mínimas auditadas bajo licencias permisivas (MIT / Apache-2.0).

---

## 2. Cuatro Modalidades desde una Misma Base de Código

```mermaid
flowchart TD
    Core["packages/core<br/>(Esquemas Zod, Geometría, Duración, i18n)"]
    WebSrc["apps/web<br/>(UI Teleprompter, Motor Grabación, Adaptadores Storage)"]
    McpSrv["packages/mcp-server<br/>(@modelcontextprotocol/server v2 + Puente 127.0.0.1)"]
    Skill["skills/openprompter/SKILL.md<br/>(Estándar agentskills.io)"]

    Core --> WebSrc
    Core --> McpSrv

    WebSrc -->|"vite build --mode web"| ModeA["Modalidad A: Web Pública / PWA<br/>(dist/web/)"]
    WebSrc -->|"vite build --mode singlefile"| ModeB["Modalidad B: HTML Autónomo<br/>(openprompter.html · 0 CDN · Offline)"]
    McpSrv -->|"stdio (por defecto) / HTTP local"| ModeC["Modalidad C: Integración MCP"]
    Skill --> ModeD["Modalidad D: Agent Skill Portable"]

    ModeC <-->|"WebSocket/HTTP Loopback 127.0.0.1<br/>Token efímero + Validación Host/Origin"| ModeA
```

### Estrategia de Compilación Unificada (`Web` + `openprompter.html`)

- `apps/web` compila dos artefactos en cada ejecución de `pnpm build`:
  1. **`dist/web/`:** Aplicación web modular optimizada para despliegue estático (GitHub Pages / Cloudflare Pages) y uso local desde `@openprompter/mcp-server`.
  2. **`dist/standalone/openprompter.html`:** Generado con `vite-plugin-singlefile`, incrustando todo el HTML, CSS, JavaScript, iconos SVG inline y diccionarios ES/EN en un único archivo autónomo.
- El proceso de build copia automáticamente `openprompter.html` dentro de `dist/web/openprompter.html` para que la aplicación web pública ofrezca un botón directo **"Descargar versión offline (`openprompter.html`)"** siempre sincronizado con la versión exacta desplegada, además de adjuntarse en GitHub Releases.
- El script automatizado `scripts/verify-singlefile.mjs` (ejecutado en CI) falla la compilación si detecta cualquier `<script src>`, `<link rel="stylesheet">`, URL a CDN/fuentes externas o rastro de marcas heredadas.

---

## 3. Estructura del Monorepo

```text
openprompter/
├── apps/
│   └── web/                  # Interfaz web adaptable (escritorio/móvil), motor multimedia y compilación dual
├── packages/
│   ├── core/                 # Modelos de dominio, validación Zod, estimación de lectura, recorte/dimensiones, import/export
│   └── mcp-server/           # Servidor MCP oficial (SDK v2) + Local Loopback Sync Bridge (127.0.0.1)
├── integrations/             # Plantillas de configuración MCP por asistente (documentadas vs verificadas)
├── skills/
│   └── openprompter/         # Agent Skill estándar (agentskills.io) independiente del servidor MCP
├── templates/                # Plantillas genéricas de guiones (JSON validado por ProjectSchema)
├── scripts/
│   └── verify-singlefile.mjs # Verificación automatizada de autonomía offline del HTML único
└── docs/                     # Auditoría, arquitectura, diseño MCP, ADRs y estado del proyecto
```

---

## 4. Stack Tecnológico Seleccionado y Justificación

| Capa | Tecnología | Licencia | Justificación técnica |
| :--- | :--- | :--- | :--- |
| **Lenguaje** | TypeScript (`strict: true`) | Apache-2.0 | Tipado estricto compartido entre UI, motor multimedia y servidor MCP. |
| **Gestor de paquetes** | `pnpm` Workspaces | MIT | Ligero, determinista y nativo para monorepos sin herramientas pesadas adicionales (sin Nx/Turborepo innecesarios). |
| **Bundler y Single-File** | Vite + `vite-plugin-singlefile` | MIT | Compilación rápida y generación probada de un único `.html` autónomo desde la misma base modular. |
| **Capa de UI (`apps/web`)** | TypeScript + Preact (~4 KB gzip) o DOM modular + CSS nativo con Custom Properties | MIT | Mantiene `openprompter.html` por debajo de ~80–100 KB (frente a >180 KB solo de runtime en React), sin depender de Tailwind/CDNs y con excelente accesibilidad. |
| **Validación de esquemas** | `zod` (v4) | MIT | Fuente única de verdad para validar proyectos importados (prevención XSS/corrupción) y entradas/salidas MCP. |
| **Persistencia en navegador** | `IndexedDB` (con fallback a `localStorage` y Memoria + Exportación JSON) | Estándar Web | Soporta guardado incremental de fragmentos (`Blob` chunks) durante la grabación para evitar pérdida por falta de RAM, degradando con elegancia bajo `file://`. |
| **Servidor MCP** | `@modelcontextprotocol/server` (v2.6+) | Apache-2.0 | Paquete modular oficial vigente del SDK de TypeScript (reemplaza al monolítico v1 en modo mantenimiento). |
| **Calidad, Tests y CI** | Vitest + Playwright (Fase 1/2) + Biome + GitHub Actions | MIT / Apache-2.0 | Pruebas unitarias rápidas, pruebas E2E offline sobre `file://` y formateo/linting unificado sin decenas de plugins ESLint. |

---

## 5. Comportamiento y Mitigaciones en `file://` y `content://`

Al abrir `openprompter.html` directamente desde el disco o desde una app de mensajería sin servidor:

| Capacidad | Chrome / Edge (Escritorio `file://`) | Firefox / Safari (`file://`) | Móvil desde WhatsApp / Archivos (`content://` o visor interno) | Mitigación arquitectónica en OpenPrompter |
| :--- | :--- | :--- | :--- | :--- |
| **Lectura, scroll, velocidad, tamaño, modo pantalla completa** | Funciona 100 % | Funciona 100 % | Funciona en navegador externo (limitado en WebViews internos) | **Modo Solo Teleprompter** siempre disponible sin bloquear la app si falla el acceso a cámara. |
| **Importar / Exportar guiones (`.json`, `.md`, `.txt`)** | Funciona (`<input type="file">` + `Blob` download) | Funciona | Funciona en navegador del sistema | Validación estricta con Zod y renderizado con `textContent` (cero `innerHTML` no sanitizado). |
| **Persistencia (`IndexedDB` / `localStorage`)** | Disponible | Puede lanzar `SecurityError` según política de privacidad | Aislado o bloqueado en `content://` | **Storage Adapter en cascada:** `IndexedDB` → `localStorage` → `Memoria + aviso visible de exportación manual en 1 clic`. |
| **Cámara y Micrófono (`getUserMedia`)** | Permitido tras confirmación del usuario | Frecuentemente bloqueado por requerir Contexto Seguro (`https:` / `localhost`) | Bloqueado en `content://` (`isSecureContext === false`) | Detección proactiva de `isSecureContext` y errores `NotAllowedError`/`SecurityError`, mostrando panel claro con 2 alternativas: abrir la URL web pública (instalable como PWA offline con cámara) o lanzar servidor local `127.0.0.1`. |

---

## 6. Arquitectura del Motor Multimedia (Mejoras Fase 1 sobre el Prototipo)

1. **Separación Solicitado vs. Obtenido Real (`MediaStreamDiagnostics`):**
   - Tras `getUserMedia`, se inspecciona `videoTrack.getSettings()` (`width`, `height`, `frameRate`) y `videoElement.videoWidth / videoHeight`, mostrando en la UI:
     - *Solicitado:* p. ej. `1920 × 1080 @ 60 FPS`
     - *Sensor real:* p. ej. `1280 × 720 @ 30 FPS` (advirtiendo si existe reescalado en lugar de simular 1080p nativo).
2. **Vía rápida sin Canvas cuando no hay recorte:**
   - Si el sensor ya entrega la proporción exacta solicitada, se graba el `MediaStream` nativo sin recomposición por Canvas, ahorrando CPU y batería en móviles; el Canvas solo entra cuando se requiere recorte proporcional (`9:16`, `1:1`, `4:3`, `custom`) sincronizado con `requestVideoFrameCallback` / `requestAnimationFrame` activo.
3. **Grabación resiliente ante fallos:**
   - Los fragmentos emitidos por `MediaRecorder.ondataavailable` se persisten incrementalmente en un almacén temporal de `IndexedDB` cuando está disponible, permitiendo recuperar una toma interrumpida por cierre accidental de pestaña.
4. **Separación estricta entre Captura, Vista Previa, Análisis de Señal y Reproducción (Prevención de retroalimentación acústica — `BUG-001`):**
   - **Vista previa de video (`sourceVideo`):** Recibe exclusivamente un `MediaStream` de solo pistas de video (`new MediaStream(stream.getVideoTracks())`, cero pistas de audio) y mantiene `defaultMuted = true`, `muted = true` y `volume = 0`.
   - **Vúmetro de micrófono (`AudioContext`):** Procesa un `MediaStream` de solo audio conectado únicamente a `AnalyserNode`, sin conectar jamás ningún nodo a `audioContext.destination`.
   - **Grabación (`MediaRecorder`):** Consume las pistas originales sin alteración de ganancia ni recodificación de audio.
   - **Liberación y Reproducción:** Al detener una grabación, cancelar la cuenta regresiva o salir de la pestaña de grabación, se desconectan los nodos Web Audio, se cierra el `AudioContext` y se detienen todas las pistas de captura (`track.stop()`), de modo que el audio solo se reproduce en la vista *Revisar toma* sobre el archivo ya finalizado.

---

## 7. Arquitectura de Modos de Lectura Adaptativos, Perfiles y Limitaciones de Pantalla Completa (`UX-002`)

1. **Separación ortogonal entre Distribución y Captura:**
   - Los 6 modos de lectura (`auto`, `standard`, `notebook`, `mobile`, `desktop`, `hardware`) son completamente independientes de la modalidad de captura (`video`, `audio`, `silent` o *Solo Teleprompter* sin permisos multimedia) y de la orientación física de la pantalla respecto a la relación de aspecto grabada (p. ej. teléfono en horizontal grabando `9:16` vertical).
2. **Perfiles de dos niveles (Dispositivo vs. Proyecto):**
   - `packages/core/src/layout-profiles.ts` define `DEFAULT_LAYOUT_PROFILES` y `LayoutProfileSchema`.
   - `AppPreferences` (`apps/web/src/storage.ts`) persiste localmente `preferredLayoutMode` y `deviceProfiles` por dispositivo, mientras que `Project.teleprompter` almacena la configuración activa del proyecto (exportable/importable en `openprompter.project.v1` junto con `deviceProfiles` opcional). Cada modo permite restaurar sus valores de fábrica en un clic.
3. **Continuidad lógica del guion (`LogicalReadingBookmark`):**
   - Cada párrafo renderizado expone `data-para-key="<blockId>:<paragraphIndex>"`. Al cambiar de distribución en plena grabación o rotar un teléfono entre vertical y horizontal, `TeleprompterEngine` captura el párrafo activo y su proporción interna antes del cambio de reflujo y restaura la posición exacta sin interrumpir `MediaRecorder`.
4. **Pantalla completa persistente y limitaciones en navegadores móviles:**
   - En escritorio y notebooks (Chrome, Edge, Firefox, Safari macOS), `toggleFullscreen()` invoca `document.documentElement.requestFullscreen()`, evitando que los re-renderizados de `#app` al iniciar o detener una grabación provoquen la salida involuntaria de pantalla completa y eliminando la distancia entre las pestañas del navegador y la cámara física del portátil.
   - **Limitaciones reales de Fullscreen API en móviles:**
     - **iOS Safari (iPhone):** WebKit en iPhone no soporta `Element.requestFullscreen()` sobre contenedores HTML (`<html>` o `<div>`); solo permite pantalla completa nativa sobre elementos `<video>`. Por ello, OpenPrompter emplea `.immersive-prompter-root` (`position: fixed; inset: 0; overscroll-behavior: none`) junto con `viewport-fit=cover` y `env(safe-area-inset-*)`, ocupando el 100 % del área útil disponible sin fallar si `requestFullscreen()` es rechazado. En iOS, para ocultar por completo la barra de Safari se recomienda «Añadir a pantalla de inicio» (modo PWA standalone).
     - **Android (Chrome / Edge / Firefox Móvil):** Soporta `document.documentElement.requestFullscreen()` tras gesto táctil directo (`isTrusted`), aunque gestos del sistema operativo o teclados virtuales pueden salir de pantalla completa sin afectar a `MediaRecorder`.
