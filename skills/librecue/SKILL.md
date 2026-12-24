---
name: librecue
description: >-
  Authors natural spoken teleprompter scripts, adapts speeches to target durations, structures
  pitches, tutorials, and software demos into blocks with stage notes, recommends device-specific
  reading layouts and capture settings, and prepares LibreCue projects either through the LibreCue
  MCP server or by generating ready-to-import JSON/Markdown files for offline use.
license: MIT
compatibility: Portable Agent Skill (agentskills.io). Works standalone in any AI assistant or paired with the LibreCue MCP server (100% compatible with openprompter.project.v1).
metadata:
  author: viniciorm
  version: "0.2.2"
---

# LibreCue Agent Skill

Use this skill whenever the user wants to draft a spoken script, prepare a recorded pitch, tutorial, presentation, or software demo, calibrate a speech to a target duration, or configure a **LibreCue** (formerly *OpenPrompter*) session — with or without the MCP server.

---

## 1. Spoken Script Authoring & Target Duration Calibration

- **Write for the spoken voice, not silent reading:**
  - Prefer conversational, declarative sentences of **12–18 words**.
  - Avoid tongue-twisters, nested parentheses, raw URLs, and unexplained acronyms.
  - Break spoken paragraphs every **1–2 sentences** so each paragraph fits comfortably inside the active eye-line zone near the camera.
- **Calibrate word budget to target duration:**
  - Formula: `targetWords ≈ Math.round((targetSeconds - paragraphCount * 0.6) * (wpm / 60))`.
  - Recommended speaking paces (`targetWordsPerMinute`):
    - **Conversational presentation / pitch:** `130–140 WPM` (~190–205 spoken words for 90 seconds; ~260–275 words for 2 minutes).
    - **Technical tutorial / live software demo:** `115–125 WPM` (leaves breathing room for UI actions).
    - **Dynamic vertical short / reel (`9:16`):** `145–155 WPM`.
- **Separate spoken text from structure (`UX-003`):**
  - Block titles (`title`) and stage/camera cues (`notes`) help organize scenes in the **Script Editor**, but are **hidden by default during reading and recording** (`showBlockTitles: false`, `showBlockNotes: false`) so they never cause involuntary pauses in the speaker's delivery.
  - Block titles and stage notes are **never counted** as spoken words in duration estimates. Never hide spoken lines inside `notes`.

---

## 2. Scene Blueprints by Format

### A. Product / Project Pitch (60–120 seconds)
1. **Opening & Relatable Problem (~20% of time):** Direct personal greeting and concrete pain point.
2. **Value & Core Differentiator (~35%):** What the project solves and why it respects the user.
3. **How It Works in Practice (~30%):** Concrete workflow or capability walkthrough.
4. **Closing & Call to Action (~15%):** Clear invitation and memorable sign-off.

### B. Software Demo / Tutorial
- Split blocks at every major screen transition.
- Attach concise director cues in `notes` (e.g. `Camera full frame`, `Show terminal output`, `Return gaze to lens`) — users can review them in the Script Editor or toggle `showBlockNotes: true` during rehearsal, then keep `showBlockNotes: false` for the final uninterrupted take.

---

## 3. Device-Aware Layout & Capture Recommendations

Recommend the matching `layoutMode` and capture settings based on how the user plans to record:

| User Device / Scenario | Recommended `layoutMode` | Key Reading Ergonomics | Typical Capture Config |
| :--- | :--- | :--- | :--- |
| **Laptop / Notebook webcam** | `"notebook"` | Flush `< 20 px` (`10 px`) top text, `compactReadingMode: true`, narrow centered column (`44%`), `showBlockTitles: false`, `showBlockNotes: false` | `mode: "video"`, `16:9` (or `9:16` for vertical social video), `1080p`, `30 FPS` |
| **Phone / Tablet (Reels, Shorts, TikTok, Updates)** | `"mobile"` | Respects safe areas in portrait or landscape; screen orientation is independent of `9:16` / `16:9` capture | `mode: "video"`, `aspect: "9:16"`, `1080p`, `30 FPS` |
| **Desktop monitor + external USB webcam** | `"desktop"` | Align column (`left` / `center` / `right` + `verticalOffsetPx`) directly beneath the physical USB camera; place preview in opposite corner | `mode: "video"`, `aspect: "16:9"`, `1080p` or `1440p`, `30 FPS` |
| **Software demo / walkthrough (Screen + Camera)** | `"notebook"` or `"desktop"` | Keep script near camera; default medium circular bubble at `bottom-right` (or move corner away from key UI) | `mode: "screen_cam"` (or `"screen_mic"` / `"screen_only"`), `16:9`, `1080p`, `30 FPS`, `floatingCameraShape: "circle"` |
| **Voice-over for screen recording / podcast** | `"notebook"` or `"standard"` | Comfortable font (`34–38 px`), camera off | `mode: "audio"` |
| **Physical beam-splitter glass rig** | `"hardware"` | Pure `#000000` background, `mirrorHorizontal: true`, large font (`44–52 px`), zero camera/mic permissions | Read-only (`view: "prompter"` / `mode: "prompter_only"`) |

