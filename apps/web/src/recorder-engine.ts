import {
  buildMediaDiagnostics,
  type CaptureMode,
  calculateCenterCrop,
  calculateTargetDimensions,
  type MediaStreamDiagnostics,
  type RecordingConfig
} from "@openprompter/core";

export type MediaErrorKind =
  | "insecure_context"
  | "permission_denied"
  | "device_not_found"
  | "device_busy"
  | "untrusted_gesture"
  | "generic";

export class RecorderEngineError extends Error {
  readonly kind: MediaErrorKind;

  constructor(kind: MediaErrorKind, message: string) {
    super(message);
    this.name = "RecorderEngineError";
    this.kind = kind;
  }
}

export interface MediaDeviceOption {
  deviceId: string;
  kind: "videoinput" | "audioinput";
  label: string;
}

export interface RecorderCallbacks {
  onDevicesUpdated?: (devices: MediaDeviceOption[]) => void;
  onDiagnosticsChanged?: (diagnostics: MediaStreamDiagnostics | null) => void;
  onMicLevel?: (levelPercent: number) => void;
  onChunk?: (chunkIndex: number, chunk: Blob) => void;
  onRecordingComplete?: (result: {
    blob: Blob;
    mimeType: string;
    durationSeconds: number;
    width: number;
    height: number;
  }) => void;
  onRecordingError?: (err: RecorderEngineError) => void;
}

type VideoWithFrameCallback = HTMLVideoElement & {
  requestVideoFrameCallback?: (cb: () => void) => number;
  cancelVideoFrameCallback?: (handle: number) => void;
};

function selectBestMimeType(mode: CaptureMode): string | undefined {
  if (typeof MediaRecorder === "undefined") return undefined;

  const candidates =
    mode === "audio"
      ? ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"]
      : mode === "silent"
        ? ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm", "video/mp4"]
        : ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm", "video/mp4"];

  return candidates.find((type) => MediaRecorder.isTypeSupported(type));
}

function classifyDomMediaError(err: unknown): RecorderEngineError {
  if (err instanceof RecorderEngineError) return err;

  if (typeof window !== "undefined" && (!window.isSecureContext || !navigator.mediaDevices)) {
    return new RecorderEngineError(
      "insecure_context",
      err instanceof Error ? err.message : "MediaDevices unavailable in non-secure context"
    );
  }

  if (err instanceof Error) {
    if (err.name === "NotAllowedError" || err.name === "PermissionDeniedError") {
      return new RecorderEngineError("permission_denied", err.message);
    }
    if (err.name === "SecurityError") {
      return new RecorderEngineError("insecure_context", err.message);
    }
    if (err.name === "NotFoundError" || err.name === "DevicesNotFoundError") {
      return new RecorderEngineError("device_not_found", err.message);
    }
    if (
      err.name === "NotReadableError" ||
      err.name === "TrackStartError" ||
      err.name === "AbortError"
    ) {
      return new RecorderEngineError("device_busy", err.message);
    }
    return new RecorderEngineError("generic", err.message);
  }

  return new RecorderEngineError("generic", String(err));
}

export class RecorderEngine {
  private rawStream: MediaStream | null = null;
  private previewVideoStream: MediaStream | null = null;
  private outputStream: MediaStream | null = null;
  private recorder: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private chunkCounter = 0;
  private startedAtMs = 0;

  private sourceVideo: VideoWithFrameCallback | null = null;
  private previewCanvas: HTMLCanvasElement | null = null;
  private previewCtx: CanvasRenderingContext2D | null = null;

  private rVfcHandle: number | null = null;
  private drawRafId: number | null = null;
  private drawBackupTimer: ReturnType<typeof setInterval> | null = null;
  private lastFrameDrawMs = 0;
  private pumpingFrames = false;

  private audioCtx: AudioContext | null = null;
  private micSource: MediaStreamAudioSourceNode | null = null;
  private analyser: AnalyserNode | null = null;
  private micSampleBuffer: Uint8Array<ArrayBuffer> | null = null;
  private micTimer: ReturnType<typeof setInterval> | null = null;

  private diagnostics: MediaStreamDiagnostics | null = null;
  private activeConfig: RecordingConfig | null = null;
  private readonly callbacks: RecorderCallbacks;

  private readonly handleDeviceChange = () => {
    void this.refreshDeviceList();
  };

