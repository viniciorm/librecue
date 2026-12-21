import { describe, expect, it } from "vitest";
import {
  addScriptBlock,
  BUILTIN_TEMPLATES,
  buildMediaDiagnostics,
  buildRecordingFilename,
  calculateCenterCrop,
  calculateContainFit,
  calculateFloatingCameraRect,
  calculateTargetDimensions,
  createEmptyProject,
  DEFAULT_FLOATING_CAMERA_CONFIG,
  duplicateScriptBlock,
  EXCHANGE_FORMAT_ID,
  estimateProjectDuration,
  estimateReadingDuration,
  exportProjectToJson,
  exportProjectToMarkdown,
  getDefaultProfileForMode,
  ImportValidationError,
  importProjectBundleFromJson,
  importProjectFromJson,
  importProjectFromTextOrMarkdown,
  isScreenCaptureMode,
  modeUsesCamera,
  modeUsesMicrophone,
  moveScriptBlock,
  ProjectSchema,
  removeScriptBlock,
  reorderScriptBlocksByIds,
  resolveAutoLayoutMode,
  updateScriptBlock
} from "../src/index.js";

describe("@openprompter/core — dimensions, crop & honest sensor diagnostics", () => {
  it("computes standard 16:9 1080p dimensions as even integers", () => {
    expect(calculateTargetDimensions({ aspect: "16:9", quality: 1080 })).toEqual({
      width: 1920,
      height: 1080
    });
  });

  it("computes vertical 9:16 1080p dimensions without swapping target orientation", () => {
    expect(calculateTargetDimensions({ aspect: "9:16", quality: 1080 })).toEqual({
      width: 1080,
      height: 1920
    });
  });

  it("caps extreme custom aspect ratios at 4096px while rounding to even numbers", () => {
    const dims = calculateTargetDimensions({
      aspect: "custom",
      quality: 2160,
      customRatioWidth: 21,
      customRatioHeight: 9
    });
    expect(dims.width).toBeLessThanOrEqual(4096);
    expect(dims.width % 2).toBe(0);
    expect(dims.height % 2).toBe(0);
  });

  it("calculates distortion-free center crop from 16:9 sensor to 9:16 vertical frame", () => {
    const crop = calculateCenterCrop(1920, 1080, 1080, 1920);
    expect(crop.cropHeight).toBe(1080);
    expect(crop.cropWidth).toBeCloseTo(607.5, 2);
    expect(crop.sx).toBeCloseTo((1920 - 607.5) / 2, 2);
    expect(crop.sy).toBe(0);
  });

  it("flags upscaledFromSensor=true and caps effective FPS when sensor is lower than requested", () => {
    const diag = buildMediaDiagnostics({
      requestedWidth: 3840,
      requestedHeight: 2160,
      requestedFps: 60,
      sensor: { width: 1280, height: 720, fps: 30, deviceLabel: "USB Webcam" }
    });
    expect(diag.actualSensor).toEqual({
      width: 1280,
      height: 720,
      fps: 30,
      deviceLabel: "USB Webcam"
    });
    expect(diag.output?.upscaledFromSensor).toBe(true);
    expect(diag.output?.fps).toBe(30);
  });

  it("detects native match without canvas crop or upscaling when sensor equals requested", () => {
    const diag = buildMediaDiagnostics({
      requestedWidth: 1920,
      requestedHeight: 1080,
      requestedFps: 30,
      sensor: { width: 1920, height: 1080, fps: 30 }
    });
    expect(diag.output?.usesCanvasCrop).toBe(false);
    expect(diag.output?.upscaledFromSensor).toBe(false);
  });
});

