# Guía de Contribución (`CONTRIBUTING.md`)

Gracias por tu interés en contribuir a **LibreCue** (*anteriormente OpenPrompter*). Nuestro objetivo es mantener una herramienta libre, ligera, accesible y respetuosa con la privacidad de las personas.

---

## 1. Estrategia de Ramas y Flujo de Trabajo

- **`main`:** Rama estable y siempre desplegable. Todo código en `main` debe pasar íntegramente el pipeline de CI (`pnpm run verify`), incluyendo la generación y validación offline de `librecue.html`.
- **Ramas de trabajo cortas por tarea/fase:**
  - `feat/<alcance>-<descripcion>` (ej. `feat/web-dynamic-blocks`, `feat/mcp-loopback-bridge`)
  - `fix/<alcance>-<descripcion>` (ej. `fix/recorder-safari-mp4`)
  - `docs/<descripcion>`
  - `chore/<descripcion>`

### Convención de Commits
Utilizamos mensajes descriptivos tipo *Conventional Commits*:
- `feat(core): ...`
- `feat(web): ...`
- `feat(mcp): ...`
- `fix(recorder): ...`
- `docs(architecture): ...`
- `test(singlefile): ...`

---

## 2. Requisitos Técnicos antes de Enviar un Pull Request

1. **Pocas dependencias y licencias compatibles:** No agregues librerías de terceros si la plataforma Web o Node.js ya resuelve el problema de forma nativa. Toda dependencia nueva debe tener licencia permisiva compatible con MIT (`MIT`, `Apache-2.0`, `BSD`, `ISC`) y justificarse por tamaño en `librecue.html`.
2. **Paridad Web y HTML Autónomo:** Todo cambio en `apps/web` debe funcionar sin conexión a Internet y sin activos remotos al compilar `librecue.html`.
3. **Ejecución local de verificaciones:**
   ```bash
   pnpm install
   pnpm run format
   pnpm run verify
   ```
4. **Accesibilidad e Internacionalización:** Incluye soporte para navegación por teclado, atributos ARIA apropiados y cadenas en español e inglés cuando modifiques la interfaz.
5. **Veracidad documental:** Si añades o modificas capacidades, actualiza `docs/PROJECT_STATUS.md` y `CHANGELOG.md` adjuntando evidencia de pruebas.
