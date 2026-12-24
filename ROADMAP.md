# Roadmap y Backlog Priorizado — LibreCue

## Visión General de Fases

| Fase | Nombre | Estado | Objetivo principal |
| :---: | :--- | :--- | :--- |
| **Fase 0** | Diagnóstico y fundaciones | **Completada** | Auditoría del HTML base, investigación de nombre, arquitectura unificada, CI y repositorio privado. |
| **Fase 1** | Teleprompter genérico + `openprompter.html` | **Completada (`v0.1.0` en `main`)** | Proyectos y bloques dinámicos, motor de teleprompter y grabación transparente, modos adaptativos (`UX-002`), ES/EN y HTML autónomo funcional. |
| **Fase 2** | Integración MCP real + Agent Skill + `UX-003` + Identidad LibreCue + `v0.2.2` | **Completada (`v0.2.2` Public Beta en `main`)** | Servidor MCP oficial (`stdio` + puente `127.0.0.1` con sesiones revocables), lectura continua (`UX-003`), controles proporcionales de velocidad/tipografía (`BUG-003`/`BUG-004`), modo ensayo antes de grabar (`UX-004`), identidad definitiva **LibreCue (`librecue.html`)** con retrocompatibilidad 100 % `openprompter.project.v1` e interoperabilidad verificada en Antigravity y Codex. |
| **Fase 3** | Grabación de pantalla, cámara/teleprompter flotante y subtítulos | **En progreso en `feat/phase-3-screen-pip-captions`** (`D1` + `D2` integrados con `v0.2.2`; `D3` en desarrollo, manteniendo `main` estable en `v0.2.2`) | Grabación de pantalla (`D1`), cámara flotante configurable (`D2`, burbuja circular mediana inferior derecha por defecto), teleprompter flotante para demos (`D3`, con aviso en captura de escritorio completo), subtítulos SRT/VTT guiados por lectura (`D4`) y biblioteca local ligera de tomas. |
| **Fase 4** | Lanzamiento estable `v1.0.0` (GA) | Planificada tras Public Beta y Fase 3 | Validación comunitaria en dispositivos físicos móviles/macOS y clientes MCP restantes, publicación en npm y release `v1.0.0`. |

---

## Estado Detallado del Backlog

### Fase 0 — Diagnóstico y fundaciones *(Completada)*
- [x] Auditar íntegramente `CulturaGO-Teleprompter-D1.html` y conservarlo fuera de Git (`.gitignore`).
- [x] Investigar disponibilidad y colisiones de nombre (`LibreCue` preseleccionado como candidato alternativo).
- [x] Definir arquitectura TypeScript monorepo con compilación dual (`dist/web` + `openprompter.html`).
- [x] Configurar linting (`Biome`), chequeo estático (`tsc`), tests (`Vitest`) y GitHub Actions CI.

---

### Fase 1 — Teleprompter genérico y HTML autónomo *(Completada en `feat/phase-1-teleprompter`)*

#### Prioridad P0
- [x] **P0.1 — Gestión de proyectos independientes y bloques dinámicos:** Creación desde proyecto vacío o plantillas genéricas (ES/EN), nombres personalizados por bloque, edición, duplicación, eliminación y reordenamiento sin apagar dispositivos.
- [x] **P0.2 — Motor de desplazamiento optimizado y cercano a la cámara:** `requestAnimationFrame` activo únicamente al desplazar, ajuste manual de posición sin saltos, interlineado y ancho de columna configurables, espejo H/V del texto independiente de la cámara y guía visual en la zona superior cercana a la lente.
- [x] **P0.3 — Motor de grabación completo y diagnóstico honesto:** Modos `video`, `audio` y `silent`, relaciones predefinidas y personalizadas con recorte central sin deformación, vista espejo CSS, cuenta regresiva cancelable, temporizador y tabla `Solicitado` vs. `Sensor físico real` vs. `Salida efectiva` con advertencia explícita de reescalado.
- [x] **P0.4 — Persistencia local, protección de tomas y recuperación verificada:** Cascada `IndexedDB` → `localStorage` → `Memoria`, manejo de errores de cuota, volcado incremental de fragmentos de grabación a `IndexedDB`, verificación real de reproducibilidad (`verifyMediaBlobPlayable`) tras interrupciones y confirmación explícita de guardado antes de descartar o sobrescribir tomas.
- [x] **P0.5 — Entregable `openprompter.html` autónomo 100 % funcional:** Compilado desde la misma base de código, descarga directa desde la aplicación web (e incluso re-exportación limpia sin datos privados desde `file://`), cero CDNs y cero solicitudes externas.

