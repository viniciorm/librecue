import {
  isScreenCaptureMode,
  type MediaStreamDiagnostics,
  type Project,
  type SupportedLocale
} from "@openprompter/core";
import { hDoc } from "./dom.js";
import { t } from "./i18n.js";
import type { TeleprompterEngine } from "./teleprompter-engine.js";

export type FloatingPrompterVenue = "document-pip" | "compact-window";

interface DocumentPictureInPictureApi {
  requestWindow: (options?: {
    width?: number;
    height?: number;
    disallowReturnToOpener?: boolean;
  }) => Promise<Window>;
  window?: Window | null;
}

type WindowWithDocumentPiP = Window & {
  documentPictureInPicture?: DocumentPictureInPictureApi;
};

export interface FloatingPrompterStateSnapshot {
  project: Project;
  selectedBlockId: string;
  locale: SupportedLocale;
  isStudioRehearsal: boolean;
  isRecording: boolean;
  countdownRemaining: number | null;
  isDevicesReady: boolean;
  clockText: string;
  diagnostics: MediaStreamDiagnostics | null;
}

export interface FloatingTeleprompterHostCallbacks {
  getMainScroller: () => HTMLElement | null;
  getReadingAnchorOffsetPx: (proj: Project) => number;
  onToggleScroll: () => void;
  onResetScroll: () => void;
  onStepSpeed: (direction: -1 | 1) => void;
  onStepFontSize: (direction: -1 | 1) => void;
  onNudgeScroll: (deltaPx: number) => void;
  onStartRecording: (ev: MouseEvent) => void;
  onStopRecording: () => void;
  onCancelCountdown: () => void;
  onBlockedPopup: () => void;
  onOpenStateChanged: () => void;
}

const FLOATING_WIDTH = 580;
const FLOATING_HEIGHT = 260;
const FLOATING_ANCHOR_PX = 10;

const FLOATING_SPECIFIC_CSS = `
  html, body {
    margin: 0;
    padding: 0;
    width: 100%;
    height: 100%;
    background: #050811;
    color: #f8fafc;
    overflow: hidden;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, Roboto, system-ui, sans-serif;
  }
  .fp-root {
    position: fixed;
    inset: 0;
    display: flex;
    flex-direction: column;
    background: #050811;
  }
  .fp-warning-strip {
    background: rgba(245, 158, 11, 0.16);
    border-bottom: 1px solid rgba(245, 158, 11, 0.5);
    color: #fde68a;
    font-size: 11px;
    line-height: 1.3;
    padding: 4px 8px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-shrink: 0;
  }
  .fp-stage {
    position: relative;
    flex: 1;
    min-height: 0;
    overflow: hidden;
  }
  .fp-guide {
    position: absolute;
    left: 6px;
    right: 6px;
    top: 4px;
    height: 52px;
    border-top: 1px dashed rgba(56, 189, 248, 0.45);
    border-bottom: 1px dashed rgba(56, 189, 248, 0.45);
    background: rgba(56, 189, 248, 0.05);
    border-radius: 6px;
    pointer-events: none;
    z-index: 2;
  }
  .fp-scroller {
    position: absolute;
    inset: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: 6px 16px 0 16px;
  }
  .fp-content {
    margin: 0 auto;
    max-width: 96%;
  }
  .fp-content.mirror-h { transform: scaleX(-1); }
  .fp-content.mirror-v { transform: scaleY(-1); }
  .fp-content.mirror-h.mirror-v { transform: scale(-1, -1); }
  .fp-bottom-spacer {
    height: 75vh;
  }
  .fp-dock {
    flex-shrink: 0;
    background: rgba(15, 23, 42, 0.96);
    border-top: 1px solid rgba(148, 163, 184, 0.24);
    padding: 5px 8px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    flex-wrap: wrap;
    z-index: 5;
  }
  .fp-cluster {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    flex-wrap: wrap;
  }
  .fp-pill {
    font-size: 11px;
    font-weight: 700;
    padding: 2px 7px;
    border-radius: 999px;
    border: 1px solid rgba(148, 163, 184, 0.3);
    background: rgba(30, 41, 59, 0.85);
    color: #cbd5e1;
    white-space: nowrap;
  }
  .fp-pill.rehearsal {
    color: #38bdf8;
    border-color: rgba(56, 189, 248, 0.5);
    background: rgba(56, 189, 248, 0.14);
  }
  .fp-pill.rec {
    color: #fca5a5;
    border-color: rgba(239, 68, 68, 0.55);
    background: rgba(239, 68, 68, 0.18);
    font-variant-numeric: tabular-nums;
  }
  .fp-btn {
    background: #1e293b;
    color: #f8fafc;
    border: 1px solid rgba(148, 163, 184, 0.32);
    border-radius: 7px;
    padding: 4px 8px;
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    min-height: 28px;
    white-space: nowrap;
  }
  .fp-btn:hover { filter: brightness(1.14); }
  .fp-btn.primary {
    background: #0284c7;
    border-color: #38bdf8;
    color: #fff;
  }
  .fp-btn.danger {
    background: #dc2626;
    border-color: #ef4444;
    color: #fff;
  }
  .fp-btn.ghost {
    background: transparent;
  }
  .fp-val {
    font-size: 11px;
    font-weight: 700;
    color: #e2e8f0;
    min-width: 38px;
    text-align: center;
    font-variant-numeric: tabular-nums;
  }
`;