describe("@openprompter/core — project & dynamic block operations", () => {
  it("supports creating, renaming, duplicating, reordering, and deleting blocks safely", () => {
    let proj = createEmptyProject({ name: "Curso Web", locale: "es" });
    expect(proj.script.blocks).toHaveLength(1);
    const firstId = proj.script.blocks[0]?.id ?? "";

    proj = updateScriptBlock(proj, firstId, {
      title: "1. Bienvenida",
      paragraphs: ["Hola a todas y todos."],
      notes: "Sonreír a cámara"
    });

    const added = addScriptBlock(proj, {
      title: "2. Desarrollo",
      paragraphs: ["Explicación paso a paso."]
    });
    proj = added.project;
    expect(proj.script.blocks).toHaveLength(2);

    const dup = duplicateScriptBlock(proj, added.createdBlock.id);
    proj = dup.project;
    expect(proj.script.blocks).toHaveLength(3);
    expect(dup.duplicatedBlock?.title).toContain("(copia)");

    // Mover segundo bloque hacia arriba
    proj = moveScriptBlock(proj, added.createdBlock.id, "up");
    expect(proj.script.blocks[0]?.id).toBe(added.createdBlock.id);

    // Reordenamiento explícito por IDs
    const reversedIds = [...proj.script.blocks].reverse().map((b) => b.id);
    proj = reorderScriptBlocksByIds(proj, reversedIds);
    expect(proj.script.blocks.map((b) => b.id)).toEqual(reversedIds);

    // Eliminar todos los bloques deja siempre 1 bloque limpio
    for (const b of [...proj.script.blocks]) {
      proj = removeScriptBlock(proj, b.id);
    }
    expect(proj.script.blocks).toHaveLength(1);
  });

  it("estimates per-block and total project reading duration", () => {
    const p1 = Array.from({ length: 135 }, () => "palabra").join(" ");
    const p2 = Array.from({ length: 68 }, () => "palabra").join(" ");
    const breakdown = estimateProjectDuration(
      [
        { id: "b1", title: "Intro", paragraphs: [p1] },
        { id: "b2", title: "Cierre", paragraphs: [p2] }
      ],
      135,
      0.5
    );
    expect(breakdown.blocks[0]?.estimate.estimatedSeconds).toBe(60);
    expect(breakdown.total.wordCount).toBe(203);
    expect(breakdown.total.estimatedSeconds).toBeGreaterThan(90);
    expect(estimateReadingDuration([{ paragraphs: [] }]).estimatedSeconds).toBe(0);
  });

  it("generates sanitized filenames from project, block, mode, aspect, and timestamp", () => {
    const filename = buildRecordingFilename({
      projectName: "Presentación Pública ¡2026!",
      blockTitle: "2. Demostración Ágil",
      mode: "video",
      aspectLabel: "9:16",
      mimeType: "video/webm;codecs=vp9,opus",
      date: new Date(2026, 11, 21, 14, 5, 9)
    });
    expect(filename).toBe(
      "presentacion-publica-2026-2-demostracion-agil-video-9x16-20261221-140509.webm"
    );
    expect(filename.toLowerCase()).not.toContain("trama");
  });
});

describe("@openprompter/core — JSON exchange, Markdown/AI import & security guards", () => {
  it("roundtrips versioned project JSON exchange envelope seamlessly", () => {
    const tpl = BUILTIN_TEMPLATES.find((t) => t.id === "pitch-2min-es");
    if (!tpl) throw new Error("Missing pitch-2min-es template");
    const original = tpl.build();
    const json = exportProjectToJson(original);
    expect(json).toContain(EXCHANGE_FORMAT_ID);

    const imported = importProjectFromJson(json);
    expect(imported.name).toBe(original.name);
    expect(imported.script.blocks).toHaveLength(4);
  });

  it("parses Markdown with frontmatter, headings, and speaker notes from AI assistants", () => {
    const md = `---
title: "Demo Open Source"
locale: en
wpm: 140
aspect: 9:16
mode: video
---

# Demo Open Source

## 1. Hook
> Look directly at the front lens

Welcome to our local-first teleprompter workflow.

## 2. Walkthrough
[Screen: Show offline HTML file]

Double-click the single HTML file to run offline without any server.
`;
    const imported = importProjectFromTextOrMarkdown(md);
    expect(imported.name).toBe("Demo Open Source");
    expect(imported.script.locale).toBe("en");
    expect(imported.script.targetWordsPerMinute).toBe(140);
    expect(imported.recordingConfig.aspect).toBe("9:16");
    expect(imported.script.blocks).toHaveLength(2);
    expect(imported.script.blocks[0]?.title).toBe("1. Hook");
    expect(imported.script.blocks[0]?.notes).toContain("front lens");
    expect(imported.script.blocks[1]?.notes).toContain("Show offline HTML file");

    const reExportedMd = exportProjectToMarkdown(imported);
    expect(reExportedMd).toContain("## 1. Hook");
  });

  it("rejects oversized payloads, corrupt JSON, and verifies zero legacy branding in templates", () => {
    const huge = "a".repeat(2 * 1024 * 1024 + 32);
    expect(() => importProjectFromTextOrMarkdown(huge)).toThrowError(ImportValidationError);
    expect(() => importProjectFromJson("{corrupt")).toThrowError(ImportValidationError);

    for (const tpl of BUILTIN_TEMPLATES) {
      const built = tpl.build();
      expect(ProjectSchema.safeParse(built).success).toBe(true);
      const serialized = JSON.stringify(built);
      expect(serialized).not.toMatch(/TRAMA|CulturaGO|Stellar/i);
    }
  });
});

