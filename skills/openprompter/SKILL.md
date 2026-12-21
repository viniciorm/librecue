---
name: openprompter
description: Drafts natural spoken scripts, structures pitches and software demos into timed teleprompter blocks, estimates spoken reading duration, and configures OpenPrompter projects and recording presets (either via OpenPrompter MCP tools or by exporting ready-to-import OpenPrompter JSON/Markdown scripts). Use whenever the user prepares a video pitch, recorded demo, talk, tutorial, or teleprompter session.
license: MIT
compatibility: Portable Agent Skill (agentskills.io). Works standalone in any AI coding/writing assistant or paired with @openprompter/mcp-server.
metadata:
  author: viniciorm
  version: "0.1.0"
---

# OpenPrompter Agent Skill

This skill guides AI assistants in authoring natural spoken scripts and preparing recording sessions for **OpenPrompter**, with or without an active MCP connection.

## 1. Spoken Script Authoring Principles

- **Write for the ear, not for silent reading:** Use short, declarative sentences (12–20 words). Avoid nested subordinate clauses, acronyms without phonetic cues, and dense punctuation.
- **Natural breathing blocks:** Break paragraphs every 1–3 sentences so the speaker has visual breathing cues near the camera lens.
- **Spoken pace calibration:**
  - Conversational / Pitch: **130–145 words per minute (WPM)** plus ~0.6s per paragraph break.
  - Technical walkthrough / Software demo: **115–130 WPM** to allow visual UI actions.
  - Fast social short / Reel (9:16): **145–160 WPM**.

## 2. Scene & Block Structuring Patterns

### Pitch Structure (2–3 minutes)
1. **Hook & Context (15–20s):** One relatable problem statement and personal introduction.
2. **Human Story / Concrete Case (30–40s):** Who suffers the problem and what is at stake.
3. **Product / Solution Walkthrough (45–60s):** Clear step-by-step demonstration of value without jargon overload.
4. **Vision & Call to Action (20–30s):** Broader impact and closing message.

### Software Demo Structure
- Pair each spoken block with a `notes` cue indicating what is on screen (e.g., `[Screen: Dashboard]`, `[Camera: Face full frame]`).
- Recommend `suggestedMode: "video"` for face-to-camera intros/outros and `"audio"` for voice-over screen captures.

## 3. Dual Execution Mode (With or Without MCP)

### Mode A — When OpenPrompter MCP Server is Connected
1. Check existing projects via `list_projects` or create a clean project via `create_project`.
2. Structure blocks using `create_script`, `add_script_block`, or `reorder_script_blocks`.
3. Validate pacing with `estimate_duration` before finalizing text length.
4. Pre-configure reading layout (`auto`, `standard`, `notebook`, `mobile`, `desktop`, `hardware`), capture mode (`video`, `audio`, `silent`), aspect ratio (`16:9`, `9:16`, `1:1`), resolution (`1080`, `1440`, `2160`), FPS (`24`, `30`, `60`), scroll speed, font size, column width, and reading guide height with `configure_recording`.
5. Call `open_teleprompter` when the user is ready to rehearse or record.
6. **Respect hardware privacy:** Never instruct or attempt workarounds to bypass user-initiated camera/microphone activation in the browser UI.

### Mode B — Without MCP Server (Standalone HTML / Web Users)
1. Output either:
   - Structured Markdown with YAML frontmatter (`title`, `locale`, `wpm`, `layout`, `mode`, `aspect`, `quality`, `fps`, `speed`, `font_size`, `width`, `guide`, `align`, `vertical_offset`, `preview_pos`, `show_preview`), `## Block Name` headings, and `> Stage cue` notes ready to paste directly into **OpenPrompter → Projects → Paste script / AI** (see `docs/EXCHANGE_FORMAT.md`), or
   - A schema-valid `.openprompter.json` file matching `openprompter.project.v1` (`schemaVersion: 1`) so the user can import it directly offline into `openprompter.html` or the Web app.
2. Explicitly display the estimated duration (`MM:SS` at target WPM) and recommended aspect ratio / font size / scroll speed.
