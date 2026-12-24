import path from "node:path";
import { pathToFileURL } from "node:url";
import { expect, test } from "@playwright/test";

test.describe("Phase 3 D3 — Floating Teleprompter (Document PiP + Compact Fallback, Single Engine Sync, Rehearsal & Monitor Warning)", () => {
  test("uses real native Document Picture-in-Picture when supported, keeps text camera-flush (<20px), syncs single TeleprompterEngine across speed/font/scroll, and continues scrolling while main tab is hidden in background", async ({
    page
  }, testInfo) => {
    test.skip(
      !testInfo.project.name.includes("chromium") &&
        !testInfo.project.name.includes("chrome") &&
        !testInfo.project.name.includes("msedge"),
      "Native W3C Document Picture-in-Picture API is supported on Chromium/Chrome/Edge (fallback popup is tested below across browsers)"
    );

    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto("/");

    const longDemoScript = Array.from(
      { length: 28 },
      (_, i) =>
        `Línea de demostración número ${i + 1}: manteniendo contacto visual natural cerca de la cámara mientras mostramos otra aplicación.`
    ).join("\n\n");
    await page.getByTestId("block-textarea").first().fill(longDemoScript);

    await page.getByTestId("tab-prompter").click();
    await page.getByTestId("toggle-floating-prompter-btn").click();

    // Wait for real native window.documentPictureInPicture.window to mount floating-prompter-root
    await expect
      .poll(async () =>
        page.evaluate(() => {
          const pipWin = (
            window as unknown as { documentPictureInPicture?: { window: Window | null } }
          ).documentPictureInPicture?.window;
          const root = pipWin?.document.querySelector('[data-testid="floating-prompter-root"]');
          return root?.getAttribute("data-venue") ?? null;
        })
      )
      .toBe("document-pip");

    // 1. Verify camera-flush positioning inside real Document PiP window: first spoken line starts < 20px from top edge
    const pipGeo = await page.evaluate(() => {
      const pipWin = (window as unknown as { documentPictureInPicture: { window: Window } })
        .documentPictureInPicture.window;
      const para = pipWin.document.querySelector<HTMLElement>(".prompter-paragraph");
      const venueBadge = pipWin.document.querySelector(
        '[data-testid="floating-venue-badge"]'
      )?.textContent;
      return {
        venueBadge,
        topPx: para ? para.getBoundingClientRect().top : 999,
        computedFont: para ? pipWin.getComputedStyle(para).fontSize : ""
      };
    });
    expect(pipGeo.venueBadge).toBe("Document PiP");
    expect(pipGeo.topPx).toBeGreaterThanOrEqual(0);
    expect(pipGeo.topPx).toBeLessThan(20);
    expect(pipGeo.computedFont).toBe("32px");

    // 2. Adjust font size (A+ x3 -> 38px) and speed (+ -> 32 px/s) inside Document PiP window -> verify live sync with main window!
    await page.evaluate(() => {
      const pipDoc = (window as unknown as { documentPictureInPicture: { window: Window } })
        .documentPictureInPicture.window.document;
      const fontInc = pipDoc.querySelector<HTMLButtonElement>(
        '[data-testid="floating-font-inc-btn"]'
      );
      const speedInc = pipDoc.querySelector<HTMLButtonElement>(
        '[data-testid="floating-speed-inc-btn"]'
      );
      fontInc?.click();
      fontInc?.click();
      fontInc?.click();
      speedInc?.click();
    });

    await expect(page.getByTestId("hud-font-value")).toHaveText("38px");
    await expect(page.getByTestId("hud-speed-value")).toHaveText("32 px/s");

    const updatedPipMetrics = await page.evaluate(() => {
      const pipWin = (window as unknown as { documentPictureInPicture: { window: Window } })
        .documentPictureInPicture.window;
      const para = pipWin.document.querySelector<HTMLElement>(".prompter-paragraph");
      return {
        fontVal: pipWin.document.querySelector('[data-testid="floating-font-value"]')?.textContent,
        speedVal: pipWin.document.querySelector('[data-testid="floating-speed-value"]')
          ?.textContent,
        computedFont: para ? pipWin.getComputedStyle(para).fontSize : ""
      };
    });
    expect(updatedPipMetrics).toEqual({
      fontVal: "38px",
      speedVal: "32 px/s",
      computedFont: "38px"
    });

    // 3. Start scrolling in Document PiP window while main tab is simulated as HIDDEN in background -> verify smooth scrolling continues!
    await page.evaluate(() => {
      Object.defineProperty(document, "visibilityState", {
        value: "hidden",
        configurable: true
      });
      document.dispatchEvent(new Event("visibilitychange"));
      const pipDoc = (window as unknown as { documentPictureInPicture: { window: Window } })
        .documentPictureInPicture.window.document;
      pipDoc
        .querySelector<HTMLButtonElement>('[data-testid="floating-scroll-toggle-btn"]')
        ?.click();
    });

    await page.waitForTimeout(900);

    const scrollPositions = await page.evaluate(() => {
      const pipDoc = (window as unknown as { documentPictureInPicture: { window: Window } })
        .documentPictureInPicture.window.document;
      pipDoc
        .querySelector<HTMLButtonElement>('[data-testid="floating-scroll-toggle-btn"]')
        ?.click();
      const floatScroller = pipDoc.querySelector<HTMLElement>(
        '[data-testid="floating-prompter-scroller"]'
      );
      const mainScroller = document.querySelector<HTMLElement>('[data-testid="prompter-scroller"]');
      return {
        floatingScrollTop: floatScroller ? floatScroller.scrollTop : 0,
        mainMirrorScrollTop: mainScroller ? mainScroller.scrollTop : 0
      };
    });
    expect(scrollPositions.floatingScrollTop).toBeGreaterThan(18);
    expect(scrollPositions.mainMirrorScrollTop).toBeGreaterThan(10);

    // 4. Close Document PiP window -> verify logical reading position transfers seamlessly back to main teleprompter scroller!
    await page.evaluate(() => {
      const pipDoc = (window as unknown as { documentPictureInPicture: { window: Window } })
        .documentPictureInPicture.window.document;
      pipDoc.querySelector<HTMLButtonElement>('[data-testid="floating-close-btn"]')?.click();
    });

    await expect
      .poll(async () =>
        page.evaluate(
          () =>
            (window as unknown as { documentPictureInPicture?: { window: Window | null } })
              .documentPictureInPicture?.window ?? null
        )
      )
      .toBeNull();

    const mainScrollAfterClose = await page
      .getByTestId("prompter-scroller")
      .evaluate((el) => el.scrollTop);
    expect(mainScrollAfterClose).toBeGreaterThan(10);
  });

  test("falls back to compact popup window when Document PiP is unavailable, integrates with Rehearsal Mode (0 MediaRecorder starts) & screen recording controls, and warns when monitor capture can include the floating teleprompter", async ({
    page,
    context
  }, testInfo) => {
    test.skip(
      !testInfo.project.name.includes("chromium"),
      "Synthetic screen capture + MediaRecorder test runs on Chromium"
    );

    await page.addInitScript(() => {
      // Force compact-window fallback by removing documentPictureInPicture
      Object.defineProperty(window, "documentPictureInPicture", {
        value: undefined,
        configurable: true
      });

      const w = window as unknown as {
        __recorderStarts: number;
        __nextDisplaySurface: string;
      };
      w.__recorderStarts = 0;
      w.__nextDisplaySurface = "monitor";

      const origStart = MediaRecorder.prototype.start;
      MediaRecorder.prototype.start = function (this: MediaRecorder, timeslice?: number) {
        w.__recorderStarts += 1;
        return origStart.call(this, timeslice);
      };

      navigator.mediaDevices.getDisplayMedia = async () => {
        const surface = w.__nextDisplaySurface;
        const c = document.createElement("canvas");
        c.width = 1280;
        c.height = 720;
        const ctx = c.getContext("2d");
        const paint = () => {
          if (ctx) {
            ctx.fillStyle = "#0f172a";
            ctx.fillRect(0, 0, 1280, 720);
          }
        };
        paint();
        const timer = setInterval(paint, 50);
        const stream = c.captureStream(30);
        const vt = stream.getVideoTracks()[0];
        if (vt) {
          const origSet = vt.getSettings.bind(vt);
          vt.getSettings = () => ({
            ...origSet(),
            width: 1280,
            height: 720,
            frameRate: 30,
            displaySurface: surface
          });
          vt.addEventListener("ended", () => clearInterval(timer));
        }
        return stream;
      };

      navigator.mediaDevices.getUserMedia = async (constraints?: MediaStreamConstraints) => {
        const out = new MediaStream();
        if (constraints?.video) {
          const cam = document.createElement("canvas");
          cam.width = 640;
          cam.height = 480;
          const cCtx = cam.getContext("2d");
          const timer = setInterval(() => {
            if (cCtx) {
              cCtx.fillStyle = "#22c55e";
              cCtx.fillRect(0, 0, 640, 480);
            }
          }, 50);
          const vt = cam.captureStream(30).getVideoTracks()[0];
          if (vt) {
            vt.addEventListener("ended", () => clearInterval(timer));
            out.addTrack(vt);
          }
        }
        if (constraints?.audio) {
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

    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto("/");

    const scriptLines = Array.from(
      { length: 22 },
      (_, i) =>
        `Párrafo demo ${i + 1}: probando teleprompter flotante en ventana compacta con ensayo previo y captura de pantalla.`
    ).join("\n\n");
    await page.getByTestId("block-textarea").first().fill(scriptLines);

    // 1. Select Screen + Camera + Mic in Studio Setup -> verify entire-screen warning appears
    await page.getByTestId("tab-studio").click();
    await page.getByTestId("capture-mode-select").selectOption("screen_cam");
    await page.getByTestId("countdown-select").selectOption("0");
    await expect(page.getByTestId("monitor-capture-pip-warning")).toBeVisible();

    // Activate devices with displaySurface === "monitor" -> warning stays visible
    await page.getByTestId("enable-devices-btn").click();
    await expect(page.getByTestId("prepare-recording-btn")).toBeEnabled();
    await expect(page.getByTestId("monitor-capture-pip-warning")).toBeVisible();

    // 2. Open Floating Teleprompter -> opens real compact popup window with monitor-capture warning strip!
    const [popup] = await Promise.all([
      context.waitForEvent("page"),
      page.getByTestId("toggle-floating-prompter-btn").click()
    ]);

    await expect(popup.getByTestId("floating-prompter-root")).toHaveAttribute(
      "data-venue",
      "compact-window"
    );
    await expect(popup.getByTestId("floating-monitor-capture-warning")).toBeVisible();
    await expect(popup.getByTestId("floating-snap-camera-btn")).toBeVisible();
    await expect(page.getByTestId("floating-prompter-active-banner")).toBeVisible();

    // 3. Enter Rehearsal Mode (UX-004) -> popup reflects rehearsal badge, allows rehearsing scroll/speed/font with 0 MediaRecorder starts!
    await page.getByTestId("prepare-recording-btn").click();
    await expect(page.getByTestId("rehearsal-mode-badge")).toBeVisible();
    await expect(popup.getByTestId("floating-rehearsal-badge")).toBeVisible();

    await popup.getByTestId("floating-scroll-toggle-btn").click();
    await page.waitForTimeout(450);
    await popup.getByTestId("floating-scroll-toggle-btn").click();
    await popup.getByTestId("floating-font-inc-btn").click();
    await popup.getByTestId("floating-speed-dec-btn").click();

    const startsDuringRehearsal = await page.evaluate(
      () => (window as unknown as { __recorderStarts: number }).__recorderStarts
    );
    expect(startsDuringRehearsal).toBe(0);

    // 4. Start effective recording directly from the floating teleprompter window -> verify live REC clock, then stop recording from floating window!
    await popup.getByTestId("floating-start-recording-btn").click();
    await expect(popup.getByTestId("floating-rec-clock")).toBeVisible();
    await expect(popup.getByTestId("floating-stop-recording-btn")).toBeVisible();

    await page.waitForTimeout(1200);
    await popup.getByTestId("floating-stop-recording-btn").click();

    await expect(page.getByTestId("review-take-panel")).toBeVisible();
    await expect(page.getByTestId("review-video-player")).toBeVisible();
    await page.getByTestId("confirm-take-saved-btn").click();

    // 5. Switch simulated displaySurface to "window" -> verify safe window-capture note replaces monitor warning and hides popup warning!
    await page.getByTestId("tab-studio").click();
    await page.evaluate(() => {
      (window as unknown as { __nextDisplaySurface: string }).__nextDisplaySurface = "window";
    });
    await page.getByTestId("enable-devices-btn").click();
    await expect(page.getByTestId("window-capture-pip-safe-note")).toBeVisible();
    await expect(popup.getByTestId("floating-monitor-capture-warning")).toBeHidden();

    await popup.getByTestId("floating-close-btn").click();
    await expect.poll(() => popup.isClosed()).toBe(true);
  });

  test("standalone offline librecue.html opens compact floating teleprompter over file:// with inline cloned CSS and zero external network requests", async ({
    page,
    context
  }) => {
    const standalonePath = path.resolve(process.cwd(), "apps/web/dist/standalone/librecue.html");
    const fileUrl = pathToFileURL(standalonePath).href;
    const externalRequests: string[] = [];

    context.on("request", (req) => {
      const url = req.url();
      if (
        !url.startsWith("file:") &&
        !url.startsWith("data:") &&
        !url.startsWith("blob:") &&
        !url.startsWith("about:")
      ) {
        externalRequests.push(url);
      }
    });

    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto(fileUrl);
    await page.getByTestId("tab-prompter").click();

    const [popup] = await Promise.all([
      context.waitForEvent("page"),
      page.getByTestId("toggle-floating-prompter-btn").click()
    ]);

    await expect(popup.getByTestId("floating-prompter-root")).toBeVisible();
    await popup.getByTestId("floating-font-inc-btn").click();
    await popup.getByTestId("floating-font-inc-btn").click();

    const popupCheck = await popup.evaluate(() => {
      const root = document.querySelector<HTMLElement>('[data-testid="floating-prompter-root"]');
      const para = document.querySelector<HTMLElement>(".prompter-paragraph");
      return {
        bg: root ? getComputedStyle(root).backgroundColor : "",
        fontSize: para ? getComputedStyle(para).fontSize : ""
      };
    });
    expect(popupCheck.bg).toBe("rgb(5, 8, 17)");
    expect(popupCheck.fontSize).toBe("36px");

    await popup.getByTestId("floating-close-btn").click();
    expect(externalRequests).toEqual([]);
  });
});