---

## 4. Workflow A — When LibreCue MCP Tools Are Available

Execute tools in this order:

1. **Create or inspect project:** Call `create_project` (with `name`, `locale`, `targetWordsPerMinute`, `layoutMode`) or `list_projects` / `get_project`.
2. **Author structured blocks:** Call `create_script` (or `add_script_block` / `update_script` / `reorder_script_blocks`) with clean spoken `paragraphs` and optional editor `notes`.
3. **Verify spoken duration:** Check `duration.total.formattedTime` returned by `create_script` or call `estimate_duration` to confirm the script hits the user's target duration (±5–8 seconds). Tighten or expand paragraphs if needed.
4. **Configure reading layout (`UX-002` + `UX-003`):** Call `configure_teleprompter` setting `layoutMode`, `compactReadingMode`, `showBlockTitles: false`, `showBlockNotes: false`, and any custom `scrollSpeedPxPerSec` / `fontSizePx`.
5. **Configure capture & floating camera suggestions:** Call `configure_recording` setting `mode` (`"video"`, `"audio"`, `"silent"`, `"screen_cam"`, `"screen_mic"`, `"screen_only"`, or `"prompter_only"`), `aspect`, `quality`, `fps`, optional `captureSystemAudio`, and (for `"screen_cam"`) floating camera settings (`floatingCameraVisible`, `floatingCameraShape`: `"circle"` | `"rounded_rect"`, `floatingCameraCorner`: `"bottom-right"` | `"bottom-left"` | `"top-right"` | `"top-left"`, `floatingCameraSize`: `"small"` | `"medium"` | `"large"` | `"custom"`, `floatingCameraCustomScalePct`, `floatingCameraMarginPct`, `mirrorPreview`, `mirrorRecordedVideo`).
6. **Open in browser for human review & authorization:** Call `open_teleprompter` (`view: "studio"` when preparing to record, or `view: "prompter"` for read-only teleprompter).
7. **Strict human-control rule:** Inform the user that the project is open and ready in LibreCue, and that **they** must physically click **Enable camera / microphone** and **Start recording** in the browser UI. Never attempt to bypass user hardware authorization.

---

## 5. Workflow B — Standalone Mode (When MCP Is Not Installed or Offline HTML Is Used)

LibreCue works 100% without MCP (including the offline single-file `librecue.html`). When MCP tools are unavailable:

1. Generate **Structured Markdown with YAML Frontmatter** ready to paste into **LibreCue → Projects → Paste script / AI** (or save as `.md`):

```markdown
---
title: "Project Presentation"
locale: es
wpm: 135
layout: notebook
mode: video
aspect: 9:16
quality: 1080
fps: 30
speed: 28
font_size: 32
width: 44
guide: 1
compact: true
show_titles: false
show_notes: false
---

# Project Presentation

## 1. Apertura
> Mirar directo a la lente superior

Hola, hoy quiero mostrarte una forma más natural y privada de grabar tus presentaciones.

Cada línea aparece justo debajo de la cámara para mantener contacto visual real.

## 2. Cierre
Descarga el archivo autónomo o úsalo desde el navegador sin crear cuentas. Muchas gracias.
```

2. Alternatively, when the user requests a project file backup, output a schema-valid `openprompter.project.v1` (or `librecue.project.v1`) `.json` envelope (see `docs/EXCHANGE_FORMAT.md`).
3. Always report the calculated word count, target WPM, and estimated spoken duration (`MM:SS`).

---

## 6. Installing This Skill Across AI Assistants

- **Google Antigravity:** Automatically discovered via `.agents/skills.json` when working in this repository, or copy `skills/librecue/` into `~/.gemini/config/skills/librecue/`.
- **Claude Code:** Copy `skills/librecue/` into `.claude/skills/librecue/` (project) or `~/.claude/skills/librecue/` (personal).
- **OpenAI Codex:** Copy `skills/librecue/` into `.agents/skills/librecue/` or `~/.codex/skills/librecue/`.
- **Cursor / VS Code / Any Assistant:** Reference `skills/librecue/SKILL.md` in workspace rules or attach it to the conversation context.
