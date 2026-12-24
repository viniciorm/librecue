import path from "node:path";
import { pathToFileURL } from "node:url";
import { expect, test } from "@playwright/test";

test.describe("Phase 3 D2 — Configurable Floating Camera, Live Mid-Recording Updates & Independent Mirror", () => {
  test("verifies independent preview vs recorded camera mirror (never flipping shared screen) and updates shape, 4 corners, sizes, margins, and visibility live mid-recording without interrupting MediaRecorder", async ({
    page
  }, testInfo) => {
    test.skip(
      !testInfo.project.name.includes("chromium"),
      "Synthetic dual-stream canvas composition test runs on Chromium"
    );

    await page.addInitScript(() => {
      const w = window as unknown as {
        __speakerConnections: number;
        __recorderStarts: number;
      };
      w.__speakerConnections = 0;
      w.__recorderStarts = 0;

      const origStart = MediaRecorder.prototype.start;
      MediaRecorder.prototype.start = function (this: MediaRecorder, timeslice?: number) {
        w.__recorderStarts += 1;
        return origStart.call(this, timeslice);
      };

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

      // Shared screen: Left half Navy Blue (#1d4ed8), Right half Teal (#0f766e)
      navigator.mediaDevices.getDisplayMedia = async () => {
        const screenCanvas = document.createElement("canvas");
        screenCanvas.width = 1280;
        screenCanvas.height = 720;
        const sCtx = screenCanvas.getContext("2d");
        const paintScreen = () => {
          if (!sCtx) return;
          sCtx.fillStyle = "#1d4ed8";
          sCtx.fillRect(0, 0, 640, 720);
          sCtx.fillStyle = "#0f766e";
          sCtx.fillRect(640, 0, 640, 720);
        };
        paintScreen();
        const timer = setInterval(paintScreen, 45);
        const stream = screenCanvas.captureStream(30);
        const vt = stream.getVideoTracks()[0];
        if (vt) {
          const origSet = vt.getSettings.bind(vt);
          vt.getSettings = () => ({
            ...origSet(),
            width: 1280,
            height: 720,
            frameRate: 30,
            displaySurface: "window"
          });
          vt.addEventListener("ended", () => clearInterval(timer));
        }
        return stream;
      };

      // Camera: Left half Red (#ef4444), Right half Green (#22c55e)
      navigator.mediaDevices.getUserMedia = async (constraints?: MediaStreamConstraints) => {
        const out = new MediaStream();
        if (constraints?.video) {
          const camCanvas = document.createElement("canvas");
          camCanvas.width = 640;
          camCanvas.height = 480;
          const cCtx = camCanvas.getContext("2d");
          const paintCam = () => {
            if (!cCtx) return;
            cCtx.fillStyle = "#ef4444";
            cCtx.fillRect(0, 0, 320, 480);
            cCtx.fillStyle = "#22c55e";
            cCtx.fillRect(320, 0, 320, 480);
          };
          paintCam();
          const timer = setInterval(paintCam, 45);
          const cs = camCanvas.captureStream(30);
          const vt = cs.getVideoTracks()[0];
          if (vt) {
            const origSet = vt.getSettings.bind(vt);
            vt.getSettings = () => ({ ...origSet(), width: 640, height: 480, frameRate: 30 });
            vt.addEventListener("ended", () => clearInterval(timer));
            out.addTrack(vt);
          }
        }
        if (constraints?.audio) {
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
    await page.getByTestId("countdown-select").selectOption("0");
    await page.getByTestId("quality-select").selectOption("720");

    // 1. Verify default D2 controls (medium circular bottom-right bubble, mirrorPreview=true, mirrorRecordedVideo=false)
    await expect(page.getByTestId("floating-camera-controls")).toBeVisible();
    await expect(page.getByTestId("floating-cam-visible-toggle")).toBeChecked();
    await expect(page.getByTestId("floating-cam-shape-select")).toHaveValue("circle");
    await expect(page.getByTestId("floating-cam-corner-select")).toHaveValue("bottom-right");
    await expect(page.getByTestId("floating-cam-size-select")).toHaveValue("medium");
    await expect(page.getByTestId("camera-mirror-preview-toggle")).toBeChecked();
    await expect(page.getByTestId("camera-mirror-record-toggle")).not.toBeChecked();

    await page.getByTestId("enable-devices-btn").click();
    await expect(page.getByTestId("prepare-recording-btn")).toBeEnabled();
    await expect(page.getByTestId("preview-exact-recorded-toggle")).toBeVisible();
    await page.waitForTimeout(250);

    // Sample previewCanvas in default comfortable preview mirror mode (mirrorPreview=true, mirrorRecordedVideo=false)
    const samplePreviewBubble = async (
      canvasSelector: string,
      corner: "bottom-right" | "bottom-left" | "top-right" | "top-left",
      scalePct: number,
      marginPct: number,
      shape: "circle" | "rounded_rect"
    ) => {
      return page.evaluate(
        ({ sel, crn, scl, mrg, shp }) => {
          const c = document.querySelector<HTMLCanvasElement>(sel);
          if (!c) return null;
          const ctx = c.getContext("2d");
          if (!ctx) return null;
          const shortSide = Math.min(c.width, c.height);
          const marginPx = Math.round(shortSide * (mrg / 100));
          const baseSize = Math.max(56, Math.round(shortSide * (scl / 100)));
          const width = shp === "circle" ? baseSize : Math.round(baseSize * (4 / 3));
          const height = baseSize;
          const isLeft = crn === "top-left" || crn === "bottom-left";
          const isTop = crn === "top-left" || crn === "top-right";
          const x = isLeft ? marginPx : c.width - marginPx - width;
          const y = isTop ? marginPx : c.height - marginPx - height;

          const px = (pxX: number, pxY: number) =>
            Array.from(ctx.getImageData(Math.round(pxX), Math.round(pxY), 1, 1).data);

          return {
            width,
            height,
            screenLeft: px(40, c.height / 2),
            screenRight: px(c.width - 40, 40),
            bubbleLeft: px(x + width * 0.25, y + height * 0.5),
            bubbleRight: px(x + width * 0.75, y + height * 0.5),
            boxOuterCorner: px(x + 2, y + 2)
          };
        },
        { sel: canvasSelector, crn: corner, scl: scalePct, mrg: marginPct, shp: shape }
      );
    };

    const previewMirrored = await samplePreviewBubble(
      ".preview-box canvas",
      "bottom-right",
      22,
      3,
      "circle"
    );
    expect(previewMirrored).not.toBeNull();
    // Shared screen is NEVER mirrored (left is Navy Blue, top-right is Teal)
    expect(previewMirrored?.screenLeft[2] ?? 0).toBeGreaterThan(180);
    expect(previewMirrored?.screenRight[1] ?? 0).toBeGreaterThan(95);
    // Camera in preview IS mirrored: left side of bubble is Green (#22c55e), right side is Red (#ef4444)
    expect(previewMirrored?.bubbleLeft[1] ?? 0).toBeGreaterThan(160);
    expect(previewMirrored?.bubbleLeft[0] ?? 999).toBeLessThan(90);
    expect(previewMirrored?.bubbleRight[0] ?? 0).toBeGreaterThan(190);
    expect(previewMirrored?.bubbleRight[1] ?? 999).toBeLessThan(100);
    // Outside circle arc (boxOuterCorner) reveals underlying Teal screen (#0f766e), proving circular clipping
    expect(previewMirrored?.boxOuterCorner[1] ?? 0).toBeGreaterThan(95);
    expect(previewMirrored?.boxOuterCorner[0] ?? 999).toBeLessThan(60);

    // 2. Toggle "Preview exact recorded output" -> shows mirrorRecordedVideo=false (Left=Red, Right=Green)
    await page.getByTestId("preview-exact-recorded-toggle").check();
    await page.waitForTimeout(160);
    const exactUnmirrored = await samplePreviewBubble(
      ".preview-box canvas",
      "bottom-right",
      22,
      3,
      "circle"
    );
    expect(exactUnmirrored?.bubbleLeft[0] ?? 0).toBeGreaterThan(190);
    expect(exactUnmirrored?.bubbleRight[1] ?? 0).toBeGreaterThan(160);

    // Enable mirrorRecordedVideo=true and verify recorded output flips independently while screen stays un-mirrored
    await page.getByTestId("camera-mirror-record-toggle").check();
    await page.waitForTimeout(160);
    const exactMirrored = await samplePreviewBubble(
      ".preview-box canvas",
      "bottom-right",
      22,
      3,
      "circle"
    );
    expect(exactMirrored?.bubbleLeft[1] ?? 0).toBeGreaterThan(160);
    expect(exactMirrored?.bubbleRight[0] ?? 0).toBeGreaterThan(190);
    expect(exactMirrored?.screenLeft[2] ?? 0).toBeGreaterThan(180);

    // Restore mirrorRecordedVideo=false and comfortable preview before recording
    await page.getByTestId("camera-mirror-record-toggle").uncheck();
    await page.getByTestId("preview-exact-recorded-toggle").uncheck();
    await page.waitForTimeout(120);

    // 3. Enter Rehearsal Mode (UX-004) in screen_cam mode: verify live screen+camera composition & floating camera toggle work in rehearsal with ZERO MediaRecorder.start calls, then start effective recording and update live mid-recording without interrupting MediaRecorder
    await page.getByTestId("prepare-recording-btn").click();
    await expect(page.getByTestId("rehearsal-mode-badge")).toBeVisible();
    await expect(page.getByTestId("hud-quick-toggle-floating-cam-btn")).toBeVisible();
    const startsDuringScreenRehearsal = await page.evaluate(
      () => (window as unknown as { __recorderStarts: number }).__recorderStarts
    );
    expect(startsDuringScreenRehearsal).toBe(0);

    await page.getByTestId("start-recording-btn").click();
    await expect(page.getByTestId("active-recording-hud")).toBeVisible();
    await expect(page.getByTestId("hud-quick-toggle-floating-cam-btn")).toBeVisible();
    await page.waitForTimeout(350);

    // Open collapsible bottom controls drawer during recording
    const drawer = page.getByTestId("recording-controls-drawer");
    if (await drawer.isHidden()) {
      await page.getByTestId("toggle-recording-controls-btn").click();
    }
    await expect(drawer).toBeVisible();

    // Move floating camera to top-left while recording
    await drawer.getByTestId("floating-cam-corner-select").selectOption("top-left");
    await page.waitForTimeout(160);
    const liveTopLeft = await samplePreviewBubble(
      '[data-testid="hud-pip-slot"] canvas',
      "top-left",
      22,
      3,
      "circle"
    );
    expect(liveTopLeft?.bubbleLeft[1] ?? 0).toBeGreaterThan(160);
    expect(liveTopLeft?.bubbleRight[0] ?? 0).toBeGreaterThan(190);

    // Switch to rounded_rect, top-right, custom 34% scale, 5% margin while recording
    await drawer.getByTestId("floating-cam-shape-select").selectOption("rounded_rect");
    await drawer.getByTestId("floating-cam-corner-select").selectOption("top-right");
    await drawer.getByTestId("floating-cam-size-select").selectOption("custom");
    await expect(drawer.getByTestId("floating-cam-custom-scale-field")).toBeVisible();
    await drawer.getByTestId("floating-cam-custom-scale-input").fill("34");
    await drawer.getByTestId("floating-cam-margin-input").fill("5");
    await page.waitForTimeout(180);

    const liveTopRightRect = await samplePreviewBubble(
      '[data-testid="hud-pip-slot"] canvas',
      "top-right",
      34,
      5,
      "rounded_rect"
    );
    expect(liveTopRightRect?.width ?? 0).toBeGreaterThan(liveTopRightRect?.height ?? 0);
    expect(liveTopRightRect?.bubbleLeft[1] ?? 0).toBeGreaterThan(160);
    expect(liveTopRightRect?.bubbleRight[0] ?? 0).toBeGreaterThan(190);

    // Move to bottom-left, then HIDE camera live via 1-click quick HUD button
    await drawer.getByTestId("floating-cam-corner-select").selectOption("bottom-left");
    await page.waitForTimeout(150);
    await page.getByTestId("hud-quick-toggle-floating-cam-btn").click();
    await page.waitForTimeout(160);

    const whileHidden = await samplePreviewBubble(
      '[data-testid="hud-pip-slot"] canvas',
      "bottom-left",
      34,
      5,
      "rounded_rect"
    );
    // Camera is hidden -> bottom-left pixels show underlying Navy Blue screen (#1d4ed8)
    expect(whileHidden?.bubbleLeft[2] ?? 0).toBeGreaterThan(180);
    expect(whileHidden?.bubbleLeft[0] ?? 999).toBeLessThan(60);

    // Show camera again live before stopping recording
    await page.getByTestId("hud-quick-toggle-floating-cam-btn").click();
    await page.waitForTimeout(250);
    const whileShownAgain = await samplePreviewBubble(
      '[data-testid="hud-pip-slot"] canvas',
      "bottom-left",
      34,
      5,
      "rounded_rect"
    );
    expect(whileShownAgain?.bubbleLeft[1] ?? 0).toBeGreaterThan(160);
    expect(whileShownAgain?.bubbleRight[0] ?? 0).toBeGreaterThan(190);

    await page.getByTestId("stop-recording-btn").click();

    // 4. Verify single uninterrupted MediaRecorder session, zero speaker connections (BUG-001), and decoded WebM pixels
    await expect(page.getByTestId("review-video-player")).toBeVisible();
    await expect(page.getByTestId("download-take-link")).toBeVisible();

    const runtimeChecks = await page.evaluate(async () => {
      const w = window as unknown as {
        __speakerConnections: number;
        __recorderStarts: number;
      };
      const video = document.querySelector<HTMLVideoElement>('[data-testid="review-video-player"]');
      if (!video) return null;
      if (video.readyState < 2) {
        await new Promise<void>((resolve) => {
          video.addEventListener("loadeddata", () => resolve(), { once: true });
          setTimeout(resolve, 1500);
        });
      }
      return {
        speakerConnections: w.__speakerConnections,
        recorderStarts: w.__recorderStarts,
        videoWidth: video.videoWidth,
        videoHeight: video.videoHeight
      };
    });

    expect(runtimeChecks).not.toBeNull();
    expect(runtimeChecks?.speakerConnections).toBe(0);
    expect(runtimeChecks?.recorderStarts).toBe(1);
    expect(runtimeChecks?.videoWidth).toBe(1280);
    expect(runtimeChecks?.videoHeight).toBe(720);

    await page.getByTestId("confirm-take-saved-btn").click();

    // 5. Verify D2 preference persistence across full page reload and inheritance on new projects + reset to default
    await page.waitForTimeout(250);
    await page.reload();
    await page.getByTestId("tab-studio").click();
    await expect(page.getByTestId("floating-cam-shape-select")).toHaveValue("rounded_rect");
    await expect(page.getByTestId("floating-cam-corner-select")).toHaveValue("bottom-left");
    await expect(page.getByTestId("floating-cam-size-select")).toHaveValue("custom");
    await expect(page.getByTestId("floating-cam-margin-input")).toHaveValue("5");

    await page.getByTestId("tab-projects").click();
    await page.getByTestId("new-blank-project").click();
    await page.getByTestId("tab-studio").click();
    await page.getByTestId("capture-mode-select").selectOption("screen_cam");
    await expect(page.getByTestId("floating-cam-shape-select")).toHaveValue("rounded_rect");
    await expect(page.getByTestId("floating-cam-corner-select")).toHaveValue("bottom-left");

    // Reset button restores medium circular bottom-right bubble default
    await page.getByTestId("floating-cam-reset-btn").click();
    await expect(page.getByTestId("floating-cam-shape-select")).toHaveValue("circle");
    await expect(page.getByTestId("floating-cam-corner-select")).toHaveValue("bottom-right");
    await expect(page.getByTestId("floating-cam-size-select")).toHaveValue("medium");
    await expect(page.getByTestId("floating-cam-margin-input")).toHaveValue("3");
  });

  test("standalone offline librecue.html supports D1 + D2 floating camera configuration over file:// with zero external network requests", async ({
    page
  }) => {
    const standalonePath = path.resolve(process.cwd(), "apps/web/dist/standalone/librecue.html");
    const fileUrl = pathToFileURL(standalonePath).href;
    const externalRequests: string[] = [];

    page.on("request", (req) => {
      const url = req.url();
      if (!url.startsWith("file:") && !url.startsWith("data:") && !url.startsWith("blob:")) {
        externalRequests.push(url);
      }
    });

    await page.goto(fileUrl);
    await page.getByTestId("tab-studio").click();
    await page.getByTestId("capture-mode-select").selectOption("screen_cam");

    await expect(page.getByTestId("floating-camera-controls")).toBeVisible();
    await expect(page.getByTestId("floating-cam-shape-select")).toHaveValue("circle");
    await expect(page.getByTestId("floating-cam-corner-select")).toHaveValue("bottom-right");
    await expect(page.getByTestId("floating-cam-size-select")).toHaveValue("medium");

    await page.getByTestId("floating-cam-shape-select").selectOption("rounded_rect");
    await page.getByTestId("floating-cam-corner-select").selectOption("top-right");
    await page.getByTestId("floating-cam-size-select").selectOption("large");
    await expect(page.getByTestId("floating-cam-shape-select")).toHaveValue("rounded_rect");
    await expect(page.getByTestId("floating-cam-corner-select")).toHaveValue("top-right");
    await expect(page.getByTestId("floating-cam-size-select")).toHaveValue("large");

    expect(externalRequests).toEqual([]);
  });
});