export class FloatingTeleprompterController {
  private floatingWin: Window | null = null;
  private venue: FloatingPrompterVenue | null = null;
  private warningDismissedForSession = false;
  private lastStructureSignature = "";

  private scrollerEl: HTMLElement | null = null;
  private contentEl: HTMLElement | null = null;
  private guideEl: HTMLElement | null = null;
  private warningStripEl: HTMLElement | null = null;
  private warningTextEl: HTMLElement | null = null;
  private venueBadgeEl: HTMLElement | null = null;
  private statusSlotEl: HTMLElement | null = null;
  private recClockEl: HTMLElement | null = null;
  private scrollToggleBtnEl: HTMLButtonElement | null = null;
  private speedValEl: HTMLElement | null = null;
  private fontValEl: HTMLElement | null = null;
  private actionSlotEl: HTMLElement | null = null;
  private lastActionStateKey = "";

  private readonly engine: TeleprompterEngine;
  private readonly callbacks: FloatingTeleprompterHostCallbacks;

  constructor(engine: TeleprompterEngine, callbacks: FloatingTeleprompterHostCallbacks) {
    this.engine = engine;
    this.callbacks = callbacks;
  }

  isOpen(): boolean {
    return this.floatingWin !== null && !this.floatingWin.closed;
  }

  getVenue(): FloatingPrompterVenue | null {
    return this.isOpen() ? this.venue : null;
  }

  getWindow(): Window | null {
    return this.isOpen() ? this.floatingWin : null;
  }

  async toggle(ev: MouseEvent, snapshot: FloatingPrompterStateSnapshot): Promise<void> {
    if (!ev.isTrusted) return;
    if (this.isOpen()) {
      this.close();
      return;
    }
    await this.open(snapshot);
  }

