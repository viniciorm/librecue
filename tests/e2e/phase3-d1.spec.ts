import { expect, test } from "@playwright/test";

test.describe("Phase 3 D1 — Screen Recording Modes, System Audio Mixing, Diagnostics & Recovery", () => {
  test("records Screen + Camera + Microphone (with optional system audio, circular bottom-right camera bubble, honest diagnostics, and zero speaker feedback)", async ({
    page
  }, testInfo) => {
    test.skip(
      !testInfo.project.name.includes("chromium"),
      "Synthetic canvas captureStream test runs on Chromium"
    );

    await page.addInitScript(() => {
      const w = window as unknown as {
        __speakerConnections: number;
        __displayCalls: number;
        __gumCalls: Array<{ video: boolean; audio: boolean }>;
      };
      w.__speakerConnections = 0;
      w.__displayCalls = 0;
      w.__gumCalls = [];

      const origConnect = AudioNode.prototype.connect;
      AudioNode.prototype.connect = function (
        this: AudioNode,
        destination: unknown,
        ...rest: unknown[]
      ) {
        if (
          typeof AudioDestinationNode !== "undefined" &&
          destination instanceof AudioDestinationNode
        ) {
          w.__speakerConnections += 1;
        }
        return (origConnect as (...args: unknown[]) => unknown).apply(this, [
          destination,
          ...rest
        ]) as AudioNode;
      };

      navigator.mediaDevices.getDisplayMedia = async (constraints?: DisplayMediaStreamOptions) => {
        w.__displayCalls += 1;
        const screenCanvas = document.createElement("canvas");
        screenCanvas.width = 1280;
        screenCanvas.height = 720;
        const sCtx = screenCanvas.getContext("2d");
        const paintScreen = () => {
          if (!sCtx) return;
          sCtx.fillStyle = "#1d4ed8";
          sCtx.fillRect(0, 0, 1280, 720);
        };
        paintScreen();
        const timer = setInterval(paintScreen, 50);
        const stream = screenCanvas.captureStream(30);
        const vTrack = stream.getVideoTracks()[0];
        if (vTrack) {
          const origGetSettings = vTrack.getSettings.bind(vTrack);
          vTrack.getSettings = () => ({
            ...origGetSettings(),
            width: 1280,
            height: 720,
            frameRate: 30,
            displaySurface: "monitor"
          });
          vTrack.addEventListener("ended", () => clearInterval(timer));
        }

        if (constraints?.audio) {
          const ac = new AudioContext();
          const osc = ac.createOscillator();
          const dest = ac.createMediaStreamDestination();
          osc.frequency.value = 330;
          osc.connect(dest);
          osc.start();
          const aTrack = dest.stream.getAudioTracks()[0];
          if (aTrack) stream.addTrack(aTrack);
        }
        return stream;
      };

      navigator.mediaDevices.getUserMedia = async (constraints?: MediaStreamConstraints) => {
        const wantVideo = Boolean(constraints?.video);
        const wantAudio = Boolean(constraints?.audio);
        w.__gumCalls.push({ video: wantVideo, audio: wantAudio });
        const out = new MediaStream();

        if (wantVideo) {
          const camCanvas = document.createElement("canvas");
          camCanvas.width = 640;
          camCanvas.height = 480;
          const cCtx = camCanvas.getContext("2d");
          const paintCam = () => {
            if (!cCtx) return;
            cCtx.fillStyle = "#ef4444";
            cCtx.fillRect(0, 0, 640, 480);
          };
          paintCam();
          const timer = setInterval(paintCam, 50);
          const cs = camCanvas.captureStream(30);
          const vt = cs.getVideoTracks()[0];
          if (vt) {
            const origSet = vt.getSettings.bind(vt);
            vt.getSettings = () => ({ ...origSet(), width: 640, height: 480, frameRate: 30 });
            vt.addEventListener("ended", () => clearInterval(timer));
            out.addTrack(vt);
          }
        }

        if (wantAudio) {
          const ac = new AudioContext();
          const osc = ac.createOscillator();
          const dest = ac.createMediaStreamDestination();
          osc.frequency.value = 440;
          osc.connect(dest);
          osc.start();
          const at = dest.stream.getAudioTracks()[0];
          if (at) out.addTrack(at);
        }
        return out;
      };
    });

    await page.goto("/");
    await page.getByTestId("tab-studio").click();
    await page.getByTestId("capture-mode-select").selectOption("screen_cam");
    await page.getByTestId("system-audio-toggle").check();
    await page.getByTestId("countdown-select").selectOption("0");
    await page.getByTestId("quality-select").selectOption("720");

    await page.getByTestId("enable-devices-btn").click();
    await expect(page.getByTestId("prepare-recording-btn")).toBeEnabled();

    await expect(page.getByTestId("diag-sensor")).toContainText("1280 × 720 px");
    await expect(page.getByTestId("diag-sensor")).toContainText("[monitor]");
    await expect(page.getByTestId("diag-overlay-camera")).toContainText("640 × 480 px");
    await expect(page.getByTestId("diag-system-audio")).toBeVisible();
    await expect(page.getByTestId("diag-background-fps-note")).toBeVisible();

    await page.waitForTimeout(250);
    const pixelSample = await page.evaluate(() => {
      const c = document.querySelector<HTMLCanvasElement>(".preview-box canvas");
      if (!c) return null;
      const ctx = c.getContext("2d");
      if (!ctx) return null;
      const topLeft = Array.from(ctx.getImageData(40, 40, 1, 1).data);
      const diameter = Math.max(88, Math.round(Math.min(c.width, c.height) * 0.22));
      const margin = Math.max(16, Math.round(Math.min(c.width, c.height) * 0.028));
      const bubbleCx = Math.round(c.width - margin - diameter / 2);
      const bubbleCy = Math.round(c.height - margin - diameter / 2);
      const bubbleCenter = Array.from(ctx.getImageData(bubbleCx, bubbleCy, 1, 1).data);
      return { topLeft, bubbleCenter };
    });
    expect(pixelSample).not.toBeNull();
    expect(pixelSample?.topLeft[2] ?? 0).toBeGreaterThan(180);
    expect(pixelSample?.topLeft[0] ?? 999).toBeLessThan(60);
    expect(pixelSample?.bubbleCenter[0] ?? 0).toBeGreaterThan(200);
    expect(pixelSample?.bubbleCenter[2] ?? 999).toBeLessThan(100);

    await page.getByTestId("prepare-recording-btn").click();
    await expect(page.getByTestId("rehearsal-mode-badge")).toBeVisible();
    await page.getByTestId("start-recording-btn").click();
    await page.waitForTimeout(1300);
    await page.getByTestId("stop-recording-btn").click();

    await expect(page.getByTestId("download-take-link")).toBeVisible();
    await expect(page.getByTestId("review-video-player")).toBeVisible();
    await expect(page.getByTestId("take-file-info")).toContainText("-screen_cam-16x9-");
    const speakerConns = await page.evaluate(
      () => (window as unknown as { __speakerConnections: number }).__speakerConnections
    );
    expect(speakerConns).toBe(0);

    // Confirm saved workflow so take guard protects unsaved takes until user confirms
    await page.getByTestId("confirm-take-saved-btn").click();
    await expect(page.getByTestId("take-saved-confirmed-badge")).toBeVisible();
  });

  test("records Screen + Mic (0 camera calls) & Screen Only (0 getUserMedia calls), and finalizes take safely when native Stop Sharing fires", async ({
    page
  }, testInfo) => {
    test.skip(
      !testInfo.project.name.includes("chromium"),
      "Synthetic canvas captureStream test runs on Chromium"
    );

    await page.addInitScript(() => {
      const w = window as unknown as {
        __gumCalls: Array<{ video: boolean; audio: boolean }>;
        __triggerNativeStopSharing?: () => void;
      };
      w.__gumCalls = [];

      navigator.mediaDevices.getDisplayMedia = async () => {
        const c = document.createElement("canvas");
        c.width = 1280;
        c.height = 720;
        const ctx = c.getContext("2d");
        if (ctx) {
          ctx.fillStyle = "#0f766e";
          ctx.fillRect(0, 0, 1280, 720);
        }
        const timer = setInterval(() => {
          if (ctx) ctx.fillRect(0, 0, 1280, 720);
        }, 60);
        const stream = c.captureStream(30);
        const vt = stream.getVideoTracks()[0];
        w.__triggerNativeStopSharing = () => {
          clearInterval(timer);
          if (vt) {
            vt.stop();
            vt.dispatchEvent(new Event("ended"));
          }
        };
        return stream;
      };

      navigator.mediaDevices.getUserMedia = async (constraints?: MediaStreamConstraints) => {
        const wantVideo = Boolean(constraints?.video);
        const wantAudio = Boolean(constraints?.audio);
        w.__gumCalls.push({ video: wantVideo, audio: wantAudio });
        const out = new MediaStream();
        if (wantAudio) {
          const ac = new AudioContext();
          const osc = ac.createOscillator();
          const dest = ac.createMediaStreamDestination();
          osc.connect(dest);
          osc.start();
          const at = dest.stream.getAudioTracks()[0];
          if (at) out.addTrack(at);
        }
        return out;
      };
    });

    await page.goto("/");
    await page.getByTestId("tab-studio").click();

    await page.getByTestId("capture-mode-select").selectOption("screen_only");
    await page.getByTestId("countdown-select").selectOption("0");
    await page.getByTestId("enable-devices-btn").click();
    await expect(page.getByTestId("prepare-recording-btn")).toBeEnabled();

    let gumCalls = await page.evaluate(
      () =>
        (window as unknown as { __gumCalls: Array<{ video: boolean; audio: boolean }> }).__gumCalls
    );
    expect(gumCalls).toEqual([]);

    await page.getByTestId("release-devices-btn").click();

    await page.getByTestId("capture-mode-select").selectOption("screen_mic");
    await page.getByTestId("enable-devices-btn").click();
    await expect(page.getByTestId("prepare-recording-btn")).toBeEnabled();

    gumCalls = await page.evaluate(
      () =>
        (window as unknown as { __gumCalls: Array<{ video: boolean; audio: boolean }> }).__gumCalls
    );
    expect(gumCalls).toEqual([{ video: false, audio: true }]);

    await page.getByTestId("prepare-recording-btn").click();
    await expect(page.getByTestId("rehearsal-mode-badge")).toBeVisible();
    await page.getByTestId("start-recording-btn").click();
    await page.waitForTimeout(1200);

    await page.evaluate(() => {
      (
        window as unknown as { __triggerNativeStopSharing?: () => void }
      ).__triggerNativeStopSharing?.();
    });

    await expect(page.getByTestId("download-take-link")).toBeVisible();
    await expect(page.getByTestId("review-video-player")).toBeVisible();
    await expect(page.getByTestId("take-file-info")).toContainText("-screen_mic-");

    // Verify interrupted screen-recording recovery across abrupt page reload
    await page.getByTestId("confirm-take-saved-btn").click();
    await page.getByTestId("tab-studio").click();
    await page.getByTestId("enable-devices-btn").click();
    await expect(page.getByTestId("prepare-recording-btn")).toBeEnabled();
    await page.getByTestId("prepare-recording-btn").click();
    await page.getByTestId("start-recording-btn").click();
    await page.waitForTimeout(1400);

    await page.reload();
    await expect(page.getByTestId("recovery-banner")).toBeVisible();
    await expect(page.getByTestId("review-video-player")).toBeVisible();
    await expect(page.getByTestId("download-take-link")).toBeVisible();
  });

  test("handles browsers without getDisplayMedia gracefully without blocking Teleprompter Only mode", async ({
    page
  }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator.mediaDevices, "getDisplayMedia", {
        value: undefined,
        configurable: true
      });
    });

    await page.goto("/");
    await page.getByTestId("tab-studio").click();
    await page.getByTestId("capture-mode-select").selectOption("screen_only");
    await page.getByTestId("enable-devices-btn").click();

    await expect(page.getByTestId("media-error-banner")).toBeVisible();
    await page.getByTestId("tab-prompter").click();
    await expect(page.getByTestId("prompter-scroller")).toBeVisible();
  });
});
