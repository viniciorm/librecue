# OpenPrompter *(Nombre provisional en Fase 0)*

Teleprompter moderno, gratuito, **local-first** y **open source** con grabación integrada de audio y video, distribución universal mediante un único archivo HTML autónomo sin conexión (`openprompter.html`) e integración opcional mediante **Model Context Protocol (MCP)** y **Agent Skills**.

> **Estado actual:** **Fase 0 completada (Diagnóstico, Arquitectura y Fundaciones)**.
> Consulta [`docs/PROJECT_STATUS.md`](./docs/PROJECT_STATUS.md) para ver la matriz exacta entre componentes verificados y funcionalidades planificadas para las Fases 1 a 4.

---

## Objetivo del Producto

Permitir que cualquier persona, creador de contenido, docente, desarrollador o comunidad prepare guiones y grabe presentaciones mirando cerca de la cámara desde computadores o teléfonos móviles:

- **100 % gratuito y libre (Licencia MIT).**
- **Sin depender de inteligencia artificial, cuentas, claves API ni suscripciones.**
- **Privacidad total (Local-First):** Tus guiones y grabaciones permanecen en tu dispositivo; nada se sube a servidores externos.
- **Transparencia multimedia:** Distingue siempre entre la resolución y FPS solicitados y los entregados realmente por la cámara física.

---

## Cuatro Modalidades de Acceso (Base de Código Única)

1. **Aplicación Web Pública (Fase 1 / Fase 4):** Acceso inmediato desde una URL en escritorio y móvil, sin instalación ni registro.
2. **Archivo HTML Autónomo Descargable (`openprompter.html`):** Un único archivo autocontenido con todo el HTML, CSS y JavaScript incrustados, cero CDNs y ejecución 100 % offline, compartible por correo electrónico, WhatsApp o USB.
3. **Servidor MCP Opcional (`@openprompter/mcp-server`, Fase 2):** Conecta asistentes compatibles (Google Antigravity, Claude Code, Claude Desktop, OpenAI Codex, Cursor, VS Code) con el estado vivo del teleprompter mediante `stdio` y puente local `127.0.0.1`, manteniendo siempre autorización humana obligatoria para cámara y micrófono.
4. **Agent Skill Portable (`skills/openprompter/SKILL.md`):** Guía estándar (`agentskills.io`) para estructurar guiones hablados, pitches y demos técnicas con o sin MCP.

---

## Estructura del Repositorio

```text
openprompter/
├── apps/web/                 # Aplicación web + compilación dual hacia openprompter.html autónomo
├── packages/core/            # Esquemas Zod, cálculo de dimensiones pares/recorte y estimación oral
├── packages/mcp-server/      # Servidor MCP oficial (SDK v2) y contratos de seguridad local
├── integrations/             # Configuraciones MCP de referencia por cliente
├── skills/openprompter/      # Agent Skill portable (estándar agentskills.io)
├── templates/                # Plantillas genéricas de guiones (.json)
├── scripts/                  # Verificadores automatizados de autonomía offline
└── docs/                     # Auditoría del prototipo, arquitectura, diseño MCP, ADRs y estado
```

---

## Requisitos y Comandos de Desarrollo

- **Node.js:** `>= 22.12.0` (probado con Node `v24.11.0`)
- **pnpm:** `>= 10.0.0` (configurado con `pnpm@10.28.0`)

```bash
# Instalar dependencias
pnpm install

# Ejecutar verificación integral (lint + typecheck + tests + build web + validación openprompter.html)
pnpm run verify

# Generar únicamente el archivo HTML autónomo en apps/web/dist/standalone/openprompter.html
pnpm run build:singlefile
```

---

## Documentación Principal

- [Auditoría del HTML original](./docs/HTML_AUDIT.md)
- [Arquitectura y compilación dual Web / HTML autónomo](./docs/ARCHITECTURE.md)
- [Diseño de integración MCP y sincronización de estado real](./docs/MCP_DESIGN.md)
- [Registro de Decisiones Técnicas (ADRs)](./docs/DECISIONS.md)
- [Estado verificable del proyecto](./docs/PROJECT_STATUS.md)
- [Roadmap y Backlog por fases](./ROADMAP.md)
- [Política de Seguridad y Privacidad](./SECURITY.md)
- [Guía de Contribución](./CONTRIBUTING.md)

---

## Licencia

Distribuido bajo la licencia [MIT](./LICENSE).
