# LibreCue — Public Beta `v0.2.2`

> **Your words. Your voice. Your freedom.**  
> **Tus palabras. Tu voz. Tu libertad.**

![LibreCue Public Beta v0.2.2](./docs/assets/og-image.png)

Teleprompter moderno, gratuito, **local-first** y **open source (MIT)** con estudio de grabación de audio y video integrado, lectura al ras de la cámara (`< 20 px`), distribución universal mediante un único archivo HTML autónomo sin conexión (`librecue.html`) e integración opcional mediante **Model Context Protocol (MCP)** y **Agent Skills**.

- **Landing pública (ES / EN):** `https://viniciorm.github.io/librecue/`
- **Abrir teleprompter web:** `https://viniciorm.github.io/librecue/app/`
- **Descargar HTML autónomo (`v0.2.2` Offline):** [`librecue.html`](https://github.com/viniciorm/librecue/releases/download/v0.2.2/librecue.html)
- **Releases y hashes SHA-256 verificados:** [`Releases (v0.2.2 Public Beta)`](https://github.com/viniciorm/librecue/releases)
- **Migración desde OpenPrompter (`v0.1.0` / `v0.2.0`):** [`docs/MIGRATION_FROM_OPENPROMPTER.md`](./docs/MIGRATION_FROM_OPENPROMPTER.md) *(100 % retrocompatible con `openprompter.project.v1`, proyectos locales y sesiones MCP)*.

> **Gratuito y respetuoso con el usuario:** Sin registro, sin publicidad, sin telemetría y sin dependencias obligatorias de IA.  
> **Estabilidad de la Public Beta:** La rama `main` mantiene estable la versión pública `v0.2.2` mientras las capacidades de la **Fase 3** (grabación de pantalla, cámara flotante, teleprompter flotante para demos y subtítulos SRT/VTT guiados por lectura) se desarrollan en una rama independiente.

---

## Capturas Reales de la Interfaz (`v0.2.2`)

### 1. Modo Ensayo en Distribución Notebook al ras de la cámara (`UX-002` + `UX-003` + `UX-004`)
Separa la preparación del inicio efectivo de captura: ensaya el guion con vista previa de cámara, vúmetro en tiempo real, primera línea hablada a menos de `20 px` del borde superior, lectura continua sin pausas por títulos/notas (`0 px` ocupados) y ajustes rápidos `A−`/`A+` y `−`/`+` (`0` llamadas a `MediaRecorder` durante el ensayo), antes de pulsar **«● Iniciar grabación»**.

![Modo ensayo en Notebook y lectura continua](./docs/assets/screenshots/01-notebook-continuous-reading.png)

### 2. Estudio de Grabación, Ajustes Rápidos de Lectura, Diagnóstico del Sensor y Estado MCP
Formatos `16:9`, `9:16`, `4:3`, `3:4`, `1:1`, `21:9` y personalizado con recorte proporcional sin deformación, controles previos de velocidad proporcional (`px/s` y `~PPM`/`~WPM`) y tamaño tipográfico con muestra en vivo, botón **«Preparar grabación»**, vúmetro Web Audio aislado y tabla comparativa **Solicitado vs. Sensor físico real vs. Salida efectiva**.

![Estudio de grabación y diagnóstico](./docs/assets/screenshots/02-studio-mcp-diagnostics.png)

### 3. Grabación Activa, Editor de Guiones por Bloques y Modo Ensayo Móvil
| Grabación activa en Notebook (`BUG-003` + `BUG-004`) | Editor por bloques y estimación oral (`WPM`) | Modo Celular adaptable en ensayo (`UX-002` + `UX-004`) |
| :---: | :---: | :---: |
| ![Grabación activa en Notebook](./docs/assets/screenshots/05-notebook-active-recording.png) | ![Editor de guiones por bloques](./docs/assets/screenshots/03-script-editor-blocks.png) | ![Modo Celular adaptable en ensayo](./docs/assets/screenshots/04-mobile-adaptive.png) |

---

## Características Principales (`v0.2.2`)

- **Modo ensayo antes de grabar (`UX-004`):** Abre la interfaz inmersiva real con cámara, micrófono y guion para ensayar cuantas veces quieras sin generar archivos, ajustar velocidad/tipografía y comenzar a grabar desde el inicio por defecto o desde la posición actual.
- **Controles proporcionales de velocidad y tipografía (`BUG-003` & `BUG-004`):** Botones directos `−`/`+` (paso proporcional `~15 %` con lectura dinámica `~PPM`/`~WPM`) y `A−`/`A+` (`18–84 px`) visibles en el HUD, cajón plegable y estudio previo sin perder la posición lógica del guion.

- **Proyectos y guiones dinámicos:** Crea proyectos desde cero o plantillas bilingües (ES/EN); añade, renombra, duplica, elimina y reordena bloques; estimación de duración oral (`MM:SS`) por bloque y total excluyendo títulos y notas escénicas.
- **Intercambio universal con o sin MCP (`openprompter.project.v1` compatible):** Exporta e importa proyectos completos en JSON versionado, archivos `.md` / `.txt` o pega directamente guiones generados por cualquier asistente de IA ([`docs/EXCHANGE_FORMAT.md`](./docs/EXCHANGE_FORMAT.md)).
- **6 modos de lectura adaptativos independientes de la captura:** `Automático`, `Estándar`, `Notebook` (`< 20 px`), `Celular` (vertical/horizontal respetando áreas seguras), `Escritorio` (cámaras externas) y `Teleprompter físico` (espejo H/V sobre fondo negro puro), combinables con `Video + audio`, `Solo audio`, `Solo video` o `Solo lectura` (`0` permisos de hardware).
- **Privacidad y recuperación local:** Volcado incremental a `IndexedDB` con verificación real de reproducibilidad tras interrupciones, protección contra descarte accidental de tomas no guardadas y liberación estricta de cámara y micrófono (`track.stop()`).
- **Bilingüe y accesible:** Interfaz completa en **español e inglés**, atajos de teclado, `Fullscreen API` y `Screen Wake Lock`.

---

## Cuatro Modalidades de Acceso (Base de Código Única)

1. **Aplicación Web (`dist/site/app/`):** Uso directo desde navegador sin registro, sin instalaciones y sin claves API.
2. **Archivo HTML Autónomo (`librecue.html`):** Un único archivo autocontenido (`~290 KB` / `~75 KB` gzip) con cero CDNs y cero conexiones automáticas de red, ejecutable offline mediante `file://`.
3. **Servidor MCP Local Opcional (`packages/mcp-server/`):** Servidor `stdio` oficial (`@modelcontextprotocol/server` v2.6) con **17 herramientas validadas con Zod**, almacén canónico atómico (`~/.librecue/` con detección automática retrocompatible de `~/.openprompter/`), puente loopback exclusivo en `127.0.0.1:43110` con credenciales de sesión revocables persistentes, resolución explícita de conflictos y bloqueo del guion durante grabaciones activas ([`integrations/README.md`](./integrations/README.md)).
4. **Agent Skill Portable (`skills/librecue/SKILL.md`):** Estándar abierto `agentskills.io` para redactar guiones hablados naturales, pitches y demos ajustados a una duración objetivo, con o sin servidor MCP.

---

## Plataformas Verificadas y Limitaciones de esta Public Beta

Siguiendo nuestra política de veracidad basada en evidencia, diferenciamos estrictamente las plataformas e integraciones **verificadas mediante ejecución real** de aquellas **documentadas y abiertas a validación comunitaria**:

| Categoría | Verificado en `v0.2.2` Beta | Documentado / Pendiente de validación comunitaria |
| :--- | :--- | :--- |
| **Navegadores y sistemas operativos** | **Windows 11 + Google Chrome / Microsoft Edge / Chromium** (validación manual con cámara, micrófono y parlantes físicos + suite E2E); **Firefox y WebKit Desktop + emulación móvil Pixel 7 / iPhone 14** en matriz automatizada Playwright. | Dispositivos físicos **Android**, **iOS / iPadOS** y **macOS Safari** con cámaras reales, notch físico y `MediaRecorder` nativo de Apple. |
| **Clientes MCP y Agent Skills** | **Google Antigravity** y **OpenAI Codex (Desktop App + CLI)** verificados extremo a extremo coexistiendo simultáneamente en modo Líder/Proxy (`127.0.0.1:43110`) con sincronización bidireccional en vivo, además del cliente oficial MCP SDK (`stdio`). | **Claude Code**, **Claude Desktop**, **Cursor** y **VS Code** cuentan con plantillas listas en [`integrations/`](./integrations/README.md), pero **aún no han sido probados interactivamente** y no se anuncian como verificados. |

### Limitaciones conocidas de la Beta `v0.2.2`
- **Ejecución desde `file://`:** Algunos navegadores con aislamiento estricto por archivo local (Safari, Firefox estricto o visores `content://` en móviles) restringen `IndexedDB` o `getUserMedia` bajo `file://`. En esos entornos, `librecue.html` mantiene operativa la lectura/edición en memoria y la exportación manual JSON/Markdown, o puede utilizarse la versión Web HTTPS.
- **Almacenamiento de la toma activa:** `v0.2.2` conserva y protege la toma activa/reciente para descarga inmediata en el contenedor nativo del navegador (`WebM` / `MP4`). La biblioteca local multi-toma, grabación de pantalla, cámara flotante, teleprompter flotante y subtítulos `SRT`/`VTT` guiados por lectura corresponden a la **Fase 3**.
- **Servidor MCP compilado desde código fuente:** Durante la Public Beta, el servidor MCP se ejecuta desde el repositorio compilado localmente (`pnpm install && pnpm run build`), previo a la publicación de paquetes en npm.

---

## Instalación Rápida Local y MCP (Opcional)

### Requisitos para compilar desde código fuente
- **Node.js:** `>= 22.12.0`
- **pnpm:** `>= 10.0.0` (`pnpm@10.28.0`)

```bash
git clone https://github.com/viniciorm/librecue.git
cd librecue
pnpm install
pnpm run verify
```

- **Abrir aplicación web local:** `pnpm --filter @openprompter/web dev`
- **Generar sitio público completo (`dist/site` — Landing + Web App + `librecue.html`):** `pnpm run build:site`
- **Configurar MCP y Agent Skill paso a paso:** consulta [`integrations/README.md`](./integrations/README.md) y [`skills/librecue/SKILL.md`](./skills/librecue/SKILL.md).
- **Revocar sesiones locales del puente MCP:** `node packages/mcp-server/dist/index.js --revoke-sessions`

---

## Documentación y Comunidad

- [Migración desde OpenPrompter (`v0.1.0` / `v0.2.0` → LibreCue `v0.2.1`)](./docs/MIGRATION_FROM_OPENPROMPTER.md)
- [Auditoría final de privacidad, seguridad y lanzamiento público](./docs/PUBLIC_LAUNCH_AUDIT.md)
- [Arquitectura y compilación dual Web / HTML autónomo](./docs/ARCHITECTURE.md)
- [Diseño y seguridad de la integración MCP](./docs/MCP_DESIGN.md)
- [Formato de intercambio JSON y Markdown con IA sin MCP](./docs/EXCHANGE_FORMAT.md)
- [Estado verificable y matriz completa de compatibilidad](./docs/PROJECT_STATUS.md)
- [Registro de Decisiones Técnicas (ADRs)](./docs/DECISIONS.md)
- [Roadmap y Backlog (Fase 3 en rama independiente)](./ROADMAP.md)
- [Guía para Contribuir](./CONTRIBUTING.md) · [Política de Seguridad](./SECURITY.md) · [Reportar Errores (Issues)](https://github.com/viniciorm/librecue/issues)

---

## Licencia

Distribuido bajo la licencia [MIT](./LICENSE).
