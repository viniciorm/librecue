# Auditoría Previa a Publicación Pública — Public Beta `v0.2.0`

**Fecha de auditoría:** 21 de diciembre de 2026  
**Rama auditada:** `main` (historial completo desde commit inicial `0d26a32` hasta `v0.2.0` `6dc9aa2` + endurecimiento de lanzamiento)  
**Visibilidad actual del repositorio:** `PRIVATE` (pendiente de autorización explícita tras revisión de este informe)

---

## 1. Investigación de Conflictos de Nombre (`OpenPrompter` vs. `LibreCue`)

Se verificaron de forma directa el registro público de **npm**, **GitHub**, dominios web activos (`.com`, `.org`, `.dev`, `.app`) y tiendas/ecosistemas open source:

| Criterio evaluado | `OpenPrompter` (nombre actual en `v0.2.0`) | `LibreCue` (candidato alternativo evaluado en Fase 0) |
| :--- | :--- | :--- |
| **Paquetes npm (`<name>`, `<name>-mcp`, `@<scope>/core`, `@<scope>/mcp-server`)** | **100 % disponibles (`404 Not Found` en registry.npmjs.org):** `openprompter`, `openprompter-mcp`, `@openprompter/core`, `@openprompter/mcp-server` libres. | **100 % disponibles (`404 Not Found` en registry.npmjs.org):** `librecue`, `librecue-mcp`, `@librecue/core`, `@librecue/mcp-server` libres. |
| **Repositorios existentes en GitHub (misma categoría)** | **Colisión alta (9+ repositorios homónimos en la misma categoría):** destaca `lelanddutcher/open-prompter` (app open source activa de teleprompter para iOS/iPadOS publicada en App Store), además de teleprompters web `AliTafakkor/openprompter`, `rodrigogpalma/OpenPrompter`, `cyberofficial/openprompter` y `trsdn/OpenPromptr` (macOS). | **Cero colisión funcional:** solo existe 1 repositorio vacío sin código ni actividad (`atdtdrkfbr/LibreCue`, 0 estrellas, descripción `"LibreCue"`). Ningún teleprompter o herramienta de video usa el nombre. |
| **Dominios web principales** | **`openprompter.app` ocupado** por el teleprompter iOS competidor (`lelanddutcher/open-prompter`). `openprompter.com` registrado con servidor web activo. `openprompter.org` y `openprompter.dev` sin registros DNS activos. | `librecue.com` pertenece a un ERP escolar privado sin relación con teleprompters ni software multimedia (*BusinessCue Meta Concept*). **`librecue.org` y `librecue.dev` sin registros DNS activos** (aptos para proyecto open source). |
| **Impacto técnico sobre `v0.2.0` actual** | **Cero fricción inmediata:** el repositorio `viniciorm/openprompter`, los esquemas `openprompter.project.v1`, el paquete `@openprompter/mcp-server`, la Skill `openprompter` y el binario validado `openprompter.html` (`SHA-256: CF2DC346...`) ya usan `OpenPrompter` y tienen el scope `@openprompter/*` libre en npm. | **Requiere migración de marca antes de `v1.0.0` (o ahora si se desea evitar cambio posterior):** implicaría renombrar UI/paquetes/repositorio (`viniciorm/librecue`), manteniendo compatibilidad hacia atrás con archivos `openprompter.project.v1` y alias de redirección en GitHub. |

### Recomendación Técnica Definitiva sobre Identidad

1. **Para publicar inmediatamente la `Public Beta v0.2.0` conservando intactos los artefactos validados y sus hashes SHA-256:**
   - Es seguro y viable **lanzar la Public Beta `v0.2.0` bajo `OpenPrompter` (`viniciorm/openprompter`)**, dado que:
     - El requisito #7 exige conservar los artefactos `v0.2.0` (`openprompter.html`, `SHA-256: CF2DC346E056E0D460F9641FD75792484A1B7520970E6F051CA04F965A6C154C`) y `v0.1.0` (`139B8C28...`) sin alterarlos.
     - No existe paquete publicado en npm bajo `openprompter` ni `@openprompter/*`.
     - No estamos publicando en Apple App Store (donde opera `openprompter.app`), sino como proyecto web/HTML/MCP open source bajo `github.com/viniciorm/openprompter`.
   - **Precaución recomendada si se mantiene `OpenPrompter` en la Beta:** aclarar en el README/Landing que es un proyecto independiente sin afiliación con `openprompter.app` (iOS), y reservar cuanto antes `@openprompter` en npm si se decide conservar el nombre.
