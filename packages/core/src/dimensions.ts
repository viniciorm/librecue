import type { PreviewPosition } from "./layout-profiles.js";
import type {
  AspectRatioPreset,
  FloatingCameraShape,
  FloatingCameraSizePreset,
  MediaStreamDiagnostics,
  QualityTier
} from "./schemas.js";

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

export interface ContainFitRegion {
  dx: number;
  dy: number;
  drawWidth: number;
  drawHeight: number;
}

export interface FloatingCameraOverlayRect {
  x: number;
  y: number;
  width: number;
  height: number;
  borderRadius: number;
  marginPx: number;
}

export const DEFAULT_FLOATING_CAMERA_CONFIG = {
  visible: true,
  shape: "circle" as FloatingCameraShape,
  corner: "bottom-right" as PreviewPosition,
  size: "medium" as FloatingCameraSizePreset,
  customScalePct: 22,
  marginPct: 3,
  mirrorPreview: true,
  mirrorRecordedVideo: false
} as const;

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

/**
 * Calcula el ajuste proporcional completo sin recortar bordes (contain / letterbox-pillarbox),
 * ideal para captura de pantalla, ventanas o pestañas donde recortar bordes ocultaría menús o código.
 */
export function calculateContainFit(
  sourceWidth: number,
  sourceHeight: number,
  targetWidth: number,
  targetHeight: number
): ContainFitRegion {
  if (sourceWidth <= 0 || sourceHeight <= 0 || targetWidth <= 0 || targetHeight <= 0) {
    throw new RangeError("Source and target dimensions must be positive numbers.");
  }

  const scale = Math.min(targetWidth / sourceWidth, targetHeight / sourceHeight);
  const drawWidth = Math.round(sourceWidth * scale);
  const drawHeight = Math.round(sourceHeight * scale);
  const dx = Math.round((targetWidth - drawWidth) / 2);
  const dy = Math.round((targetHeight - drawHeight) / 2);

  return { dx, dy, drawWidth, drawHeight };
}

/**
 * Calcula la geometría exacta (posición, tamaño, radio de esquina y margen en píxeles)
 * de la cámara flotante sobre el lienzo de composición final (`D2`).
 * Valor predeterminado: burbuja circular mediana (`22 %`) en la esquina inferior derecha (`3 %` de margen).
 */
export function calculateFloatingCameraRect(params: {
  canvasWidth: number;
  canvasHeight: number;
  shape?: FloatingCameraShape;
  corner?: PreviewPosition;
  size?: FloatingCameraSizePreset;
  customScalePct?: number;
  marginPct?: number;
}): FloatingCameraOverlayRect {
  const {
    canvasWidth,
    canvasHeight,
    shape = DEFAULT_FLOATING_CAMERA_CONFIG.shape,
    corner = DEFAULT_FLOATING_CAMERA_CONFIG.corner,
    size = DEFAULT_FLOATING_CAMERA_CONFIG.size
  } = params;
  if (canvasWidth <= 0 || canvasHeight <= 0) {
    throw new RangeError("Canvas dimensions must be positive numbers.");
  }

  const minSide = Math.min(canvasWidth, canvasHeight);
  const clampedMarginPct = Math.max(
    1,
    Math.min(12, params.marginPct ?? DEFAULT_FLOATING_CAMERA_CONFIG.marginPct)
  );
  const marginPx = Math.max(8, Math.round(minSide * (clampedMarginPct / 100)));

  let scaleFraction = 0.22;
  if (size === "small") {
    scaleFraction = 0.15;
  } else if (size === "medium") {
    scaleFraction = 0.22;
  } else if (size === "large") {
    scaleFraction = 0.32;
  } else {
    const customPct = Math.max(
      10,
      Math.min(
        48,
        Math.round(params.customScalePct ?? DEFAULT_FLOATING_CAMERA_CONFIG.customScalePct)
      )
    );
    scaleFraction = customPct / 100;
  }

  const availW = Math.max(48, canvasWidth - marginPx * 2);
  const availH = Math.max(48, canvasHeight - marginPx * 2);

  let width: number;
  let height: number;
  let borderRadius: number;

  if (shape === "circle") {
    const diameter = Math.min(availW, availH, Math.max(64, Math.round(minSide * scaleFraction)));
    width = diameter;
    height = diameter;
    borderRadius = diameter / 2;
  } else {
    let rectH = Math.min(availH, Math.max(64, Math.round(minSide * scaleFraction)));
    let rectW = Math.round(rectH * (4 / 3));
    if (rectW > availW) {
      rectW = availW;
      rectH = Math.max(48, Math.round(rectW * (3 / 4)));
    }
    width = rectW;
    height = rectH;
    borderRadius = Math.round(Math.min(width, height) * 0.16);
  }

  const isLeft = corner === "top-left" || corner === "bottom-left";
  const isTop = corner === "top-left" || corner === "top-right";

  const x = isLeft ? marginPx : Math.max(0, canvasWidth - marginPx - width);
  const y = isTop ? marginPx : Math.max(0, canvasHeight - marginPx - height);

  return { x, y, width, height, borderRadius, marginPx };
}

