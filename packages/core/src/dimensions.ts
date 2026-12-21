import type { AspectRatioPreset, MediaStreamDiagnostics, QualityTier } from "./schemas.js";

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

export interface SensorReading {
  width: number;
  height: number;
  fps: number | null;
  deviceLabel?: string;
}

/**
 * Construye el diagnóstico transparente comparando lo solicitado por el usuario,
 * lo obtenido realmente del sensor de cámara y la salida efectiva sin ocultar reescalados.
 */
export function buildMediaDiagnostics(params: {
  requestedWidth: number;
  requestedHeight: number;
  requestedFps: number;
  sensor: SensorReading | null;
  mimeType?: string;
}): MediaStreamDiagnostics {
  const { requestedWidth, requestedHeight, requestedFps, sensor, mimeType } = params;

  if (!sensor || sensor.width <= 0 || sensor.height <= 0) {
    return {
      requested: {
        width: requestedWidth,
        height: requestedHeight,
        fps: requestedFps
      },
      actualSensor: null,
      output: null
    };
  }

  const crop = calculateCenterCrop(sensor.width, sensor.height, requestedWidth, requestedHeight);

  // Detecta si la salida en píxeles excede la región real recortada del sensor (reescalado)
  const upscaledFromSensor =
    requestedWidth > Math.ceil(crop.cropWidth) + 2 ||
    requestedHeight > Math.ceil(crop.cropHeight) + 2;

  const ratiosMatch =
    Math.abs(sensor.width / sensor.height - requestedWidth / requestedHeight) < 0.015;
  const sizesMatch =
    Math.abs(sensor.width - requestedWidth) <= 2 && Math.abs(sensor.height - requestedHeight) <= 2;

  const usesCanvasCrop = !(ratiosMatch && sizesMatch);
  const effectiveFps =
    sensor.fps && sensor.fps > 0 ? Math.min(requestedFps, Math.round(sensor.fps)) : requestedFps;

  return {
    requested: {
      width: requestedWidth,
      height: requestedHeight,
      fps: requestedFps
    },
    actualSensor: {
      width: sensor.width,
      height: sensor.height,
      fps: sensor.fps !== null ? Math.round(sensor.fps * 10) / 10 : null,
      ...(sensor.deviceLabel ? { deviceLabel: sensor.deviceLabel } : {})
    },
    output: {
      width: usesCanvasCrop ? requestedWidth : sensor.width,
      height: usesCanvasCrop ? requestedHeight : sensor.height,
      fps: effectiveFps,
      ...(mimeType ? { mimeType } : {}),
      usesCanvasCrop,
      upscaledFromSensor: usesCanvasCrop ? upscaledFromSensor : false
    }
  };
}