2. **Para la identidad definitiva de largo plazo (`v1.0.0` GA o antes de abrir el repo si prefieren renombrar de una vez):**
   - **`LibreCue` es objetivamente superior en unicidad de marca, SEO y ausencia de confusión en la categoría de teleprompters** (cero competidores en video/teleprompter, `@librecue/*` libre en npm, `librecue.org` / `librecue.dev` libres). Si Vinicio y ChatGPT prefieren salir al público directamente como **LibreCue**, conviene ejecutarlo antes de difundir enlaces públicos; si prefieren validar tracción rápida hoy con la **Public Beta `v0.2.0` de OpenPrompter** sin tocar el binario certificado, GitHub redirige automáticamente `viniciorm/openprompter` → `viniciorm/librecue` si se renombra antes de `v1.0.0`.

---

## 2. Auditoría Completa del Repositorio e Historial Git (`git log --all -p`)

Se auditaron los **14 commits completos** del historial Git (`0d26a32` → `6dc9aa2`), todos los archivos rastreados (`git ls-files`), flujos de GitHub Actions y artefactos compilados.

### Verificaciones aprobadas (`0` fugas críticas)
- **Secretos, tokens, claves privadas y credenciales:** **0 hallazgos** en `HEAD` y en todo el historial Git (`ghp_`, `github_pat_`, `sk-`, `AIza`, `AKIA`, `BEGIN PRIVATE KEY`, `bridge.secret`, `sessions.json`, `#pairCode`, `#bridgeToken`).
- **Exclusión del archivo local de referencia y guiones privados:** **100 % verificado.** `CulturaGO-Teleprompter-D1.html` está excluido en `.gitignore` desde el primer commit (`0d26a32`), jamás entró al índice de Git y ningún texto de pitch original aparece en código, plantillas, pruebas ni documentación.
- **Vulnerabilidades en dependencias (`pnpm audit --prod`):** **`No known vulnerabilities found`** (`0` vulnerabilidades en dependencias de producción: `zod` MIT y `@modelcontextprotocol/server` Apache-2.0).

### Hallazgos informativos y acciones aplicadas antes de hacer público el repositorio

| ID | Severidad | Descripción exacta | Acción aplicada / Decisión para Vinicio |
| :--- | :---: | :--- | :--- |
| **`F-01`** | Baja (Higiene de rutas) | En `integrations/README.md` (añadido en el commit `da58a4c`), dos bloques de ejemplo para Codex en Windows mostraban la ruta local `<ABSOLUTE_PATH_TO_REPO>\...` en lugar del marcador `<ABSOLUTE_PATH_TO_REPO>`. | **Corregido en `HEAD`:** reemplazado por `<ABSOLUTE_PATH_TO_REPO>` en `integrations/README.md` (`0` coincidencias actuales en todo el árbol de trabajo). *Nota de historial:* la cadena sigue existiendo en el diff histórico del commit `da58a4c`; no contiene secretos (solo el nombre de carpeta local `marco`), pero si Vinicio desea eliminarla también del historial antes de pasar a público, podemos reescribir/compactar el historial con autorización expresa. |
| **`F-02`** | Informativa (Metadatos Git) | Los commits de Git registran como autor `Vinicio <188862495+viniciorm@users.noreply.github.com>` (configuración estándar de Git del equipo). | **Para confirmación de Vinicio:** es habitual en mantenedores open source en GitHub, pero si prefieres ocultar tu correo personal usando `<id>+viniciorm@users.noreply.github.com` en el historial antes de abrir el repositorio, indícalo antes de cambiar la visibilidad. |
| **`F-03`** | Informativa (Notas de Fase 0) | Aunque **cero guiones** del prototipo existen en el repo y `openprompter.html` tiene **cero menciones** a nombres heredados, los documentos internos de ingeniería (`docs/HTML_AUDIT.md`, `AGENTS.md`, `.gitignore` y el verificador anti-regresión `scripts/verify-singlefile.mjs`) mencionan el nombre del archivo excluido `CulturaGO-Teleprompter-D1.html` / `TRAMA` como regla de exclusión y trazabilidad de la auditoría inicial. | **Para confirmación de Vinicio:** no expone ningún dato privado ni guion; se conserva por trazabilidad técnica (`AGENTS.md`), o puede generalizarse a «prototipo HTML original» si así lo prefieren. |