  async open(snapshot: FloatingPrompterStateSnapshot): Promise<boolean> {
    if (this.isOpen()) {
      this.floatingWin?.focus();
      this.syncState(snapshot);
      return true;
    }

    const mainScroller = this.callbacks.getMainScroller();
    const anchorOffset = this.callbacks.getReadingAnchorOffsetPx(snapshot.project);
    const bookmark = mainScroller
      ? this.engine.captureLogicalPosition(anchorOffset)
      : { paraKey: null, intraRatio: 0, overallProgress: 0 };

    let targetWin: Window | null = null;
    let resolvedVenue: FloatingPrompterVenue = "compact-window";

    const winWithPip = window as WindowWithDocumentPiP;
    if (
      winWithPip.documentPictureInPicture &&
      typeof winWithPip.documentPictureInPicture.requestWindow === "function"
    ) {
      try {
        targetWin = await winWithPip.documentPictureInPicture.requestWindow({
          width: FLOATING_WIDTH,
          height: FLOATING_HEIGHT,
          disallowReturnToOpener: false
        });
        resolvedVenue = "document-pip";
      } catch {
        targetWin = null;
      }
    }

    if (!targetWin) {
      const coords = this.computeTopCameraWindowPosition();
      const features = [
        "popup=yes",
        `width=${FLOATING_WIDTH}`,
        `height=${FLOATING_HEIGHT}`,
        `left=${coords.left}`,
        `top=${coords.top}`
      ].join(",");
      try {
        targetWin = window.open("", "librecue_floating_prompter", features);
        resolvedVenue = "compact-window";
      } catch {
        targetWin = null;
      }
    }

    if (!targetWin) {
      this.callbacks.onBlockedPopup();
      return false;
    }

    this.floatingWin = targetWin;
    this.venue = resolvedVenue;
    this.warningDismissedForSession = false;
    this.lastStructureSignature = "";
    this.lastActionStateKey = "";

    this.mountFloatingDocument(targetWin, resolvedVenue, snapshot);

    if (this.scrollerEl) {
      this.engine.setMirrorContainer(mainScroller);
      this.engine.attachContainer(this.scrollerEl);
      this.engine.restoreLogicalPosition(bookmark, FLOATING_ANCHOR_PX);
    }

    const handleCloseCleanup = () => {
      if (this.floatingWin !== targetWin) return;
      this.detachAndRestoreToMain(snapshot.project);
    };

    targetWin.addEventListener("pagehide", handleCloseCleanup, { once: true });
    targetWin.addEventListener("unload", handleCloseCleanup, { once: true });

    this.callbacks.onOpenStateChanged();
    return true;
  }

  close(currentProject?: Project): void {
    const win = this.floatingWin;
    if (!win) return;
    this.detachAndRestoreToMain(currentProject);
    try {
      if (!win.closed) {
        win.close();
      }
    } catch {
      // Ignorar restricciones al cerrar ventana secundaria
    }
  }

  snapToTopCameraCenter(): void {
    if (!this.isOpen() || !this.floatingWin || this.venue !== "compact-window") return;
    const coords = this.computeTopCameraWindowPosition();
    try {
      this.floatingWin.moveTo(coords.left, coords.top);
      this.floatingWin.resizeTo(FLOATING_WIDTH, FLOATING_HEIGHT);
      this.floatingWin.focus();
    } catch {
      // Algunos gestores de ventanas ignoran moveTo/resizeTo
    }
  }

  updateClockOnly(clockText: string): void {
    if (this.recClockEl?.isConnected) {
      this.recClockEl.textContent = `● REC ${clockText}`;
    }
  }

  syncScrollingButton(scrolling: boolean, locale: SupportedLocale): void {
    if (!this.scrollToggleBtnEl?.isConnected) return;
    this.scrollToggleBtnEl.textContent = scrolling ? "⏸" : "▶";
    this.scrollToggleBtnEl.setAttribute(
      "aria-label",
      scrolling ? t(locale, "prompterPause") : t(locale, "prompterStart")
    );
  }

