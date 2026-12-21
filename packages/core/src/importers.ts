import {
  ConcreteLayoutModeSchema,
  DEFAULT_LAYOUT_PROFILES,
  type DeviceLayoutProfilesMap,
  HorizontalAlignSchema,
  LayoutModeSchema,
  PreviewPositionSchema
} from "./layout-profiles.js";
import { createEmptyProject, generateId, splitTextToParagraphs } from "./project-ops.js";
import {
  AspectRatioPresetSchema,
  CaptureModeSchema,
  EXCHANGE_FORMAT_ID,
  FloatingCameraShapeSchema,
  FloatingCameraSizePresetSchema,
  FrameRatePresetSchema,
  isScreenCaptureMode,
  MAX_IMPORT_BYTES,
  type Project,
  ProjectExchangeEnvelopeSchema,
  ProjectSchema,
  QualityTierSchema,
  type ScriptBlock,
  type SupportedLocale,
  SupportedLocaleSchema
} from "./schemas.js";

export class ImportValidationError extends Error {
  readonly code: "SIZE_LIMIT" | "INVALID_JSON" | "SCHEMA_INVALID" | "EMPTY_CONTENT";

  constructor(
    code: "SIZE_LIMIT" | "INVALID_JSON" | "SCHEMA_INVALID" | "EMPTY_CONTENT",
    message: string
  ) {
    super(message);
    this.name = "ImportValidationError";
    this.code = code;
  }
}

function getUtf8ByteLength(text: string): number {
  const g = globalThis as {
    TextEncoder?: new () => { encode(input: string): Uint8Array };
  };
  if (typeof g.TextEncoder === "function") {
    return new g.TextEncoder().encode(text).byteLength;
  }
  return text.length * 2;
}

export function assertSafeImportSize(rawContent: string, maxBytes = MAX_IMPORT_BYTES): void {
  const bytes = getUtf8ByteLength(rawContent);
  if (bytes > maxBytes) {
    throw new ImportValidationError(
      "SIZE_LIMIT",
      `Import rejected: payload size (${(bytes / 1024 / 1024).toFixed(2)} MB) exceeds ${(maxBytes / 1024 / 1024).toFixed(0)} MB safety limit.`
    );
  }
}

/**
 * Exporta un proyecto (y opcionalmente los perfiles personalizados del dispositivo)
 * en el formato de intercambio canónico versionado `openprompter.project.v1`,
 * apto tanto para compartir entre Web y HTML autónomo como para Agent Skills y servidor MCP.
 */
export function exportProjectToJson(
  project: Project,
  deviceProfiles?: DeviceLayoutProfilesMap
): string {
  const validated = ProjectSchema.parse(project);
  const hasProfiles =
    deviceProfiles && Object.values(deviceProfiles).some((profile) => profile !== undefined);
  const envelope = {
    format: EXCHANGE_FORMAT_ID,
    schemaVersion: 1 as const,
    exportedAt: new Date().toISOString(),
    project: validated,
    ...(hasProfiles ? { deviceProfiles } : {})
  };
  return JSON.stringify(envelope, null, 2);
}

export interface ImportedProjectBundle {
  project: Project;
  deviceProfiles?: DeviceLayoutProfilesMap;
}

