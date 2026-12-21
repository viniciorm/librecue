import { z } from "zod";
import {
  DeviceLayoutProfilesMapSchema,
  HorizontalAlignSchema,
  LayoutModeSchema,
  PreviewPositionSchema
} from "./layout-profiles.js";

export const EXCHANGE_FORMAT_ID = "openprompter.project.v1" as const;
export const MAX_IMPORT_BYTES = 2 * 1024 * 1024; // 2 MB

export const SupportedLocaleSchema = z.enum(["es", "en"]);
export type SupportedLocale = z.infer<typeof SupportedLocaleSchema>;

export const CaptureModeSchema = z.enum([
  "video",
  "audio",
  "silent",
  "screen_cam",
  "screen_mic",
  "screen_only"
]);
export type CaptureMode = z.infer<typeof CaptureModeSchema>;

export const RecordingModeSchema = z.enum([
  "video",
  "audio",
  "silent",
  "screen_cam",
  "screen_mic",
  "screen_only",
  "prompter_only"
]);
export type RecordingMode = z.infer<typeof RecordingModeSchema>;

export function isScreenCaptureMode(mode: CaptureMode): boolean {
  return mode === "screen_cam" || mode === "screen_mic" || mode === "screen_only";
}

export function modeUsesCamera(mode: CaptureMode): boolean {
  return mode === "video" || mode === "silent" || mode === "screen_cam";
}

export function modeUsesMicrophone(mode: CaptureMode): boolean {
  return mode === "video" || mode === "audio" || mode === "screen_cam" || mode === "screen_mic";
}

export const AspectRatioPresetSchema = z.enum([
  "16:9",
  "9:16",
  "4:3",
  "3:4",
  "1:1",
  "21:9",
  "custom"
]);
export type AspectRatioPreset = z.infer<typeof AspectRatioPresetSchema>;

export const QualityTierSchema = z.union([
  z.literal(480),
  z.literal(720),
  z.literal(1080),
  z.literal(1440),
  z.literal(2160)
]);
export type QualityTier = z.infer<typeof QualityTierSchema>;

export const FrameRatePresetSchema = z.union([z.literal(24), z.literal(30), z.literal(60)]);
export type FrameRatePreset = z.infer<typeof FrameRatePresetSchema>;

export const FloatingCameraShapeSchema = z.enum(["circle", "rounded_rect"]);
export type FloatingCameraShape = z.infer<typeof FloatingCameraShapeSchema>;

export const FloatingCameraSizePresetSchema = z.enum(["small", "medium", "large", "custom"]);
export type FloatingCameraSizePreset = z.infer<typeof FloatingCameraSizePresetSchema>;

export const FloatingCameraPreferencesSchema = z.object({
  visible: z.boolean().default(true),
  shape: FloatingCameraShapeSchema.default("circle"),
  corner: PreviewPositionSchema.default("bottom-right"),
  size: FloatingCameraSizePresetSchema.default("medium"),
  customScalePct: z.number().int().min(10).max(48).default(22),
  marginPct: z.number().min(1).max(12).default(3),
  mirrorPreview: z.boolean().default(true),
  mirrorRecordedVideo: z.boolean().default(false)
});
export type FloatingCameraPreferences = z.infer<typeof FloatingCameraPreferencesSchema>;

export const ScriptBlockSchema = z.object({
  id: z.string().min(1).max(64),
  title: z.string().trim().min(1).max(160),
  paragraphs: z.array(z.string().max(15000)).max(500),
  notes: z.string().max(3000).optional(),
  suggestedMode: RecordingModeSchema.optional()
});
export type ScriptBlock = z.infer<typeof ScriptBlockSchema>;

export const ScriptDocumentSchema = z.object({
  id: z.string().min(1).max(64),
  title: z.string().trim().min(1).max(200),
  locale: SupportedLocaleSchema.default("es"),
  targetWordsPerMinute: z.number().int().min(60).max(300).default(135),
  blocks: z.array(ScriptBlockSchema).min(1).max(200),
  updatedAt: z.string()
});
export type ScriptDocument = z.infer<typeof ScriptDocumentSchema>;

export const TeleprompterPreferencesSchema = z.object({
  layoutMode: LayoutModeSchema.default("auto"),
  horizontalAlign: HorizontalAlignSchema.default("center"),
  horizontalOffsetPercent: z.number().min(-35).max(35).default(0),
  verticalOffsetPx: z.number().int().min(0).max(240).default(12),
  scrollSpeedPxPerSec: z.number().min(4).max(160).default(28),
  fontSizePx: z.number().int().min(18).max(84).default(34),
  lineHeight: z.number().min(1.2).max(2.4).default(1.65),
  readingWidthPercent: z.number().int().min(28).max(100).default(74),
  compactReadingMode: z.boolean().default(false),
  guideTopPercent: z.number().int().min(0).max(70).default(10),
  recordingControlsCollapsed: z.boolean().default(true),
  mirrorHorizontal: z.boolean().default(false),
  mirrorVertical: z.boolean().default(false),
  showReadingGuide: z.boolean().default(true),
  showPreview: z.boolean().default(true),
  previewPosition: PreviewPositionSchema.default("top-left"),
  preferFullscreen: z.boolean().default(false),
  hideFloatingChrome: z.boolean().default(false),
  showBlockTitles: z.boolean().default(false),
  showBlockNotes: z.boolean().default(false),
  continuousBlocks: z.boolean().default(true)
});
export type TeleprompterPreferences = z.infer<typeof TeleprompterPreferencesSchema>;