  syncState(snapshot: FloatingPrompterStateSnapshot): void {
    if (!this.isOpen() || !this.floatingWin) return;
    const doc = this.floatingWin.document;
    const proj = snapshot.project;
    const prefs = proj.teleprompter;
    const locale = snapshot.locale;

    doc.title = `${t(locale, "appTitle")} — ${proj.name}`;

    if (this.venueBadgeEl) {
      this.venueBadgeEl.textContent =
        this.venue === "document-pip"
          ? t(locale, "floatingVenueDocPip")
          : t(locale, "floatingVenuePopup");
      this.venueBadgeEl.title =
        this.venue === "document-pip"
          ? t(locale, "floatingDocPipDragHint")
          : t(locale, "floatingSnapCameraTitle");
    }

    // Actualizar advertencia cuando la captura de escritorio completo pueda incluir el teleprompter flotante
    const surface = snapshot.diagnostics?.actualSensor?.displaySurface;
    const shouldWarnMonitorCapture =
      !this.warningDismissedForSession &&
      isScreenCaptureMode(proj.recordingConfig.mode) &&
      (!surface || surface === "monitor");

    if (this.warningStripEl && this.warningTextEl) {
      this.warningStripEl.hidden = !shouldWarnMonitorCapture;
      this.warningTextEl.textContent = t(locale, "floatingMonitorWarningShort");
    }

    // Actualizar tipografía, guía y espejo en vivo sin perder posición lógica
    if (this.contentEl && this.scrollerEl) {
      const nextSig = JSON.stringify({
        locale,
        selectedBlockId: snapshot.selectedBlockId,
        continuous: prefs.continuousBlocks,
        showTitles: prefs.showBlockTitles,
        showNotes: prefs.showBlockNotes,
        blocks: proj.script.blocks
      });

      const prevFont = this.contentEl.style.fontSize;
      const nextFont = `${prefs.fontSizePx}px`;
      const prevLh = this.contentEl.style.lineHeight;
      const nextLh = String(prefs.lineHeight);
      const needsReflowBookmark =
        (this.lastStructureSignature !== "" && this.lastStructureSignature !== nextSig) ||
        (prevFont !== "" && prevFont !== nextFont) ||
        (prevLh !== "" && prevLh !== nextLh);

      const bookmark = needsReflowBookmark
        ? this.engine.captureLogicalPosition(FLOATING_ANCHOR_PX)
        : null;

      if (this.lastStructureSignature !== nextSig) {
        this.lastStructureSignature = nextSig;
        this.contentEl.replaceChildren(
          ...this.buildParagraphNodes(doc, proj, snapshot.selectedBlockId, locale)
        );
      }

      this.contentEl.style.fontSize = nextFont;
      this.contentEl.style.lineHeight = nextLh;
      this.contentEl.classList.toggle("mirror-h", prefs.mirrorHorizontal);
      this.contentEl.classList.toggle("mirror-v", prefs.mirrorVertical);

      if (bookmark) {
        this.engine.restoreLogicalPosition(bookmark, FLOATING_ANCHOR_PX);
      }
    }

    if (this.guideEl) {
      const guideHeightPx = Math.max(40, Math.round(prefs.fontSizePx * prefs.lineHeight + 8));
      this.guideEl.hidden = !prefs.showReadingGuide;
      this.guideEl.setAttribute("style", `top: 4px; height: ${guideHeightPx}px;`);
    }

    if (this.speedValEl) {
      this.speedValEl.textContent = `${Math.round(prefs.scrollSpeedPxPerSec)} px/s`;
    }
    if (this.fontValEl) {
      this.fontValEl.textContent = `${Math.round(prefs.fontSizePx)}px`;
    }
    this.syncScrollingButton(this.engine.isScrolling(), locale);

    // Sincronizar estado de ensayo / cuenta regresiva / grabación activa y botones de acción
    const actionKey = JSON.stringify({
      locale,
      rehearsal: snapshot.isStudioRehearsal,
      recording: snapshot.isRecording,
      countdown: snapshot.countdownRemaining,
      devicesReady: snapshot.isDevicesReady
    });

    if (actionKey !== this.lastActionStateKey && this.statusSlotEl && this.actionSlotEl) {
      this.lastActionStateKey = actionKey;
      this.recClockEl = null;

      if (snapshot.countdownRemaining !== null) {
        this.statusSlotEl.replaceChildren(
          hDoc(doc, "span", {
            className: "fp-pill rec",
            dataset: { testid: "floating-countdown-badge" },
            text: `⏳ ${snapshot.countdownRemaining}s`
          })
        );
        this.actionSlotEl.replaceChildren(
          hDoc(doc, "button", {
            className: "fp-btn danger",
            attrs: { type: "button" },
            dataset: { testid: "floating-cancel-countdown-btn" },
            text: "✕",
            title: t(locale, "cancelCountdownBtn"),
            on: { click: () => this.callbacks.onCancelCountdown() }
          })
        );
      } else if (snapshot.isRecording) {
        const clk = hDoc(doc, "span", {
          className: "fp-pill rec",
          dataset: { testid: "floating-rec-clock" },
          text: `● REC ${snapshot.clockText}`
        });
        this.recClockEl = clk;
        this.statusSlotEl.replaceChildren(clk);
        this.actionSlotEl.replaceChildren(
          hDoc(doc, "button", {
            className: "fp-btn danger",
            attrs: {
              type: "button",
              "aria-label": t(locale, "stopRecordBtn")
            },
            dataset: { testid: "floating-stop-recording-btn" },
            text: "■ Stop",
            on: { click: () => this.callbacks.onStopRecording() }
          })
        );
      } else if (snapshot.isStudioRehearsal || snapshot.isDevicesReady) {
        if (snapshot.isStudioRehearsal) {
          this.statusSlotEl.replaceChildren(
            hDoc(doc, "span", {
              className: "fp-pill rehearsal",
              dataset: { testid: "floating-rehearsal-badge" },
              text: `◉ ${t(locale, "rehearsalShortBadge")}`
            })
          );
        } else {
          this.statusSlotEl.replaceChildren();
        }
        this.actionSlotEl.replaceChildren(
          hDoc(doc, "button", {
            className: "fp-btn danger",
            attrs: {
              type: "button",
              "aria-label": t(locale, "startRecordBtn")
            },
            dataset: { testid: "floating-start-recording-btn" },
            text: t(locale, "startRecordShortBtn"),
            on: { click: (ev) => this.callbacks.onStartRecording(ev) }
          })
        );
      } else {
        this.statusSlotEl.replaceChildren();
        this.actionSlotEl.replaceChildren();
      }
    } else if (snapshot.isRecording) {
      this.updateClockOnly(snapshot.clockText);
    }
  }

