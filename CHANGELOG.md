# Changelog

Todos los cambios relevantes de este proyecto se documentan en este archivo siguiendo [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/) y [Versionado Semántico](https://semver.org/lang/es/).

## [Unreleased]

### Added (Fase 1 — Teleprompter Genérico, Grabación Transparente y HTML Autónomo)
- **Gestión completa de proyectos y bloques dinámicos (`@openprompter/core`, `apps/web`):** Creación de proyectos en blanco o desde plantillas genéricas bilingües (ES/EN), edición de título/descripción/WPM, creación, renombrado personalizado, duplicación, eliminación y reordenamiento de bloques con estimación de duración oral por bloque y total.
- **Formato de intercambio versionado (`openprompter.project.v1`) y flujo IA sin MCP:** Exportación e importación JSON validada con `zod` (límite de seguridad de 2 MB), exportación e importación de Markdown estructurado/texto plano y diálogo «Pegar guion / IA» con prompt sugerido copiable en 1 clic (`docs/EXCHANGE_FORMAT.md`).
- **Teleprompter modular sin frameworks externos:** Desplazamiento por delta de tiempo sin consumo de CPU en pausa, ajuste manual de posición sin saltos, controles de velocidad, tamaño tipográfico, interlineado y ancho de columna, espejo horizontal y vertical del texto independiente de la cámara, guía visual de lectura cercana a la cámara, pantalla completa, `Screen Wake Lock`, atajos de teclado y modo «Solo Teleprompter» sin solicitar permisos multimedia.
- **Estudio de grabación y diagnóstico honesto de hardware:** Modos `Video + audio`, `Solo audio` y `Solo video`; relaciones `16:9`, `9:16`, `4:3`, `3:4`, `1:1`, `21:9` y personalizada con recorte central sin deformación sincronizado con `requestVideoFrameCallback`; selección de cámara y micrófono; medidor Web Audio de nivel de micrófono; HUD de grabación activa cercano a la cámara; cuenta regresiva cancelable; nombres de archivo basados en proyecto, bloque y fecha; y tabla comparativa `Solicitado` vs. `Sensor físico real` vs. `Salida efectiva` con aviso explícito cuando existe reescalado.
- **Persistencia resiliente y recuperación verificada de grabaciones:** Cascada `IndexedDB` → `localStorage` → `Memoria`, manejo de cuota agotada, volcado incremental de fragmentos de grabación cada 1 s a `IndexedDB`, comprobación real de reproducibilidad del contenedor (`verifyMediaBlobPlayable`) tras interrupciones y flujo de confirmación explícita de guardado para nunca eliminar silenciosamente una toma no guardada.
- **HTML autónomo descargable (`openprompter.html`) plenamente funcional:** Descarga directa desde la barra superior (tanto en servidor web como re-exportación limpia sin guiones privados desde `file://`) y suite automatizada Playwright E2E verificando operación offline sobre `file://` con cero peticiones externas.

### Added (Fase 0 — Diagnóstico y Fundaciones)
- Auditoría técnica completa de la base funcional original en `docs/HTML_AUDIT.md`, preservando el archivo de referencia localmente y excluyéndolo de Git mediante `.gitignore`.
- Estructura modular TypeScript con `pnpm` workspaces (`apps/web`, `packages/core`, `packages/mcp-server`), Biome, Vitest y GitHub Actions CI.
- Diseño de arquitectura MCP con sincronización de estado real vía puente loopback `127.0.0.1` (`docs/MCP_DESIGN.md`), plantillas en `integrations/` y Skill inicial en `skills/openprompter/SKILL.md`.
