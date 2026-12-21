# Changelog

Todos los cambios relevantes de este proyecto se documentan en este archivo siguiendo [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/) y [Versionado Semántico](https://semver.org/lang/es/).

## [Unreleased]

### Added (Fase 0 — Diagnóstico y Fundaciones)
- Auditoría técnica completa de la base funcional original en `docs/HTML_AUDIT.md`, preservando el archivo de referencia localmente y excluyéndolo de Git mediante `.gitignore`.
- Estructura modular TypeScript con `pnpm` workspaces (`apps/web`, `packages/core`, `packages/mcp-server`).
- Modelos de dominio validados con `zod` (`ProjectSchema`, `ScriptDocumentSchema`, `RecordingConfigSchema`, `MediaStreamDiagnosticsSchema`, `RecordingStatusSchema`) y funciones puras de geometría de recorte, dimensiones pares y estimación de tiempo de lectura en `@openprompter/core`.
- Pipeline de compilación dual en `apps/web` con Vite + `vite-plugin-singlefile` capaz de generar simultáneamente la distribución web modular (`dist/web/`) y el archivo único autónomo sin conexión (`dist/standalone/openprompter.html`).
- Verificador automatizado `scripts/verify-singlefile.mjs` y flujo de integración continua en GitHub Actions (`.github/workflows/ci.yml`).
- Diseño de arquitectura MCP con sincronización de estado real vía puente loopback `127.0.0.1` (`docs/MCP_DESIGN.md`), plantillas de configuración para 6 clientes en `integrations/` y Skill portable inicial en `skills/openprompter/SKILL.md`.
- Documentación base del proyecto: `README.md`, `AGENTS.md`, `ROADMAP.md`, `CONTRIBUTING.md`, `SECURITY.md`, `LICENSE` (MIT), `docs/ARCHITECTURE.md`, `docs/DECISIONS.md` y `docs/PROJECT_STATUS.md`.