  private detachAndRestoreToMain(currentProject?: Project): void {
    const bookmark = this.scrollerEl
      ? this.engine.captureLogicalPosition(FLOATING_ANCHOR_PX)
      : null;

    this.floatingWin = null;
    this.venue = null;
    this.scrollerEl = null;
    this.contentEl = null;
    this.guideEl = null;
    this.warningStripEl = null;
    this.warningTextEl = null;
    this.venueBadgeEl = null;
    this.statusSlotEl = null;
    this.recClockEl = null;
    this.scrollToggleBtnEl = null;
    this.speedValEl = null;
    this.fontValEl = null;
    this.actionSlotEl = null;
    this.lastStructureSignature = "";
    this.lastActionStateKey = "";

    this.engine.setMirrorContainer(null);
    const mainScroller = this.callbacks.getMainScroller();
    this.engine.attachContainer(mainScroller);
    if (mainScroller && bookmark) {
      const anchor = currentProject ? this.callbacks.getReadingAnchorOffsetPx(currentProject) : 16;
      this.engine.restoreLogicalPosition(bookmark, anchor);
    }

    this.callbacks.onOpenStateChanged();
  }

  private computeTopCameraWindowPosition(): { left: number; top: number } {
    const availW =
      typeof window.screen?.availWidth === "number" && window.screen.availWidth > 0
        ? window.screen.availWidth
        : window.outerWidth || 1280;
    const screenLeft =
      typeof window.screenX === "number" && Number.isFinite(window.screenX) ? window.screenX : 0;
    const centeredOffset = Math.max(0, Math.round((availW - FLOATING_WIDTH) / 2));
    return {
      left: screenLeft + centeredOffset,
      top: 0
    };
  }

  private cloneAppStylesIntoDocument(targetDoc: Document): void {
    const chunks: string[] = [];
    for (const sheet of Array.from(document.styleSheets)) {
      try {
        const rules = sheet.cssRules;
        for (const rule of Array.from(rules)) {
          chunks.push(rule.cssText);
        }
      } catch {
        // Ignorar hojas externas restringidas (en LibreCue todas son locales o inline)
      }
    }
    if (chunks.length === 0) {
      for (const inlineStyle of Array.from(document.querySelectorAll("style"))) {
        if (inlineStyle.textContent) {
          chunks.push(inlineStyle.textContent);
        }
      }
    }
    chunks.push(FLOATING_SPECIFIC_CSS);
    const styleEl = hDoc(targetDoc, "style", { text: chunks.join("\n") });
    targetDoc.head.replaceChildren(
      hDoc(targetDoc, "meta", { attrs: { charset: "utf-8" } }),
      hDoc(targetDoc, "meta", {
        attrs: { name: "viewport", content: "width=device-width, initial-scale=1" }
      }),
      styleEl
    );
  }

