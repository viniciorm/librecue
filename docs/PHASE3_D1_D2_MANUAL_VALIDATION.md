# Guía de Validación Manual Conjunta — Fase 3 (`D1` + `D2`)

Esta guía acompaña los artefactos HTML autónomos de desarrollo de la rama `feat/phase-3-screen-pip-captions` para la validación manual conjunta por parte de **Vinicio** y **ChatGPT**, sin modificar `main` ni la versión pública `v0.2.1`.

---

## 1. Artefactos de Desarrollo Entregados

1. **Artefacto base `D1` (conservado para comparación directa):**
   - Archivo local: `<Downloads>/librecue-dev-phase3-d1-9fc827e.html`
   - Alcance: Grabación de pantalla (`screen_cam`, `screen_mic`, `screen_only`), audio de sistema opcional, diagnóstico honesto de superficie y recuperación de tomas, con burbuja fija inferior derecha.
2. **Artefacto integrado `D1 + D2` (versión de desarrollo para validación conjunta):**
   - Archivo local: `<Downloads>/librecue-dev-phase3-d1-d2-<commit>.html`
   - Alcance: Todo `D1` + cámara flotante configurable (`circle` / `rounded_rect`, 4 esquinas, 3 tamaños + escala personalizada `10%–48%`, margen configurable `1%–12%`, ocultar/mostrar y mover en vivo sin cortar `MediaRecorder`, espejo independiente entre vista previa y grabación, previsualización exacta de composición final, persistencia local y configuración por MCP).
3. **Artefacto público certificado `v0.2.1` (intacto, no sobrescrito):**
   - Archivo local: `<Downloads>/librecue-v0.2.1.html` (`SHA-256: 7A0D8AB44F2786D609DF1290717D29DABAFF8322DF5EEA38D0BF197B0C4E2A0A`).

---

## 2. Demostración Manual Paso a Paso

### Prueba A — Superficies de `D1`: Pantalla completa, Ventana y Pestaña

1. Abrir el artefacto `D1 + D2` en Chrome o Edge (o ejecutar `pnpm --filter @openprompter/web dev` en `http://127.0.0.1:5173`).
2. Ir a la pestaña **Grabación** (`Studio`).
3. **Caso A1 — Pestaña del navegador con audio de sistema (`browser`):**
   - Seleccionar modo **Pantalla + cámara y micrófono** (`screen_cam`), activar **Capturar audio del sistema / pestaña** y cuenta regresiva `3 s`.
   - Pulsar **Seleccionar pantalla y dispositivos** y elegir una **Pestaña de Chrome/Edge** que reproduzca un video o sonido suave, marcando *Compartir también el audio de la pestaña*.
   - Comprobar en la tabla de diagnóstico:
     - **Superficie compartida:** resolución real + etiqueta `[browser]`.
     - **Cámara superpuesta:** resolución real del sensor de la webcam.
     - **Audio de sistema:** `Capturado y mezclado con micrófono` (o `Capturado` en `screen_only`).
   - Grabar 10 segundos hablando al micrófono mientras suena la pestaña y detener.
   - En **Revisar toma**, reproducir el video: confirmar que se escuchan **ambas fuentes** (voz + pestaña) y que **durante la grabación hubo cero retorno por los parlantes (`BUG-001`)**.
4. **Caso A2 — Ventana de aplicación (`window`):**
   - Volver a **Grabación**, elegir modo **Pantalla + micrófono (sin cámara)** (`screen_mic`).
   - Pulsar **Seleccionar pantalla y dispositivos** y elegir una **Ventana** (por ejemplo, VS Code o una terminal con proporción distinta a `16:9`).
   - Verificar que el diagnóstico informa `[window]` y que la ventana completa se encuadra proporcionalmente con bandas oscuras limpias (*contain*), **sin recortar menús ni barras laterales**.
5. **Caso A3 — Pantalla completa (`monitor`) y botón nativo «Dejar de compartir»:**
   - Elegir **Solo pantalla (sin micrófono)** (`screen_only`), activar dispositivos seleccionando **Pantalla completa** (`[monitor]`) e iniciar grabación.
   - Pulsar el botón nativo del navegador **Dejar de compartir** (*Stop sharing*): comprobar que LibreCue finaliza y conserva automáticamente la toma reproducible en **Revisar toma**.

---

### Prueba B — Cámara Flotante Configurable en Vivo (`D2`)

1. En **Grabación**, seleccionar **Pantalla + cámara y micrófono** (`screen_cam`).
2. Comprobar que el valor predeterminado es **Circular**, **Inferior derecha**, tamaño **Mediano (22 %)** y margen **3 %** (o pulsar **Restaurar cámara** para volver a ese ajuste).
3. **Verificación de espejo independiente antes de grabar:**
   - Activar pantalla y cámara.
   - Levantar la mano derecha o sostener un texto frente a la webcam:
     - Con **Vista previa espejo de cámara** activado (por defecto) y **Grabar cámara en espejo** desactivado (por defecto): la vista previa muestra la cámara como un espejo cómodo, sin invertir jamás el texto de la pantalla compartida.
     - Activar **Previsualizar orientación exacta del archivo grabado**: comprobar en vivo que la cámara pasa a orientación real no invertida mientras la pantalla compartida permanece intacta. Desactivar esta casilla tras comprobarlo.
4. **Cambios en vivo durante la grabación (sin cortar `MediaRecorder`):**
   - Iniciar grabación (`Iniciar grabación`).
   - En el panel flotante superior derecho, pulsar **Ocultar cámara** y luego **Mostrar cámara**: la burbuja desaparece y reaparece suavemente en la composición sin cortar la toma.
   - Desplegar **Ajustes** en la barra inferior plegable y, mientras el cronómetro `REC` sigue corriendo:
     - Mover la esquina: `Inferior derecha` → `Superior izquierda` → `Superior derecha` → `Inferior izquierda`.
     - Cambiar forma: `Circular` ↔ `Rectangular redondeada`.
     - Cambiar tamaño: `Pequeño (15 %)` → `Grande (32 %)` → `Personalizado` (deslizar entre `10 %` y `48 %`).
     - Ajustar el deslizador **Margen al borde** (`1 %` – `12 %`).
   - Detener grabación y reproducir el archivo único en **Revisar toma**: comprobar que **toda la secuencia quedó registrada en un único archivo continuo sin cortes de audio ni saltos del guion**.
5. **Persistencia:** Recargar la página (`F5`) y crear un proyecto nuevo: comprobar que LibreCue recuerda tus preferencias de cámara flotante.

---

### Prueba C — Verificación Pendiente de FPS Efectivos en Segundo Plano (Requisito Explícito)

> **Estado:** *Pendiente de comprobación manual en hardware real por Vinicio.*

1. Iniciar una grabación `screen_cam` a `30 FPS` compartiendo una ventana o pantalla con movimiento continuo (p. ej., desplazamiento de código o animación).
2. Durante los primeros 10 segundos, mantener la ventana de LibreCue visible; durante los siguientes 10 segundos, **cambiar el foco a otra aplicación a pantalla completa**; durante los últimos 10 segundos, **minimizar la ventana donde corre LibreCue**.
3. Descargar el archivo resultante e inspeccionar la fluidez visual de los tres tramos para documentar con exactitud el grado de *throttling* del navegador antes de diseñar `D3` (Document Picture-in-Picture / ventana flotante).
