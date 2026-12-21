# Formato de Intercambio y Flujo con Asistentes de IA sin MCP (`EXCHANGE_FORMAT.md`)

OpenPrompter define dos formatos de intercambio abiertos, deterministas y validados localmente que funcionan de manera **idéntica** en:

1. La aplicación web (`dist/web/`).
2. El archivo único descargable sin conexión (`openprompter.html` abierto vía `file://`).
3. La Agent Skill portable (`skills/openprompter/SKILL.md`).
4. El futuro servidor MCP (`@openprompter/mcp-server`, Fase 2).

---

## 1. Flujo de Trabajo con Cualquier Asistente de IA (Sin MCP)

1. En OpenPrompter (Web o `openprompter.html`), abre **Proyectos → Pegar guion / IA**.
2. Haz clic en **«Copiar prompt sugerido para IA»** y pégalo en ChatGPT, Claude, Gemini, Antigravity o cualquier modelo local.
3. Copia la respuesta generada por el asistente (ya sea en **Markdown estructurado** o en **JSON `openprompter.project.v1`**).
4. Pégala en el cuadro de texto y pulsa **«Crear proyecto desde texto»** (o impórtala desde un archivo `.md`, `.txt` o `.json`).
5. El proyecto queda creado con sus bloques nombrados, notas escénicas, velocidad oral (`WPM`), relación de aspecto y modo de captura preconfigurados.

---

## 2. Formato A: JSON Versionado (`openprompter.project.v1`)

Validado estrictamente mediante `ProjectExchangeEnvelopeSchema` (`zod`) en `@openprompter/core`, con un límite de seguridad de **2 MB** por archivo y renderizado seguro sin `innerHTML`.

### Estructura del sobre (`ProjectExchangeEnvelope`)

```json
{
  "format": "openprompter.project.v1",
  "schemaVersion": 1,
  "exportedAt": "2026-12-21T00:00:00.000Z",
  "project": {
    "schemaVersion": 1,
    "id": "proj-demo-001",
    "name": "Lanzamiento Comunitario v1",
    "description": "Anuncio breve en formato vertical 9:16.",
    "createdAt": "2026-12-21T00:00:00.000Z",
    "updatedAt": "2026-12-21T00:00:00.000Z",
    "script": {
      "id": "scr-demo-001",
      "title": "Lanzamiento Comunitario v1",
      "locale": "es",
      "targetWordsPerMinute": 140,
      "updatedAt": "2026-12-21T00:00:00.000Z",
      "blocks": [
        {
          "id": "blk-01",
          "title": "1. Gancho inicial",
          "notes": "Mirar directo a la cámara frontal · energía alta",
          "paragraphs": [
            "Hoy lanzamos una herramienta libre para grabar presentaciones sin depender de la nube.",
            "Funciona incluso desde un solo archivo HTML que puedes enviar por correo o mensajería."
          ]
        },
        {
          "id": "blk-02",
          "title": "2. Llamado a la acción",
          "paragraphs": [
            "Descárgala gratis, pruébala sin conexión y cuéntanos qué te gustaría mejorar."
          ]
        }
      ]
    },
    "teleprompter": {
      "layoutMode": "mobile",
      "horizontalAlign": "center",
      "horizontalOffsetPercent": 0,
      "verticalOffsetPx": 12,
      "scrollSpeedPxPerSec": 30,
      "fontSizePx": 30,
      "lineHeight": 1.48,
      "readingWidthPercent": 88,
      "compactReadingMode": false,
      "guideTopPercent": 4,
      "recordingControlsCollapsed": true,
      "mirrorHorizontal": false,
      "mirrorVertical": false,
      "showReadingGuide": true,
      "showPreview": true,
      "previewPosition": "bottom-right",
      "preferFullscreen": false,
      "hideFloatingChrome": false,
      "continuousBlocks": true
    },
    "recordingConfig": {
      "mode": "video",
      "aspect": "9:16",
      "customRatioWidth": 16,
      "customRatioHeight": 9,
      "quality": 1080,
      "fps": 30,
      "mirrorPreview": true,
      "autoScrollOnRecord": true,
      "countdownSeconds": 3,
      "scrollSpeedPxPerSec": 30,
      "fontSizePx": 30
    }
  },
  "deviceProfiles": {
    "notebook": {
      "horizontalAlign": "center",
      "horizontalOffsetPercent": 0,
      "verticalOffsetPx": 10,
      "guideTopPercent": 1,
      "readingWidthPercent": 44,
      "fontSizePx": 32,
      "lineHeight": 1.48,
      "scrollSpeedPxPerSec": 28,
      "compactReadingMode": true,
      "mirrorHorizontal": false,
      "mirrorVertical": false,
      "showReadingGuide": true,
      "showPreview": true,
      "previewPosition": "top-left",
      "controlsCollapsed": true,
      "preferFullscreen": true
    }
  }
}
```