export function importProjectBundleFromJson(
  rawJson: string,
  options?: { assignNewId?: boolean }
): ImportedProjectBundle {
  assertSafeImportSize(rawJson);

  const trimmed = rawJson.trim();
  if (!trimmed) {
    throw new ImportValidationError("EMPTY_CONTENT", "JSON content is empty.");
  }

  let parsedUnknown: unknown;
  try {
    parsedUnknown = JSON.parse(trimmed);
  } catch (err) {
    throw new ImportValidationError(
      "INVALID_JSON",
      `Invalid JSON syntax: ${err instanceof Error ? err.message : "unknown parse error"}`
    );
  }

  const envelopeCheck = ProjectExchangeEnvelopeSchema.safeParse(parsedUnknown);
  let project: Project;
  let deviceProfiles: DeviceLayoutProfilesMap | undefined;

  if (envelopeCheck.success) {
    project = envelopeCheck.data.project;
    deviceProfiles = envelopeCheck.data.deviceProfiles;
  } else {
    const directCheck = ProjectSchema.safeParse(parsedUnknown);
    if (!directCheck.success) {
      const issues = directCheck.error.issues
        .slice(0, 4)
        .map((i) => `${i.path.join(".") || "root"}: ${i.message}`)
        .join("; ");
      throw new ImportValidationError(
        "SCHEMA_INVALID",
        `Project JSON failed schema validation: ${issues}`
      );
    }
    project = directCheck.data;
  }

  // Migración compatible con archivos openprompter.project.v1 anteriores
  const syncedProject: Project = {
    ...project,
    ...(options?.assignNewId ? { id: generateId("proj") } : {}),
    teleprompter: {
      ...project.teleprompter,
      scrollSpeedPxPerSec:
        project.teleprompter?.scrollSpeedPxPerSec ?? project.recordingConfig.scrollSpeedPxPerSec,
      fontSizePx: project.teleprompter?.fontSizePx ?? project.recordingConfig.fontSizePx
    }
  };

  return {
    project: syncedProject,
    ...(deviceProfiles ? { deviceProfiles } : {})
  };
}

/**
 * Importa y valida estrictamente un proyecto JSON (acepta tanto el sobre `openprompter.project.v1`
 * como el objeto `ProjectSchema` directo). Regenera el ID si se solicita clonar como nuevo proyecto.
 */
export function importProjectFromJson(
  rawJson: string,
  options?: { assignNewId?: boolean }
): Project {
  return importProjectBundleFromJson(rawJson, options).project;
}

interface ParsedFrontmatter {
  metadata: Record<string, string>;
  body: string;
}