  private buildParagraphNodes(
    doc: Document,
    proj: Project,
    selectedBlockId: string,
    locale: SupportedLocale
  ): HTMLElement[] {
    const prefs = proj.teleprompter;
    const selectedBlock =
      proj.script.blocks.find((b) => b.id === selectedBlockId) ?? proj.script.blocks[0];
    const blocksToRead = prefs.continuousBlocks
      ? proj.script.blocks
      : selectedBlock
        ? [selectedBlock]
        : [];

    const nodes: HTMLElement[] = [];
    for (const blk of blocksToRead) {
      if (prefs.showBlockTitles) {
        nodes.push(hDoc(doc, "div", { className: "prompter-block-divider", text: blk.title }));
      }
      if (prefs.showBlockNotes && blk.notes) {
        nodes.push(hDoc(doc, "div", { className: "prompter-cue", text: blk.notes }));
      }
      if (blk.paragraphs.length === 0) {
        nodes.push(
          hDoc(doc, "p", {
            className: "prompter-paragraph muted",
            dataset: { paraKey: `${blk.id}:empty` },
            text: t(locale, "emptyBlockPlaceholder")
          })
        );
      } else {
        for (const [idx, para] of blk.paragraphs.entries()) {
          nodes.push(
            hDoc(doc, "p", {
              className: "prompter-paragraph",
              dataset: { paraKey: `${blk.id}:${idx}` },
              text: para
            })
          );
        }
      }
    }
    nodes.push(hDoc(doc, "div", { className: "fp-bottom-spacer" }));
    return nodes;
  }