describe("@openprompter/core — UX-002 adaptive layout profiles & MCP/AI session parameters", () => {
  it("resolves Auto layout mode non-invasively from viewport size and coarse pointer", () => {
    expect(
      resolveAutoLayoutMode({ viewportWidth: 390, viewportHeight: 844, coarsePointer: true })
    ).toBe("mobile");
    expect(
      resolveAutoLayoutMode({ viewportWidth: 844, viewportHeight: 390, coarsePointer: true })
    ).toBe("mobile");
    expect(
      resolveAutoLayoutMode({ viewportWidth: 1366, viewportHeight: 768, coarsePointer: false })
    ).toBe("notebook");
    expect(
      resolveAutoLayoutMode({ viewportWidth: 2560, viewportHeight: 1440, coarsePointer: false })
    ).toBe("desktop");
  });

  it("maintains backward compatibility with legacy v1 projects lacking UX-002 layout fields", () => {
    const legacyJson = JSON.stringify({
      format: "openprompter.project.v1",
      schemaVersion: 1,
      exportedAt: "2026-12-20T00:00:00.000Z",
      project: {
        schemaVersion: 1,
        id: "proj-legacy-1",
        name: "Proyecto Fase 0/1 Anterior",
        createdAt: "2026-12-20T00:00:00.000Z",
        updatedAt: "2026-12-20T00:00:00.000Z",
        script: {
          id: "scr-1",
          title: "Guion previo",
          locale: "es",
          targetWordsPerMinute: 135,
          updatedAt: "2026-12-20T00:00:00.000Z",
          blocks: [{ id: "blk-1", title: "1. Inicio", paragraphs: ["Texto previo."] }]
        },
        recordingConfig: {
          mode: "video",
          aspect: "16:9",
          quality: 1080,
          fps: 30
        }
      }
    });

    const imported = importProjectFromJson(legacyJson);
    expect(imported.teleprompter.layoutMode).toBe("auto");
    expect(imported.teleprompter.horizontalAlign).toBe("center");
    expect(imported.teleprompter.showPreview).toBe(true);
    expect(imported.teleprompter.showBlockTitles).toBe(false);
    expect(imported.teleprompter.showBlockNotes).toBe(false);
  });

  it("UX-003: excludes block titles and stage notes from spoken word count and duration estimates, and roundtrips show_titles / show_notes", () => {
    const baseBlocks = [
      {
        id: "b1",
        title: "Título breve",
        paragraphs: ["Uno dos tres cuatro cinco seis."]
      }
    ];
    const annotatedBlocks = [
      {
        id: "b1",
        title:
          "1. Título larguísimo de escena con muchas palabras administrativas que jamás se pronuncian",
        notes:
          "Nota escénica extensa para cámara: hacer pausa, mostrar pantalla secundaria, cambiar plano y sonreír.",
        paragraphs: ["Uno dos tres cuatro cinco seis."]
      }
    ];

    const d1 = estimateProjectDuration(baseBlocks, 120);
    const d2 = estimateProjectDuration(annotatedBlocks, 120);
    expect(d2.total.wordCount).toBe(6);
    expect(d2.total.wordCount).toBe(d1.total.wordCount);
    expect(d2.total.estimatedSeconds).toBe(d1.total.estimatedSeconds);

    const md = `---
title: "Lectura Continua UX-003"
locale: es
layout: notebook
compact: true
show_titles: false
show_notes: true
---

## 1. Apertura
> Mirar a la lente

Texto hablado limpio sin interrupciones.`;

    const proj = importProjectFromTextOrMarkdown(md);
    expect(proj.teleprompter.compactReadingMode).toBe(true);
    expect(proj.teleprompter.showBlockTitles).toBe(false);
    expect(proj.teleprompter.showBlockNotes).toBe(true);

    const exportedMd = exportProjectToMarkdown(proj);
    expect(exportedMd).toContain("show_titles: false");
    expect(exportedMd).toContain("show_notes: true");
  });

  it("roundtrips device layout profiles and parses full AI/MCP session directives from Markdown", () => {
    const base = createEmptyProject({ name: "Mobile Pitch", locale: "es" });
    const notebookCustom = {
      ...getDefaultProfileForMode("notebook"),
      fontSizePx: 38,
      guideTopPercent: 3
    };
    const exported = exportProjectToJson(base, { notebook: notebookCustom });
    const bundle = importProjectBundleFromJson(exported);
    expect(bundle.deviceProfiles?.notebook?.fontSizePx).toBe(38);
    expect(bundle.deviceProfiles?.notebook?.guideTopPercent).toBe(3);

    const aiConfiguredMd = `---
title: "Pitch Celular Vertical"
locale: es
wpm: 140
layout: mobile
mode: video
aspect: 9:16
quality: 1080
fps: 30
speed: 32
font_size: 30
width: 84
guide: 5
align: left
---

## 1. Gancho
Hola a todas y todos desde el teléfono móvil.`;

    const aiProj = importProjectFromTextOrMarkdown(aiConfiguredMd);
    expect(aiProj.teleprompter.layoutMode).toBe("mobile");
    expect(aiProj.recordingConfig.aspect).toBe("9:16");
    expect(aiProj.recordingConfig.quality).toBe(1080);
    expect(aiProj.recordingConfig.fps).toBe(30);
    expect(aiProj.teleprompter.scrollSpeedPxPerSec).toBe(32);
    expect(aiProj.teleprompter.fontSizePx).toBe(30);
    expect(aiProj.teleprompter.readingWidthPercent).toBe(84);
    expect(aiProj.teleprompter.guideTopPercent).toBe(5);
    expect(aiProj.teleprompter.horizontalAlign).toBe("left");
  });

  it("LibreCue v0.2.1 migration: accepts both openprompter.project.v1 and librecue.project.v1 JSON envelopes seamlessly", () => {
    const base = createEmptyProject({ name: "Proyecto Retrocompatible", locale: "es" });
    const exportedLegacyCompatible = exportProjectToJson(base);
    expect(exportedLegacyCompatible).toContain('"format": "openprompter.project.v1"');

    const importedFromLegacy = importProjectFromJson(exportedLegacyCompatible);
    expect(importedFromLegacy.name).toBe("Proyecto Retrocompatible");

    const librecueEnvelope = exportedLegacyCompatible.replace(
      '"format": "openprompter.project.v1"',
      '"format": "librecue.project.v1"'
    );
    const importedFromLibreCue = importProjectFromJson(librecueEnvelope);
    expect(importedFromLibreCue.name).toBe("Proyecto Retrocompatible");
  });

  it("Phase 3 D1: computes distortion-free screen contain fit without cropping edges and tracks screen/camera/system-audio diagnostics", () => {
    // 16:10 window (1280x800) inside 16:9 1920x1080 target -> full height 1080, width 1728, pillarboxed dx=96, zero cropped edges
    const fit = calculateContainFit(1280, 800, 1920, 1080);
    expect(fit).toEqual({ dx: 96, dy: 0, drawWidth: 1728, drawHeight: 1080 });

    expect(isScreenCaptureMode("screen_cam")).toBe(true);
    expect(isScreenCaptureMode("screen_mic")).toBe(true);
    expect(isScreenCaptureMode("screen_only")).toBe(true);
    expect(isScreenCaptureMode("video")).toBe(false);
    expect(modeUsesCamera("screen_cam")).toBe(true);
    expect(modeUsesCamera("screen_mic")).toBe(false);
    expect(modeUsesMicrophone("screen_mic")).toBe(true);
    expect(modeUsesMicrophone("screen_only")).toBe(false);

    const screenDiag = buildMediaDiagnostics({
      requestedWidth: 1920,
      requestedHeight: 1080,
      requestedFps: 30,
      sensor: {
        width: 1920,
        height: 1080,
        fps: 30,
        deviceLabel: "Screen 1",
        displaySurface: "monitor"
      },
      secondaryCameraSensor: {
        width: 640,
        height: 480,
        fps: 30,
        deviceLabel: "Webcam HD"
      },
      fitMode: "contain",
      forceCanvasComposition: true,
      systemAudioRequested: true,
      systemAudioCaptured: true,
      mimeType: "video/webm;codecs=vp9,opus"
    });
    expect(screenDiag.actualSensor?.displaySurface).toBe("monitor");
    expect(screenDiag.secondaryCameraSensor?.width).toBe(640);
    expect(screenDiag.systemAudioRequested).toBe(true);
    expect(screenDiag.systemAudioCaptured).toBe(true);
    expect(screenDiag.output?.usesCanvasCrop).toBe(true);
    expect(screenDiag.output?.upscaledFromSensor).toBe(false);

    const fn = buildRecordingFilename({
      projectName: "Demo LibreCue",
      mode: "screen_cam",
      aspectLabel: "16:9",
      mimeType: "video/webm"
    });
    expect(fn).toContain("-screen_cam-16x9-");
    expect(fn.endsWith(".webm")).toBe(true);
  });

  it("Phase 3 D2: computes configurable floating camera geometry across shapes, 4 corners, 3 presets + custom scale, margins, and roundtrips Markdown frontmatter", () => {
    expect(DEFAULT_FLOATING_CAMERA_CONFIG).toEqual({
      visible: true,
      shape: "circle",
      corner: "bottom-right",
      size: "medium",
      customScalePct: 22,
      marginPct: 3,
      mirrorPreview: true,
      mirrorRecordedVideo: false
    });

    // Default medium (22%) circular bubble at bottom-right on 1920x1080 with 3% margin (32 px)
    const defRect = calculateFloatingCameraRect({ canvasWidth: 1920, canvasHeight: 1080 });
    expect(defRect.width).toBe(238);
    expect(defRect.height).toBe(238);
    expect(defRect.marginPx).toBe(32);
    expect(defRect.x).toBe(1920 - 32 - 238);
    expect(defRect.y).toBe(1080 - 32 - 238);
    expect(defRect.borderRadius).toBe(119);

    // Rounded rectangle (4:3) across top-left, top-right, bottom-left and custom scale + margin
    const topLeftRect = calculateFloatingCameraRect({
      canvasWidth: 1920,
      canvasHeight: 1080,
      shape: "rounded_rect",
      corner: "top-left",
      size: "large",
      marginPct: 5
    });
    expect(topLeftRect.width).toBeGreaterThan(topLeftRect.height);
    expect(topLeftRect.x).toBe(topLeftRect.marginPx);
    expect(topLeftRect.y).toBe(topLeftRect.marginPx);

    const topRightCustom = calculateFloatingCameraRect({
      canvasWidth: 1280,
      canvasHeight: 720,
      shape: "circle",
      corner: "top-right",
      size: "custom",
      customScalePct: 35,
      marginPct: 4
    });
    expect(topRightCustom.width).toBe(Math.round(720 * 0.35));
    expect(topRightCustom.x).toBe(1280 - topRightCustom.marginPx - topRightCustom.width);
    expect(topRightCustom.y).toBe(topRightCustom.marginPx);

    const bottomLeftSmall = calculateFloatingCameraRect({
      canvasWidth: 1280,
      canvasHeight: 720,
      shape: "rounded_rect",
      corner: "bottom-left",
      size: "small",
      marginPct: 2
    });
    expect(bottomLeftSmall.x).toBe(bottomLeftSmall.marginPx);
    expect(bottomLeftSmall.y).toBe(720 - bottomLeftSmall.marginPx - bottomLeftSmall.height);

    // Markdown frontmatter round-trip for D1 + D2 fields
    const md = `---
title: "Demo Pantalla D2"
locale: es
mode: screen_cam
aspect: 16:9
quality: 1080
fps: 30
system_audio: true
pip_visible: false
pip_shape: rounded_rect
pip_corner: top-left
pip_size: custom
pip_scale: 30
pip_margin: 4.5
mirror_preview: true
mirror_record: true
---

## 1. Demo
Mostrando pantalla con cámara flotante configurable.`;

    const imported = importProjectFromTextOrMarkdown(md);
    expect(imported.recordingConfig.mode).toBe("screen_cam");
    expect(imported.recordingConfig.captureSystemAudio).toBe(true);
    expect(imported.recordingConfig.floatingCameraVisible).toBe(false);
    expect(imported.recordingConfig.floatingCameraShape).toBe("rounded_rect");
    expect(imported.recordingConfig.floatingCameraCorner).toBe("top-left");
    expect(imported.recordingConfig.floatingCameraSize).toBe("custom");
    expect(imported.recordingConfig.floatingCameraCustomScalePct).toBe(30);
    expect(imported.recordingConfig.floatingCameraMarginPct).toBe(4.5);
    expect(imported.recordingConfig.mirrorPreview).toBe(true);
    expect(imported.recordingConfig.mirrorRecordedVideo).toBe(true);

    const exportedMd = exportProjectToMarkdown(imported);
    expect(exportedMd).toContain("pip_shape: rounded_rect");
    expect(exportedMd).toContain("pip_corner: top-left");
    expect(exportedMd).toContain("pip_size: custom");
    expect(exportedMd).toContain("pip_scale: 30");
    expect(exportedMd).toContain("pip_margin: 4.5");
    expect(exportedMd).toContain("mirror_record: true");
  });
});
