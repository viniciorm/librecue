# Roadmap y Backlog Priorizado — OpenPrompter

## Visión General de Fases

| Fase | Nombre | Estado | Objetivo principal |
| :---: | :--- | :--- | :--- |
| **Fase 0** | Diagnóstico y fundaciones | **Completada** | Auditoría del HTML base, investigación de nombre, arquitectura unificada, CI y repositorio privado. |
| **Fase 1** | Teleprompter genérico + `openprompter.html` | **Completada (`v0.1.0` en `main`)** | Proyectos y bloques dinámicos, motor de teleprompter y grabación transparente, modos adaptativos (`UX-002`), ES/EN y HTML autónomo funcional. |
| **Fase 2** | Integración MCP real + Agent Skill + `UX-003` | **Completada (en revisión PR)** | Servidor MCP oficial (`stdio` + puente `127.0.0.1`), lectura continua sin interrupciones (`UX-003`), Skill portable v0.2.0 y demostración real desde Antigravity. |
| **Fase 3** | Funcionalidades avanzadas | Postergada | Biblioteca histórica de grabaciones, subtítulos SRT/VTT, grabación de pantalla, PiP, control remoto móvil. |
| **Fase 4** | Lanzamiento público v1.0 | Planificada | Decisión final de marca (`OpenPrompter` vs `LibreCue`), despliegue web público, paquete npm MCP y apertura del repositorio. |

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

### Fase 2 — Integración MCP, Agent Skills y UX-003 *(Completada en `feat/phase-2-mcp`)*

- [x] **UX-003 — Lectura continua sin interrupciones:** Opciones independientes para mostrar/ocultar títulos de bloques y notas escénicas (ocultos por defecto con `0 px` de espacio vertical), cambio en vivo preservando posición lógica y exclusión en estimación de duración.
- [x] **P2.1 — Almacén local canónico (`~/.openprompter/`) compatible con `openprompter.project.v1` y Puente Loopback (`127.0.0.1`) con escrituras atómicas y control de conflictos.**
- [x] **P2.2 — Implementación de las 17 herramientas MCP con `@modelcontextprotocol/server` v2.6 conectadas al estado vivo de la aplicación web y operativas también con el navegador cerrado.**
- [x] **P2.3 — Transporte `stdio` limpio, coordinador multi-cliente Líder/Proxy y protecciones contra DNS rebinding, CSRF y acceso sin token.**
- [x] **P2.4 — Agent Skill v0.2.0 portable, configuraciones para 6 clientes y demostración real extremo a extremo desde Google Antigravity.**

---

### Fase 3 — Funcionalidades avanzadas *(Postergada)*

- Biblioteca histórica local de múltiples grabaciones/tomas por proyecto.
- Integraciones específicas con hardware profesional de teleprompter y pedales/controles remotos desde celular.
- Subtítulos `SRT` / `VTT`, transcripción local/opcional y traducción de guiones.
- Grabación de pantalla, Picture-in-Picture, portadas/contraportadas y control remoto desde celular.

---

### Fase 4 — Lanzamiento público (`v1.0.0`)

- Evaluación final de nombre definitivo (`OpenPrompter` vs `LibreCue`).
- Despliegue web público, publicación npm del servidor MCP, release con `openprompter.html` y apertura pública del repositorio.
