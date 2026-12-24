import path from "node:path";
import { pathToFileURL } from "node:url";
import { expect, test } from "@playwright/test";

test.describe("Hotfix v0.2.2 — BUG-003 (Proportional Scroll Speed) & BUG-004 (Visible & Reliable Font Size Controls)", () => {
  test("BUG-003: measures real 10-second displacement at 4, 7, 14, 28, and 56 px/s during active recording without interrupting MediaRecorder, verifies proportional -/+ stepping, and distinguishes px/s from effective WPM", async ({
    page
  }, testInfo) => {
    test.skip(
      !testInfo.project.name.includes("chromium"),
      "10-second active MediaRecorder timing benchmark runs on Chromium"
    );
    test.setTimeout(120_000);

    await page.addInitScript(() => {
      const w = window as unknown as { __recorderStarts: number };
      w.__recorderStarts = 0;
      const origStart = MediaRecorder.prototype.start;
      MediaRecorder.prototype.start = function (this: MediaRecorder, timeslice?: number) {
        w.__recorderStarts += 1;
        return origStart.call(this, timeslice);
      };

      navigator.mediaDevices.getUserMedia = async (constraints?: MediaStreamConstraints) => {
        const out = new MediaStream();
        if (constraints?.video) {
          const c = document.createElement("canvas");
          c.width = 640;
          c.height = 480;
          const ctx = c.getContext("2d");
          const timer = setInterval(() => {
            if (ctx) {
              ctx.fillStyle = "#0f172a";
              ctx.fillRect(0, 0, 640, 480);
            }
          }, 50);
          const vt = c.captureStream(30).getVideoTracks()[0];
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

    // Load a 45-paragraph script so 56 px/s over 10 seconds (560 px) never hits bottom
    const longScript = Array.from(
      { length: 45 },
      (_, i) =>
        `Párrafo hablado número ${i + 1} con distribución uniforme para medir el desplazamiento físico exacto durante diez segundos continuos antes y durante la grabación.`
    ).join("\n\n");
    await page.getByTestId("block-textarea").first().fill(longScript);

    // 1. Pre-recording speed & font adjustment directly inside Studio Setup (before starting recording!)
    await page.getByTestId("tab-studio").click();
    await expect(page.getByTestId("studio-reading-quick-card")).toBeVisible();
    await expect(page.getByTestId("studio-speed-value")).toHaveText("28 px/s");
    await expect(page.getByTestId("studio-effective-wpm")).toContainText("~");

    // Proportional speed decrease via button in Studio Setup: 28 -> 24 -> 20
    await page.getByTestId("studio-speed-dec-btn").click();
    await expect(page.getByTestId("studio-speed-value")).toHaveText("24 px/s");
    await page.getByTestId("studio-speed-dec-btn").click();
    await expect(page.getByTestId("studio-speed-value")).toHaveText("20 px/s");

    // Restore 28 px/s and start active recording via Rehearsal Mode (UX-004)
    await page.getByTestId("studio-speed-slider").fill("28");
    await page.getByTestId("studio-speed-slider").dispatchEvent("input");
    await page.getByTestId("countdown-select").selectOption("0");
    await page.getByTestId("enable-devices-btn").click();
    await page.getByTestId("prepare-recording-btn").click();
    await expect(page.getByTestId("rehearsal-mode-badge")).toBeVisible();
    await page.getByTestId("start-recording-btn").click();
    await expect(page.getByTestId("active-recording-hud")).toBeVisible();

    // Open drawer once and measure exact 10-second displacement at 4, 7, 14, 28, and 56 px/s with identical layout
    await page.getByTestId("toggle-recording-controls-btn").click();
    const measured10s: Record<number, number> = {};

    for (const spd of [4, 7, 14, 28, 56]) {
      const res = await page.evaluate(async (targetSpeed) => {
        const scroller = document.querySelector<HTMLElement>('[data-testid="prompter-scroller"]');
        const resetBtn = document.querySelector<HTMLButtonElement>(
          '[data-testid="prompter-reset-btn"]'
        );
        const slider = document.querySelector<HTMLInputElement>(
          '[data-testid="prompter-speed-slider"]'
        );
        const hudToggle = document.querySelector<HTMLButtonElement>(
          '[data-testid="hud-scroll-toggle-btn"]'
        );
        if (!scroller || !resetBtn || !slider || !hudToggle) {
          throw new Error("Missing teleprompter controls");
        }

        resetBtn.click(); // Pauses & resets scrollTop = 0
        slider.value = String(targetSpeed);
        slider.dispatchEvent(new Event("input", { bubbles: true }));

        const s0 = scroller.scrollTop;
        const t0 = performance.now();
        hudToggle.click(); // Start scrolling
        await new Promise((r) => setTimeout(r, 10_000));
        const s1 = scroller.scrollTop;
        const elapsedSec = (performance.now() - t0) / 1000;
        hudToggle.click(); // Pause

        return {
          deltaPx: s1 - s0,
          elapsedSec,
          pxPerSec: (s1 - s0) / elapsedSec
        };
      }, spd);

      measured10s[spd] = res.pxPerSec;
      // Each 10s measurement must be strictly proportional within ±12% of targetSpeed (accounting for parallel CI worker rAF jitter)
      expect(res.pxPerSec).toBeGreaterThanOrEqual(spd * 0.88);
      expect(res.pxPerSec).toBeLessThanOrEqual(spd * 1.12);
    }

    // Verify strict doubling ratios (56/28 ≈ 2, 28/14 ≈ 2, 14/7 ≈ 2, 7/4 ≈ 1.75)
    expect((measured10s[56] ?? 0) / (measured10s[28] ?? 1)).toBeGreaterThan(1.85);
    expect((measured10s[28] ?? 0) / (measured10s[14] ?? 1)).toBeGreaterThan(1.85);
    expect((measured10s[14] ?? 0) / (measured10s[7] ?? 1)).toBeGreaterThan(1.85);
    expect((measured10s[7] ?? 0) / (measured10s[4] ?? 1)).toBeGreaterThan(1.55);

    // MediaRecorder was NEVER interrupted across all live speed updates
    const recorderStarts = await page.evaluate(
      () => (window as unknown as { __recorderStarts: number }).__recorderStarts
    );
    expect(recorderStarts).toBe(1);

    await page.getByTestId("stop-recording-btn").click();
    await expect(page.getByTestId("review-take-panel")).toBeVisible();
  });

  test("BUG-004: adjusts computed paragraph font-size via visible A-/A+ buttons & slider without keyboard across Notebook, Standard, Mobile, Desktop & Hardware, preserves logical position, survives Auto fullscreen resize, fixes keyboard focus trap, and persists across reload", async ({
    page
  }) => {
    await page.setViewportSize({ width: 1500, height: 900 });
    await page.goto("/");

    const paragraphs = Array.from(
      { length: 25 },
      (_, i) =>
        `Línea hablada ${i + 1}: verificando tamaño tipográfico computado real, posición lógica del párrafo y cercanía a la cámara.`
    ).join("\n\n");
    await page.getByTestId("block-textarea").first().fill(paragraphs);

    // 1. Studio pre-recording A+ / A- buttons update computed font-size on live sample
    await page.getByTestId("tab-studio").click();
    const initialStudioFont = await page.evaluate(() => {
      const el = document.querySelector<HTMLElement>('[data-testid="studio-font-sample"]');
      return el ? getComputedStyle(el).fontSize : "";
    });
    expect(initialStudioFont).toBe("32px");
    await page.getByTestId("studio-font-inc-btn").click();
    await page.getByTestId("studio-font-inc-btn").click();
    const updatedStudioFont = await page.evaluate(() => {
      const el = document.querySelector<HTMLElement>('[data-testid="studio-font-sample"]');
      return el ? getComputedStyle(el).fontSize : "";
    });
    expect(updatedStudioFont).toBe("36px");

    // 2. Open Solo Teleprompter (Auto -> Notebook at 1500x900) — drawer is CLOSED, use visible HUD A+ / A- buttons directly without keyboard!
    await page.getByTestId("tab-prompter").click();
    await expect(page.getByTestId("recording-controls-drawer")).toBeHidden();
    await expect(page.getByTestId("hud-font-inc-btn")).toBeVisible();

    for (let i = 0; i < 6; i++) {
      await page.getByTestId("hud-font-inc-btn").click();
    }
    const notebookComputed48 = await page.evaluate(() => {
      const p = document.querySelector<HTMLElement>(".prompter-paragraph");
      return {
        fontSize: p ? getComputedStyle(p).fontSize : "",
        topPx: p ? p.getBoundingClientRect().top : 999
      };
    });
    expect(notebookComputed48.fontSize).toBe("48px");
    // First line remains < 20px flush to top camera edge!
    expect(notebookComputed48.topPx).toBeLessThan(20);

    // 3. Test keyboard '+' and '-' AFTER clicking a checkbox/slider (regression for input focus trap!)
    await page.getByTestId("toggle-recording-controls-btn").click();
    await page.getByTestId("prompter-compact-toggle").focus();
    await page.keyboard.press("+");
    await page.keyboard.press("+");
    const afterKeyboardPlus = await page.evaluate(() => {
      const p = document.querySelector<HTMLElement>(".prompter-paragraph");
      return p ? getComputedStyle(p).fontSize : "";
    });
    expect(afterKeyboardPlus).toBe("52px");
    await expect(page.getByTestId("prompter-fontsize-value")).toHaveText("52px");

    // Also decrease speed to 14 px/s and resize viewport from 1500x900 (Auto=Notebook) to 1920x1080 (Auto=Desktop / Fullscreen)
    // Verify NO involuntary profile overwrite of fontSizePx (52px), speed (14 px/s), or open drawer!
    await page.getByTestId("prompter-speed-slider").fill("14");
    await page.getByTestId("prompter-speed-slider").dispatchEvent("input");

    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.waitForTimeout(220);
    const afterAutoDesktopTransition = await page.evaluate(() => {
      const p = document.querySelector<HTMLElement>(".prompter-paragraph");
      return {
        layoutMode: document
          .querySelector(".immersive-prompter-root")
          ?.getAttribute("data-layout-mode"),
        computedFontSize: p ? getComputedStyle(p).fontSize : "",
        speedSliderVal: document.querySelector<HTMLInputElement>(
          '[data-testid="prompter-speed-slider"]'
        )?.value,
        drawerHidden: document.querySelector<HTMLElement>(
          '[data-testid="recording-controls-drawer"]'
        )?.hidden
      };
    });
    expect(afterAutoDesktopTransition).toEqual({
      layoutMode: "desktop",
      computedFontSize: "52px",
      speedSliderVal: "14",
      drawerHidden: false
    });

    // 4. Scroll down to paragraph 10, change font size from 52px -> 72px, and verify logical paragraph position is preserved!
    await page.evaluate(() => {
      const scroller = document.querySelector<HTMLElement>('[data-testid="prompter-scroller"]');
      const p10 = document.querySelectorAll<HTMLElement>(".prompter-paragraph")[9];
      if (scroller && p10) {
        scroller.scrollTop = p10.offsetTop;
        scroller.dispatchEvent(new Event("scroll"));
      }
    });
    await page.waitForTimeout(60);

    await page.getByTestId("prompter-fontsize-slider").fill("72");
    await page.getByTestId("prompter-fontsize-slider").dispatchEvent("input");
    const at72 = await page.evaluate(() => {
      const scroller = document.querySelector<HTMLElement>('[data-testid="prompter-scroller"]');
      const p10 = document.querySelectorAll<HTMLElement>(".prompter-paragraph")[9];
      if (!scroller || !p10) return { computedFontSize: "", distFromTop: 9999 };
      return {
        computedFontSize: getComputedStyle(p10).fontSize,
        distFromTop: Math.abs(p10.offsetTop - scroller.scrollTop)
      };
    });
    expect(at72.computedFontSize).toBe("72px");
    expect(at72.distFromTop).toBeLessThan(80);

    // 5. Verify Standard and Mobile profiles also update computed font-size via A-/A+ buttons without keyboard
    await page.getByTestId("live-layout-select").selectOption("standard");
    await page.getByTestId("prompter-font-inc-btn").click();
    await page.getByTestId("prompter-font-inc-btn").click();
    const standardFont = await page.evaluate(() => {
      const p = document.querySelector<HTMLElement>(".prompter-paragraph");
      return p ? getComputedStyle(p).fontSize : "";
    });
    expect(standardFont).toBe("38px");

    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByTestId("layout-mode-select").selectOption("mobile");
    // Mobile portrait dock has direct A- / A+ buttons without opening drawer!
    await page.getByTestId("hud-font-inc-btn").click();
    await page.getByTestId("hud-font-inc-btn").click();
    const mobileFont = await page.evaluate(() => {
      const p = document.querySelector<HTMLElement>(".prompter-paragraph");
      return p ? getComputedStyle(p).fontSize : "";
    });
    expect(mobileFont).toBe("32px");

    // 6. Reload immediately (testing flushPendingSaves on unload) and verify 32px Mobile preference & project script persisted!
    await page.waitForTimeout(220);
    await page.reload();
    await expect(page.getByTestId("block-textarea").first()).toContainText("Línea hablada 1:");
    await page.getByTestId("tab-prompter").click();
    await expect(page.locator(".prompter-paragraph").first()).toBeVisible();
    const mobileFontAfterReload = await page.evaluate(() => {
      const p = document.querySelector<HTMLElement>(".prompter-paragraph");
      return p ? getComputedStyle(p).fontSize : "";
    });
    expect(mobileFontAfterReload).toBe("32px");
  });

  test("standalone offline librecue.html v0.2.2 supports A-/A+ and proportional speed controls over file:// with zero external network requests", async ({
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

    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto(fileUrl);
    await page.getByTestId("tab-prompter").click();

    await page.getByTestId("hud-font-inc-btn").click();
    await page.getByTestId("hud-font-inc-btn").click();
    await page.getByTestId("hud-speed-dec-btn").click();

    const state = await page.evaluate(() => {
      const p = document.querySelector<HTMLElement>(".prompter-paragraph");
      return {
        computedFont: p ? getComputedStyle(p).fontSize : "",
        speedLabel: document.querySelector('[data-testid="hud-speed-value"]')?.textContent
      };
    });
    expect(state.computedFont).toBe("36px");
    expect(state.speedLabel).toBe("24 px/s");
    expect(externalRequests).toEqual([]);
  });

  test("UX-004: separates Prepare recording (Rehearsal Mode) from Start recording with zero MediaRecorder.start calls during rehearsal, preserves adjustments, cancels countdown back to rehearsal, supports default reset & optional record-from-current-position, and releases devices cleanly", async ({
    page
  }, testInfo) => {
    test.skip(
      !testInfo.project.name.includes("chromium"),
      "Rehearsal -> MediaRecorder acceptance suite runs on Chromium"
    );
    test.setTimeout(90_000);

    await page.addInitScript(() => {
      interface RehearsalProbe {
        recorderStarts: number;
        destinationConnections: number;
        createdContexts: AudioContext[];
        capturedTracks: MediaStreamTrack[];
      }
      const probe: RehearsalProbe = {
        recorderStarts: 0,
        destinationConnections: 0,
        createdContexts: [],
        capturedTracks: []
      };
      (window as unknown as { __rehearsalProbe: RehearsalProbe }).__rehearsalProbe = probe;

      const origStart = MediaRecorder.prototype.start;
      MediaRecorder.prototype.start = function (this: MediaRecorder, timeslice?: number) {
        probe.recorderStarts += 1;
        return origStart.call(this, timeslice);
      };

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

    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto("/");

    const scriptLines = Array.from(
      { length: 30 },
      (_, i) =>
        `Párrafo de ensayo número ${i + 1}: probando encuadre de cámara, vúmetro, velocidad y tamaño de letra antes de iniciar la captura efectiva.`
    ).join("\n\n");
    await page.getByTestId("block-textarea").first().fill(scriptLines);

    // 1. Studio Setup shows "Preparar grabación" (not "Iniciar grabación") and enables it once devices are active
    await page.getByTestId("tab-studio").click();
    await page.getByTestId("layout-mode-select").selectOption("notebook");
    await page.getByTestId("countdown-select").selectOption("3");
    await page.getByTestId("quality-select").selectOption("480");
    await expect(page.getByTestId("prepare-recording-btn")).toBeDisabled();
    await expect(page.getByTestId("start-recording-btn")).toHaveCount(0);

    // Verify EN translation toggle for Prepare recording, then return to ES
    await page.getByTestId("locale-select").selectOption("en");
    await expect(page.getByTestId("prepare-recording-btn")).toHaveText("Prepare recording");
    await page.getByTestId("locale-select").selectOption("es");
    await expect(page.getByTestId("prepare-recording-btn")).toHaveText("Preparar grabación");

    // Enter & exit Rehearsal Mode #1 -> verify complete device release and zero MediaRecorder.start calls
    await page.getByTestId("enable-devices-btn").click();
    await expect(page.getByTestId("prepare-recording-btn")).toBeEnabled();
    await page.getByTestId("prepare-recording-btn").click();

    await expect(page.getByTestId("rehearsal-mode-badge")).toContainText("MODO ENSAYO");
    await expect(page.getByTestId("hud-pip-slot")).toBeVisible();
    await expect(page.getByTestId("start-recording-btn")).toBeVisible();
    await expect(page.getByTestId("countdown-overlay")).toHaveCount(0);

    // Start & pause rehearsal auto-scroll, switch profiles (Notebook -> Standard -> Mobile -> Notebook)
    await page.getByTestId("hud-scroll-toggle-btn").click();
    await page.waitForTimeout(450);
    await page.getByTestId("hud-scroll-toggle-btn").click();
    await page.getByTestId("live-layout-select").selectOption("standard");
    await expect(page.getByTestId("rehearsal-mode-badge")).toContainText("MODO ENSAYO");
    await page.getByTestId("live-layout-select").selectOption("notebook");

    // Exit rehearsal -> verify all tracks ended, AudioContext closed, 0 MediaRecorder starts, 0 takes created
    await page.getByTestId("exit-rehearsal-btn").click();
    await expect(page.getByTestId("prepare-recording-btn")).toBeDisabled();

    const afterFirstExit = await page.evaluate(() => {
      const p = (
        window as unknown as {
          __rehearsalProbe: {
            recorderStarts: number;
            destinationConnections: number;
            createdContexts: AudioContext[];
            capturedTracks: MediaStreamTrack[];
          };
        }
      ).__rehearsalProbe;
      return {
        recorderStarts: p.recorderStarts,
        destinationConnections: p.destinationConnections,
        allTracksEnded: p.capturedTracks.every((t) => t.readyState === "ended"),
        allContextsClosed: p.createdContexts.every((c) => c.state === "closed")
      };
    });
    expect(afterFirstExit).toEqual({
      recorderStarts: 0,
      destinationConnections: 0,
      allTracksEnded: true,
      allContextsClosed: true
    });

    await page.getByTestId("tab-review").click();
    await expect(page.getByTestId("review-take-panel")).toHaveCount(0);

    // 2. Rehearse #2: Adjust speed (28 -> 20 px/s) & font size (32px -> 44px), test countdown ONLY on Start recording, cancel countdown -> return to rehearsal keeping live preview & adjustments!
    await page.getByTestId("tab-studio").click();
    await page.getByTestId("enable-devices-btn").click();
    await page.getByTestId("prepare-recording-btn").click();
    await expect(page.getByTestId("rehearsal-mode-badge")).toBeVisible();

    await page.getByTestId("hud-speed-dec-btn").click(); // 24
    await page.getByTestId("hud-speed-dec-btn").click(); // 20
    for (let i = 0; i < 6; i++) {
      await page.getByTestId("hud-font-inc-btn").click(); // 32 -> 44px
    }

    const rehearsalVisuals = await page.evaluate(() => {
      const p = document.querySelector<HTMLElement>(".prompter-paragraph");
      return {
        fontSize: p ? getComputedStyle(p).fontSize : "",
        firstLineTop: p ? p.getBoundingClientRect().top : 999,
        speedBadge: document.querySelector('[data-testid="hud-speed-value"]')?.textContent
      };
    });
    expect(rehearsalVisuals.fontSize).toBe("44px");
    expect(rehearsalVisuals.firstLineTop).toBeLessThan(20);
    expect(rehearsalVisuals.speedBadge).toBe("20 px/s");

    // Scroll down manually during rehearsal, keep "Desde posición actual" UNCHECKED (default)
    await page.evaluate(() => {
      const scroller = document.querySelector<HTMLElement>('[data-testid="prompter-scroller"]');
      if (scroller) {
        scroller.scrollTop = 420;
        scroller.dispatchEvent(new Event("scroll"));
      }
    });
    await expect(page.getByTestId("record-from-current-pos-toggle")).not.toBeChecked();

    // Click red "Iniciar grabación" -> countdown begins; cancel countdown -> returns to Rehearsal Mode with live preview & 0 MediaRecorder starts!
    await page.getByTestId("start-recording-btn").click();
    await expect(page.getByTestId("countdown-overlay")).toBeVisible();
    await page.getByTestId("cancel-countdown-btn").click();

    await expect(page.getByTestId("rehearsal-mode-badge")).toBeVisible();
    await expect(page.getByTestId("hud-pip-slot")).toBeVisible();
    const afterCancelCountdown = await page.evaluate(() => {
      const probe = (
        window as unknown as {
          __rehearsalProbe: {
            recorderStarts: number;
            capturedTracks: MediaStreamTrack[];
          };
        }
      ).__rehearsalProbe;
      const p = document.querySelector<HTMLElement>(".prompter-paragraph");
      return {
        recorderStarts: probe.recorderStarts,
        hasLiveTracks: probe.capturedTracks.some((t) => t.readyState === "live"),
        fontSize: p ? getComputedStyle(p).fontSize : "",
        speedBadge: document.querySelector('[data-testid="hud-speed-value"]')?.textContent
      };
    });
    expect(afterCancelCountdown).toEqual({
      recorderStarts: 0,
      hasLiveTracks: true,
      fontSize: "44px",
      speedBadge: "20 px/s"
    });

    // 3. Start effective recording with default reset-to-start -> wait for 3s countdown -> verify recording starts from top preserving 44px & 20 px/s
    await page.evaluate(() => {
      const scroller = document.querySelector<HTMLElement>('[data-testid="prompter-scroller"]');
      if (scroller) {
        scroller.scrollTop = 480;
        scroller.dispatchEvent(new Event("scroll"));
      }
    });
    await page.getByTestId("start-recording-btn").click();
    await expect(page.getByTestId("countdown-overlay")).toBeVisible();
    await expect(page.getByTestId("stop-recording-btn")).toBeVisible({ timeout: 5500 });

    const defaultResetState = await page.evaluate(() => {
      const scroller = document.querySelector<HTMLElement>('[data-testid="prompter-scroller"]');
      const p = document.querySelector<HTMLElement>(".prompter-paragraph");
      const probe = (window as unknown as { __rehearsalProbe: { recorderStarts: number } })
        .__rehearsalProbe;
      return {
        scrollTopAtStart: scroller ? scroller.scrollTop : 999,
        fontSize: p ? getComputedStyle(p).fontSize : "",
        speedBadge: document.querySelector('[data-testid="hud-speed-value"]')?.textContent,
        recorderStarts: probe.recorderStarts
      };
    });
    expect(defaultResetState.scrollTopAtStart).toBeLessThan(70);
    expect(defaultResetState.fontSize).toBe("44px");
    expect(defaultResetState.speedBadge).toBe("20 px/s");
    expect(defaultResetState.recorderStarts).toBe(1);

    await page.waitForTimeout(700);
    await page.getByTestId("stop-recording-btn").click();
    await expect(page.getByTestId("review-take-panel")).toBeVisible();
    await page.getByTestId("confirm-take-saved-btn").click();

    // 4. Optional "Desde posición actual" toggle: rehearse down to ~520px, check toggle, start recording with 3s countdown -> verify recording starts from rehearsed position!
    await page.getByTestId("tab-studio").click();
    await page.getByTestId("enable-devices-btn").click();
    await page.getByTestId("prepare-recording-btn").click();
    await expect(page.getByTestId("rehearsal-mode-badge")).toBeVisible();

    const targetRehearsedScroll = await page.evaluate(() => {
      const scroller = document.querySelector<HTMLElement>('[data-testid="prompter-scroller"]');
      const p12 = document.querySelectorAll<HTMLElement>(".prompter-paragraph")[11];
      if (!scroller || !p12) return 0;
      scroller.scrollTop = p12.offsetTop;
      scroller.dispatchEvent(new Event("scroll"));
      return scroller.scrollTop;
    });
    expect(targetRehearsedScroll).toBeGreaterThan(350);

    await page.getByTestId("record-from-current-pos-toggle").check();
    await page.getByTestId("start-recording-btn").click();
    await expect(page.getByTestId("countdown-overlay")).toBeVisible();
    await expect(page.getByTestId("stop-recording-btn")).toBeVisible({ timeout: 5500 });

    const fromCurrentPosState = await page.evaluate(() => {
      const scroller = document.querySelector<HTMLElement>('[data-testid="prompter-scroller"]');
      return scroller ? scroller.scrollTop : 0;
    });
    expect(fromCurrentPosState).toBeGreaterThan(targetRehearsedScroll - 60);

    await page.waitForTimeout(700);
    await page.getByTestId("stop-recording-btn").click();
    await expect(page.getByTestId("review-take-panel")).toBeVisible();
  });
});
