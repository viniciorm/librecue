# Auditoría Final de Privacidad, Seguridad e Identidad — LibreCue `v0.2.1` (Public Beta)

**Fecha de verificación:** 21 de diciembre de 2026  
**Identidad definitiva adoptada:** **LibreCue** (*"Your words. Your voice. Your freedom."* / *"Tus palabras. Tu voz. Tu libertad."*)  
**Repositorio objetivo:** `https://github.com/viniciorm/librecue`  
**Licencia:** **MIT** (`Copyright (c) 2026 Vinicio (viniciorm) and LibreCue Contributors`)

---

## 1. Decisión de Identidad y Retrocompatibilidad (`ADR-018`)

- **Marca pública definitiva:** **LibreCue** (`viniciorm/librecue`), tras confirmar **cero colisiones funcionales** en la categoría de teleprompters/video en GitHub, **100 % de disponibilidad en npm** (`librecue`, `librecue-mcp`, `@librecue/core`, `@librecue/mcp-server`) y disponibilidad de dominios `.org` / `.dev`.
- **Artefacto autónomo offline:** `librecue.html` (`apps/web/dist/standalone/librecue.html`), compilado desde la misma base de código que la aplicación web (`dist/site/app/`), sin CDNs y con cero conexiones automáticas de red.
- **Retrocompatibilidad garantizada sin pérdida de datos ([`docs/MIGRATION_FROM_OPENPROMPTER.md`](./MIGRATION_FROM_OPENPROMPTER.md)):**
  - Los proyectos `openprompter.project.v1` siguen exportándose e importándose de forma transparente (aceptando también `librecue.project.v1`).
  - Las bases de datos locales del navegador (`IndexedDB` y `localStorage`) conservan sus claves internas para no perder ningún proyecto, preferencia, toma activa ni sesión MCP existente.
  - El servidor MCP detecta y reutiliza automáticamente `~/.openprompter/` si ya existía en el equipo del usuario, usando `~/.librecue/` para instalaciones nuevas.

---

## 2. Saneamiento Verificable de Privacidad e Historial Git

Antes de modificar el historial destinado a publicación se generó y verificó criptográficamente (`git bundle verify` + `SHA-256`) un respaldo privado completo fuera del árbol de trabajo con todas las ramas y etiquetas previas (`v0.1.0` y `v0.2.0`), preservando también sus binarios originales.

### Controles verificados sobre el historial completo publicado (`git log --all -p`)

| Control de privacidad | Resultado verificado |
| :--- | :--- |
| **Secretos, claves API, tokens, contraseñas o sesiones (`bridge.secret`, `sessions.json`, `#pairCode`)** | **`0` coincidencias** en `HEAD` y en el 100 % de los diffs del historial Git. |
| **Rutas locales personales del equipo de desarrollo en el historial Git** | **`0` coincidencias** en `HEAD` y en el 100 % de los commits del historial saneado (sustituidas por marcadores genéricos `<ABSOLUTE_PATH_TO_REPO>`). |
| **Correo electrónico en metadatos de autoría y committer Git** | **100 % unificado** en todos los commits bajo la dirección oficial privada verificada de GitHub (`188862495+viniciorm@users.noreply.github.com`), con **`0`** direcciones de correo privadas en `git log --all`. |
| **Guiones privados del prototipo local inicial** | **`0` coincidencias** en código, plantillas, pruebas, historial Git y artefacto `librecue.html`. |
| **Revisión visual y de metadatos de capturas (`docs/assets/screenshots/*.png` y `og-image.png`)** | **Verificado:** generadas en contexto limpio aislado de Playwright con stream multimedia sintético (`fake_device_0`), sin rostros, sin rutas del sistema, sin marcadores del navegador personal y sin metadatos EXIF/tEXt privados. |

---

## 3. Revisión de Seguridad Pre-Apertura Pública (`v0.2.1`)

1. **Dependencias de producción (`pnpm audit --prod`):** **`0` vulnerabilidades conocidas** (`zod` bajo MIT y `@modelcontextprotocol/server` bajo Apache-2.0, ambas 100 % compatibles con MIT).
2. **Frontera estricta sobre cámara, micrófono y grabación:**
   - Ninguna herramienta MCP, endpoint HTTP ni mensaje WebSocket puede activar `getUserMedia` o iniciar `MediaRecorder` sin clic físico directo (`event.isTrusted === true`) del usuario en el navegador.
   - Durante cuenta regresiva o grabación activa (`countdown` / `recording`), el servidor MCP rechaza con `[CONFLICT]` cualquier intento de alterar el guion hablado o la configuración de captura.
   - Aislamiento Web Audio (`BUG-001`) preservado: el vúmetro jamás se conecta a `audioContext.destination` y la vista previa de cámara opera sin pistas de audio.
3. **Defensa multicapa del puente local (`127.0.0.1`):**
   - Enlace exclusivo a `127.0.0.1` (`0.0.0.0` bloqueado por código).
   - Validación de `Host` (anti-DNS Rebinding), `Origin`, rechazo de `Sec-Fetch-Site: cross-site` en HTTP y WebSocket, exigencia de `Content-Type: application/json` en mutaciones `POST`/`PUT` (`415`), cabeceras `CSP`, `CORP: same-origin`, `COOP: same-origin`, `X-Frame-Options: DENY` y `X-Content-Type-Options: nosniff`.
   - Credenciales de sesión revocables en dos niveles (`ADR-017`): secreto maestro local `~/.librecue/bridge.secret` (o `~/.openprompter/bridge.secret`) con permisos restringidos (`0600` / `icacls`) nunca expuesto al navegador, `#pairCode` de un solo uso con límite anti-fuerza bruta (`429` tras 15 fallos/60 s), hashes `SHA-256` en `sessions.json` y `wsTicket` de un solo uso (TTL 20 s).
   - Rechazo de *path traversal* (`..`, `%2e%2e`, `%5c`) y bytes nulos (`%00`), además de invariantes RFC 6455 estrictos en `ws-minimal.ts` (`ADR-015`).
