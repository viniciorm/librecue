# Roadmap y Backlog Priorizado — OpenPrompter

## Visión General de Fases

| Fase | Nombre | Estado | Objetivo principal |
| :---: | :--- | :--- | :--- |
| **Fase 0** | Diagnóstico y fundaciones | **Completada** | Auditoría del HTML base, investigación de nombre, arquitectura unificada, CI y repositorio privado. |
| **Fase 1** | Teleprompter genérico + `openprompter.html` | Pendiente de autorización | Migración funcional limpia, bloques dinámicos, persistencia resiliente, UI móvil/accesible y HTML autónomo completo. |
| **Fase 2** | Integración MCP real + Agent Skill | Planificada | Servidor MCP oficial (`stdio` + puente `127.0.0.1`) sincronizado con el estado real del navegador y pruebas en clientes reales. |
| **Fase 3** | Funcionalidades avanzadas | En evaluación futura | Subtítulos SRT/VTT, grabación de pantalla, PiP, control remoto móvil, biblioteca multi-toma (no implementar aún). |
| **Fase 4** | Lanzamiento público v1.0 | Planificada | Despliegue web público, paquete npm MCP, documentación bilingüe completa, video demo y apertura del repositorio. |

---

## Backlog Detallado y Priorizado

### Fase 0 — Diagnóstico y fundaciones *(Completada)*
- [x] Auditar íntegramente `CulturaGO-Teleprompter-D1.html` y conservarlo fuera de Git (`.gitignore`).
- [x] Investigar disponibilidad y colisiones de nombre en GitHub, npm, dominios DNS y tiendas de apps.
- [x] Definir arquitectura TypeScript monorepo con compilación dual (`dist/web` + `openprompter.html`).
- [x] Establecer contratos base en `@openprompter/core` con pruebas unitarias (`vitest`).
- [x] Configurar linting/formato (`Biome`), chequeo estático (`tsc`) y verificación offline (`verify-singlefile.mjs`).
- [x] Configurar GitHub Actions CI y repositorio privado provisional en `viniciorm/openprompter`.

---

### Fase 1 — Teleprompter genérico y HTML autónomo *(Próxima fase)*

#### Prioridad P0 (Núcleo funcional obligatorio)
- [ ] **P0.1 — Motor de proyectos y bloques dinámicos:** Crear múltiples proyectos independientes; crear, editar, eliminar, duplicar y reordenar bloques de guion sin acoplamiento a índices fijos ni reinicio forzado de cámara.
- [ ] **P0.2 — Motor de desplazamiento optimizado:** Migrar scroll por delta de tiempo activando `requestAnimationFrame` solo mientras se desplaza, sincronizando scroll manual/táctil en vivo e incorporando guía visual de lectura cercana al borde superior (cámara).
- [ ] **P0.3 — Motor de grabación fiel y diagnóstico real vs. solicitado:** Conservar modos `video`, `audio` y `silent`, todos los formatos (`16:9`, `9:16`, `4:3`, `3:4`, `1:1`, `21:9`, `custom`), resoluciones (`480p`–`2160p`), FPS (`24`, `30`, `60`), recorte central sin deformación, vista espejo CSS, cuenta regresiva y temporizador; mostrar `requested` vs `actualSensor` (`videoTrack.getSettings()`).
- [ ] **P0.4 — Persistencia local y protección contra pérdida de tomas:** Adaptador en cascada (`IndexedDB` → `localStorage` → Memoria) para autoguardado de proyectos/preferencias, más volcado incremental de fragmentos de grabación en `IndexedDB` y retención opcional de cámara activa entre tomas.
- [ ] **P0.5 — Entrega completa de `openprompter.html` y botón de descarga offline:** Incluir acción visible en la web para descargar `openprompter.html`, detección de contexto `file://` / `content://` y guía clara de alternativas si el navegador restringe `getUserMedia`.

#### Prioridad P1 (Experiencia de usuario, dispositivos y portabilidad)
- [ ] **P1.1 — Selección de cámara y micrófono:** Selector reactivo mediante `enumerateDevices()` y escucha de `devicechange`.
- [ ] **P1.2 — Modos de interfaz diferenciados:** Separación clara entre *Preparación de guion*, *Configuración*, *Modo Solo Teleprompter*, *Grabación activa* y *Revisión de toma*, más soporte de **Pantalla completa** y **Screen Wake Lock API** en móviles.
- [ ] **P1.3 — Importación y exportación segura:** Exportar/importar proyectos `.openprompter.json` (validados con Zod) y guiones en Markdown / texto plano, más estimación en vivo del tiempo de lectura por bloque y total.
- [ ] **P1.4 — Accesibilidad, teclado e internacionalización (ES / EN):** Atajos de teclado (`Espacio`, flechas de velocidad, `R`, `F`, `Esc`), etiquetas ARIA/labels completas, alto contraste y selector instantáneo Español / Inglés.
- [ ] **P1.5 — Pruebas de regresión y E2E offline:** Suite Playwright que abra `file:///.../openprompter.html` con red deshabilitada (`offline: true`) validando cero peticiones externas y flujo completo de guiones y teleprompter.

---

### Fase 2 — Integración MCP y Agent Skills

- [ ] **P2.1 — Almacén local canónico y Puente Loopback (`127.0.0.1`):** Persistencia atómica en `~/.openprompter/`, servidor local del mismo origen para la UI web, elección Líder/Proxy multi-cliente y defensa anti-DNS rebinding (`Host`, `Origin`, token efímero).
- [ ] **P2.2 — Implementación de las 13 herramientas MCP con `@modelcontextprotocol/server` v2:** `create_project`, `list_projects`, `get_project`, `create_script`, `get_script`, `update_script`, `add_script_block`, `reorder_script_blocks`, `estimate_duration`, `configure_recording`, `get_recording_config`, `open_teleprompter`, `get_recording_status`.
- [ ] **P2.3 — Transporte `stdio` predeterminado y evaluación controlada de Streamable HTTP local.**
- [ ] **P2.4 — Verificación real con clientes MCP:** Ejecutar y documentar pruebas verificadas en Google Antigravity, Claude Code, Claude Desktop, OpenAI Codex, Cursor y VS Code, actualizando la matriz de `integrations/README.md`.
- [ ] **P2.5 — Ampliación de `skills/openprompter/SKILL.md`:** Guías detalladas por tipo de público, plantillas de pitch/demo y flujos guiados con herramientas MCP.

---

### Fase 3 — Funcionalidades avanzadas *(Evaluación futura — No implementar aún)*

- Generación/exportación de subtítulos `SRT` y `VTT` sincronizados con el desplazamiento o transcripción opcional.
- Grabación de pantalla (`getDisplayMedia`) y composición Picture-in-Picture para demos de software.
- Control remoto desde teléfono celular en red local.
- Biblioteca histórica multi-toma, portadas/contraportadas, branding personalizado y conversión de contenedores.

---

### Fase 4 — Lanzamiento público (`v1.0.0`)

- Confirmación definitiva de nombre y dominio público.
- Despliegue automatizado de la aplicación web pública y adjunto automático de `openprompter.html` en GitHub Releases.
- Publicación del paquete `@openprompter/mcp-server` (o nombre definitivo) en npm.
- Documentación bilingüe completa (ES/EN), video demostrativo grabado con la propia herramienta y cambio de visibilidad del repositorio a público.
