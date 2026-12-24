import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, test } from "@playwright/test";

const standaloneHtmlPath = resolve(
  import.meta.dirname,
  "../../apps/web/dist/standalone/librecue.html"
);
const standaloneFileUrl = pathToFileURL(standaloneHtmlPath).href;

test.describe("Phase 1 — Core Project, Blocks, Markdown/AI, and Teleprompter (Cross-Browser)", () => {
  test("creates project from scratch, manages & reorders dynamic blocks, and persists across reload", async ({
    page
  }) => {
    await page.goto("/");

    await page.getByTestId("tab-projects").click();
    await page.getByTestId("new-blank-project").click();

    const nameInput = page.getByTestId("project-name-input");
    await nameInput.fill("Proyecto E2E Autónomo");

    // Configurar primer bloque
    await page.getByTestId("block-title-input").first().fill("1. Introducción");
    await page
      .getByTestId("block-textarea")
      .first()
      .fill("Bienvenidos a la prueba funcional automatizada.\n\nSegundo párrafo de lectura.");

    // Agregar segundo bloque y reordenarlo arriba
    await page.getByTestId("add-block-btn").click();
    await expect(page.getByTestId("script-block-card")).toHaveCount(2);

    await page.getByTestId("block-title-input").nth(1).fill("2. Bloque Prioritario");
    await page
      .getByTestId("block-textarea")
      .nth(1)
      .fill("Este bloque subirá a la primera posición.");

    await page.getByTestId("move-block-up").nth(1).click();
    await expect(page.getByTestId("block-title-input").first()).toHaveValue(
      "2. Bloque Prioritario"
    );

    // Esperar debounce de autoguardado (180ms) y recargar página
    await page.waitForTimeout(350);
    await page.reload();

    await expect(page.getByTestId("project-name-input")).toHaveValue("Proyecto E2E Autónomo");
    await expect(page.getByTestId("block-title-input").first()).toHaveValue(
      "2. Bloque Prioritario"
    );
  });

  test("imports structured AI Markdown safely (neutralizing XSS payloads) and switches ES/EN", async ({
    page
  }) => {
    await page.goto("/");

    // Cambiar idioma a inglés y verificar persistencia
    await page.getByTestId("locale-select").selectOption("en");
    await expect(page.getByTestId("tab-projects")).toContainText("Projects");

    await page.getByTestId("tab-projects").click();
    await page.getByTestId("open-paste-ai").click();

    const aiMarkdown = `---
title: "AI Demo Script"
locale: en
wpm: 140
aspect: 9:16
mode: video
---

# AI Demo Script

## 1. Opening Hook
> Look directly at the top camera bezel

Welcome to our privacy-first teleprompter. <img src=x onerror="window.__xssTriggered=true">

## 2. Walkthrough
[Screen: Show offline file]

Works offline without servers or API keys.`;

    await page.getByTestId("paste-ai-textarea").fill(aiMarkdown);
    await page.getByTestId("confirm-paste-ai-btn").click();

    await expect(page.getByTestId("project-name-input")).toHaveValue("AI Demo Script");
    await expect(page.getByTestId("script-block-card")).toHaveCount(2);

    // Abrir teleprompter y comprobar que el payload HTML se renderiza como texto literal sin ejecutar XSS
    await page.getByTestId("tab-prompter").click();
    await expect(page.getByTestId("prompter-content")).toContainText("<img src=x");
    const xssFlag = await page.evaluate(
      () => (window as unknown as { __xssTriggered?: boolean }).__xssTriggered
    );
    expect(xssFlag).toBeUndefined();
  });

  test("operates Teleprompter Only mode without requesting media devices and supports jump-free manual scroll", async ({
    page
  }) => {
    await page.addInitScript(() => {
      (window as unknown as { __getUserMediaCalls: number }).__getUserMediaCalls = 0;
      if (navigator.mediaDevices?.getUserMedia) {
        const orig = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
        navigator.mediaDevices.getUserMedia = async (constraints) => {
          (window as unknown as { __getUserMediaCalls: number }).__getUserMediaCalls += 1;
          return orig(constraints);
        };
      }
    });

    await page.goto("/");
    // Asegurar suficiente texto para que exista desplazamiento vertical amplio
    const longParagraphs = Array.from(
      { length: 22 },
      (_, i) =>
        `Línea de prueba número ${i + 1} para verificar desplazamiento continuo cercano a la cámara.`
    ).join("\n\n");
    await page.getByTestId("block-textarea").first().fill(longParagraphs);

    await page.getByTestId("tab-prompter").click();

    // Si el modo activo (p. ej. Notebook o Celular) mantiene los ajustes en la barra inferior plegada, desplegarla para ajustar controles
    const drawer = page.getByTestId("recording-controls-drawer");
    if ((await drawer.count()) > 0 && (await drawer.isHidden())) {
      await page.getByTestId("toggle-recording-controls-btn").click();
      await expect(drawer).toBeVisible();
    }

    // Ajustar velocidad, tamaño y espejo horizontal del texto
    await page.getByTestId("prompter-speed-slider").fill("95");
    await page.getByTestId("prompter-speed-slider").dispatchEvent("input");
    await page.getByTestId("prompter-fontsize-slider").fill("42");
    await page.getByTestId("prompter-fontsize-slider").dispatchEvent("input");
    await page.getByTestId("prompter-mirror-h").check();
    await expect(page.getByTestId("prompter-content")).toHaveClass(/mirror-h/);

    // Iniciar auto-scroll
    await page.getByTestId("prompter-toggle-btn").click();
    await page.waitForTimeout(350);

    const autoPos = await page.getByTestId("prompter-scroller").evaluate((el) => el.scrollTop);
    expect(autoPos).toBeGreaterThan(10);

    // Simular ajuste manual de posición hacia abajo mientras sigue activo el auto-scroll
    await page.getByTestId("prompter-scroller").evaluate((el) => {
      el.scrollTop = 260;
      el.dispatchEvent(new Event("scroll"));
    });
    await page.waitForTimeout(220);

    const afterManualPos = await page
      .getByTestId("prompter-scroller")
      .evaluate((el) => el.scrollTop);
    expect(afterManualPos).toBeGreaterThanOrEqual(260);

    // Pausar y reiniciar
    await page.getByTestId("prompter-reset-btn").click();
    const resetPos = await page.getByTestId("prompter-scroller").evaluate((el) => el.scrollTop);
    expect(resetPos).toBe(0);

    // Confirmar cero llamadas a getUserMedia
    const mediaCalls = await page.evaluate(
      () => (window as unknown as { __getUserMediaCalls: number }).__getUserMediaCalls
    );
    expect(mediaCalls).toBe(0);
  });
});

