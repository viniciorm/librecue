import { z } from "zod";

export const SupportedLocaleSchema = z.enum(["es", "en"]);
export type SupportedLocale = z.infer<typeof SupportedLocaleSchema>;

export const RecordingModeSchema = z.enum(["video", "audio", "silent", "prompter_only"]);
export type RecordingMode = z.infer<typeof RecordingModeSchema>;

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

export const ScriptBlockSchema = z.object({
  id: z.string().min(1).max(64),
  title: z.string().min(1).max(160),
  paragraphs: z.array(z.string().max(10000)).max(500),
  notes: z.string().max(2000).optional(),
  suggestedMode: RecordingModeSchema.optional()
});
export type ScriptBlock = z.infer<typeof ScriptBlockSchema>;

export const ScriptDocumentSchema = z.object({
  id: z.string().min(1).max(64),
  title: z.string().min(1).max(200),
  locale: SupportedLocaleSchema.default("es"),
  targetWordsPerMinute: z.number().int().min(60).max(300).default(135),
  blocks: z.array(ScriptBlockSchema).min(1).max(200),
  updatedAt: z.string().datetime()
});
export type ScriptDocument = z.infer<typeof ScriptDocumentSchema>;

export const RecordingConfigSchema = z.object({
  mode: RecordingModeSchema.default("video"),
  aspect: AspectRatioPresetSchema.default("16:9"),
  customRatioWidth: z.number().int().min(1).max(100).default(16),
  customRatioHeight: z.number().int().min(1).max(100).default(9),
  quality: QualityTierSchema.default(1080),
  fps: FrameRatePresetSchema.default(30),
  mirrorPreview: z.boolean().default(true),
  autoScrollOnRecord: z.boolean().default(true),
  countdownSeconds: z.number().int().min(0).max(10).default(3),
  scrollSpeedPxPerSec: z.number().min(4).max(120).default(22),
  fontSizePx: z.number().int().min(18).max(72).default(32),
  preferredVideoDeviceId: z.string().max(256).optional(),
  preferredAudioDeviceId: z.string().max(256).optional()
});
export type RecordingConfig = z.infer<typeof RecordingConfigSchema>;

/**
 * Distingue explícitamente los parámetros solicitados al navegador
 * respecto de los obtenidos realmente del sensor/dispositivo y del stream de salida.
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
      deviceLabel: z.string().optional()
    })
    .nullable(),
  outputCanvas: z
    .object({
      width: z.number().int().nonnegative(),
      height: z.number().int().nonnegative(),
      fps: z.number().nonnegative(),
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
  name: z.string().min(1).max(160),
  description: z.string().max(1000).optional(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
  script: ScriptDocumentSchema,
  recordingConfig: RecordingConfigSchema
});
export type Project = z.infer<typeof ProjectSchema>;
