import { z } from "zod";

export const ConcreteLayoutModeSchema = z.enum([
  "standard",
  "notebook",
  "mobile",
  "desktop",
  "hardware"
]);
export type ConcreteLayoutMode = z.infer<typeof ConcreteLayoutModeSchema>;

export const LayoutModeSchema = z.enum([
  "auto",
  "standard",
  "notebook",
  "mobile",
  "desktop",
  "hardware"
]);
export type LayoutMode = z.infer<typeof LayoutModeSchema>;

export const HorizontalAlignSchema = z.enum(["left", "center", "right"]);
export type HorizontalAlign = z.infer<typeof HorizontalAlignSchema>;

export const PreviewPositionSchema = z.enum([
  "top-left",
  "top-right",
  "bottom-left",
  "bottom-right"
]);
export type PreviewPosition = z.infer<typeof PreviewPositionSchema>;

export const LayoutProfileSchema = z.object({
  horizontalAlign: HorizontalAlignSchema.default("center"),
  horizontalOffsetPercent: z.number().min(-35).max(35).default(0),
  verticalOffsetPx: z.number().int().min(0).max(240).default(12),
  guideTopPercent: z.number().int().min(0).max(70).default(10),
  readingWidthPercent: z.number().int().min(28).max(100).default(74),
  fontSizePx: z.number().int().min(18).max(84).default(34),
  lineHeight: z.number().min(1.2).max(2.4).default(1.65),
  scrollSpeedPxPerSec: z.number().min(4).max(160).default(28),
  compactReadingMode: z.boolean().default(false),
  mirrorHorizontal: z.boolean().default(false),
  mirrorVertical: z.boolean().default(false),
  showReadingGuide: z.boolean().default(true),
  showPreview: z.boolean().default(true),
  previewPosition: PreviewPositionSchema.default("top-left"),
  controlsCollapsed: z.boolean().default(true),
  preferFullscreen: z.boolean().default(false),
  showBlockTitles: z.boolean().default(false),
  showBlockNotes: z.boolean().default(false)
});
export type LayoutProfile = z.infer<typeof LayoutProfileSchema>;

export const DeviceLayoutProfilesMapSchema = z.object({
  standard: LayoutProfileSchema.optional(),
  notebook: LayoutProfileSchema.optional(),
  mobile: LayoutProfileSchema.optional(),
  desktop: LayoutProfileSchema.optional(),
  hardware: LayoutProfileSchema.optional()
});
export type DeviceLayoutProfilesMap = z.infer<typeof DeviceLayoutProfilesMapSchema>;

/**
 * Perfiles predeterminados de fábrica por modo concreto de distribución.
 * Cada perfil es completamente independiente del modo de captura (video, audio, silent o solo lectura).
 */
export const DEFAULT_LAYOUT_PROFILES: Readonly<Record<ConcreteLayoutMode, LayoutProfile>> = {
  standard: {
    horizontalAlign: "center",
    horizontalOffsetPercent: 0,
    verticalOffsetPx: 18,
    guideTopPercent: 10,
    readingWidthPercent: 74,
    fontSizePx: 34,
    lineHeight: 1.65,
    scrollSpeedPxPerSec: 28,
    compactReadingMode: false,
    mirrorHorizontal: false,
    mirrorVertical: false,
    showReadingGuide: true,
    showPreview: true,
    previewPosition: "top-left",
    controlsCollapsed: true,
    preferFullscreen: false,
    showBlockTitles: false,
    showBlockNotes: false
  },
  notebook: {
    horizontalAlign: "center",
    horizontalOffsetPercent: 0,
    verticalOffsetPx: 10,
    guideTopPercent: 1,
    readingWidthPercent: 44,
    fontSizePx: 32,
    lineHeight: 1.48,
    scrollSpeedPxPerSec: 28,
    compactReadingMode: true,
    mirrorHorizontal: false,
    mirrorVertical: false,
    showReadingGuide: true,
    showPreview: true,
    previewPosition: "top-left",
    controlsCollapsed: true,
    preferFullscreen: true,
    showBlockTitles: false,
    showBlockNotes: false
  },
  mobile: {
    horizontalAlign: "center",
    horizontalOffsetPercent: 0,
    verticalOffsetPx: 12,
    guideTopPercent: 4,
    readingWidthPercent: 88,
    fontSizePx: 28,
    lineHeight: 1.48,
    scrollSpeedPxPerSec: 26,
    compactReadingMode: false,
    mirrorHorizontal: false,
    mirrorVertical: false,
    showReadingGuide: true,
    showPreview: true,
    previewPosition: "bottom-right",
    controlsCollapsed: true,
    preferFullscreen: false,
    showBlockTitles: false,
    showBlockNotes: false
  },
  desktop: {
    horizontalAlign: "center",
    horizontalOffsetPercent: 0,
    verticalOffsetPx: 24,
    guideTopPercent: 8,
    readingWidthPercent: 52,
    fontSizePx: 36,
    lineHeight: 1.6,
    scrollSpeedPxPerSec: 30,
    compactReadingMode: false,
    mirrorHorizontal: false,
    mirrorVertical: false,
    showReadingGuide: true,
    showPreview: true,
    previewPosition: "top-left",
    controlsCollapsed: true,
    preferFullscreen: false,
    showBlockTitles: false,
    showBlockNotes: false
  },
  hardware: {
    horizontalAlign: "center",
    horizontalOffsetPercent: 0,
    verticalOffsetPx: 20,
    guideTopPercent: 22,
    readingWidthPercent: 88,
    fontSizePx: 46,
    lineHeight: 1.55,
    scrollSpeedPxPerSec: 34,
    compactReadingMode: false,
    mirrorHorizontal: true,
    mirrorVertical: false,
    showReadingGuide: true,
    showPreview: false,
    previewPosition: "top-left",
    controlsCollapsed: true,
    preferFullscreen: true,
    showBlockTitles: false,
    showBlockNotes: false
  }
};

export interface ViewportSignals {
  viewportWidth: number;
  viewportHeight: number;
  coarsePointer: boolean;
}

/**
 * Sugiere de forma no invasiva (sin fingerprinting ni lectura de User-Agent)
 * el modo concreto más apropiado cuando el usuario elige «Automático».
 */
export function resolveAutoLayoutMode(signals: ViewportSignals): ConcreteLayoutMode {
  const minSide = Math.min(signals.viewportWidth, signals.viewportHeight);

  // Teléfonos y tablets táctiles o ventanas estrechas tipo móvil
  if ((signals.coarsePointer && minSide <= 920) || signals.viewportWidth <= 820) {
    return "mobile";
  }

  // Pantallas típicas de notebook (11" a 16" en escala estándar)
  if (signals.viewportWidth <= 1680 && signals.viewportHeight <= 1100) {
    return "notebook";
  }

  // Monitores externos amplios de escritorio
  return "desktop";
}

export function getDefaultProfileForMode(mode: ConcreteLayoutMode): LayoutProfile {
  return { ...DEFAULT_LAYOUT_PROFILES[mode] };
}