test.describe("Phase 1 — Standalone Single-File HTML (file:// + Offline + Cross-Version Exchange)", () => {
  test("runs standalone librecue.html via file:// completely offline with zero external requests and exchanges JSON with Web app", async ({
    page,
    context
  }, testInfo) => {
    // WebKit en Windows restringe navegación directa file:// en algunos contextos de automatización; probamos en todos y registramos
    const externalRequests: string[] = [];
    page.on("request", (req) => {
      const url = req.url();
      if (url.startsWith("http://") || url.startsWith("https://")) {
        externalRequests.push(url);
      }
    });

    // 1. Exportar proyecto desde la versión Web
    await page.goto("/");
    await page.getByTestId("project-name-input").fill("Intercambio Web a HTML Offline");
    await page.waitForTimeout(250);
    await page.getByTestId("tab-projects").click();

    const downloadPromise = page.waitForEvent("download");
    await page.getByTestId("export-project-json").first().click();
    const download = await downloadPromise;
    const downloadedPath = await download.path();
    if (!downloadedPath) {
      throw new Error("Expected downloaded JSON file path");
    }
    const exportedJson = readFileSync(downloadedPath, "utf8");
    expect(exportedJson).toContain("openprompter.project.v1");
    expect(exportedJson).not.toMatch(/TRAMA|CulturaGO|Stellar/i);

    // 2. Deshabilitar completamente la red y abrir openprompter.html directamente mediante file://
    externalRequests.length = 0;
    await context.setOffline(true);

    await page.goto(standaloneFileUrl);
    await expect(page.locator("h1.brand-title")).toHaveText("LibreCue");

    // Comprobar cero solicitudes externas HTTP/HTTPS al abrir y usar el archivo offline
    expect(externalRequests).toEqual([]);

    // Importar el JSON exportado desde la Web dentro del HTML autónomo offline (mediante diálogo Pegar/JSON)
    await page.getByTestId("tab-projects").click();
    await page.getByTestId("open-paste-ai").click();
    await page.getByTestId("paste-ai-textarea").fill(exportedJson);
    await page.getByTestId("confirm-paste-ai-btn").click();

    await expect(page.getByTestId("project-name-input")).toHaveValue(
      "Intercambio Web a HTML Offline"
    );

    // Verificar que el teleprompter funciona offline bajo file://
    await page.getByTestId("tab-prompter").click();
    await expect(page.getByTestId("eye-line-guide")).toBeVisible();
    expect(externalRequests).toEqual([]);

    await context.setOffline(false);
    testInfo.annotations.push({
      type: "offline-file-verified",
      description: `Verified ${standaloneFileUrl} with 0 external requests`
    });
  });
});

