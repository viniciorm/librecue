import type { AspectRatioPreset, QualityTier } from "./schemas.js";

export interface Dimensions {
  width: number;
  height: number;
}

export interface CropRegion {
  sx: number;
  sy: number;
  cropWidth: number;
  cropHeight: number;
}

export interface DimensionCalculationInput {
  aspect: AspectRatioPreset;
  quality: QualityTier;
  customRatioWidth?: number;
  customRatioHeight?: number;
  maxDimension?: number;
}

/**
 * Calcula las dimensiones pares de salida preservando la lógica probada del prototipo base:
 * - Aplica `quality` sobre el lado menor de la relación de aspecto.
 * - Limita la dimensión máxima (por defecto 4096 px) manteniendo la proporción.
 * - Redondea siempre a enteros pares (requisito de codificadores de hardware VPx/H.264).
 */
export function calculateTargetDimensions(input: DimensionCalculationInput): Dimensions {
  const maxDimension = input.maxDimension ?? 4096;
  let ratioW = 16;
  let ratioH = 9;

  if (input.aspect === "custom") {
    ratioW = Math.max(1, Math.min(100, Math.round(input.customRatioWidth ?? 16)));
    ratioH = Math.max(1, Math.min(100, Math.round(input.customRatioHeight ?? 9)));
  } else {
    const parts = input.aspect.split(":").map(Number);
    ratioW = parts[0] ?? 16;
    ratioH = parts[1] ?? 9;
  }

  const base = input.quality;
  let width = ratioW >= ratioH ? (base * ratioW) / ratioH : base;
  let height = ratioW >= ratioH ? base : (base * ratioH) / ratioW;

  const scale = Math.min(1, maxDimension / Math.max(width, height));
  width = Math.max(2, Math.round((width * scale) / 2) * 2);
  height = Math.max(2, Math.round((height * scale) / 2) * 2);

  return { width, height };
}

/**
 * Calcula el recorte central proporcional sin deformación geométrica (center-crop).
 */
export function calculateCenterCrop(
  sourceWidth: number,
  sourceHeight: number,
  targetWidth: number,
  targetHeight: number
): CropRegion {
  if (sourceWidth <= 0 || sourceHeight <= 0 || targetWidth <= 0 || targetHeight <= 0) {
    throw new RangeError("Source and target dimensions must be positive numbers.");
  }

  const targetRatio = targetWidth / targetHeight;
  const sourceRatio = sourceWidth / sourceHeight;

  let cropWidth = sourceWidth;
  let cropHeight = sourceHeight;

  if (sourceRatio > targetRatio) {
    cropWidth = sourceHeight * targetRatio;
  } else {
    cropHeight = sourceWidth / targetRatio;
  }

  const sx = (sourceWidth - cropWidth) / 2;
  const sy = (sourceHeight - cropHeight) / 2;

  return { sx, sy, cropWidth, cropHeight };
}
