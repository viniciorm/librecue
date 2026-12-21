# Auditoría Técnica del Prototipo Original (`CulturaGO-Teleprompter-D1.html`)

- **Archivo auditado:** `CulturaGO-Teleprompter-D1.html` (interno: *TRAMA · Teleprompter 2.0*)
- **Tamaño y extensión:** 24.892 bytes · 1.555 líneas
- **Política de preservación:** Conservado intacto en el directorio local como referencia funcional y excluido explícitamente en `.gitignore` para impedir que los guiones específicos de TRAMA ingresen al historial Git o se publiquen.

---

## 1. Arquitectura Original y Dependencias

- **Estructura monolítica autónoma:** Un único archivo HTML5 (`lang="es"`) sin dependencias externas, sin CDNs, sin frameworks ni transpilación:
  - **CSS embebido (`líneas 9–217`):** Diseño oscuro (`#0f172a` / `#1e293b`, acento `#34d399`), tipografía `system-ui`, dígitos tabulares (`tabular-nums`) para el reloj y media query básica (`max-width: 600px`).
  - **DOM semántico en 4 paneles (`líneas 220–459`):** Cabecera con reloj, panel de Guion, panel de Configuración de grabación, panel de Grabación activa y panel oculto de Revisión de resultado.
  - **JavaScript Vanilla ES6+ (`líneas 460–1551`):** Estado mantenido en 16 variables globales mutables (`stream`, `outputStream`, `recorder`, `chunks`, `scrolling`, `position`, `busy`, `downloaded`, etc.) y manipulación directa del DOM mediante helper `$ = id => document.getElementById(id)`.

---

## 2. Funcionalidades Existentes Identificadas

1. **Gestión de guion por bloques fijos (`líneas 234–244, 468–548, 584–699`):**
   - Selector `<select id="block">` con 5 bloques predefinidos (4 escenas del pitch de TRAMA + 1 bloque personalizado).
   - Edición en línea alternando `contenteditable="true"` sobre `#reader`, segmentación de párrafos mediante `.split(/\n+/)` y botón de restauración al texto original con `confirm()`.
   - Espaciador inferior de `240px` al final del lector para permitir que las últimas líneas suban.
2. **Motor de desplazamiento de teleprompter (`líneas 252–275, 701–766`):**
   - Bucle `requestAnimationFrame(frame)` basado en delta de tiempo (`Math.min(t - previous, 100) * speed / 1000`), independiente de la tasa de refresco del monitor.
   - Control continuo de velocidad (`4–120` px/s, valor inicial `22`) y tamaño tipográfico (`18–65` px, valor inicial `32`).
   - Botones de inicio/pausa (`Mover texto` / `Pausar texto`), reinicio a `scrollTop = 0` y parada automática al alcanzar el final (`scrollHeight - 1`).
3. **Tres modos de captura (`líneas 289–293, 985–1058, 1221–1243`):**
   - `video` (Video + audio), `audio` (Solo audio) y `silent` (Solo video sin pista de audio).
4. **Formatos, resoluciones, FPS y recorte proporcional (`líneas 303–358, 774–846, 915–958`):**
   - Relaciones de aspecto `16:9`, `9:16`, `4:3`, `3:4`, `1:1`, `21:9` y `custom` (`ratioW` × `ratioH`, rango `1..100`).
   - Calidades base `480`, `720`, `1080`, `1440`, `2160` px aplicadas sobre el lado menor, límite máximo de `4096` px y redondeo a enteros pares (`Math.round(... / 2) * 2`).
   - Recorte central sin deformación (`drawCamera()`) pintando desde `<video id="source">` oculto hacia `<canvas id="canvas">` (`alpha: false`).
   - Tasas de cuadro configurables (`24`, `30`, `60` FPS).
5. **Vista previa espejo no destructiva (`líneas 144–146, 842–844`):**
   - `transform: scaleX(-1)` aplicado por CSS únicamente a la vista previa del `<canvas>`, manteniendo la orientación real legible en el archivo de video grabado.