  constructor(callbacks: RecorderCallbacks = {}) {
    this.callbacks = callbacks;
    if (typeof navigator !== "undefined" && navigator.mediaDevices?.addEventListener) {
      navigator.mediaDevices.addEventListener("devicechange", this.handleDeviceChange);
    }
  }

  bindElements(videoEl: HTMLVideoElement, canvasEl: HTMLCanvasElement): void {
    this.enforceSilentPreviewElement(videoEl);
    this.sourceVideo = videoEl as VideoWithFrameCallback;
    this.previewCanvas = canvasEl;
    this.previewCtx = canvasEl.getContext("2d", { alpha: false });
  }

  private enforceSilentPreviewElement(videoEl: HTMLVideoElement): void {
    videoEl.setAttribute("muted", "");
    videoEl.defaultMuted = true;
    videoEl.muted = true;
    videoEl.volume = 0;
  }

  isDevicesReady(): boolean {
    return this.outputStream !== null;
  }

  isRecording(): boolean {
    return this.recorder !== null && this.recorder.state === "recording";
  }

  getDiagnostics(): MediaStreamDiagnostics | null {
    return this.diagnostics;
  }

  getElapsedSeconds(): number {
    if (!this.isRecording() || this.startedAtMs <= 0) return 0;
    return Math.max(0, Math.floor((Date.now() - this.startedAtMs) / 1000));
  }

