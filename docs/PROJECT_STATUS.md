# Estado del Proyecto — OpenPrompter

- **Última actualización:** 2026-12-21
- **Fase actual:** **Fase 0 completada (Diagnóstico y fundaciones)** — En espera de revisión y autorización para iniciar Fase 1.
- **Versión:** `0.1.0` (Pre-release / Fundación)
- **Visibilidad del repositorio:** Privado provisional (`https://github.com/viniciorm/openprompter`)

---

## 1. Matriz Verificable de Entregables

> **Política de transparencia:** Ninguna funcionalidad se declara implementada o validada sin evidencia técnica reproducible.

| Componente / Entregable | Fase objetivo | Estado actual | Evidencia verificable |
| :--- | :---: | :--- | :--- |
| Auditoría completa de `CulturaGO-Teleprompter-D1.html` | Fase 0 | **Completado** | `docs/HTML_AUDIT.md` (1.555 líneas auditadas; original intacto y protegido en `.gitignore`) |
| Investigación de nombre, npm, dominios y proyectos similares | Fase 0 | **Completado** | `docs/DECISIONS.md` (ADR-001) |
| Arquitectura modular, diseño MCP y estrategia `openprompter.html` | Fase 0 | **Completado** | `docs/ARCHITECTURE.md`, `docs/MCP_DESIGN.md`, `docs/DECISIONS.md` |
| Monorepo TypeScript (`pnpm`, `tsconfig`, `biome`, `vitest`) | Fase 0 | **Verificado** | `pnpm run verify` (lint, typecheck, tests unitarios en verde) |
| Pipeline unificado de build (`dist/web` + `openprompter.html` autónomo) | Fase 0 | **Verificado (Shell fundacional)** | `pnpm run build` + `pnpm run check:singlefile` (0 CDNs, 0 assets externos, 0 branding TRAMA) |
| Contratos de dominio (`@openprompter/core`: esquemas Zod, dimensiones, recorte, duración) | Fase 0 | **Verificado** | `packages/core/test/core.test.ts` |
| GitHub Actions CI (`.github/workflows/ci.yml`) | Fase 0 | **Configurado** | Workflow de verificación completa + artefacto `openprompter.html` |
| Plantilla genérica de guion y Skill inicial (`SKILL.md`) | Fase 0 | **Creado (Base)** | `templates/pitch-2min-es.json`, `skills/openprompter/SKILL.md` |
| Migración completa de UI teleprompter y motor de grabación a `apps/web` | Fase 1 | **Pendiente** | Planificado en `ROADMAP.md` (no iniciado por instrucción expresa de Fase 0) |
| Persistencia local (`IndexedDB` + fallback `file://`) e i18n ES/EN | Fase 1 | **Pendiente** | Planificado en `ROADMAP.md` |
| Implementación funcional de las 13 herramientas MCP y puente `127.0.0.1` | Fase 2 | **Pendiente** | Contratos definidos en `packages/mcp-server/src/contracts.ts` y `docs/MCP_DESIGN.md` |
| Pruebas reales con clientes MCP (Antigravity, Claude Code, Codex, etc.) | Fase 2 | **Solo documentadas** | Plantillas en `integrations/` marcadas explícitamente como no verificadas aún |

---

## 2. Problemas Conocidos y Decisiones Pendientes

1. **Confirmación definitiva del nombre del producto:** Decidir entre consolidar `OpenPrompter` (registrando `openprompter.org` / `openprompter.dev` y diferenciándose de `openprompter.app` de iOS/macOS) o renombrar antes de la publicación pública (candidatos libres verificados: `PromptStage`, `LibreCue`, `ScriptStage`).
2. **Alcance exacto del MVP de Fase 1 para la biblioteca de tomas:** Confirmar si en Fase 1 se mantiene revisión/recuperación de la última toma activa en `IndexedDB` + descarga inmediata (dejando biblioteca histórica multi-toma para Fase 3, tal como sugiere el Roadmap) o si se desea retener las últimas *N* tomas por proyecto desde Fase 1.