#### Prioridad P1
- [x] **P1.1 — Selección de cámara/micrófono y vúmetro en vivo:** `enumerateDevices()`, escucha `devicechange` y medidor Web Audio RMS de actividad del micrófono.
- [x] **P1.2 — Separación de vistas, Modo Solo Teleprompter, Pantalla completa y Wake Lock:** 5 áreas diferenciadas (*Proyectos*, *Editor de guion*, *Solo Teleprompter*, *Grabación / HUD Activo*, *Revisar toma*), `Fullscreen API` y `Screen Wake Lock API`.
- [x] **P1.3 — Formato de intercambio versionado y flujo IA sin MCP:** Exportación/importación `openprompter.project.v1` (`.json`), importación `.md`/`.txt` y modal *Pegar guion / IA* con generador de prompt y protección XSS/tamaño (`<= 2 MB`).
- [x] **P1.4 — Accesibilidad, teclado e idiomas ES/EN:** Atajos documentados (`Espacio`, `R`, `↑/↓`, `Shift+↑/↓`, `+/-`, `M`, `G`, `F`, `Esc`, `?`) y selector Español/Inglés persistente.
- [x] **P1.5 — Pruebas unitarias y E2E multi-navegador y offline (`file://`):** Suite Vitest + matriz Playwright (Chrome, Edge, Chromium, Firefox, WebKit, Android e iOS emulados) integrada en CI.
- [x] **UX-001 & UX-002 — Modos de lectura adaptativos y teleprompter al ras de la cámara:** Distribuciones `Automático`, `Estándar`, `Notebook` (`< 20 px` del borde superior), `Celular` (vertical/horizontal con áreas seguras), `Escritorio` y `Teleprompter físico`, perfiles persistentes por dispositivo/proyecto y parámetros listos para MCP/Agent Skills.

---

### Fase 2 & Public Beta (`v0.2.0` → `v0.2.2`) — Integración MCP, Agent Skills, UX-003 y Modo Ensayo UX-004 *(Completada y publicada en `main`)*

- [x] **UX-003 — Lectura continua sin interrupciones:** Opciones independientes para mostrar/ocultar títulos de bloques y notas escénicas (ocultos por defecto con `0 px` de espacio vertical), cambio en vivo preservando posición lógica y exclusión en estimación de duración.
- [x] **P2.1 — Almacén local canónico (`~/.librecue/` con compatibilidad automática `~/.openprompter/`) compatible con `openprompter.project.v1` y Puente Loopback (`127.0.0.1`) con escrituras atómicas, concurrencia optimista (`expectedUpdatedAt`) y resolución explícita de conflictos sin sobrescrituras silenciosas (`ADR-016`).**
- [x] **P2.2 — Implementación de las 17 herramientas MCP con `@modelcontextprotocol/server` v2.6 conectadas al estado vivo de la aplicación web, operativas con el navegador cerrado y con bloqueo del texto hablado durante grabaciones activas.**
- [x] **P2.3 — Transporte `stdio` limpio, coordinador multi-cliente Líder/Proxy, `ws-minimal.ts` RFC 6455 endurecido (`ADR-015`) y credenciales de sesión revocables persistentes entre reinicios del servidor MCP (`BUG-002` / `ADR-017`).**
- [x] **P2.4 — Agent Skill portable (`skills/librecue/SKILL.md`), configuraciones para 6 clientes e interoperabilidad real verificada entre Google Antigravity, OpenAI Codex y navegador.**
- [x] **Public Beta `v0.2.1` & `v0.2.2` (`BUG-003`, `BUG-004`, `UX-004`):** Identidad definitiva LibreCue (`librecue.html`), landing pública bilingüe en GitHub Pages, controles proporcionales de velocidad (`px/s` + `~PPM`/`~WPM`), controles tipográficos visibles (`A−`/`A+`) y **Modo ensayo antes de grabar (`UX-004`)**.

---

### Fase 3 — Funcionalidades avanzadas *(En progreso en `feat/phase-3-screen-pip-captions`, manteniendo `main` estable en `v0.2.2`)*

- [x] **D1 — Grabación de pantalla (`getDisplayMedia`):** Pantalla, ventana o pestaña en modos `screen_cam`, `screen_mic` y `screen_only`, audio de sistema opcional mezclado sin retorno (`BUG-001`), diagnóstico de superficie/resolución/FPS y guardado seguro de tomas *(en validación manual conjunta; pendiente comprobación física de FPS en segundo plano)*.
- [x] **D2 — Cámara flotante configurable:** Circular y rectangular redondeada, 4 esquinas, 3 tamaños + escala personalizada (`10 %–48 %`), márgenes configurables (`1 %–12 %`), ocultar/mostrar y mover/redimensionar en vivo sin cortar `MediaRecorder`, espejo independiente entre vista previa y grabación, persistencia, MCP y compatibilidad con `librecue.html` *(en validación manual conjunta)*.
- [x] **D3 — Teleprompter flotante para demostraciones (`Document Picture-in-Picture` + ventana compacta alternativa):** Texto al ras del borde superior cercano a la cámara con controles inferiores (`▶/⏸`, `↺`, `−/+` velocidad, `A−/A+` tipografía, `● Grabar` / `■ Detener`), sincronización sobre el **único motor `TeleprompterEngine`** (con desplazamiento continuo aunque la pestaña principal pase a segundo plano), integración completa con `Modo ensayo` (`UX-004`), advertencia explícita cuando se captura pantalla completa (`displaySurface === "monitor"`) y funcionamiento offline en `librecue.html`.
- [ ] **D4 — Subtítulos (`SRT` / `VTT`) guiados por lectura:** Pendiente de aprobación previa.
- [ ] **Opcional — Biblioteca histórica local ligera de múltiples tomas.**

---

### Fase 4 — Requisitos Previos al Lanzamiento Estable (`v1.0.0` GA)

- [ ] Pruebas reales con **Claude Code**, **Claude Desktop**, **Cursor** y **VS Code**.
- [ ] Validación manual en dispositivos físicos **Android**, **iOS** y **macOS**.
- [ ] Revisión independiente de seguridad del servidor MCP y puente loopback.
- [ ] Confirmación visual final de `UX-003` durante una grabación completa de extremo a extremo.
- [ ] Publicación de paquetes en npm y primera release estable `v1.0.0`.