  private mountFloatingDocument(
    targetWin: Window,
    venue: FloatingPrompterVenue,
    snapshot: FloatingPrompterStateSnapshot
  ): void {
    const doc = targetWin.document;
    const locale = snapshot.locale;
    this.cloneAppStylesIntoDocument(doc);

    const warningText = hDoc(doc, "span", { text: "" });
    this.warningTextEl = warningText;
    const warningStrip = hDoc(
      doc,
      "div",
      {
        className: "fp-warning-strip",
        attrs: { hidden: true, role: "status" },
        dataset: { testid: "floating-monitor-capture-warning" }
      },
      warningText,
      hDoc(doc, "button", {
        className: "fp-btn ghost",
        attrs: { type: "button", style: "min-height: 22px; padding: 1px 6px;" },
        dataset: { testid: "floating-dismiss-monitor-warning-btn" },
        text: "✕",
        on: {
          click: () => {
            this.warningDismissedForSession = true;
            warningStrip.hidden = true;
          }
        }
      })
    );
    this.warningStripEl = warningStrip;

    const guide = hDoc(doc, "div", {
      className: "fp-guide",
      attrs: { "aria-hidden": "true" },
      dataset: { testid: "floating-eye-line-guide" }
    });
    this.guideEl = guide;

    const content = hDoc(doc, "div", {
      className: "fp-content",
      dataset: { testid: "floating-prompter-content" }
    });
    this.contentEl = content;

    const scroller = hDoc(
      doc,
      "div",
      {
        className: "fp-scroller",
        attrs: { tabindex: 0, role: "region", "aria-label": "Floating Teleprompter" },
        dataset: { testid: "floating-prompter-scroller" }
      },
      content
    );
    this.scrollerEl = scroller;

    const venueBadge = hDoc(doc, "span", {
      className: "fp-pill",
      dataset: { testid: "floating-venue-badge", venue }
    });
    this.venueBadgeEl = venueBadge;

    const statusSlot = hDoc(doc, "span", { className: "fp-cluster" });
    this.statusSlotEl = statusSlot;

    const scrollToggleBtn = hDoc(doc, "button", {
      className: "fp-btn primary",
      attrs: { type: "button" },
      dataset: { testid: "floating-scroll-toggle-btn" },
      text: "▶",
      on: { click: () => this.callbacks.onToggleScroll() }
    }) as HTMLButtonElement;
    this.scrollToggleBtnEl = scrollToggleBtn;

    const speedVal = hDoc(doc, "span", {
      className: "fp-val",
      dataset: { testid: "floating-speed-value" }
    });
    this.speedValEl = speedVal;

    const fontVal = hDoc(doc, "span", {
      className: "fp-val",
      dataset: { testid: "floating-font-value" }
    });
    this.fontValEl = fontVal;

    const actionSlot = hDoc(doc, "span", { className: "fp-cluster" });
    this.actionSlotEl = actionSlot;

    const dock = hDoc(
      doc,
      "div",
      { className: "fp-dock", dataset: { testid: "floating-prompter-dock" } },
      hDoc(
        doc,
        "div",
        { className: "fp-cluster" },
        venueBadge,
        statusSlot,
        scrollToggleBtn,
        hDoc(doc, "button", {
          className: "fp-btn",
          attrs: { type: "button", title: t(locale, "prompterReset") },
          dataset: { testid: "floating-reset-btn" },
          text: "↺",
          on: { click: () => this.callbacks.onResetScroll() }
        })
      ),
      hDoc(
        doc,
        "div",
        { className: "fp-cluster" },
        hDoc(doc, "button", {
          className: "fp-btn",
          attrs: { type: "button", "aria-label": t(locale, "speedDecAria") },
          dataset: { testid: "floating-speed-dec-btn" },
          text: "−",
          on: { click: () => this.callbacks.onStepSpeed(-1) }
        }),
        speedVal,
        hDoc(doc, "button", {
          className: "fp-btn",
          attrs: { type: "button", "aria-label": t(locale, "speedIncAria") },
          dataset: { testid: "floating-speed-inc-btn" },
          text: "+",
          on: { click: () => this.callbacks.onStepSpeed(1) }
        }),
        hDoc(doc, "button", {
          className: "fp-btn",
          attrs: { type: "button", "aria-label": t(locale, "fontDecAria") },
          dataset: { testid: "floating-font-dec-btn" },
          text: "A−",
          on: { click: () => this.callbacks.onStepFontSize(-1) }
        }),
        fontVal,
        hDoc(doc, "button", {
          className: "fp-btn",
          attrs: { type: "button", "aria-label": t(locale, "fontIncAria") },
          dataset: { testid: "floating-font-inc-btn" },
          text: "A+",
          on: { click: () => this.callbacks.onStepFontSize(1) }
        })
      ),
      hDoc(
        doc,
        "div",
        { className: "fp-cluster" },
        venue === "compact-window" &&
          hDoc(doc, "button", {
            className: "fp-btn ghost",
            attrs: { type: "button", title: t(locale, "floatingSnapCameraTitle") },
            dataset: { testid: "floating-snap-camera-btn" },
            text: "⤒",
            on: { click: () => this.snapToTopCameraCenter() }
          }),
        actionSlot,
        hDoc(doc, "button", {
          className: "fp-btn ghost",
          attrs: { type: "button", title: t(locale, "closeFloatingPrompterBtn") },
          dataset: { testid: "floating-close-btn" },
          text: "✕",
          on: { click: () => this.close() }
        })
      )
    );

    const root = hDoc(
      doc,
      "div",
      { className: "fp-root", dataset: { testid: "floating-prompter-root", venue } },
      warningStrip,
      hDoc(doc, "div", { className: "fp-stage" }, guide, scroller),
      dock
    );

    doc.body.replaceChildren(root);

    targetWin.addEventListener("keydown", (ev) => {
      if (ev.code === "Space") {
        ev.preventDefault();
        this.callbacks.onToggleScroll();
      } else if (ev.key === "r" || ev.key === "R") {
        ev.preventDefault();
        this.callbacks.onResetScroll();
      } else if (ev.key === "ArrowUp" && ev.shiftKey) {
        ev.preventDefault();
        this.callbacks.onStepSpeed(1);
      } else if (ev.key === "ArrowDown" && ev.shiftKey) {
        ev.preventDefault();
        this.callbacks.onStepSpeed(-1);
      } else if (ev.key === "ArrowUp") {
        ev.preventDefault();
        this.callbacks.onNudgeScroll(-64);
      } else if (ev.key === "ArrowDown") {
        ev.preventDefault();
        this.callbacks.onNudgeScroll(64);
      } else if (ev.key === "+" || ev.key === "=" || ev.code === "NumpadAdd") {
        ev.preventDefault();
        this.callbacks.onStepFontSize(1);
      } else if (ev.key === "-" || ev.key === "_" || ev.code === "NumpadSubtract") {
        ev.preventDefault();
        this.callbacks.onStepFontSize(-1);
      } else if (ev.key === "Escape") {
        this.callbacks.onCancelCountdown();
      }
    });

    this.syncState(snapshot);
  }
}
