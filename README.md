# OpenPrompter — Public Beta `v0.2.0`

![OpenPrompter Public Beta v0.2.0](./docs/assets/og-image.png)

Teleprompter moderno, gratuito, **local-first** y **open source (MIT)** con estudio de grabación de audio y video integrado, lectura al ras de la cámara (`< 20 px`), distribución universal mediante un único archivo HTML autónomo sin conexión (`openprompter.html`) e integración opcional mediante **Model Context Protocol (MCP)** y **Agent Skills**.

- **Landing pública (ES / EN):** `https://viniciorm.github.io/openprompter/`
- **Abrir teleprompter web:** `https://viniciorm.github.io/openprompter/app/`
- **Descargar HTML autónomo (`v0.2.0` Offline):** [`openprompter.html`](https://github.com/viniciorm/openprompter/releases/download/v0.2.0/openprompter.html)  
  `SHA-256: CF2DC346E056E0D460F9641FD75792484A1B7520970E6F051CA04F965A6C154C`
- **Releases y artefactos verificados:** [`Releases (v0.2.0 Public Beta / v0.1.0)`](https://github.com/viniciorm/openprompter/releases)

> **Estabilidad de la Public Beta:** La rama `main` mantiene estable la versión pública `v0.2.0` mientras las nuevas capacidades de la **Fase 3** (grabación de pantalla, cámara flotante, teleprompter para demos de software y subtítulos) se desarrollan en una rama independiente.  
> *Proyecto open source independiente bajo licencia MIT, sin cuentas, sin claves API, sin telemetría y sin afiliación con aplicaciones móviles comerciales homónimas.*

---

## Capturas Reales de la Interfaz (`v0.2.0`)

### 1. Modo Notebook al ras de la cámara (`UX-002`) + Lectura continua (`UX-003`)
Primera línea hablada a menos de `20 px` del borde superior de la pantalla, títulos y notas escénicas ocultos por defecto durante la lectura (`0 px` ocupados) y vista previa flotante sin retorno de audio a parlantes (`BUG-001`).

![Modo Notebook y lectura continua](./docs/assets/screenshots/01-notebook-continuous-reading.png)

### 2. Estudio de Grabación, Diagnóstico Transparente del Sensor y Estado MCP
Formatos `16:9`, `9:16`, `4:3`, `3:4`, `1:1`, `21:9` y personalizado con recorte proporcional sin deformación, vúmetro Web Audio aislado y tabla comparativa **Solicitado vs. Sensor físico real vs. Salida efectiva**.

![Estudio de grabación y diagnóstico](./docs/assets/screenshots/02-studio-mcp-diagnostics.png)

### 3. Editor de Guiones por Bloques y Adaptación Móvil
| Editor por bloques y estimación oral (`WPM`) | Modo Celular adaptable (`UX-002`) |
| :---: | :---: |
| ![Editor de guiones por bloques](./docs/assets/screenshots/03-script-editor-blocks.png) | ![Modo Celular adaptable](./docs/assets/screenshots/04-mobile-adaptive.png) |

---

## Características Principales (`v0.2.0`)

- **Proyectos y guiones dinámicos:** Crea proyectos desde cero o plantillas bilingües (ES/EN); añade, renombra, duplica, elimina y reordena bloques; estimación de duración oral (`MM:SS`) por bloque y total excluyendo títulos y notas escénicas.
- **Intercambio universal con o sin MCP:** Exporta e importa proyectos completos en JSON versionado (`openprompter.project.v1`), archivos `.md` / `.txt` o pega directamente guiones generados por cualquier asistente de IA ([`docs/EXCHANGE_FORMAT.md`](./docs/EXCHANGE_FORMAT.md)).
- **6 modos de lectura adaptativos independientes de la captura:** `Automático`, `Estándar`, `Notebook` (`< 20 px`), `Celular` (vertical/horizontal respetando áreas seguras), `Escritorio` (cámaras externas) y `Teleprompter físico` (espejo H/V sobre fondo negro puro), combinables con `Video + audio`, `Solo audio`, `Solo video` o `Solo lectura` (`0` permisos de hardware).
- **Privacidad y recuperación local:** Volcado incremental a `IndexedDB` con verificación real de reproducibilidad tras interrupciones, protección contra descarte accidental de tomas no guardadas y liberación estricta de cámara y micrófono (`track.stop()`).
- **Bilingüe y accesible:** Interfaz completa en **español e inglés**, atajos de teclado, `Fullscreen API` y `Screen Wake Lock`.

---

## Cuatro Modalidades de Acceso (Base de Código Única)

1. **Aplicación Web (`dist/site/app/`):** Uso directo desde navegador sin registro, sin instalaciones y sin claves API.
2. **Archivo HTML Autónomo (`openprompter.html`):** Un único archivo autocontenido (`~267 KB` / `~71 KB` gzip) con cero CDNs y cero conexiones automáticas de red, ejecutable offline mediante `file://`.
3. **Servidor MCP Local Opcional (`@openprompter/mcp-server`):** Servidor `stdio` oficial (`@modelcontextprotocol/server` v2.6) con **17 herramientas validadas con Zod**, almacén canónico atómico (`~/.openprompter/projects/*.json`), puente loopback exclusivo en `127.0.0.1:43110` con credenciales de sesión revocables persistentes, resolución explícita de conflictos y bloqueo del guion durante grabaciones activas ([`integrations/README.md`](./integrations/README.md)).
4. **Agent Skill Portable (`skills/openprompter/SKILL.md`):** Estándar abierto `agentskills.io` para redactar guiones hablados naturales, pitches y demos ajustados a una duración objetivo, con o sin servidor MCP.

---

## Plataformas Verificadas y Limitaciones de esta Public Beta

Siguiendo nuestra política de veracidad basada en evidencia, diferenciamos estrictamente las plataformas e integraciones **verificadas mediante ejecución real** de aquellas **documentadas y abiertas a validación comunitaria**:

| Categoría | Verificado en `v0.2.0` Beta | Documentado / Pendiente de validación comunitaria |
| :--- | :--- | :--- |
| **Navegadores y sistemas operativos** | **Windows 11 + Google Chrome / Microsoft Edge / Chromium** (validación manual con cámara, micrófono y parlantes físicos + suite E2E); **Firefox y WebKit Desktop + emulación móvil Pixel 7 / iPhone 14** en matriz automatizada Playwright (`95` pruebas aprobadas). | Dispositivos físicos **Android**, **iOS / iPadOS** y **macOS Safari** con cámaras reales, notch físico y `MediaRecorder` nativo de Apple. |
| **Clientes MCP y Agent Skills** | **Google Antigravity** y **OpenAI Codex (Desktop App + CLI)** verificados extremo a extremo coexistiendo simultáneamente en modo Líder/Proxy (`127.0.0.1:43110`) con sincronización bidireccional en vivo, además del cliente oficial MCP SDK (`stdio`). | **Claude Code**, **Claude Desktop**, **Cursor** y **VS Code** cuentan con plantillas listas en [`integrations/`](./integrations/README.md), pero **aún no han sido probados interactivamente** y no se anuncian como verificados. |

### Limitaciones conocidas de la Beta `v0.2.0`
- ** Ejecución desde `file://`:** Algunos navegadores con aislamiento estricto por archivo local (Safari, Firefox estricto o visores `content://` en móviles) restringen `IndexedDB` o `getUserMedia` bajo `file://`. En esos entornos, `openprompter.html` mantiene operativa la lectura/edición en memoria y la exportación manual JSON/Markdown, o puede utilizarse la versión Web HTTPS.
- **Almacenamiento de la toma activa:** `v0.2.0` conserva y protege la toma activa/reciente para descarga inmediata en el contenedor nativo del navegador (`WebM` / `MP4`). La biblioteca histórica multi-toma, grabación de pantalla, cámara flotante y subtítulos `SRT`/`VTT` corresponden a la **Fase 3**.
- **Servidor MCP compilado desde código fuente:** Durante la Public Beta, `@openprompter/mcp-server` se ejecuta desde el repositorio compilado localmente (`pnpm install && pnpm run build`), previo a la publicación de paquetes en npm.

---

## Instalación Rápida Local y MCP (Opcional)

### Requisitos para compilar desde código fuente
- **Node.js:** `>= 22.12.0`
- **pnpm:** `>= 10.0.0` (`pnpm@10.28.0`)

```bash
git clone https://github.com/viniciorm/openprompter.git
cd openprompter
pnpm install
pnpm run verify
```

- **Abrir aplicación web local:** `pnpm --filter @openprompter/web dev`
- **Generar sitio público completo (`dist/site` — Landing + Web App + `openprompter.html`):** `pnpm run build:site`
- **Configurar MCP y Agent Skill paso a paso:** consulta [`integrations/README.md`](./integrations/README.md) y [`skills/openprompter/SKILL.md`](./skills/openprompter/SKILL.md).
- **Revocar sesiones locales del puente MCP:** `node packages/mcp-server/dist/index.js --revoke-sessions`

---

## Documentación y Comunidad

- [Auditoría de seguridad, historial Git y nombres (Public Beta)](./docs/PUBLIC_LAUNCH_AUDIT.md)
- [Arquitectura y compilación dual Web / HTML autónomo](./docs/ARCHITECTURE.md)
- [Diseño y seguridad de la integración MCP](./docs/MCP_DESIGN.md)
- [Formato de intercambio JSON y Markdown con IA sin MCP](./docs/EXCHANGE_FORMAT.md)
- [Estado verificable y matriz completa de compatibilidad](./docs/PROJECT_STATUS.md)
- [Registro de Decisiones Técnicas (ADRs)](./docs/DECISIONS.md)
- [Roadmap y Backlog (Fase 3 en curso en rama independiente)](./ROADMAP.md)
- [Guía para Contribuir](./CONTRIBUTING.md) · [Política de Seguridad](./SECURITY.md) · [Reportar Errores (Issues)](https://github.com/viniciorm/openprompter/issues)

---

## Licencia

Distribuido bajo la licencia [MIT](./LICENSE).