export interface SensorReading {
  width: number;
  height: number;
  fps: number | null;
  deviceLabel?: string;
  displaySurface?: string;
}

/**
 * Construye el diagnóstico transparente comparando lo solicitado por el usuario,
 * lo obtenido realmente del sensor o superficie de pantalla y la salida efectiva sin ocultar reescalados.
 */
export function buildMediaDiagnostics(params: {
  requestedWidth: number;
  requestedHeight: number;
  requestedFps: number;
  sensor: SensorReading | null;
  secondaryCameraSensor?: Omit<SensorReading, "displaySurface"> | null;
  fitMode?: "crop" | "contain";
  forceCanvasComposition?: boolean;
  systemAudioRequested?: boolean;
  systemAudioCaptured?: boolean;
  mimeType?: string;
}): MediaStreamDiagnostics {
  const {
    requestedWidth,
    requestedHeight,
    requestedFps,
    sensor,
    secondaryCameraSensor,
    fitMode = "crop",
    forceCanvasComposition = false,
    systemAudioRequested,
    systemAudioCaptured,
    mimeType
  } = params;

  if (!sensor || sensor.width <= 0 || sensor.height <= 0) {
    return {
      requested: {
        width: requestedWidth,
        height: requestedHeight,
        fps: requestedFps
      },
      actualSensor: null,
      ...(secondaryCameraSensor !== undefined ? { secondaryCameraSensor } : {}),
      ...(systemAudioRequested !== undefined ? { systemAudioRequested } : {}),
      ...(systemAudioCaptured !== undefined ? { systemAudioCaptured } : {}),
      output: null
    };
  }

  let upscaledFromSensor = false;
  if (fitMode === "contain") {
    const fit = calculateContainFit(sensor.width, sensor.height, requestedWidth, requestedHeight);
    upscaledFromSensor = fit.drawWidth > sensor.width + 2 || fit.drawHeight > sensor.height + 2;
  } else {
    const crop = calculateCenterCrop(sensor.width, sensor.height, requestedWidth, requestedHeight);
    upscaledFromSensor =
      requestedWidth > Math.ceil(crop.cropWidth) + 2 ||
      requestedHeight > Math.ceil(crop.cropHeight) + 2;
  }

  const ratiosMatch =
    Math.abs(sensor.width / sensor.height - requestedWidth / requestedHeight) < 0.015;
  const sizesMatch =
    Math.abs(sensor.width - requestedWidth) <= 2 && Math.abs(sensor.height - requestedHeight) <= 2;

  const usesCanvasCrop = forceCanvasComposition || !(ratiosMatch && sizesMatch);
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
      ...(sensor.deviceLabel ? { deviceLabel: sensor.deviceLabel } : {}),
      ...(sensor.displaySurface ? { displaySurface: sensor.displaySurface } : {})
    },
    ...(secondaryCameraSensor !== undefined
      ? {
          secondaryCameraSensor: secondaryCameraSensor
            ? {
                width: secondaryCameraSensor.width,
                height: secondaryCameraSensor.height,
                fps:
                  secondaryCameraSensor.fps !== null
                    ? Math.round(secondaryCameraSensor.fps * 10) / 10
                    : null,
                ...(secondaryCameraSensor.deviceLabel
                  ? { deviceLabel: secondaryCameraSensor.deviceLabel }
                  : {})
              }
            : null
        }
      : {}),
    ...(systemAudioRequested !== undefined ? { systemAudioRequested } : {}),
    ...(systemAudioCaptured !== undefined ? { systemAudioCaptured } : {}),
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