6. **Flujo de grabación, cuenta regresiva y revisión (`líneas 1110–1545`):**
   - Cuenta regresiva opcional de 3 segundos superpuesta sobre la vista previa y cancelable desde el botón `Terminar`.
   - Cronómetro `MM:SS` actualizado cada 200 ms, bloqueo de controles críticos (`lockSettings(true)`) e inicio automático opcional del teleprompter al grabar.
   - Negociación progresiva de códecs (`vp9,opus` → `vp8,opus` → `webm` → `mp4`), bitrate dinámico (`2.5 Mbps` a `24 Mbps` según área en píxeles, `192 kbps` en audio).
   - Reproductor integrado (`<video>` o `<audio>`), descarga con nombre estampado con fecha ISO, descarte con confirmación y guardas en `beforeunload` / `pagehide`.

---

## 3. Problemas Técnicos y Defectos Detectados

1. **Acoplamiento duro a reglas de negocio de TRAMA (`líneas 638–649, 1368–1374`):**
   - `loadScript()` sobrescribe silenciosamente el modo elegido por el usuario (`video` en bloques 0 y 3; `audio` en bloques 1 y 2) y **apaga la cámara y el micrófono (`releaseDevices()`)** cada vez que el usuario cambia de bloque.
   - Prefijo de archivo fijo `"TRAMA-" + names[block]`.
2. **Falta de distinción entre resolución/FPS solicitados y obtenidos realmente (`líneas 836–840, 997–1012, 1380–1390`):**
   - `getUserMedia` solicita restricciones `ideal`. Si una cámara física entrega `1280×720 @ 15 FPS` cuando el usuario pidió `2160 px @ 60 FPS`, el código redimensiona el canvas a `3840×2160`, reescala por software a 60 Hz y etiqueta el archivo como `3840 × 2160`, ocultando la resolución y FPS reales del sensor (`videoTrack.getSettings()` / `video.videoWidth`).
3. **Desincronización con el desplazamiento manual del usuario (`líneas 705, 720–724`):**
   - Durante el auto-scroll, `position` acumula un flotante propio y sobrescribe `$("reader").scrollTop = position` en cada fotograma. Si el usuario ajusta la posición con rueda del ratón o gesto táctil sin pausar, el texto salta abruptamente al valor anterior en el siguiente frame.
4. **Liberación forzada de dispositivos tras cada toma (`línea 1400`):**
   - En `recorder.onstop` se invoca `releaseDevices()`, obligando al usuario a volver a pulsar `Activar dispositivos`, esperar el re-enfoque y re-exposición de la cámara antes de grabar una segunda toma.
5. **Falso positivo de descarga completada (`líneas 1481–1485`):**
   - El clic sobre `<a id="save">` marca `downloaded = true` de inmediato, aunque el usuario cancele el cuadro de diálogo de guardado del sistema operativo.

---

## 4. Problemas de Rendimiento

1. **Bucle `requestAnimationFrame` perpetuo (`líneas 714–745`):**
   - `requestAnimationFrame(frame)` se ejecuta permanentemente a 60–120 Hz durante toda la vida de la pestaña incluso cuando `scrolling === false`, impidiendo el reposo de CPU/GPU en portátiles y teléfonos.
2. **Renderizado en Canvas por `setInterval` (`líneas 1039–1044`):**
   - `setInterval(drawCamera, 1000 / fps)` sufre deriva temporal, no está sincronizado con la llegada real de frames de video (`requestVideoFrameCallback` / `rAF`) y es degradado por los navegadores a ~1 Hz si la pestaña pierde foco.
   - Además, cuando la relación de aspecto solicitada coincide exactamente con la relación nativa entregada por el sensor, pasar por `ctx.drawImage` + `canvas.captureStream(fps)` introduce sobrecarga térmica y de batería evitable en móviles frente a grabar directamente el `MediaStream` nativo.