---

## 3. Revisión de Seguridad Pre-Publicación (`@openprompter/mcp-server` y Puente `127.0.0.1`)

Se revisaron línea por línea `packages/mcp-server/src/auth.ts`, `bridge.ts`, `store.ts`, `tools.ts`, `ws-minimal.ts`, `index.ts` y `apps/web/src/mcp-bridge-client.ts`:

1. **Superficie de red:** Enlace estricto y exclusivo a `127.0.0.1` (`assertLoopbackBindHost`). Imposible exponer el puente a la LAN o Internet (`0.0.0.0` lanza excepción inmediata).
2. **Protección contra DNS Rebinding y sitios web maliciosos (CSRF / Cross-Site Localhost Attack):**
   - Validación estricta de `Host` (`validateHostHeader` del SDK oficial MCP).
   - Validación de `Origin` (`http://127.0.0.1:<port>` / `http://localhost:<port>`).
   - **Endurecimiento adicional aplicado para Public Beta:**
     - Rechazo explícito de `Sec-Fetch-Site: cross-site` tanto en `/api/*` como en `/ws` (`403 Forbidden`).
     - Exigencia estricta de `Content-Type: application/json` en toda mutación `POST` / `PUT` sobre `/api/*` (`415 Unsupported Media Type`), bloqueando envíos *simple-request* desde formularios HTML o `sendBeacon`.
     - Cabeceras `Cross-Origin-Resource-Policy: same-origin` y `Cross-Origin-Opener-Policy: same-origin` añadidas junto a `CSP`, `X-Frame-Options: DENY` y `X-Content-Type-Options: nosniff`.
     - Límite anti-fuerza bruta en `POST /api/session/exchange` (`429 Too Many Requests` tras 15 intentos fallidos en una ventana móvil de 60 segundos).
     - Decodificación segura de URI (`decodeURIComponent`) y rechazo de bytes nulos (`\0` / `%00`) antes de resolver rutas estáticas en `serveWebStaticAsset`.
3. **Frontera de privacidad de hardware y control humano:**
   - Verificado que ninguna de las 17 herramientas MCP ni ningún mensaje WebSocket del puente puede invocar `getUserMedia`, iniciar `MediaRecorder`, ejecutar comandos arbitrarios de shell ni leer/escribir fuera de `~/.openprompter/`.
   - El lanzador opcional de navegador en `open_teleprompter` (`launchSystemBrowserToLoopback`) valida `parsed.protocol === "http:" && parsed.hostname === "127.0.0.1"` y utiliza `execFile` con arreglo de argumentos sin interpolación de shell.

---

## 4. Verificación de Licencia MIT

- Archivo [`LICENSE`](../LICENSE) presente en la raíz bajo **MIT License** (`Copyright (c) 2026 Vinicio (viniciorm) and OpenPrompter Contributors`).
- Todos los `package.json` del monorepo declaran `"license": "MIT"`.
- Todas las dependencias incluidas en compilación (`zod` bajo **MIT**; `@modelcontextprotocol/server` bajo **Apache-2.0**) son 100 % compatibles con distribución open source bajo licencia MIT.