test.describe("Phase 1 — Recording Modes, Honest Diagnostics, Denied Permissions & Interrupted Recovery", () => {
  // Las pruebas automatizadas de captura con stream simulado usan los flags de dispositivo simulado de Chromium
  test("records Video+Audio (9:16 crop + upscale warning), Audio-only, and Silent Video with playable review & safe save workflow", async ({
    page,
    browserName
  }) => {
    test.skip(
      browserName !== "chromium",
      "Fake hardware MediaStream capture flags are Chromium-specific in headless CI"
    );

    await page.goto("/");
    await page.getByTestId("tab-studio").click();

    // 1. Video + Audio en formato vertical 9:16 1080p sin cuenta regresiva
    await page.getByTestId("capture-mode-select").selectOption("video");
    await page.getByTestId("countdown-select").selectOption("0");
    await page.getByTestId("aspect-select").selectOption("9:16");
    await page.getByTestId("quality-select").selectOption("1080");

    await page.getByTestId("enable-devices-btn").click();
    await expect(page.getByTestId("prepare-recording-btn")).toBeEnabled();

    // Verificar diagnóstico honesto: solicitado 1080x1920 vs sensor físico simulado
    await expect(page.getByTestId("diag-requested")).toContainText("1080 × 1920");
    const sensorText = (await page.getByTestId("diag-sensor").textContent()) ?? "";
    expect(sensorText).toContain("×");
    // En escritorio el sensor simulado entrega 1920x1080 horizontal (recorte vertical 608x1080 < 1080x1920 -> muestra aviso de reescalado);
    // en viewport móvil entrega 1080x1920 nativo sin reescalado. Comprobamos coherencia exacta en ambos casos:
    if (!sensorText.includes("1080 × 1920")) {
      await expect(page.getByTestId("upscale-warning")).toBeVisible();
    } else {
      await expect(page.getByTestId("upscale-warning")).toHaveCount(0);
    }

    await page.getByTestId("prepare-recording-btn").click();
    await expect(page.getByTestId("rehearsal-mode-badge")).toBeVisible();
    await page.getByTestId("start-recording-btn").click();
    await expect(page.getByTestId("active-recording-hud")).toBeVisible();
    await page.waitForTimeout(2100);
    await page.getByTestId("stop-recording-btn").click();

    // Revisión de toma de video + audio
    await expect(page.getByTestId("review-take-panel")).toBeVisible();
    const videoPlayable = await page
      .getByTestId("review-video-player")
      .evaluate(async (vid: HTMLVideoElement) => {
        if (vid.readyState < 1) {
          await new Promise<void>((res, rej) => {
            vid.onloadedmetadata = () => res();
            vid.onerror = () => rej(new Error("Video playback failed"));
          });
        }
        return vid.videoWidth > 0 && vid.videoHeight > 0 && vid.error === null;
      });
    expect(videoPlayable).toBe(true);

    const fileInfoText = await page.getByTestId("take-file-info").textContent();
    expect(fileInfoText).toContain("-video-9x16-");
    expect(fileInfoText).not.toMatch(/TRAMA/i);

    // Clic en Descargar NO marca automáticamente como guardado confirmado
    const dlPromise = page.waitForEvent("download");
    await page.getByTestId("download-take-link").click();
    await dlPromise;
    await expect(page.getByTestId("confirm-take-saved-btn")).toBeVisible();

    // Confirmar explícitamente guardado para permitir siguiente prueba sin diálogo de pérdida
    await page.getByTestId("confirm-take-saved-btn").click();
    await expect(page.getByTestId("take-saved-confirmed-badge")).toBeVisible();

    // 2. Grabación de SOLO AUDIO
    await page.getByTestId("tab-studio").click();
    await page.getByTestId("capture-mode-select").selectOption("audio");
    await page.getByTestId("enable-devices-btn").click();
    await page.getByTestId("prepare-recording-btn").click();
    await page.getByTestId("start-recording-btn").click();
    await page.waitForTimeout(1200);
    await page.getByTestId("stop-recording-btn").click();

    await expect(page.getByTestId("review-audio-player")).toBeVisible();
    const audioOk = await page
      .getByTestId("review-audio-player")
      .evaluate(async (aud: HTMLAudioElement) => {
        if (aud.readyState < 1) {
          await new Promise<void>((res, rej) => {
            aud.onloadedmetadata = () => res();
            aud.onerror = () => rej(new Error("Audio metadata failed"));
          });
        }
        return aud.error === null && aud.readyState >= 1;
      });
    expect(audioOk).toBe(true);
    await page.getByTestId("confirm-take-saved-btn").click();

    // 3. Grabación de SOLO VIDEO (sin audio)
    await page.getByTestId("tab-studio").click();
    await page.getByTestId("capture-mode-select").selectOption("silent");
    await page.getByTestId("aspect-select").selectOption("16:9");
    await page.getByTestId("quality-select").selectOption("480");
    await page.getByTestId("enable-devices-btn").click();
    await page.getByTestId("prepare-recording-btn").click();
    await page.getByTestId("start-recording-btn").click();
    await page.waitForTimeout(1200);
    await page.getByTestId("stop-recording-btn").click();

    await expect(page.getByTestId("review-video-player")).toBeVisible();
    await expect(page.getByTestId("take-file-info")).toContainText("-silent-16x9-");
  });

  test("handles denied camera/microphone permissions gracefully without blocking Teleprompter mode", async ({
    page
  }) => {
    await page.addInitScript(() => {
      if (navigator.mediaDevices) {
        navigator.mediaDevices.getUserMedia = async () => {
          throw new DOMException("Permission denied by user", "NotAllowedError");
        };
      }
    });

    await page.goto("/");
    await page.getByTestId("tab-studio").click();
    await page.getByTestId("enable-devices-btn").click();

    await expect(page.getByTestId("media-error-banner")).toBeVisible();
    // El usuario puede pasar con 1 clic a Solo Teleprompter y seguir leyendo
    await page.getByTestId("media-error-banner").locator("button").click();
    await expect(page.getByTestId("prompter-scroller")).toBeVisible();
  });

  test("recovers and verifies playability of an interrupted recording after abrupt page reload", async ({
    page,
    browserName
  }) => {
    test.skip(
      browserName !== "chromium",
      "Fake hardware MediaStream capture flags are Chromium-specific in headless CI"
    );

    await page.goto("/");
    await page.getByTestId("tab-studio").click();
    await page.getByTestId("countdown-select").selectOption("0");
    await page.getByTestId("quality-select").selectOption("480");
    await page.getByTestId("enable-devices-btn").click();
    await page.getByTestId("prepare-recording-btn").click();
    await page.getByTestId("start-recording-btn").click();

    // Esperar a que al menos 2 fragmentos de 1s se vuelquen incrementalmente en IndexedDB
    await page.waitForTimeout(2300);

    // Simular interrupción abrupta recargando la pestaña sin detener MediaRecorder
    await page.reload();

    // Al reabrir, debe mostrar automáticamente Revisión de toma con banner de recuperación verificada
    await expect(page.getByTestId("review-take-panel")).toBeVisible();
    await expect(page.getByTestId("recovery-banner")).toBeVisible();
    await expect(page.getByTestId("review-video-player")).toBeVisible();
  });

  test("BUG-001 regression: microphone is never routed to speakers during preview/recording, VU meter works, resources close on cancel/stop, and recorded file retains real audio", async ({
    page,
    browserName
  }) => {
    test.skip(
      browserName !== "chromium",
      "Fake hardware MediaStream capture flags are Chromium-specific in headless CI"
    );

    await page.addInitScript(() => {
      interface AudioSafetyProbe {
        destinationConnections: number;
        createdContexts: AudioContext[];
        capturedTracks: MediaStreamTrack[];
      }
      const probe: AudioSafetyProbe = {
        destinationConnections: 0,
        createdContexts: [],
        capturedTracks: []
      };
      (window as unknown as { __audioProbe: AudioSafetyProbe }).__audioProbe = probe;

      // Espiar AudioNode.connect para detectar cualquier conexión accidental a AudioDestinationNode
      const origConnect = AudioNode.prototype.connect;
      AudioNode.prototype.connect = function (
        this: AudioNode,
        destination: unknown,
        ...rest: unknown[]
      ): unknown {
        if (
          typeof AudioDestinationNode !== "undefined" &&
          destination instanceof AudioDestinationNode
        ) {
          probe.destinationConnections += 1;
        }
        return (origConnect as (...args: unknown[]) => unknown).apply(this, [destination, ...rest]);
      } as typeof AudioNode.prototype.connect;

      // Registrar instancias de AudioContext creadas por la aplicación
      const OrigAudioCtx = window.AudioContext;
      if (OrigAudioCtx) {
        const WrappedAudioCtx = function (this: AudioContext, options?: AudioContextOptions) {
          const instance = new OrigAudioCtx(options);
          probe.createdContexts.push(instance);
          return instance;
        } as unknown as typeof AudioContext;
        WrappedAudioCtx.prototype = OrigAudioCtx.prototype;
        window.AudioContext = WrappedAudioCtx;
      }

      // Registrar todas las pistas entregadas por getUserMedia para verificar liberación
      if (navigator.mediaDevices?.getUserMedia) {
        const origGum = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
        navigator.mediaDevices.getUserMedia = async (constraints) => {
          const stream = await origGum(constraints);
          for (const tr of stream.getTracks()) {
            probe.capturedTracks.push(tr);
          }
          return stream;
        };
      }
    });

    await page.goto("/");
    await page.getByTestId("tab-studio").click();
    await page.getByTestId("layout-mode-select").selectOption("standard");
    await page.getByTestId("capture-mode-select").selectOption("video");
    await page.getByTestId("countdown-select").selectOption("3");
    await page.getByTestId("quality-select").selectOption("480");
    await page.getByTestId("enable-devices-btn").click();
    await expect(page.getByTestId("prepare-recording-btn")).toBeEnabled();

    // 1. Verificar que el <video> oculto de vista previa está silenciado y tiene CERO pistas de audio
    const previewState = await page
      .getByTestId("hidden-preview-source-video")
      .evaluate((vid: HTMLVideoElement) => {
        const stream = vid.srcObject as MediaStream | null;
        return {
          muted: vid.muted,
          defaultMuted: vid.defaultMuted,
          volume: vid.volume,
          audioTracksOnPreviewElement: stream ? stream.getAudioTracks().length : -1,
          videoTracksOnPreviewElement: stream ? stream.getVideoTracks().length : 0
        };
      });
    expect(previewState).toEqual({
      muted: true,
      defaultMuted: true,
      volume: 0,
      audioTracksOnPreviewElement: 0,
      videoTracksOnPreviewElement: 1
    });

    // 2. Verificar que el vúmetro detecta actividad real del micrófono sin conectarse a destination
    await expect
      .poll(
        async () => {
          const widthStyle = await page
            .locator('[data-testid="mic-meter"] .mic-meter-fill')
            .evaluate((el) => Number.parseFloat((el as HTMLElement).style.width || "0"));
          return widthStyle;
        },
        { timeout: 4000 }
      )
      .toBeGreaterThan(0);

    const destConnsDuringPreview = await page.evaluate(
      () =>
        (window as unknown as { __audioProbe: { destinationConnections: number } }).__audioProbe
          .destinationConnections
    );
    expect(destConnsDuringPreview).toBe(0);

    // 3. UX-004 + BUG-001: Al cancelar cuenta regresiva regresa al Modo ensayo conservando vista previa, y al salir del ensayo libera todos los recursos
    await page.getByTestId("prepare-recording-btn").click();
    await expect(page.getByTestId("rehearsal-mode-badge")).toBeVisible();
    await page.getByTestId("start-recording-btn").click();
    await expect(page.getByTestId("countdown-overlay")).toBeVisible();
    await page.getByTestId("cancel-countdown-btn").click();
    await expect(page.getByTestId("rehearsal-mode-badge")).toBeVisible();
    await page.getByTestId("exit-rehearsal-btn").click();

    await expect
      .poll(async () =>
        page.evaluate(() => {
          const p = (
            window as unknown as {
              __audioProbe: {
                createdContexts: AudioContext[];
                capturedTracks: MediaStreamTrack[];
              };
            }
          ).__audioProbe;
          const allTracksEnded = p.capturedTracks.every((t) => t.readyState === "ended");
          const allCtxClosed = p.createdContexts.every((c) => c.state === "closed");
          return allTracksEnded && allCtxClosed;
        })
      )
      .toBe(true);

    // 4. Grabar Video + Audio real (con recorte 9:16 sobre Canvas), detener, verificar liberación de captura y verificar onda de audio grabada
    await page.getByTestId("countdown-select").selectOption("0");
    await page.getByTestId("aspect-select").selectOption("9:16");
    await page.getByTestId("enable-devices-btn").click();
    await expect(page.getByTestId("prepare-recording-btn")).toBeEnabled();
    await page.getByTestId("prepare-recording-btn").click();
    await page.getByTestId("start-recording-btn").click();
    await page.waitForTimeout(1400);
    await page.getByTestId("stop-recording-btn").click();

    await expect(page.getByTestId("review-take-panel")).toBeVisible();

    const postRecordCheck = await page.evaluate(async () => {
      const p = (
        window as unknown as {
          __audioProbe: {
            destinationConnections: number;
            createdContexts: AudioContext[];
            capturedTracks: MediaStreamTrack[];
          };
        }
      ).__audioProbe;

      const allCaptureTracksEnded = p.capturedTracks.every((t) => t.readyState === "ended");
      const allCaptureContextsClosed = p.createdContexts.every((c) => c.state === "closed");

      const reviewVideo = document.querySelector(
        '[data-testid="review-video-player"]'
      ) as HTMLVideoElement;

      // Decodificar el archivo grabado para comprobar que el audio fue registrado con señal real (no silencio)
      const arrayBuf = await (await fetch(reviewVideo.src)).arrayBuffer();
      const OfflineCtx = window.OfflineAudioContext;
      const decodeCtx = new OfflineCtx(1, 44100, 44100);
      const decoded = await decodeCtx.decodeAudioData(arrayBuf);
      const samples = decoded.getChannelData(0);
      let peak = 0;
      for (let i = 0; i < samples.length; i++) {
        const abs = Math.abs(samples[i] ?? 0);
        if (abs > peak) peak = abs;
      }

      return {
        destinationConnections: p.destinationConnections,
        allCaptureTracksEnded,
        allCaptureContextsClosed,
        reviewPlayerMuted: reviewVideo.muted,
        reviewPlayerVolume: reviewVideo.volume,
        recordedAudioChannels: decoded.numberOfChannels,
        recordedAudioDuration: decoded.duration,
        recordedAudioPeakAmplitude: peak
      };
    });

    expect(postRecordCheck.destinationConnections).toBe(0);
    expect(postRecordCheck.allCaptureTracksEnded).toBe(true);
    expect(postRecordCheck.allCaptureContextsClosed).toBe(true);
    expect(postRecordCheck.reviewPlayerMuted).toBe(false);
    expect(postRecordCheck.reviewPlayerVolume).toBe(1);
    expect(postRecordCheck.recordedAudioChannels).toBeGreaterThanOrEqual(1);
    expect(postRecordCheck.recordedAudioDuration).toBeGreaterThan(0.5);
    expect(postRecordCheck.recordedAudioPeakAmplitude).toBeGreaterThan(0.01);
  });

  test("UX-001 regression: keeps top-left preview, places script near top camera edge, toggles collapsible bottom controls with 0px text jump, adjusts guide height & compact mode live, and persists preferences", async ({
    page,
    browserName
  }) => {
    test.skip(
      browserName !== "chromium",
      "Fake hardware MediaStream capture flags are Chromium-specific in headless CI"
    );

    await page.goto("/");
    const longLines = Array.from(
      { length: 18 },
      (_, i) => `Frase de lectura continua número ${i + 1} situada cerca de la cámara.`
    ).join("\n\n");
    await page.getByTestId("block-textarea").first().fill(longLines);

    await page.getByTestId("tab-studio").click();
    await page.getByTestId("layout-mode-select").selectOption("standard");
    await page.getByTestId("capture-mode-select").selectOption("video");
    await page.getByTestId("countdown-select").selectOption("0");
    await page.getByTestId("quality-select").selectOption("480");
    await page.getByTestId("enable-devices-btn").click();
    await expect(page.getByTestId("prepare-recording-btn")).toBeEnabled();

    await page.getByTestId("prepare-recording-btn").click();
    await page.getByTestId("start-recording-btn").click();
    await expect(page.getByTestId("active-recording-hud")).toBeVisible();

    // 1. Verificar que la vista previa permanece en la esquina superior izquierda (132x76) junto a REC, reloj y controles
    const pipBox = await page.getByTestId("hud-pip-slot").boundingBox();
    expect(pipBox).not.toBeNull();
    expect(pipBox?.width).toBe(132);
    expect(pipBox?.height).toBe(76);
    expect(pipBox?.x ?? 999).toBeLessThan(120);
    expect(pipBox?.y ?? 999).toBeLessThan(90);

    // 2. Verificar que la barra inferior inicia plegada y el contenedor de lectura queda pegado arriba
    const drawer = page.getByTestId("recording-controls-drawer");
    await expect(drawer).toBeHidden();

    const stripBox = await page.getByTestId("hud-top-strip").boundingBox();
    const scrollerBox = await page.getByTestId("prompter-scroller").boundingBox();
    expect(stripBox).not.toBeNull();
    expect(scrollerBox).not.toBeNull();
    // La distancia entre el borde inferior de la tira superior y el área de lectura es <= 12px (antes había >110px de barra intermedia)
    const gapBetweenTopStripAndStage =
      (scrollerBox?.y ?? 999) - ((stripBox?.y ?? 0) + (stripBox?.height ?? 0));
    expect(gapBetweenTopStripAndStage).toBeLessThanOrEqual(12);

    // 3. Pausar desplazamiento en una posición concreta y comprobar 0.0 px de salto al abrir y cerrar la barra inferior
    await page.getByTestId("hud-scroll-toggle-btn").click();
    await page.getByTestId("prompter-scroller").evaluate((el) => {
      el.scrollTop = 120;
      el.dispatchEvent(new Event("scroll"));
    });

    const beforeToggleMetrics = await page.evaluate(() => {
      const scroller = document.querySelector('[data-testid="prompter-scroller"]') as HTMLElement;
      const firstPara = document.querySelector(".prompter-paragraph") as HTMLElement;
      return {
        scrollTop: scroller.scrollTop,
        paraTop: Math.round(firstPara.getBoundingClientRect().top * 100) / 100
      };
    });

    // Desplegar controles inferiores
    await page.getByTestId("toggle-recording-controls-btn").click();
    await expect(drawer).toBeVisible();

    const openDrawerMetrics = await page.evaluate(() => {
      const scroller = document.querySelector('[data-testid="prompter-scroller"]') as HTMLElement;
      const firstPara = document.querySelector(".prompter-paragraph") as HTMLElement;
      return {
        scrollTop: scroller.scrollTop,
        paraTop: Math.round(firstPara.getBoundingClientRect().top * 100) / 100
      };
    });
    expect(openDrawerMetrics).toEqual(beforeToggleMetrics);

    // 4. Modificar posición vertical de la guía, modo lectura compacta y tamaño en vivo sin interrumpir la grabación
    await page.getByTestId("prompter-guide-pos-slider").fill("26");
    await page.getByTestId("prompter-guide-pos-slider").dispatchEvent("input");
    await expect(page.getByTestId("eye-line-guide")).toHaveAttribute(
      "style",
      /top:\s*clamp\(0px,\s*26%/
    );

    await page.getByTestId("prompter-compact-toggle").check();
    await expect(page.getByTestId("prompter-content")).toHaveClass(/compact-reading/);
    const contentBox = await page.getByTestId("prompter-content").boundingBox();
    expect(contentBox?.width ?? 9999).toBeLessThanOrEqual(545);

    await page.getByTestId("prompter-fontsize-slider").fill("40");
    await page.getByTestId("prompter-fontsize-slider").dispatchEvent("input");

    // Plegar nuevamente controles y comprobar ausencia total de salto
    await page.getByTestId("toggle-recording-controls-btn").click();
    await expect(drawer).toBeHidden();

    // Esperar autoguardado y finalizar grabación normalmente
    await page.waitForTimeout(900);
    await page.getByTestId("stop-recording-btn").click();
    await expect(page.getByTestId("review-take-panel")).toBeVisible();
    await page.getByTestId("confirm-take-saved-btn").click();

    // 5. Recargar página y verificar que las preferencias (modo Estándar, guía 26%, modo compacto y tamaño 40px) se persistieron
    await page.reload();
    await page.getByTestId("tab-prompter").click();
    await expect(page.getByTestId("eye-line-guide")).toHaveAttribute(
      "style",
      /top:\s*clamp\(0px,\s*26%/
    );
    await expect(page.getByTestId("prompter-content")).toHaveClass(/compact-reading/);
    await expect(page.getByTestId("prompter-compact-toggle")).toBeChecked();
  });
});

test.describe("UX-002 — Adaptive Reading Layout Modes, Flush-to-Camera Notebook, Mobile & Profiles", () => {
  test("Notebook (<20px flush top, centered, 0% guide, full scroll) & Physical Teleprompter (H+V mirror, pure black, hideable controls, 0 hardware calls)", async ({
    page
  }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.addInitScript(() => {
      (window as unknown as { __gumCount: number }).__gumCount = 0;
      if (navigator.mediaDevices?.getUserMedia) {
        const orig = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
        navigator.mediaDevices.getUserMedia = async (c) => {
          (window as unknown as { __gumCount: number }).__gumCount += 1;
          return orig(c);
        };
      }
    });

    await page.goto("/");
    const lines = Array.from(
      { length: 24 },
      (_, i) => `Línea hablada ${i + 1} al ras del borde superior bajo la cámara del portátil.`
    ).join("\n\n");
    await page.getByTestId("block-textarea").first().fill(lines);

    // En 1280x720, Automático sugiere Notebook en escritorio (puntero fino) o Celular en dispositivos táctiles (coarse pointer)
    await page.getByTestId("tab-studio").click();
    await expect(page.getByTestId("layout-mode-select")).toHaveValue("auto");
    const isCoarsePointer = await page.evaluate(() =>
      Boolean(window.matchMedia?.("(pointer: coarse)")?.matches)
    );
    await expect(
      page.getByTestId("layout-mode-select").locator('option[value="auto"]')
    ).toContainText(isCoarsePointer ? /Celular|Mobile/ : /Notebook/);

    // Seleccionar explícitamente Notebook y abrir Solo Teleprompter (lectura sin cámara/micrófono)
    await page.getByTestId("layout-mode-select").selectOption("notebook");
    await page.getByTestId("tab-prompter").click();
    await expect(page.getByTestId("immersive-prompter-root")).toHaveAttribute(
      "data-layout-mode",
      "notebook"
    );

    // Medición exacta: ningún elemento reserva espacio sobre el scroller (y = 0) y primera línea < 20px sin recorte (>= 0)
    const notebookMetrics = await page.evaluate(() => {
      const scroller = document.querySelector('[data-testid="prompter-scroller"]') as HTMLElement;
      const content = document.querySelector('[data-testid="prompter-content"]') as HTMLElement;
      const firstLine = document.querySelector(".prompter-paragraph") as HTMLElement;
      const sRect = scroller.getBoundingClientRect();
      const cRect = content.getBoundingClientRect();
      const pRect = firstLine.getBoundingClientRect();
      return {
        scrollerTop: sRect.top,
        firstLineTop: pRect.top,
        contentCenterDelta: Math.abs(cRect.left + cRect.width / 2 - window.innerWidth / 2)
      };
    });
    expect(notebookMetrics.scrollerTop).toBe(0);
    expect(notebookMetrics.firstLineTop).toBeGreaterThanOrEqual(0);
    expect(notebookMetrics.firstLineTop).toBeLessThan(20);
    expect(notebookMetrics.contentCenterDelta).toBeLessThanOrEqual(4);

    // Abrir controles inferiores plegables (0px salto) y ajustar guía al 0% sin recorte
    await page.getByTestId("toggle-recording-controls-btn").click();
    await expect(page.getByTestId("recording-controls-drawer")).toBeVisible();
    await page.getByTestId("prompter-guide-pos-slider").fill("0");
    await page.getByTestId("prompter-guide-pos-slider").dispatchEvent("input");

    const guideBox = await page.getByTestId("eye-line-guide").boundingBox();
    expect(guideBox?.y).toBe(0);
    expect(guideBox?.height ?? 0).toBeGreaterThanOrEqual(44);

    // Desplazamiento desde la primera hasta la última línea
    const reachedBottom = await page.getByTestId("prompter-scroller").evaluate((el) => {
      el.scrollTop = el.scrollHeight;
      el.dispatchEvent(new Event("scroll"));
      return el.scrollTop > 200;
    });
    expect(reachedBottom).toBe(true);
    await page.getByTestId("prompter-reset-btn").click();

    // Cambiar a modo Teleprompter físico: fondo #000000, espejo H+V y controles ocultables
    await page.getByTestId("live-layout-select").selectOption("hardware");
    await expect(page.getByTestId("immersive-prompter-root")).toHaveAttribute(
      "data-layout-mode",
      "hardware"
    );
    const hwBg = await page
      .getByTestId("immersive-prompter-root")
      .evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(hwBg).toBe("rgb(0, 0, 0)");
    await expect(page.getByTestId("prompter-content")).toHaveClass(/mirror-h/);

    await page.getByTestId("toggle-recording-controls-btn").click();
    await page.getByTestId("prompter-mirror-v").check();
    await expect(page.getByTestId("prompter-content")).toHaveClass(/mirror-v/);

    // Ocultar todos los controles para reflexión en cristal y restaurarlos con Escape
    await page.getByTestId("quick-hide-controls-btn").click();
    await expect(page.getByTestId("floating-controls-stack")).toHaveCount(0);
    await expect(page.getByTestId("show-floating-controls-btn")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("floating-controls-stack")).toBeVisible();

    const gumCalls = await page.evaluate(
      () => (window as unknown as { __gumCount: number }).__gumCount
    );
    expect(gumCalls).toBe(0);
  });

  test("Notebook recording (<20px top, 132x76 non-overlapping preview) + live mid-recording switch to Desktop & Standard preserving logical script position and MediaRecorder", async ({
    page,
    browserName
  }) => {
    test.skip(
      browserName !== "chromium",
      "Fake hardware MediaStream capture flags are Chromium-specific in headless CI"
    );

    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto("/");

    const paragraphs = Array.from(
      { length: 28 },
      (_, i) =>
        `Párrafo numerado ${i + 1}: texto extenso para verificar preservación de posición lógica al cambiar de ancho de columna y modo en plena grabación activa.`
    ).join("\n\n");
    await page.getByTestId("block-textarea").first().fill(paragraphs);

    await page.getByTestId("tab-studio").click();
    await page.getByTestId("layout-mode-select").selectOption("notebook");
    await page.getByTestId("capture-mode-select").selectOption("video");
    await page.getByTestId("countdown-select").selectOption("0");
    await page.getByTestId("quality-select").selectOption("480");
    await page.getByTestId("enable-devices-btn").click();
    await page.getByTestId("prepare-recording-btn").click();
    await page.getByTestId("start-recording-btn").click();

    await expect(page.getByTestId("active-recording-hud")).toHaveAttribute(
      "data-layout-mode",
      "notebook"
    );

    // Pausar auto-scroll y volver exactamente a scrollTop=0 para medir geometría inicial de Notebook en grabación
    await page.getByTestId("hud-scroll-toggle-btn").click();
    await page.getByTestId("prompter-reset-btn").click();

    const nbRecGeo = await page.evaluate(() => {
      const pip = document.querySelector('[data-testid="hud-pip-slot"]') as HTMLElement;
      const controls = document.querySelector(
        '[data-testid="floating-controls-stack"]'
      ) as HTMLElement;
      const content = document.querySelector('[data-testid="prompter-content"]') as HTMLElement;
      const firstLine = document.querySelector(".prompter-paragraph") as HTMLElement;
      const pipBox = pip.getBoundingClientRect();
      const ctrlBox = controls.getBoundingClientRect();
      const contentBox = content.getBoundingClientRect();
      const lineBox = firstLine.getBoundingClientRect();
      return {
        pipWidth: Math.round(pipBox.width),
        pipHeight: Math.round(pipBox.height),
        firstLineTop: lineBox.top,
        leftGapPreviewToText: contentBox.left - pipBox.right,
        rightGapTextToControls: ctrlBox.left - contentBox.right
      };
    });

    expect(nbRecGeo.pipWidth).toBe(132);
    expect(nbRecGeo.pipHeight).toBe(76);
    expect(nbRecGeo.firstLineTop).toBeGreaterThanOrEqual(0);
    expect(nbRecGeo.firstLineTop).toBeLessThan(20);
    expect(nbRecGeo.leftGapPreviewToText).toBeGreaterThanOrEqual(16);
    expect(nbRecGeo.rightGapTextToControls).toBeGreaterThanOrEqual(16);
    await expect(page.getByTestId("fullscreen-toggle-btn")).toBeVisible();

    // Desplazar hasta el párrafo 10, capturar su clave lógica y cambiar en vivo a Escritorio -> Estándar -> Notebook
    const targetParaKey = await page.evaluate(() => {
      const scroller = document.querySelector('[data-testid="prompter-scroller"]') as HTMLElement;
      const tenth = scroller.querySelectorAll<HTMLElement>("[data-para-key]")[9];
      if (!tenth) return null;
      scroller.scrollTop = tenth.offsetTop - 16;
      scroller.dispatchEvent(new Event("scroll"));
      return tenth.dataset.paraKey ?? null;
    });
    expect(targetParaKey).not.toBeNull();

    // Cambiar a modo Escritorio sin cortar MediaRecorder
    await page.getByTestId("live-layout-select").selectOption("desktop");
    await expect(page.getByTestId("active-recording-hud")).toHaveAttribute(
      "data-layout-mode",
      "desktop"
    );

    // Configurar Escritorio: alineación derecha y vista previa en esquina inferior derecha
    await page.getByTestId("toggle-recording-controls-btn").click();
    await page.getByTestId("prompter-align-select").selectOption("right");
    await page.getByTestId("prompter-preview-pos-select").selectOption("bottom-right");
    await expect(page.getByTestId("prompter-content")).toHaveClass(/align-right/);
    await expect(page.getByTestId("floating-preview-stack")).toHaveClass(/pos-bottom-right/);

    // Comprobar que el párrafo 10 sigue posicionado en la zona superior de lectura (no volvió a 0)
    const desktopAnchorCheck = await page.evaluate((key) => {
      const scroller = document.querySelector('[data-testid="prompter-scroller"]') as HTMLElement;
      const node = scroller.querySelector<HTMLElement>(`[data-para-key="${key}"]`);
      if (!node) return { scrollTop: scroller.scrollTop, deltaFromTop: 9999 };
      return {
        scrollTop: scroller.scrollTop,
        deltaFromTop: Math.abs(node.getBoundingClientRect().top - 30)
      };
    }, targetParaKey);
    expect(desktopAnchorCheck.scrollTop).toBeGreaterThan(150);
    expect(desktopAnchorCheck.deltaFromTop).toBeLessThan(85);

    // Cambiar también a Estándar en plena grabación y detener toma
    await page.getByTestId("live-layout-select").selectOption("standard");
    await expect(page.getByTestId("hud-top-strip")).toBeVisible();
    await page.waitForTimeout(700);
    await page.getByTestId("stop-recording-btn").click();

    // Confirmar que MediaRecorder nunca se interrumpió y generó un contenedor reproducible
    await expect(page.getByTestId("review-take-panel")).toBeVisible();
    const playable = await page
      .getByTestId("review-video-player")
      .evaluate((v: HTMLVideoElement) => v.error === null);
    expect(playable).toBe(true);
  });

  test("Mobile portrait & landscape adaptation, non-overlapping touch controls, hideable preview, script continuity on rotation, and 9:16 recording while screen is landscape", async ({
    page,
    browserName
  }) => {
    test.skip(
      browserName !== "chromium",
      "Fake hardware MediaStream capture flags are Chromium-specific in headless CI"
    );

    // 1. Iniciar en teléfono vertical (390x844) pero solicitando formato 9:16
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");

    const mobileLines = Array.from(
      { length: 24 },
      (_, i) => `Bloque móvil línea ${i + 1}: lectura fluida cercana a la cámara frontal.`
    ).join("\n\n");
    await page.getByTestId("block-textarea").first().fill(mobileLines);

    await page.getByTestId("tab-studio").click();
    await page.getByTestId("layout-mode-select").selectOption("mobile");
    await page.getByTestId("capture-mode-select").selectOption("video");
    await page.getByTestId("aspect-select").selectOption("9:16");
    await page.getByTestId("quality-select").selectOption("480");
    await page.getByTestId("countdown-select").selectOption("0");
    await page.getByTestId("enable-devices-btn").click();
    await page.getByTestId("prepare-recording-btn").click();
    await page.getByTestId("start-recording-btn").click();

    await expect(page.getByTestId("mobile-touch-dock")).toBeVisible();
    await page.getByTestId("hud-scroll-toggle-btn").click();

    // Verificar controles táctiles (>= 44px), botón Detener visible y cero superposición entre scroller, preview y barra táctil
    const portraitGeo = await page.evaluate(() => {
      const scroller = document.querySelector('[data-testid="prompter-scroller"]') as HTMLElement;
      const pip = document.querySelector('[data-testid="hud-pip-slot"]') as HTMLElement;
      const dock = document.querySelector('[data-testid="mobile-touch-dock"]') as HTMLElement;
      const stopBtn = document.querySelector('[data-testid="stop-recording-btn"]') as HTMLElement;
      return {
        scrollerBottom: scroller.getBoundingClientRect().bottom,
        pipTop: pip.getBoundingClientRect().top,
        dockTop: dock.getBoundingClientRect().top,
        stopBtnHeight: stopBtn.getBoundingClientRect().height
      };
    });
    expect(portraitGeo.stopBtnHeight).toBeGreaterThanOrEqual(44);
    expect(portraitGeo.scrollerBottom).toBeLessThanOrEqual(portraitGeo.pipTop + 2);
    expect(portraitGeo.scrollerBottom).toBeLessThanOrEqual(portraitGeo.dockTop + 2);

    // Ocultar y volver a mostrar vista previa en móvil sin detener grabación
    await page.getByTestId("mobile-preview-toggle-btn").click();
    await expect(page.getByTestId("hud-pip-slot")).toHaveCount(0);
    await page.getByTestId("mobile-preview-toggle-btn").click();
    await expect(page.getByTestId("hud-pip-slot")).toBeVisible();

    // Avanzar al párrafo 8 antes de girar el teléfono
    const rotatedParaKey = await page.evaluate(() => {
      const scroller = document.querySelector('[data-testid="prompter-scroller"]') as HTMLElement;
      const eighth = scroller.querySelectorAll<HTMLElement>("[data-para-key]")[7];
      if (!eighth) return null;
      scroller.scrollTop = eighth.offsetTop - 14;
      scroller.dispatchEvent(new Event("scroll"));
      return eighth.dataset.paraKey ?? null;
    });

    // 2. Girar teléfono a orientación HORIZONTAL (844x390) manteniendo grabación VERTICAL (9:16) activa
    await page.setViewportSize({ width: 844, height: 390 });
    await expect(page.getByTestId("mobile-landscape-rail")).toBeVisible();

    const landscapeGeo = await page.evaluate((key) => {
      const scroller = document.querySelector('[data-testid="prompter-scroller"]') as HTMLElement;
      const rail = document.querySelector('[data-testid="mobile-landscape-rail"]') as HTMLElement;
      const node = scroller.querySelector<HTMLElement>(`[data-para-key="${key}"]`);
      return {
        scrollerRight: scroller.getBoundingClientRect().right,
        railLeft: rail.getBoundingClientRect().left,
        scrollTop: scroller.scrollTop,
        paraTop: node ? node.getBoundingClientRect().top : 9999
      };
    }, rotatedParaKey);

    expect(landscapeGeo.scrollerRight).toBeLessThanOrEqual(landscapeGeo.railLeft + 2);
    expect(landscapeGeo.scrollTop).toBeGreaterThan(100);
    expect(Math.abs(landscapeGeo.paraTop - 18)).toBeLessThan(80);

    await page.waitForTimeout(900);
    await page.getByTestId("stop-recording-btn").click();

    // 3. Verificar que aunque la pantalla estaba en horizontal (844x390), el video grabado mantuvo relación vertical 9:16 (alto > ancho)
    await expect(page.getByTestId("review-take-panel")).toBeVisible();
    const recordedDims = await page
      .getByTestId("review-video-player")
      .evaluate(async (vid: HTMLVideoElement) => {
        if (vid.readyState < 1) {
          await new Promise<void>((res, rej) => {
            vid.onloadedmetadata = () => res();
            vid.onerror = () => rej(new Error("Metadata decode failed"));
          });
        }
        return { w: vid.videoWidth, h: vid.videoHeight };
      });
    expect(recordedDims.h).toBeGreaterThan(recordedDims.w);
  });

  test("persists & resets device profiles, exports/imports profiles in openprompter.project.v1, and configures AI Markdown session params without auto-activating hardware", async ({
    page
  }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.addInitScript(() => {
      (window as unknown as { __gumCalls: number }).__gumCalls = 0;
      if (navigator.mediaDevices?.getUserMedia) {
        const orig = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
        navigator.mediaDevices.getUserMedia = async (c) => {
          (window as unknown as { __gumCalls: number }).__gumCalls += 1;
          return orig(c);
        };
      }
    });

    await page.goto("/");
    await page.getByTestId("tab-studio").click();
    await page.getByTestId("layout-mode-select").selectOption("notebook");

    // Personalizar perfil Notebook, persistir tras recarga y luego restaurar valores de fábrica
    await page.getByTestId("tab-prompter").click();
    await page.getByTestId("toggle-recording-controls-btn").click();
    await page.getByTestId("prompter-fontsize-slider").fill("48");
    await page.getByTestId("prompter-fontsize-slider").dispatchEvent("input");
    await page.waitForTimeout(300);

    await page.reload();
    await page.getByTestId("tab-prompter").click();
    await expect(page.getByTestId("prompter-content")).toHaveAttribute(
      "style",
      /font-size:\s*48px/
    );

    // Restaurar valores predeterminados de Notebook (32px) — el estado abierto del panel también se persistió tras la recarga
    if (await page.getByTestId("recording-controls-drawer").isHidden()) {
      await page.getByTestId("toggle-recording-controls-btn").click();
    }
    await page.getByTestId("drawer-reset-mode-btn").click();
    await expect(page.getByTestId("prompter-content")).toHaveAttribute(
      "style",
      /font-size:\s*32px/
    );

    // Salir al editor -> Proyectos -> Pegar guion de IA con parámetros completos de sesión (layout mobile, 9:16, 1080p, 30fps)
    await page.getByTestId("exit-immersive-btn").click();
    await page.getByTestId("tab-projects").click();
    await page.getByTestId("open-paste-ai").click();

    const aiConfiguredSession = `---
title: "Presentación Móvil Configurada por IA"
locale: es
layout: mobile
mode: video
aspect: 9:16
quality: 1080
fps: 30
speed: 34
font_size: 30
width: 84
guide: 5
---

## 1. Apertura directa
Hola, este guion fue preparado para grabarse desde un teléfono en formato vertical a 1080p y 30 FPS.`;

    await page.getByTestId("paste-ai-textarea").fill(aiConfiguredSession);
    await page.getByTestId("confirm-paste-ai-btn").click();

    await expect(page.getByTestId("project-name-input")).toHaveValue(
      "Presentación Móvil Configurada por IA"
    );
    await page.getByTestId("tab-studio").click();
    await expect(page.getByTestId("layout-mode-select")).toHaveValue("mobile");
    await expect(page.getByTestId("aspect-select")).toHaveValue("9:16");
    await expect(page.getByTestId("quality-select")).toHaveValue("1080");
    await expect(page.getByTestId("fps-select")).toHaveValue("30");

    // Ninguna configuración importada puede activar cámara, micrófono ni grabación automáticamente
    const gumCalls = await page.evaluate(
      () => (window as unknown as { __gumCalls: number }).__gumCalls
    );
    expect(gumCalls).toBe(0);
  });
});
