# OpenPrompter *(Nombre provisional — Fase 2)*

Teleprompter moderno, gratuito, **local-first** y **open source** con grabación integrada de audio y video, distribución universal mediante un único archivo HTML autónomo sin conexión (`openprompter.html`) e integración real mediante **Model Context Protocol (MCP)** y **Agent Skills**.

> **Estado actual:** **Fase 1 fusionada en `main` (`v0.1.0`) y Fase 2 implementada y verificada** en la rama `feat/phase-2-mcp` (`UX-003` lectura continua sin interrupciones, servidor `@openprompter/mcp-server` con 17 herramientas conectadas al estado real vía puente `127.0.0.1`, soporte multi-cliente Líder/Proxy, Agent Skill v0.2.0 y archivo autónomo `openprompter.html` independiente de MCP).
> Consulta [`docs/PROJECT_STATUS.md`](./docs/PROJECT_STATUS.md) para ver la matriz detallada de pruebas, seguridad e integraciones verificadas vs. documentadas.

---

## Características Implementadas (Fase 1)

- **Proyectos y guiones dinámicos:** Crea proyectos desde cero o desde plantillas genéricas (ES/EN); añade, renombra, duplica, elimina y reordena bloques; estimación de duración oral (`MM:SS`) por bloque y total según `WPM` configurable.
- **Intercambio universal y flujo con cualquier IA (sin MCP):** Importa/exporta proyectos completos en JSON versionado (`openprompter.project.v1`), importa archivos `.md` / `.txt` o pega directamente la salida en Markdown/JSON generada por cualquier asistente de IA (ver [`docs/EXCHANGE_FORMAT.md`](./docs/EXCHANGE_FORMAT.md)).
- **Teleprompter ergonómico con modos de lectura adaptativos (`UX-002`) y discurso continuo (`UX-003`):** Seis distribuciones independientes del modo de captura (`Automático`, `Estándar`, `Notebook` al ras de la cámara a `< 20 px` del borde superior, `Celular` vertical/horizontal con áreas seguras, `Escritorio` para cámaras externas y `Teleprompter físico` con espejo H/V y controles ocultables); ocultación por defecto de títulos de bloques y notas escénicas durante la lectura (`0 px` ocupados) con activación opcional en vivo sin perder la posición lógica; desplazamiento suave por delta de tiempo (0 % CPU en pausa), pantalla completa persistente, atajos de teclado, `Screen Wake Lock` y **Modo Solo Teleprompter** sin solicitar permisos multimedia.
- **Grabación transparente y segura:** Modos `Video + audio`, `Solo audio` y `Solo video`; relaciones `16:9`, `9:16`, `4:3`, `3:4`, `1:1`, `21:9` y `Personalizado` con recorte central sin deformación; selección de cámara y micrófono; vúmetro de actividad de micrófono en vivo; **diagnóstico real (`Solicitado` vs. `Sensor físico real` vs. `Salida efectiva`)** sin ocultar reescalados; volcado incremental a `IndexedDB` con verificación de reproducibilidad tras interrupciones y protección contra pérdida de tomas no confirmadas como guardadas.
- **Bilingüe y accesible:** Español e inglés con preferencia persistente, navegación por teclado y diseño adaptable a celulares y escritorio.

---

## Cuatro Modalidades de Acceso (Base de Código Única)

1. **Aplicación Web (`apps/web/dist/web/`):** Desplegable en cualquier servidor estático sin backend, sin cuentas ni claves API.
2. **Archivo HTML Autónomo (`apps/web/dist/standalone/openprompter.html`):** Un único archivo autocontenido (~247 KB / ~66.5 KB gzip) con todo el HTML, CSS y JavaScript incrustados, cero CDNs, cero conexiones automáticas de red y ejecución 100 % offline mediante `file://`, descargable directamente desde la propia interfaz web.
3. **Servidor MCP Opcional (`packages/mcp-server/`):** Servidor `stdio` oficial (`@modelcontextprotocol/server` v2.6) con 17 herramientas validadas, almacén local canónico (`~/.openprompter/projects/*.json`) operativo incluso con el navegador cerrado y puente loopback autenticado (`127.0.0.1:43110`) para sincronización bidireccional en tiempo real (ver [`integrations/README.md`](./integrations/README.md)).
4. **Agent Skill Portable (`skills/openprompter/SKILL.md`):** Estándar abierto `agentskills.io` (autodescubierta en Antigravity vía `.agents/skills.json`), útil tanto junto al servidor MCP como sin él (generando archivos JSON/Markdown listos para pegar en `openprompter.html`).

---

## Cómo Probar Localmente

### Requisitos
- **Node.js:** `>= 22.12.0` (verificado con Node `v24.11.0`)
- **pnpm:** `>= 10.0.0` (`pnpm@10.28.0`)

### 1. Instalar, compilar y verificar todo el proyecto
```bash
pnpm install
pnpm run verify
```

### 2. Iniciar la aplicación web en modo desarrollo o vista previa local
```bash
# Servidor de desarrollo con recarga en caliente (Contexto Seguro localhost)
pnpm --filter @openprompter/web dev

# O servir la compilación estática de producción en http://127.0.0.1:4173
pnpm run build
pnpm --filter @openprompter/web exec vite preview --outDir dist/web --host 127.0.0.1 --port 4173
```

### 3. Usar el archivo HTML autónomo sin servidor
Tras ejecutar `pnpm run build` (o `pnpm run build:singlefile`), abre directamente en tu navegador:
```text
apps/web/dist/standalone/openprompter.html
```

### 4. Ejecutar pruebas extremo a extremo (Playwright)
```bash
# Suite E2E principal (incluye pruebas offline sobre file:// y grabación simulada)
pnpm run test:e2e

# Matriz multi-navegador y móvil (Chrome, Edge, Chromium, Firefox, WebKit, Android, iOS)
pnpm run test:e2e:matrix
```

---

## Documentación Principal

- [Auditoría del HTML original](./docs/HTML_AUDIT.md)
- [Arquitectura y compilación dual Web / HTML autónomo](./docs/ARCHITECTURE.md)
- [Formato de intercambio JSON y Markdown con IA sin MCP](./docs/EXCHANGE_FORMAT.md)
- [Diseño de integración MCP (Fase 2)](./docs/MCP_DESIGN.md)
- [Registro de Decisiones Técnicas (ADRs)](./docs/DECISIONS.md)
- [Estado verificable y matriz de compatibilidad](./docs/PROJECT_STATUS.md)
- [Roadmap y Backlog](./ROADMAP.md)
- [Política de Seguridad y Privacidad](./SECURITY.md)

---

## Licencia

Distribuido bajo la licencia [MIT](./LICENSE).