---

## 5. Riesgos de Pérdida de Datos y Grabaciones

1. **Ausencia total de persistencia de guiones y preferencias:**
   - Todo cambio en los bloques vive únicamente en el arreglo `scripts` en RAM. Una recarga accidental o cierre en móvil destruye el guion editado.
2. **Acumulación íntegra de chunks de video en memoria RAM (`líneas 1281–1328, 1407`):**
   - `recorder.start(250)` emite 4 fragmentos por segundo que se acumulan indefinidamente en `chunks = []` hasta `onstop`. En grabaciones largas (p. ej. 20–30 minutos a 1080p/4K, >1,5–3 GB), las pestañas móviles (especialmente iOS Safari y Chrome Android) pueden terminar por falta de memoria (OOM), perdiendo el 100 % de la toma al no volcar segmentos incrementalmente a `IndexedDB`.

---

## 6. Compatibilidad entre Navegadores, Móviles y Protocolo `file://`

1. **Orientación de cámara en celulares (`líneas 999–1005`):**
   - El código fuerza `width: { ideal: Math.max(width, height) }, height: { ideal: Math.min(width, height) }`. En smartphones sostenidos verticalmente, los navegadores móviles interpretan las dimensiones respecto a la orientación física/lógica del sensor de forma distinta a escritorio, provocando recortes excesivos o relaciones inesperadas.
2. **Imposibilidad de elegir cámara o micrófono:**
   - Fija `facingMode: "user"` y el micrófono predeterminado del sistema; no utiliza `enumerateDevices()` ni `deviceId`, impidiendo usar micrófonos USB/Lavalier, capturadoras HDMI o cámara trasera.
3. **Bloqueo de pantalla en lectura móvil:**
   - No implementa `navigator.wakeLock` (Screen Wake Lock API), por lo que en sesiones de solo lectura el teléfono apaga la pantalla a mitad del discurso.
4. **Distancia visual entre texto y lente de cámara:**
   - La disposición apilada (Guion arriba → Configuración en medio → Vista previa abajo) o la lectura a mitad del contenedor `#reader` aleja la mirada del borde superior del dispositivo donde suele ubicarse la cámara frontal.
5. **Restricciones bajo `file://` y `content://`:**
   - En **Chrome / Edge de escritorio**, abrir el HTML local mediante `file://` permite lectura, edición y habitualmente habilita `getUserMedia` tras permiso explícito.
   - En **Firefox y Safari**, o al abrir un HTML descargado desde WhatsApp/Archivos en Android (`content://`), `window.isSecureContext` puede ser `false` o `getUserMedia` / `indexedDB` pueden lanzar `SecurityError` / `NotAllowedError`. El mensaje actual (`"Abre este archivo en Chrome o Edge."`, `línea 974`) no explica la causa ni ofrece el modo de solo teleprompter ni alternativas claras.

---

## 7. Componentes y Algoritmos Reutilizables a Conservar

No se reconstruirán sin justificación técnica los siguientes mecanismos ya probados:

1. **Cálculo de dimensiones pares con tope proporcional (`getDimensions` → migrado y tipado en `@openprompter/core` como `calculateTargetDimensions`).**
2. **Algoritmo matemático de recorte central sin deformación (`drawCamera` → extraído y probado en `@openprompter/core` como `calculateCenterCrop`).**
3. **Fórmula de desplazamiento suave por delta de tiempo (`Math.min(dt, 100) * speed / 1000`), mejorada en Fase 1 para ejecutarse solo mientras `scrolling === true` y sincronizarse con scroll manual/táctil.**
4. **Espejo visual por CSS (`scaleX(-1)`) desacoplado de los píxeles codificados.**
5. **Cascada de negociación MIME (`MediaRecorder.isTypeSupported`) y fórmula proporcional de bitrate de video/audio.**
6. **Protecciones de cierre accidental (`beforeunload` y liberación limpia de pistas en `pagehide`).**