  async refreshDeviceList(): Promise<MediaDeviceOption[]> {
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.enumerateDevices) {
      this.callbacks.onDevicesUpdated?.([]);
      return [];
    }
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      let camIdx = 1;
      let micIdx = 1;
      const options: MediaDeviceOption[] = [];
      for (const d of list) {
        if (d.kind === "videoinput") {
          options.push({
            deviceId: d.deviceId,
            kind: "videoinput",
            label: d.label || `Camera ${camIdx++}`
          });
        } else if (d.kind === "audioinput") {
          options.push({
            deviceId: d.deviceId,
            kind: "audioinput",
            label: d.label || `Microphone ${micIdx++}`
          });
        }
      }
      this.callbacks.onDevicesUpdated?.(options);
      return options;
    } catch {
      this.callbacks.onDevicesUpdated?.([]);
      return [];
    }
  }

  /**
   * Activa cámara y/o micrófono exigiendo intervención física directa del usuario (`isTrusted`).
   */
  async activateDevices(config: RecordingConfig, isTrustedUserGesture: boolean): Promise<void> {
    if (!isTrustedUserGesture) {
      throw new RecorderEngineError(
        "untrusted_gesture",
        "Hardware activation requires a direct trusted user gesture."
      );
    }

    this.releaseDevices();
    this.activeConfig = config;

    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === "undefined"
    ) {
      throw classifyDomMediaError(new Error("Media capture APIs unavailable"));
    }

    const targetDims = calculateTargetDimensions({
      aspect: config.aspect,
      quality: config.quality,
      customRatioWidth: config.customRatioWidth,
      customRatioHeight: config.customRatioHeight
    });

    const isMobileViewport =
      typeof window !== "undefined" && window.matchMedia?.("(max-width: 768px)")?.matches;

    const videoConstraints: MediaTrackConstraints | boolean =
      config.mode !== "audio"
        ? {
            ...(config.preferredVideoDeviceId
              ? { deviceId: { exact: config.preferredVideoDeviceId } }
              : { facingMode: "user" }),
            width: {
              ideal: isMobileViewport
                ? targetDims.width
                : Math.max(targetDims.width, targetDims.height)
            },
            height: {
              ideal: isMobileViewport
                ? targetDims.height
                : Math.min(targetDims.width, targetDims.height)
            },
            frameRate: { ideal: config.fps }
          }
        : false;

    const audioConstraints: MediaTrackConstraints | boolean =
      config.mode !== "silent"
        ? {
            ...(config.preferredAudioDeviceId
              ? { deviceId: { exact: config.preferredAudioDeviceId } }
              : {}),
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true
          }
        : false;

    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: videoConstraints,
          audio: audioConstraints
        });
      } catch (firstErr) {
        // Si el deviceId preferido fue desconectado, reintentar sin deviceId exacto
        if (
          firstErr instanceof Error &&
          (firstErr.name === "OverconstrainedError" || firstErr.name === "NotFoundError") &&
          (config.preferredVideoDeviceId || config.preferredAudioDeviceId)
        ) {
          stream = await navigator.mediaDevices.getUserMedia({
            video:
              config.mode !== "audio"
                ? {
                    facingMode: "user",
                    width: { ideal: Math.max(targetDims.width, targetDims.height) },
                    height: { ideal: Math.min(targetDims.width, targetDims.height) },
                    frameRate: { ideal: config.fps }
                  }
                : false,
            audio:
              config.mode !== "silent"
                ? {
                    echoCancellation: true,
                    noiseSuppression: true,
                    autoGainControl: true
                  }
                : false
          });
        } else {
          throw firstErr;
        }
      }

      this.rawStream = stream;
      await this.refreshDeviceList();

      const chosenMime = selectBestMimeType(config.mode);

      if (config.mode !== "silent" && stream.getAudioTracks().length > 0) {
        this.startMicMeter(stream);
      }

      if (config.mode !== "audio") {
        if (!this.sourceVideo || !this.previewCanvas || !this.previewCtx) {
          throw new RecorderEngineError("generic", "Video/Canvas preview elements are not bound.");
        }

        // Separación estricta entre vista previa y captura de audio (BUG-001):
        // El elemento <video> oculto recibe ÚNICAMENTE pistas de video (cero pistas de audio)
        // y además permanece forzado a defaultMuted=true, muted=true y volume=0.
        this.enforceSilentPreviewElement(this.sourceVideo);
        this.previewVideoStream = new MediaStream(stream.getVideoTracks());
        this.sourceVideo.srcObject = this.previewVideoStream;
        await this.sourceVideo.play();
        this.enforceSilentPreviewElement(this.sourceVideo);

        if (this.sourceVideo.readyState < 2) {
          await new Promise<void>((resolve) => {
            const vid = this.sourceVideo;
            if (!vid || vid.readyState >= 2) {
              resolve();
              return;
            }
            const done = () => {
              clearTimeout(tId);
              vid.removeEventListener("loadeddata", done);
              resolve();
            };
            const tId = setTimeout(done, 1200);
            vid.addEventListener("loadeddata", done, { once: true });
          });
        }

        const vTrack = stream.getVideoTracks()[0];
        const trackSettings = vTrack?.getSettings?.() ?? {};
        const sensorW = this.sourceVideo.videoWidth || trackSettings.width || targetDims.width;
        const sensorH = this.sourceVideo.videoHeight || trackSettings.height || targetDims.height;
        const sensorFps =
          typeof trackSettings.frameRate === "number" ? trackSettings.frameRate : null;

        this.diagnostics = buildMediaDiagnostics({
          requestedWidth: targetDims.width,
          requestedHeight: targetDims.height,
          requestedFps: config.fps,
          sensor: {
            width: sensorW,
            height: sensorH,
            fps: sensorFps,
            ...(vTrack?.label ? { deviceLabel: vTrack.label } : {})
          },
          ...(chosenMime ? { mimeType: chosenMime } : {})
        });

        const outInfo = this.diagnostics.output;
        const effectiveW = outInfo?.width ?? targetDims.width;
        const effectiveH = outInfo?.height ?? targetDims.height;
        const effectiveFps = outInfo?.fps ?? config.fps;

        this.previewCanvas.width = effectiveW;
        this.previewCanvas.height = effectiveH;
        this.startCanvasPump(effectiveFps);

        if (outInfo?.usesCanvasCrop) {
          if (typeof this.previewCanvas.captureStream !== "function") {
            throw new RecorderEngineError(
              "generic",
              "Browser does not support HTMLCanvasElement.captureStream()."
            );
          }
          const captured = this.previewCanvas.captureStream(effectiveFps);
          for (const aTrack of stream.getAudioTracks()) {
            captured.addTrack(aTrack);
          }
          this.outputStream = captured;
        } else {
          // Relación y resolución coinciden con el sensor: grabación directa sin recodificar desde Canvas
          this.outputStream = stream;
        }
      } else {
        this.diagnostics = {
          requested: { width: 0, height: 0, fps: 0 },
          actualSensor: null,
          output: {
            width: 0,
            height: 0,
            fps: 0,
            ...(chosenMime ? { mimeType: chosenMime } : {}),
            usesCanvasCrop: false,
            upscaledFromSensor: false
          }
        };
        this.outputStream = stream;
      }

      this.callbacks.onDiagnosticsChanged?.(this.diagnostics);
    } catch (err) {
      this.releaseDevices();
      throw classifyDomMediaError(err);
    }
  }

  /**
   * Inicia `MediaRecorder` exigiendo que provenga de un flujo iniciado por gesto humano (`isTrusted`).
   */
  startRecording(isTrustedFlow: boolean): { mimeType: string; width: number; height: number } {
    if (!isTrustedFlow) {
      throw new RecorderEngineError(
        "untrusted_gesture",
        "Recording start requires an explicit user-initiated action."
      );
    }
    if (!this.outputStream || !this.activeConfig) {
      throw new RecorderEngineError("generic", "Devices are not active.");
    }

    const config = this.activeConfig;
    const chosenMime = selectBestMimeType(config.mode);
    const outW = this.diagnostics?.output?.width ?? 0;
    const outH = this.diagnostics?.output?.height ?? 0;

    const options: MediaRecorderOptions = {};
    if (chosenMime) {
      options.mimeType = chosenMime;
    }
    if (config.mode !== "audio" && outW > 0 && outH > 0) {
      options.videoBitsPerSecond = Math.min(24_000_000, Math.max(2_500_000, outW * outH * 4));
    }
    if (config.mode !== "silent") {
      options.audioBitsPerSecond = 192_000;
    }

    try {
      const rec = new MediaRecorder(this.outputStream, options);
      this.recorder = rec;
      this.chunks = [];
      this.chunkCounter = 0;
      this.startedAtMs = Date.now();

      rec.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          const idx = this.chunkCounter++;
          this.chunks.push(ev.data);
          this.callbacks.onChunk?.(idx, ev.data);
        }
      };

      rec.onerror = (ev) => {
        const errObj = classifyDomMediaError(
          (ev as unknown as { error?: Error }).error ?? new Error("MediaRecorder runtime failure")
        );
        this.callbacks.onRecordingError?.(errObj);
      };

      rec.onstop = () => {
        const durationSeconds = Math.max(1, Math.round((Date.now() - this.startedAtMs) / 1000));
        const finalMime =
          rec.mimeType ||
          this.chunks[0]?.type ||
          chosenMime ||
          (config.mode === "audio" ? "audio/webm" : "video/webm");
        const blob = new Blob(this.chunks, { type: finalMime });
        this.recorder = null;
        this.startedAtMs = 0;

        this.callbacks.onRecordingComplete?.({
          blob,
          mimeType: finalMime,
          durationSeconds,
          width: outW,
          height: outH
        });
      };

      // Fragmentos cada 1000ms para volcado incremental resiliente a IndexedDB
      rec.start(1000);

      return {
        mimeType:
          rec.mimeType || chosenMime || (config.mode === "audio" ? "audio/webm" : "video/webm"),
        width: outW,
        height: outH
      };
    } catch (err) {
      this.recorder = null;
      throw classifyDomMediaError(err);
    }
  }

  stopRecording(): void {
    if (this.recorder && this.recorder.state !== "inactive") {
      this.recorder.stop();
    }
  }

  releaseDevices(): void {
    if (this.recorder && this.recorder.state !== "inactive") {
      try {
        this.recorder.stop();
      } catch {
        // Ignorar
      }
    }
    this.recorder = null;
    this.stopCanvasPump();
    this.stopMicMeter();

    if (this.outputStream && this.outputStream !== this.rawStream) {
      for (const track of this.outputStream.getTracks()) {
        track.stop();
      }
    }
    if (this.rawStream) {
      for (const track of this.rawStream.getTracks()) {
        track.stop();
      }
    }

    this.outputStream = null;
    this.previewVideoStream = null;
    this.rawStream = null;
    if (this.sourceVideo) {
      this.sourceVideo.pause();
      this.sourceVideo.srcObject = null;
      this.enforceSilentPreviewElement(this.sourceVideo);
    }

    this.diagnostics = null;
    this.callbacks.onDiagnosticsChanged?.(null);
  }

  destroy(): void {
    this.releaseDevices();
    if (typeof navigator !== "undefined" && navigator.mediaDevices?.removeEventListener) {
      navigator.mediaDevices.removeEventListener("devicechange", this.handleDeviceChange);
    }
  }

  private drawCurrentVideoFrame(): void {
    const video = this.sourceVideo;
    const canvas = this.previewCanvas;
    const ctx = this.previewCtx;
    if (!video || !canvas || !ctx) return;
    if (video.readyState < 2 || !video.videoWidth || !video.videoHeight) return;

    const crop = calculateCenterCrop(
      video.videoWidth,
      video.videoHeight,
      canvas.width,
      canvas.height
    );

    ctx.drawImage(
      video,
      crop.sx,
      crop.sy,
      crop.cropWidth,
      crop.cropHeight,
      0,
      0,
      canvas.width,
      canvas.height
    );
    this.lastFrameDrawMs = performance.now();
  }

  private startCanvasPump(targetFps = 30): void {
    this.stopCanvasPump();
    this.pumpingFrames = true;
    this.drawCurrentVideoFrame();

    const safeFps = Math.max(15, Math.min(60, targetFps));
    const frameIntervalMs = 1000 / safeFps;

    const step = () => {
      if (!this.pumpingFrames || !this.sourceVideo) return;
      this.drawCurrentVideoFrame();
      this.drawRafId = requestAnimationFrame(step);
    };

    this.drawRafId = requestAnimationFrame(step);

    // Respaldo contra suspensión de rAF en ventanas en segundo plano para que canvas.captureStream nunca quede vacío
    this.drawBackupTimer = setInterval(() => {
      if (!this.pumpingFrames) return;
      if (performance.now() - this.lastFrameDrawMs >= frameIntervalMs * 1.5) {
        this.drawCurrentVideoFrame();
      }
    }, Math.round(frameIntervalMs));
  }

  private stopCanvasPump(): void {
    this.pumpingFrames = false;
    if (this.drawBackupTimer !== null) {
      clearInterval(this.drawBackupTimer);
      this.drawBackupTimer = null;
    }
    if (
      this.rVfcHandle !== null &&
      this.sourceVideo &&
      typeof this.sourceVideo.cancelVideoFrameCallback === "function"
    ) {
      this.sourceVideo.cancelVideoFrameCallback(this.rVfcHandle);
    }
    this.rVfcHandle = null;

    if (this.drawRafId !== null) {
      cancelAnimationFrame(this.drawRafId);
      this.drawRafId = null;
    }
  }

  private startMicMeter(stream: MediaStream): void {
    this.stopMicMeter();
    try {
      const audioTracks = stream.getAudioTracks();
      if (audioTracks.length === 0) return;

      const AudioContextCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioContextCtor) return;

      const ctx = new AudioContextCtor();
      // Aislar exclusivamente la señal de audio para análisis de nivel (vúmetro).
      // PROHIBIDO conectar `source` o `analyser` a `ctx.destination` para evitar monitoreo por parlantes.
      const audioOnlyStream = new MediaStream(audioTracks);
      const source = ctx.createMediaStreamSource(audioOnlyStream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);

      if (ctx.state === "suspended") {
        void ctx.resume().catch(() => {});
      }

      const buffer = new Uint8Array(new ArrayBuffer(analyser.fftSize));
      this.audioCtx = ctx;
      this.micSource = source;
      this.analyser = analyser;
      this.micSampleBuffer = buffer;

      this.micTimer = setInterval(() => {
        if (!this.analyser || !this.micSampleBuffer) return;
        this.analyser.getByteTimeDomainData(this.micSampleBuffer);
        let sumSquares = 0;
        for (let i = 0; i < this.micSampleBuffer.length; i++) {
          const centered = ((this.micSampleBuffer[i] ?? 128) - 128) / 128;
          sumSquares += centered * centered;
        }
        const rms = Math.sqrt(sumSquares / this.micSampleBuffer.length);
        const levelPercent = Math.min(100, Math.round(rms * 280));
        this.callbacks.onMicLevel?.(levelPercent);
      }, 90);
    } catch {
      // Si el navegador restringe Web Audio, degradar silenciosamente sin bloquear grabación
    }
  }

  private stopMicMeter(): void {
    if (this.micTimer !== null) {
      clearInterval(this.micTimer);
      this.micTimer = null;
    }
    if (this.micSource) {
      try {
        this.micSource.disconnect();
      } catch {
        // Ignorar si ya fue desconectado
      }
      this.micSource = null;
    }
    if (this.analyser) {
      try {
        this.analyser.disconnect();
      } catch {
        // Ignorar si ya fue desconectado
      }
      this.analyser = null;
    }
    this.micSampleBuffer = null;
    if (this.audioCtx) {
      void this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
    this.callbacks.onMicLevel?.(0);
  }
}