export const RecordingConfigSchema = z.object({
  mode: CaptureModeSchema.default("video"),
  aspect: AspectRatioPresetSchema.default("16:9"),
  customRatioWidth: z.number().int().min(1).max(100).default(16),
  customRatioHeight: z.number().int().min(1).max(100).default(9),
  quality: QualityTierSchema.default(1080),
  fps: FrameRatePresetSchema.default(30),
  mirrorPreview: z.boolean().default(true),
  mirrorRecordedVideo: z.boolean().default(false),
  autoScrollOnRecord: z.boolean().default(true),
  countdownSeconds: z.number().int().min(0).max(10).default(3),
  scrollSpeedPxPerSec: z.number().min(4).max(160).default(28),
  fontSizePx: z.number().int().min(18).max(84).default(34),
  captureSystemAudio: z.boolean().default(false),
  floatingCameraVisible: z.boolean().default(true),
  floatingCameraShape: FloatingCameraShapeSchema.default("circle"),
  floatingCameraCorner: PreviewPositionSchema.default("bottom-right"),
  floatingCameraSize: FloatingCameraSizePresetSchema.default("medium"),
  floatingCameraCustomScalePct: z.number().int().min(10).max(48).default(22),
  floatingCameraMarginPct: z.number().min(1).max(12).default(3),
  preferredVideoDeviceId: z.string().max(256).optional(),
  preferredAudioDeviceId: z.string().max(256).optional()
});
export type RecordingConfig = z.infer<typeof RecordingConfigSchema>;

/**
 * Distingue explícitamente parámetros solicitados, capacidades reales entregadas
 * por el sensor físico y parámetros efectivos del contenedor de salida.
 */
export const MediaStreamDiagnosticsSchema = z.object({
  requested: z.object({
    width: z.number().int().nonnegative(),
    height: z.number().int().nonnegative(),
    fps: z.number().nonnegative()
  }),
  actualSensor: z
    .object({
      width: z.number().int().nonnegative(),
      height: z.number().int().nonnegative(),
      fps: z.number().nonnegative().nullable(),
      deviceLabel: z.string().optional(),
      displaySurface: z.string().optional()
    })
    .nullable(),
  secondaryCameraSensor: z
    .object({
      width: z.number().int().nonnegative(),
      height: z.number().int().nonnegative(),
      fps: z.number().nonnegative().nullable(),
      deviceLabel: z.string().optional()
    })
    .nullable()
    .optional(),
  systemAudioRequested: z.boolean().optional(),
  systemAudioCaptured: z.boolean().optional(),
  output: z
    .object({
      width: z.number().int().nonnegative(),
      height: z.number().int().nonnegative(),
      fps: z.number().nonnegative(),
      mimeType: z.string().optional(),
      usesCanvasCrop: z.boolean(),
      upscaledFromSensor: z.boolean()
    })
    .nullable()
});
export type MediaStreamDiagnostics = z.infer<typeof MediaStreamDiagnosticsSchema>;

export const SessionStateEnum = z.enum([
  "idle",
  "devices_ready",
  "countdown",
  "recording",
  "review"
]);
export type SessionState = z.infer<typeof SessionStateEnum>;

export const RecordingStatusSchema = z.object({
  state: SessionStateEnum,
  activeProjectId: z.string().nullable(),
  activeBlockId: z.string().nullable(),
  elapsedSeconds: z.number().nonnegative(),
  bridgeConnected: z.boolean(),
  diagnostics: MediaStreamDiagnosticsSchema.nullable()
});
export type RecordingStatus = z.infer<typeof RecordingStatusSchema>;

export const ProjectSchema = z.object({
  schemaVersion: z.literal(1),
  id: z.string().min(1).max(64),
  name: z.string().trim().min(1).max(160),
  description: z.string().max(1000).optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
  script: ScriptDocumentSchema,
  teleprompter: TeleprompterPreferencesSchema.default({
    layoutMode: "auto",
    horizontalAlign: "center",
    horizontalOffsetPercent: 0,
    verticalOffsetPx: 12,
    scrollSpeedPxPerSec: 28,
    fontSizePx: 34,
    lineHeight: 1.65,
    readingWidthPercent: 74,
    compactReadingMode: false,
    guideTopPercent: 10,
    recordingControlsCollapsed: true,
    mirrorHorizontal: false,
    mirrorVertical: false,
    showReadingGuide: true,
    showPreview: true,
    previewPosition: "top-left",
    preferFullscreen: false,
    hideFloatingChrome: false,
    showBlockTitles: false,
    showBlockNotes: false,
    continuousBlocks: true
  }),
  recordingConfig: RecordingConfigSchema.default({
    mode: "video",
    aspect: "16:9",
    customRatioWidth: 16,
    customRatioHeight: 9,
    quality: 1080,
    fps: 30,
    mirrorPreview: true,
    mirrorRecordedVideo: false,
    autoScrollOnRecord: true,
    countdownSeconds: 3,
    scrollSpeedPxPerSec: 28,
    fontSizePx: 34,
    captureSystemAudio: false,
    floatingCameraVisible: true,
    floatingCameraShape: "circle",
    floatingCameraCorner: "bottom-right",
    floatingCameraSize: "medium",
    floatingCameraCustomScalePct: 22,
    floatingCameraMarginPct: 3
  })
});
export type Project = z.infer<typeof ProjectSchema>;

export const LIBRECUE_EXCHANGE_FORMAT_ID = "librecue.project.v1" as const;

export const ProjectExchangeEnvelopeSchema = z.object({
  format: z.enum([EXCHANGE_FORMAT_ID, LIBRECUE_EXCHANGE_FORMAT_ID]),
  schemaVersion: z.literal(1),
  exportedAt: z.string(),
  project: ProjectSchema,
  deviceProfiles: DeviceLayoutProfilesMapSchema.optional()
});
export type ProjectExchangeEnvelope = z.infer<typeof ProjectExchangeEnvelopeSchema>;