function extractSimpleFrontmatter(raw: string): ParsedFrontmatter {
  const normalized = raw.replace(/\r\n/g, "\n").trim();
  const metadata: Record<string, string> = {};

  if (!normalized.startsWith("---\n")) {
    return { metadata, body: normalized };
  }

  const closingIdx = normalized.indexOf("\n---\n", 4);
  if (closingIdx < 0) {
    return { metadata, body: normalized };
  }

  const headerLines = normalized.slice(4, closingIdx).split("\n");
  for (const line of headerLines) {
    const colonIdx = line.indexOf(":");
    if (colonIdx <= 0) continue;
    const key = line.slice(0, colonIdx).trim().toLowerCase();
    const val = line
      .slice(colonIdx + 1)
      .trim()
      .replace(/^["']|["']$/g, "");
    if (key && val) {
      metadata[key] = val;
    }
  }

  const body = normalized.slice(closingIdx + 5).trim();
  return { metadata, body };
}

function cleanMarkdownInline(text: string): string {
  return text
    .replace(/^\s*[-*+]\s+/, "")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .trim();
}

/**
 * Convierte texto plano, Markdown o la respuesta pegada desde cualquier asistente de IA
 * (incluyendo bloques con encabezados `#` / `##`, separadores `---`, notas `>` o `[Nota: ...]`,
 * o incluso JSON válido si el asistente devolvió JSON) en un Proyecto OpenPrompter listo para usar.
 */
export function importProjectFromTextOrMarkdown(
  rawInput: string,
  options?: {
    fallbackName?: string;
    locale?: SupportedLocale;
  }
): Project {
  assertSafeImportSize(rawInput);
  const trimmed = rawInput.trim();
  if (!trimmed) {
    throw new ImportValidationError("EMPTY_CONTENT", "Imported script text is empty.");
  }

  // Si el usuario pegó directamente un bloque JSON (con o sin fences ```json) generado por una IA:
  const fencedJsonMatch = /^```(?:json)?\s*\n([\s\S]*?)\n```$/i.exec(trimmed);
  const jsonCandidate = fencedJsonMatch?.[1]?.trim() ?? trimmed;
  if (jsonCandidate.startsWith("{") && jsonCandidate.endsWith("}")) {
    return importProjectFromJson(jsonCandidate, { assignNewId: true });
  }

  // Limpiar fences ```markdown si el usuario copió el bloque completo de un chat de IA
  const unfenced =
    /^```(?:markdown|md|text|txt)?\s*\n([\s\S]*?)\n```$/i.exec(trimmed)?.[1]?.trim() ?? trimmed;

  const { metadata, body } = extractSimpleFrontmatter(unfenced);

  const parsedLocale = SupportedLocaleSchema.safeParse(metadata.locale);
  const locale: SupportedLocale = parsedLocale.success
    ? parsedLocale.data
    : (options?.locale ?? "es");

  let projectTitle =
    metadata.title ||
    options?.fallbackName?.trim() ||
    (locale === "en" ? "Imported Script" : "Guion importado");

  const lines = body.split("\n");
  const blocks: ScriptBlock[] = [];
  let currentTitle: string | null = null;
  let currentLines: string[] = [];
  let currentNotes: string[] = [];
  let sawFirstContent = false;

  const flushCurrentBlock = () => {
    const paragraphs = splitTextToParagraphs(currentLines.join("\n"))
      .map(cleanMarkdownInline)
      .filter(Boolean);
    const notesText = currentNotes.join(" ").trim();

    if (paragraphs.length === 0 && !currentTitle && !notesText) {
      return;
    }

    const num = blocks.length + 1;
    const defaultTitle = locale === "en" ? `${num}. Scene` : `${num}. Bloque`;

    blocks.push({
      id: generateId("blk"),
      title: (currentTitle || defaultTitle).slice(0, 160),
      paragraphs,
      ...(notesText ? { notes: notesText.slice(0, 3000) } : {})
    });

    currentTitle = null;
    currentLines = [];
    currentNotes = [];
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();

    // `# Título principal` al inicio del documento define el título del proyecto
    const h1Match = /^#\s+(.+)$/.exec(line);
    if (h1Match?.[1] && !sawFirstContent && blocks.length === 0 && currentLines.length === 0) {
      projectTitle = cleanMarkdownInline(h1Match[1]).slice(0, 160) || projectTitle;
      continue;
    }

    // `## Escena` o `### Bloque` inicia un nuevo bloque con nombre personalizado
    const headingMatch = /^#{1,4}\s+(.+)$/.exec(line);
    if (headingMatch?.[1]) {
      flushCurrentBlock();
      currentTitle = cleanMarkdownInline(headingMatch[1]);
      sawFirstContent = true;
      continue;
    }

    // Separador horizontal `---` o `***` divide escenas en texto plano/Markdown
    if (/^(?:---|\*\*\*|___)\s*$/.test(line)) {
      flushCurrentBlock();
      continue;
    }

    // Notas de escena/cámara: `> Nota...` o `[Nota: ...]` / `[Pantalla: ...]` / `[Screen: ...]`
    const quoteMatch = /^>\s*(.+)$/.exec(line);
    const bracketNoteMatch =
      /^\[(?:nota|note|pantalla|screen|camara|cámara|camera|cue|escena|scene)\s*:\s*(.+)\]$/i.exec(
        line
      );
    if (quoteMatch?.[1] || bracketNoteMatch?.[1]) {
      currentNotes.push((quoteMatch?.[1] ?? bracketNoteMatch?.[1] ?? "").trim());
      sawFirstContent = true;
      continue;
    }

    if (line.length > 0) {
      sawFirstContent = true;
    }
    currentLines.push(line);
  }

  flushCurrentBlock();

  if (blocks.length === 0) {
    throw new ImportValidationError(
      "EMPTY_CONTENT",
      "No readable paragraphs or blocks were found in the text."
    );
  }

  const base = createEmptyProject({ name: projectTitle, locale });
  const wpmNum = Number(metadata.wpm);
  const validWpm =
    Number.isFinite(wpmNum) && wpmNum >= 60 && wpmNum <= 300 ? Math.round(wpmNum) : 135;

  const parsedLayout = LayoutModeSchema.safeParse(metadata.layout);
  const concreteCheck = ConcreteLayoutModeSchema.safeParse(metadata.layout);
  const modePreset = concreteCheck.success ? DEFAULT_LAYOUT_PROFILES[concreteCheck.data] : null;

  const parsedAlign = HorizontalAlignSchema.safeParse(metadata.align);
  const parsedPreviewPos = PreviewPositionSchema.safeParse(metadata.preview_pos);

  const speedNum = Number(metadata.speed);
  const fontNum = Number(metadata.font_size);
  const widthNum = Number(metadata.width);
  const guideNum = Number(metadata.guide);
  const vOffsetNum = Number(metadata.vertical_offset);

  const parsedAspect = AspectRatioPresetSchema.safeParse(metadata.aspect);
  const parsedMode = CaptureModeSchema.safeParse(metadata.mode);
  const parsedQuality = QualityTierSchema.safeParse(Number(metadata.quality));
  const parsedFps = FrameRatePresetSchema.safeParse(Number(metadata.fps));
  const parsedPipShape = FloatingCameraShapeSchema.safeParse(metadata.pip_shape);
  const parsedPipCorner = PreviewPositionSchema.safeParse(metadata.pip_corner);
  const parsedPipSize = FloatingCameraSizePresetSchema.safeParse(metadata.pip_size);
  const pipScaleNum = Number(metadata.pip_scale);
  const pipMarginNum = Number(metadata.pip_margin);

  const nextTeleprompter = {
    ...base.teleprompter,
    ...(modePreset
      ? {
          horizontalAlign: modePreset.horizontalAlign,
          horizontalOffsetPercent: modePreset.horizontalOffsetPercent,
          verticalOffsetPx: modePreset.verticalOffsetPx,
          guideTopPercent: modePreset.guideTopPercent,
          readingWidthPercent: modePreset.readingWidthPercent,
          fontSizePx: modePreset.fontSizePx,
          lineHeight: modePreset.lineHeight,
          scrollSpeedPxPerSec: modePreset.scrollSpeedPxPerSec,
          compactReadingMode: modePreset.compactReadingMode,
          mirrorHorizontal: modePreset.mirrorHorizontal,
          mirrorVertical: modePreset.mirrorVertical,
          showReadingGuide: modePreset.showReadingGuide,
          showPreview: modePreset.showPreview,
          previewPosition: modePreset.previewPosition,
          recordingControlsCollapsed: modePreset.controlsCollapsed,
          preferFullscreen: modePreset.preferFullscreen,
          showBlockTitles: modePreset.showBlockTitles,
          showBlockNotes: modePreset.showBlockNotes
        }
      : {}),
    ...(parsedLayout.success ? { layoutMode: parsedLayout.data } : {}),
    ...(parsedAlign.success ? { horizontalAlign: parsedAlign.data } : {}),
    ...(parsedPreviewPos.success ? { previewPosition: parsedPreviewPos.data } : {}),
    ...(Number.isFinite(speedNum) && speedNum >= 4 && speedNum <= 160
      ? { scrollSpeedPxPerSec: speedNum }
      : {}),
    ...(Number.isFinite(fontNum) && fontNum >= 18 && fontNum <= 84
      ? { fontSizePx: Math.round(fontNum) }
      : {}),
    ...(Number.isFinite(widthNum) && widthNum >= 28 && widthNum <= 100
      ? { readingWidthPercent: Math.round(widthNum) }
      : {}),
    ...(Number.isFinite(guideNum) && guideNum >= 0 && guideNum <= 70
      ? { guideTopPercent: Math.round(guideNum) }
      : {}),
    ...(Number.isFinite(vOffsetNum) && vOffsetNum >= 0 && vOffsetNum <= 240
      ? { verticalOffsetPx: Math.round(vOffsetNum) }
      : {}),
    ...(metadata.show_preview === "true" || metadata.show_preview === "false"
      ? { showPreview: metadata.show_preview === "true" }
      : {}),
    ...(metadata.show_titles === "true" || metadata.show_titles === "false"
      ? { showBlockTitles: metadata.show_titles === "true" }
      : {}),
    ...(metadata.show_notes === "true" || metadata.show_notes === "false"
      ? { showBlockNotes: metadata.show_notes === "true" }
      : {}),
    ...(metadata.compact === "true" || metadata.compact === "false"
      ? { compactReadingMode: metadata.compact === "true" }
      : {})
  };

  return {
    ...base,
    ...(metadata.description ? { description: metadata.description.slice(0, 1000) } : {}),
    script: {
      ...base.script,
      title: projectTitle,
      targetWordsPerMinute: validWpm,
      blocks
    },
    teleprompter: nextTeleprompter,
    recordingConfig: {
      ...base.recordingConfig,
      ...(parsedAspect.success ? { aspect: parsedAspect.data } : {}),
      ...(parsedMode.success ? { mode: parsedMode.data } : {}),
      ...(parsedQuality.success ? { quality: parsedQuality.data } : {}),
      ...(parsedFps.success ? { fps: parsedFps.data } : {}),
      ...(metadata.system_audio === "true" || metadata.system_audio === "false"
        ? { captureSystemAudio: metadata.system_audio === "true" }
        : {}),
      ...(metadata.mirror_preview === "true" || metadata.mirror_preview === "false"
        ? { mirrorPreview: metadata.mirror_preview === "true" }
        : {}),
      ...(metadata.mirror_record === "true" || metadata.mirror_record === "false"
        ? { mirrorRecordedVideo: metadata.mirror_record === "true" }
        : {}),
      ...(metadata.pip_visible === "true" || metadata.pip_visible === "false"
        ? { floatingCameraVisible: metadata.pip_visible === "true" }
        : {}),
      ...(parsedPipShape.success ? { floatingCameraShape: parsedPipShape.data } : {}),
      ...(parsedPipCorner.success ? { floatingCameraCorner: parsedPipCorner.data } : {}),
      ...(parsedPipSize.success ? { floatingCameraSize: parsedPipSize.data } : {}),
      ...(Number.isFinite(pipScaleNum) && pipScaleNum >= 10 && pipScaleNum <= 48
        ? { floatingCameraCustomScalePct: Math.round(pipScaleNum) }
        : {}),
      ...(Number.isFinite(pipMarginNum) && pipMarginNum >= 1 && pipMarginNum <= 12
        ? { floatingCameraMarginPct: Math.round(pipMarginNum * 10) / 10 }
        : {}),
      scrollSpeedPxPerSec: nextTeleprompter.scrollSpeedPxPerSec,
      fontSizePx: nextTeleprompter.fontSizePx
    }
  };
}

/**
 * Exporta un proyecto a Markdown estructurado con frontmatter documentado,
 * facilitando edición externa o reimportación posterior.
 */
export function exportProjectToMarkdown(project: Project): string {
  const lines: string[] = [
    "---",
    `title: "${project.name.replace(/"/g, '\\"')}"`,
    `locale: ${project.script.locale}`,
    `wpm: ${project.script.targetWordsPerMinute}`,
    `layout: ${project.teleprompter.layoutMode}`,
    `mode: ${project.recordingConfig.mode}`,
    `aspect: ${project.recordingConfig.aspect}`,
    `quality: ${project.recordingConfig.quality}`,
    `fps: ${project.recordingConfig.fps}`,
    `speed: ${project.teleprompter.scrollSpeedPxPerSec}`,
    `font_size: ${project.teleprompter.fontSizePx}`,
    `width: ${project.teleprompter.readingWidthPercent}`,
    `guide: ${project.teleprompter.guideTopPercent}`,
    `align: ${project.teleprompter.horizontalAlign}`,
    `compact: ${project.teleprompter.compactReadingMode}`,
    `show_titles: ${project.teleprompter.showBlockTitles}`,
    `show_notes: ${project.teleprompter.showBlockNotes}`,
    ...(isScreenCaptureMode(project.recordingConfig.mode)
      ? [
          `system_audio: ${project.recordingConfig.captureSystemAudio}`,
          `pip_visible: ${project.recordingConfig.floatingCameraVisible}`,
          `pip_shape: ${project.recordingConfig.floatingCameraShape}`,
          `pip_corner: ${project.recordingConfig.floatingCameraCorner}`,
          `pip_size: ${project.recordingConfig.floatingCameraSize}`,
          `pip_scale: ${project.recordingConfig.floatingCameraCustomScalePct}`,
          `pip_margin: ${project.recordingConfig.floatingCameraMarginPct}`,
          `mirror_preview: ${project.recordingConfig.mirrorPreview}`,
          `mirror_record: ${project.recordingConfig.mirrorRecordedVideo}`
        ]
      : []),
    "---",
    "",
    `# ${project.name}`,
    ""
  ];

  for (const block of project.script.blocks) {
    lines.push(`## ${block.title}`);
    if (block.notes) {
      lines.push(`> ${block.notes}`);
    }
    lines.push("");
    for (const p of block.paragraphs) {
      lines.push(p);
      lines.push("");
    }
  }

  return `${lines.join("\n").trim()}\n`;
}