*(Nota de compatibilidad: el importador mantiene retrocompatibilidad al 100 % con cualquier proyecto `openprompter.project.v1` anterior —completando automáticamente los campos nuevos de distribución con valores seguros— y acepta tanto el sobre `openprompter.project.v1` con `deviceProfiles` opcional como el objeto `project` directo con `schemaVersion: 1`, como los archivos en [`templates/pitch-2min-es.json`](../templates/pitch-2min-es.json) y [`templates/pitch-2min-en.json`](../templates/pitch-2min-en.json). Ningún archivo importado activa automáticamente cámara, micrófono ni grabación).*

---

## 3. Formato B: Markdown Estructurado con Frontmatter Opcional

Pensado para redacción humana o generación rápida en cualquier chat de IA (incluyendo la configuración completa de una sesión de lectura y grabación sin servidor MCP):

- **Frontmatter opcional (`--- ... ---`):**
  - Metadatos del guion: `title`, `description`, `locale` (`es` | `en`), `wpm` (`60..300`).
  - Distribución de lectura (`UX-002` + `UX-003`): `layout` (`auto` | `standard` | `notebook` | `mobile` | `desktop` | `hardware`), `speed` (`4..160` px/s), `font_size` (`18..84` px), `width` (`28..100` %), `guide` (`0..70` %), `align` (`left` | `center` | `right`), `vertical_offset` (`0..240` px), `preview_pos` (`top-left` | `top-right` | `bottom-left` | `bottom-right`), `show_preview` (`true` | `false`), `compact` (`true` | `false`), `show_titles` (`true` | `false`, por defecto `false`), `show_notes` (`true` | `false`, por defecto `false`).
  - Configuración sugerida de captura (nunca inicia hardware automáticamente): `mode` (`video` | `audio` | `silent`), `aspect` (`16:9` | `9:16` | `4:3` | `3:4` | `1:1` | `21:9` | `custom`), `quality` (`480` | `720` | `1080` | `1440` | `2160`), `fps` (`24` | `30` | `60`).
- **Título del proyecto:** Primer encabezado `# Título` al inicio del documento (si no se indicó en frontmatter).
- **Bloques con nombre personalizado:** Cada encabezado `## Nombre del bloque` (o separador `---`) crea un bloque independiente.
- **Notas escénicas / de cámara (no leídas en voz alta):** Líneas con cita `> ...` o corchetes `[Nota: ...]`, `[Pantalla: ...]`, `[Screen: ...]`, `[Camera: ...]`.

### Ejemplo válido en Inglés

```markdown
---
title: "Open Source CLI Demo"
locale: en
wpm: 130
aspect: 16:9
mode: video
---

# Open Source CLI Demo

## 1. Problem Overview
> Camera full frame · friendly tone

Setting up reproducible local workflows often takes too many manual steps.

Today I will show you how to verify everything with a single command.

## 2. Live Terminal Walkthrough
[Screen: Switch to terminal window]

First, run the verification command to check formatting, types, and offline bundle integrity.

## 3. Closing
> Back to camera

Grab the standalone file from the latest release and try it offline. Thanks for watching.
```
