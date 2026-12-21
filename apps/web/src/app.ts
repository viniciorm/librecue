import {
  type AspectRatioPreset,
  addScriptBlock,
  buildRecordingFilename,
  type CaptureMode,
  calculateTargetDimensions,
  createEmptyProject,
  duplicateScriptBlock,
  estimateProjectDuration,
  exportProjectToJson,
  exportProjectToMarkdown,
  type FrameRatePreset,
  generateId,
  getTemplatesForLocale,
  importProjectFromJson,
  importProjectFromTextOrMarkdown,
  type MediaStreamDiagnostics,
  moveScriptBlock,
  type Project,
  paragraphsToEditableText,
  type QualityTier,
  removeScriptBlock,
  type SupportedLocale,
  splitTextToParagraphs,
  updateRecordingConfig,
  updateScriptBlock,
  updateTeleprompterPreferences
} from "@openprompter/core";
import { h } from "./dom.js";
import { buildSuggestedAiPrompt, t } from "./i18n.js";
import { type MediaDeviceOption, RecorderEngine, RecorderEngineError } from "./recorder-engine.js";
import { LocalStorageEngine, type StoredTakeMeta } from "./storage.js";
import { TeleprompterEngine } from "./teleprompter-engine.js";

export type WorkspaceTab = "projects" | "editor" | "prompter" | "studio" | "review";

interface ActiveTakeSession {
  meta: StoredTakeMeta;
  blob: Blob;
  objectUrl: string;
  playable: boolean;
  wasInterrupted: boolean;
}

export class OpenPrompterApp {
  private readonly root: HTMLElement;
  private readonly storage = new LocalStorageEngine();
  private readonly prompter: TeleprompterEngine;
  private readonly recorder: RecorderEngine;

  private locale: SupportedLocale = "es";
  private tab: WorkspaceTab = "editor";
  private projects: Project[] = [];
  private activeProjectId = "";
  private selectedBlockId = "";

  private devices: MediaDeviceOption[] = [];
  private diagnostics: MediaStreamDiagnostics | null = null;
  private mediaErrorMessage: string | null = null;
  private micLevelPercent = 0;

  private countdownRemaining: number | null = null;
  private countdownInterval: ReturnType<typeof setInterval> | null = null;
  private recordingClockInterval: ReturnType<typeof setInterval> | null = null;
  private currentRecordingTakeId: string | null = null;

  private activeTake: ActiveTakeSession | null = null;
  private showShortcutsModal = false;
  private showPasteAiModal = false;
  private toastMessage: string | null = null;
  private saveDebounceTimer: ReturnType<typeof setTimeout> | null = null;

  // Elementos multimedia persistentes para no interrumpir stream entre Configuración y Grabación Activa
  private readonly hiddenSourceVideo: HTMLVideoElement;
  private readonly sharedPreviewCanvas: HTMLCanvasElement;
  private micMeterFillEl: HTMLElement | null = null;
  private clockTextEl: HTMLElement | null = null;
  private scrollToggleBtnEl: HTMLButtonElement | null = null;
  private wakeLockPillEl: HTMLElement | null = null;
  private prompterContentEl: HTMLElement | null = null;
  private prompterGuideEl: HTMLElement | null = null;

  constructor(root: HTMLElement) {
    this.root = root;

    this.hiddenSourceVideo = h("video", {
      className: "offscreen-video-decoder",
      attrs: {
        autoplay: true,
        muted: true,
        playsinline: true,
        tabindex: -1,
        "aria-hidden": "true"
      },
      dataset: { testid: "hidden-preview-source-video" }
    });
    this.hiddenSourceVideo.defaultMuted = true;
    this.hiddenSourceVideo.muted = true;
    this.hiddenSourceVideo.volume = 0;
    this.sharedPreviewCanvas = h("canvas", {
      className: "preview-canvas mirror",
      attrs: { "aria-label": "Camera preview" }
    });

    this.storage.setQuotaWarningListener(() => {
      this.render();
    });

    this.prompter = new TeleprompterEngine({
      onScrollingChange: (scrolling) => {
        if (this.scrollToggleBtnEl) {
          this.scrollToggleBtnEl.textContent = scrolling
            ? t(this.locale, "prompterPause")
            : t(this.locale, "prompterStart");
        }
      },
      onWakeLockChange: (active) => {
        if (this.wakeLockPillEl) {
          this.wakeLockPillEl.hidden = !active;
        }
      }
    });

    this.recorder = new RecorderEngine({
      onDevicesUpdated: (list) => {
        this.devices = list;
        if (
          this.tab === "studio" &&
          !this.recorder.isRecording() &&
          this.countdownRemaining === null
        ) {
          this.render();
        }
      },
      onDiagnosticsChanged: (diag) => {
        this.diagnostics = diag;
        if (this.tab === "studio" && !this.recorder.isRecording()) {
          this.render();
        }
      },
      onMicLevel: (pct) => {
        this.micLevelPercent = pct;
        if (this.micMeterFillEl) {
          this.micMeterFillEl.style.width = `${pct}%`;
        }
      },
      onChunk: (index, chunk) => {
        if (this.currentRecordingTakeId) {
          void this.storage.appendActiveTakeChunk(this.currentRecordingTakeId, index, chunk);
        }
      },
      onRecordingComplete: (result) => {
        this.stopRecordingClock();
        this.prompter.pause(false);
        this.prompter.requestRecordingWakeLock(false);

        const proj = this.getActiveProject();
        const block = this.getSelectedBlock(proj);
        const takeId = this.currentRecordingTakeId ?? generateId("take");
        this.currentRecordingTakeId = null;

        const aspectLabel =
          proj.recordingConfig.aspect === "custom"
            ? `${proj.recordingConfig.customRatioWidth}x${proj.recordingConfig.customRatioHeight}`
            : proj.recordingConfig.aspect;

        const filename = buildRecordingFilename({
          projectName: proj.name,
          ...(!proj.teleprompter.continuousBlocks && block ? { blockTitle: block.title } : {}),
          mode: proj.recordingConfig.mode,
          aspectLabel,
          mimeType: result.mimeType
        });

        const meta: StoredTakeMeta = {
          takeId,
          projectId: proj.id,
          projectName: proj.name,
          blockId: block?.id ?? null,
          blockTitle: block?.title ?? proj.name,
          mode: proj.recordingConfig.mode,
          aspectLabel,
          mimeType: result.mimeType,
          filename,
          startedAt: new Date().toISOString(),
          durationSeconds: result.durationSeconds,
          width: result.width,
          height: result.height,
          completed: true,
          downloadTriggered: false,
          confirmedSaved: false,
          chunkCount: 1
        };

        void this.storage.updateActiveTakeMeta({
          completed: true,
          durationSeconds: result.durationSeconds,
          filename,
          mimeType: result.mimeType,
          width: result.width,
          height: result.height
        });

        this.setActiveTakeSession({
          meta,
          blob: result.blob,
          objectUrl: URL.createObjectURL(result.blob),
          playable: result.blob.size > 0,
          wasInterrupted: false
        });

        // Liberar inmediatamente micrófono, cámara y AudioContext al finalizar la toma
        // para separar por completo la captura de la reproducción en «Revisar toma».
        this.recorder.releaseDevices();

        this.tab = "review";
        this.render();
      },
      onRecordingError: (err) => {
        this.stopRecordingClock();
        this.prompter.pause(false);
        this.recorder.releaseDevices();
        this.mediaErrorMessage = this.formatMediaError(err);
        this.render();
      }
    });

    this.recorder.bindElements(this.hiddenSourceVideo, this.sharedPreviewCanvas);
  }

  async start(): Promise<void> {
    if (!this.hiddenSourceVideo.isConnected) {
      document.body.append(this.hiddenSourceVideo);
    }
    await this.storage.init();

    const browserDefaultLocale: SupportedLocale =
      typeof navigator !== "undefined" && navigator.language?.toLowerCase().startsWith("en")
        ? "en"
        : "es";

    const prefs = await this.storage.loadPreferences(browserDefaultLocale);
    this.locale = prefs.locale;
    document.documentElement.lang = this.locale;

    let loadedProjects = await this.storage.loadProjects();
    if (loadedProjects.length === 0) {
      const seedTemplateId = this.locale === "en" ? "pitch-2min-en" : "pitch-2min-es";
      const tpl =
        getTemplatesForLocale(this.locale).find((item) => item.id === seedTemplateId) ??
        getTemplatesForLocale(this.locale)[0];
      const initialProject = tpl ? tpl.build() : createEmptyProject({ locale: this.locale });
      await this.storage.saveProject(initialProject);
      loadedProjects = [initialProject];
    }

    this.projects = loadedProjects;
    const preferred = loadedProjects.find((p) => p.id === prefs.activeProjectId);
    const active = preferred ?? loadedProjects[0] ?? createEmptyProject({ locale: this.locale });
    this.activeProjectId = active.id;
    this.selectedBlockId = active.script.blocks[0]?.id ?? "";

    // Inspeccionar si quedó una toma activa sin guardar o interrumpida en la sesión previa
    const storedTake = await this.storage.inspectStoredActiveTake();
    if (storedTake && !storedTake.meta.confirmedSaved) {
      this.setActiveTakeSession({
        meta: storedTake.meta,
        blob: storedTake.blob,
        objectUrl: URL.createObjectURL(storedTake.blob),
        playable: storedTake.playable,
        wasInterrupted: storedTake.wasInterrupted
      });
      if (storedTake.wasInterrupted) {
        this.tab = "review";
      }
    }

    this.attachGlobalListeners();
    this.render();
  }

  private getActiveProject(): Project {
    const found = this.projects.find((p) => p.id === this.activeProjectId);
    if (found) return found;
    return this.projects[0] ?? createEmptyProject({ locale: this.locale });
  }

  private getSelectedBlock(project: Project) {
    return (
      project.script.blocks.find((b) => b.id === this.selectedBlockId) ?? project.script.blocks[0]
    );
  }

  private setActiveTakeSession(next: ActiveTakeSession | null): void {
    if (this.activeTake?.objectUrl) {
      URL.revokeObjectURL(this.activeTake.objectUrl);
    }
    this.activeTake = next;
  }

  private updateActiveProject(mutator: (current: Project) => Project, reRender = true): void {
    const current = this.getActiveProject();
    const updated = mutator(current);
    this.projects = this.projects.map((p) => (p.id === updated.id ? updated : p));
    if (!updated.script.blocks.some((b) => b.id === this.selectedBlockId)) {
      this.selectedBlockId = updated.script.blocks[0]?.id ?? "";
    }
    this.scheduleProjectSave(updated);
    if (reRender) {
      this.render();
    }
  }

  private scheduleProjectSave(project: Project): void {
    if (this.saveDebounceTimer) {
      clearTimeout(this.saveDebounceTimer);
    }
    this.saveDebounceTimer = setTimeout(() => {
      void this.storage.saveProject(project);
    }, 180);
  }

  private async switchLocale(nextLocale: SupportedLocale): Promise<void> {
    this.locale = nextLocale;
    document.documentElement.lang = nextLocale;
    await this.storage.savePreferences({
      locale: this.locale,
      activeProjectId: this.activeProjectId
    });
    this.render();
  }

  private async selectProject(
    projectId: string,
    targetTab: WorkspaceTab = "editor"
  ): Promise<void> {
    this.prompter.pause();
    this.activeProjectId = projectId;
    const proj = this.getActiveProject();
    this.selectedBlockId = proj.script.blocks[0]?.id ?? "";
    await this.storage.savePreferences({
      locale: this.locale,
      activeProjectId: this.activeProjectId
    });
    this.tab = targetTab;
    this.render();
  }

  private switchTab(nextTab: WorkspaceTab): void {
    if (this.recorder.isRecording() || this.countdownRemaining !== null) {
      return;
    }
    if (this.tab === "prompter" && nextTab !== "prompter") {
      this.prompter.pause();
    }
    // Al salir de «Grabación» hacia cualquier otra vista (incluyendo Solo Teleprompter o Revisar toma),
    // liberar siempre cámara, micrófono y AudioContext activos.
    if (nextTab !== "studio" && this.recorder.isDevicesReady()) {
      this.recorder.releaseDevices();
    }
    this.mediaErrorMessage = null;
    this.tab = nextTab;
    this.render();
  }

  private attachGlobalListeners(): void {
    window.addEventListener("beforeunload", (ev) => {
      const hasUnsavedTake = this.activeTake !== null && !this.activeTake.meta.confirmedSaved;
      if (this.recorder.isRecording() || this.countdownRemaining !== null || hasUnsavedTake) {
        ev.preventDefault();
        ev.returnValue = "";
      }
    });

    window.addEventListener("pagehide", () => {
      this.prompter.destroy();
      this.recorder.destroy();
      this.hiddenSourceVideo.remove();
      if (this.activeTake?.objectUrl) {
        URL.revokeObjectURL(this.activeTake.objectUrl);
      }
    });

    document.addEventListener("fullscreenchange", () => {
      this.render();
    });

    window.addEventListener("keydown", (ev) => {
      if (ev.key === "Escape") {
        if (this.showShortcutsModal || this.showPasteAiModal) {
          this.showShortcutsModal = false;
          this.showPasteAiModal = false;
          this.render();
          return;
        }
        if (this.countdownRemaining !== null) {
          this.cancelCountdown();
          return;
        }
      }

      const target = ev.target as HTMLElement | null;
      const isEditableTarget =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);

      if (isEditableTarget) return;

      if (ev.key === "?") {
        ev.preventDefault();
        this.showShortcutsModal = !this.showShortcutsModal;
        this.render();
        return;
      }

      const inTeleprompterContext =
        this.tab === "prompter" || (this.tab === "studio" && this.recorder.isRecording());
      if (!inTeleprompterContext) return;

      const proj = this.getActiveProject();

      if (ev.code === "Space") {
        ev.preventDefault();
        this.prompter.setSpeed(proj.teleprompter.scrollSpeedPxPerSec);
        this.prompter.toggle();
      } else if (ev.key === "r" || ev.key === "R") {
        ev.preventDefault();
        this.prompter.reset();
      } else if (ev.key === "ArrowUp" && ev.shiftKey) {
        ev.preventDefault();
        const nextSpeed = Math.min(160, proj.teleprompter.scrollSpeedPxPerSec + 4);
        this.applyLiveTeleprompterPrefs({ scrollSpeedPxPerSec: nextSpeed });
      } else if (ev.key === "ArrowDown" && ev.shiftKey) {
        ev.preventDefault();
        const nextSpeed = Math.max(4, proj.teleprompter.scrollSpeedPxPerSec - 4);
        this.applyLiveTeleprompterPrefs({ scrollSpeedPxPerSec: nextSpeed });
      } else if (ev.key === "ArrowUp") {
        ev.preventDefault();
        this.prompter.nudgeBy(-64);
      } else if (ev.key === "ArrowDown") {
        ev.preventDefault();
        this.prompter.nudgeBy(64);
      } else if (ev.key === "+" || ev.key === "=") {
        ev.preventDefault();
        const nextFont = Math.min(84, proj.teleprompter.fontSizePx + 2);
        this.applyLiveTeleprompterPrefs({ fontSizePx: nextFont });
      } else if (ev.key === "-") {
        ev.preventDefault();
        const nextFont = Math.max(18, proj.teleprompter.fontSizePx - 2);
        this.applyLiveTeleprompterPrefs({ fontSizePx: nextFont });
      } else if (ev.key === "m" || ev.key === "M") {
        ev.preventDefault();
        this.applyLiveTeleprompterPrefs({
          mirrorHorizontal: !proj.teleprompter.mirrorHorizontal
        });
      } else if (ev.key === "g" || ev.key === "G") {
        ev.preventDefault();
        this.applyLiveTeleprompterPrefs({
          showReadingGuide: !proj.teleprompter.showReadingGuide
        });
      } else if (ev.key === "f" || ev.key === "F") {
        ev.preventDefault();
        void this.toggleFullscreen();
      }
    });
  }

  private applyLiveTeleprompterPrefs(
    patch: Parameters<typeof updateTeleprompterPreferences>[1]
  ): void {
    this.updateActiveProject((p) => updateTeleprompterPreferences(p, patch), false);
    const proj = this.getActiveProject();
    const prefs = proj.teleprompter;
    this.prompter.setSpeed(prefs.scrollSpeedPxPerSec);
    if (this.prompterContentEl) {
      this.prompterContentEl.style.fontSize = `${prefs.fontSizePx}px`;
      this.prompterContentEl.style.lineHeight = String(prefs.lineHeight);
      this.prompterContentEl.style.maxWidth = `${prefs.readingWidthPercent}%`;
      this.prompterContentEl.classList.toggle("compact-reading", prefs.compactReadingMode);
      this.prompterContentEl.classList.toggle("mirror-h", prefs.mirrorHorizontal);
      this.prompterContentEl.classList.toggle("mirror-v", prefs.mirrorVertical);
    }
    if (this.prompterGuideEl) {
      this.prompterGuideEl.hidden = !prefs.showReadingGuide;
      this.prompterGuideEl.style.top = `${prefs.guideTopPercent}%`;
    }
  }

  private buildPrompterParagraphNodes(proj: Project): HTMLElement[] {
    const prefs = proj.teleprompter;
    const blocksToRead = prefs.continuousBlocks
      ? proj.script.blocks
      : [this.getSelectedBlock(proj)].filter((b): b is NonNullable<typeof b> => Boolean(b));

    const items = blocksToRead.flatMap((blk) => {
      const nodes: HTMLElement[] = [];
      if (prefs.continuousBlocks && blocksToRead.length > 1) {
        nodes.push(h("div", { className: "prompter-block-divider", text: blk.title }));
      }
      if (blk.notes) {
        nodes.push(h("div", { className: "prompter-cue", text: blk.notes }));
      }
      if (blk.paragraphs.length === 0) {
        nodes.push(
          h("p", {
            className: "prompter-paragraph muted",
            text: t(this.locale, "emptyBlockPlaceholder")
          })
        );
      } else {
        for (const para of blk.paragraphs) {
          nodes.push(h("p", { className: "prompter-paragraph", text: para }));
        }
      }
      return nodes;
    });

    items.push(h("div", { className: "prompter-bottom-spacer" }));
    return items;
  }

  private async toggleFullscreen(): Promise<void> {
    const stage = this.root.querySelector(".prompter-stage") as HTMLElement | null;
    if (!stage) return;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (typeof stage.requestFullscreen === "function") {
        await stage.requestFullscreen();
      }
    } catch {
      // Ignorar si el navegador móvil restringe Fullscreen sobre contenedores div
    }
  }

  private formatMediaError(err: RecorderEngineError): string {
    switch (err.kind) {
      case "permission_denied":
        return t(this.locale, "errPermissionDenied");
      case "device_not_found":
        return t(this.locale, "errDeviceNotFound");
      case "device_busy":
        return t(this.locale, "errDeviceBusy");
      case "insecure_context":
        return t(this.locale, "errInsecureContext");
      default:
        return `${t(this.locale, "errGenericMedia")} ${err.message}`;
    }
  }

  // =========================================================================
  // DESCARGA DE HTML AUTÓNOMO E IMPORTACIÓN / EXPORTACIÓN DE ARCHIVOS
  // =========================================================================

  private triggerTextDownload(filename: string, content: string, mimeType: string): void {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const link = h("a", { attrs: { href: url, download: filename } });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  private async downloadStandaloneHtml(): Promise<void> {
    // 1. Si estamos en aplicación web servida por HTTP/HTTPS, intentar descargar el openprompter.html compilado
    if (window.location.protocol === "http:" || window.location.protocol === "https:") {
      try {
        const res = await fetch("./openprompter.html", { cache: "no-store" });
        if (res.ok) {
          const text = await res.text();
          if (text.includes("<!DOCTYPE html") || text.includes("<html")) {
            this.triggerTextDownload("openprompter.html", text, "text/html;charset=utf-8");
            return;
          }
        }
      } catch {
        // Fallback a serialización limpia del documento actual
      }
    }

    // 2. En ejecución directa desde openprompter.html (file://) o entorno dev:
    // Clonar el árbol HTML vaciando #app para no filtrar guiones personales del usuario
    const clone = document.documentElement.cloneNode(true) as HTMLElement;
    const appMount = clone.querySelector("#app");
    if (appMount) {
      appMount.replaceChildren();
    }
    for (const node of clone.querySelectorAll(".offscreen-video-decoder")) {
      node.remove();
    }
    const serialized = `<!DOCTYPE html>\n${clone.outerHTML}`;
    this.triggerTextDownload("openprompter.html", serialized, "text/html;charset=utf-8");
  }

  private openFileImportPicker(mode: "json" | "text"): void {
    const input = h("input", {
      attrs: {
        type: "file",
        accept:
          mode === "json" ? ".json,application/json" : ".md,.markdown,.txt,text/plain,text/markdown"
      },
      on: {
        change: async () => {
          const file = input.files?.[0];
          if (!file) return;
          try {
            if (file.size > 2 * 1024 * 1024) {
              throw new Error("File exceeds 2 MB safety limit.");
            }
            const raw = await file.text();
            const imported =
              mode === "json"
                ? importProjectFromJson(raw, { assignNewId: true })
                : importProjectFromTextOrMarkdown(raw, {
                    fallbackName: file.name.replace(/\.[^.]+$/, ""),
                    locale: this.locale
                  });
            await this.storage.saveProject(imported);
            this.projects = [imported, ...this.projects];
            await this.selectProject(imported.id, "editor");
          } catch (err) {
            this.showToast(err instanceof Error ? err.message : String(err));
          }
        }
      }
    });
    input.click();
  }

  private showToast(msg: string): void {
    this.toastMessage = msg;
    this.render();
    setTimeout(() => {
      if (this.toastMessage === msg) {
        this.toastMessage = null;
        this.render();
      }
    }, 5500);
  }

  // =========================================================================
  // FLUJO DE CUENTA REGRESIVA Y GRABACIÓN
  // =========================================================================

  private async handleEnableDevices(ev: MouseEvent): Promise<void> {
    this.mediaErrorMessage = null;
    const proj = this.getActiveProject();
    try {
      await this.recorder.activateDevices(proj.recordingConfig, ev.isTrusted);
      this.sharedPreviewCanvas.classList.toggle("mirror", proj.recordingConfig.mirrorPreview);
      this.render();
    } catch (err) {
      const recErr =
        err instanceof RecorderEngineError
          ? err
          : new RecorderEngineError("generic", err instanceof Error ? err.message : String(err));
      this.mediaErrorMessage = this.formatMediaError(recErr);
      this.render();
    }
  }

  private handleStartRecordingButton(ev: MouseEvent): void {
    if (!ev.isTrusted || !this.recorder.isDevicesReady()) return;

    if (this.activeTake && !this.activeTake.meta.confirmedSaved) {
      const ok = window.confirm(t(this.locale, "confirmOverwriteUnsavedTake"));
      if (!ok) return;
    }

    const proj = this.getActiveProject();
    this.prompter.reset();

    if (proj.recordingConfig.countdownSeconds <= 0) {
      this.beginActualRecording(ev.isTrusted);
      return;
    }

    this.countdownRemaining = proj.recordingConfig.countdownSeconds;
    this.render();

    this.countdownInterval = setInterval(() => {
      if (this.countdownRemaining === null) return;
      this.countdownRemaining -= 1;
      if (this.countdownRemaining <= 0) {
        this.cancelCountdown(false, false);
        this.beginActualRecording(true);
      } else {
        this.render();
      }
    }, 1000);
  }

  private cancelCountdown(reRender = true, releaseHardware = true): void {
    if (this.countdownInterval !== null) {
      clearInterval(this.countdownInterval);
      this.countdownInterval = null;
    }
    this.countdownRemaining = null;
    if (releaseHardware && this.recorder.isDevicesReady()) {
      this.recorder.releaseDevices();
    }
    if (reRender) {
      this.render();
    }
  }

  private beginActualRecording(isTrustedFlow: boolean): void {
    const proj = this.getActiveProject();
    const block = this.getSelectedBlock(proj);
    try {
      const started = this.recorder.startRecording(isTrustedFlow);
      const takeId = generateId("take");
      this.currentRecordingTakeId = takeId;

      const aspectLabel =
        proj.recordingConfig.aspect === "custom"
          ? `${proj.recordingConfig.customRatioWidth}x${proj.recordingConfig.customRatioHeight}`
          : proj.recordingConfig.aspect;

      const filename = buildRecordingFilename({
        projectName: proj.name,
        ...(!proj.teleprompter.continuousBlocks && block ? { blockTitle: block.title } : {}),
        mode: proj.recordingConfig.mode,
        aspectLabel,
        mimeType: started.mimeType
      });

      void this.storage.initActiveTakeSession({
        takeId,
        projectId: proj.id,
        projectName: proj.name,
        blockId: block?.id ?? null,
        blockTitle: block?.title ?? proj.name,
        mode: proj.recordingConfig.mode,
        aspectLabel,
        mimeType: started.mimeType,
        filename,
        startedAt: new Date().toISOString(),
        durationSeconds: 0,
        width: started.width,
        height: started.height,
        completed: false,
        downloadTriggered: false,
        confirmedSaved: false,
        chunkCount: 0
      });

      this.prompter.requestRecordingWakeLock(true);
      this.startRecordingClock();
      this.render();

      if (proj.recordingConfig.autoScrollOnRecord) {
        this.prompter.setSpeed(proj.teleprompter.scrollSpeedPxPerSec);
        this.prompter.start();
      }
    } catch (err) {
      const recErr =
        err instanceof RecorderEngineError
          ? err
          : new RecorderEngineError("generic", err instanceof Error ? err.message : String(err));
      this.mediaErrorMessage = this.formatMediaError(recErr);
      this.render();
    }
  }

  private startRecordingClock(): void {
    this.stopRecordingClock();
    this.recordingClockInterval = setInterval(() => {
      if (this.clockTextEl) {
        const secs = this.recorder.getElapsedSeconds();
        const mm = String(Math.floor(secs / 60)).padStart(2, "0");
        const ss = String(secs % 60).padStart(2, "0");
        this.clockTextEl.textContent = `${mm}:${ss}`;
      }
    }, 250);
  }

  private stopRecordingClock(): void {
    if (this.recordingClockInterval !== null) {
      clearInterval(this.recordingClockInterval);
      this.recordingClockInterval = null;
    }
  }

  // =========================================================================
  // RENDERIZADO PRINCIPAL Y VISTAS MODULARES
  // =========================================================================

  render(): void {
    // Preservar contenedor scroll si seguimos en teleprompter para evitar saltos
    this.micMeterFillEl = null;
    this.clockTextEl = null;
    this.scrollToggleBtnEl = null;
    this.wakeLockPillEl = null;
    this.prompterContentEl = null;
    this.prompterGuideEl = null;

    const proj = this.getActiveProject();
    const isBusyRecording = this.recorder.isRecording() || this.countdownRemaining !== null;

    const shell = h(
      "div",
      { className: isBusyRecording ? "app-shell recording-mode" : "app-shell" },
      !isBusyRecording && this.renderTopBar(proj),
      !isBusyRecording && this.renderNavTabs(),
      this.toastMessage &&
        h(
          "div",
          { className: "banner danger", attrs: { role: "alert" } },
          h("span", { text: this.toastMessage }),
          h("button", {
            className: "btn sm ghost",
            text: t(this.locale, "closeBtn"),
            on: {
              click: () => {
                this.toastMessage = null;
                this.render();
              }
            }
          })
        ),
      this.storage.hasQuotaWarning() &&
        h(
          "div",
          { className: "banner warning", attrs: { role: "status" } },
          h("span", { text: t(this.locale, "storageQuotaWarn") })
        ),
      this.renderActiveTabView(proj),
      this.showShortcutsModal && this.renderShortcutsModal(),
      this.showPasteAiModal && this.renderPasteAiModal()
    );

    this.root.replaceChildren(shell);
  }

  private renderTopBar(proj: Project): HTMLElement {
    const backend = this.storage.getBackendKind();
    const storageText =
      backend === "indexeddb"
        ? t(this.locale, "storageIndexedDb")
        : backend === "localstorage"
          ? t(this.locale, "storageLocalStorage")
          : t(this.locale, "storageMemoryOnly");

    const storageClass =
      backend === "indexeddb"
        ? "pill success"
        : backend === "localstorage"
          ? "pill accent"
          : "pill warning";

    const hasUnsavedTake = this.activeTake !== null && !this.activeTake.meta.confirmedSaved;

    return h(
      "header",
      { className: "topbar" },
      h(
        "div",
        { className: "brand-group" },
        h("h1", { className: "brand-title", text: t(this.locale, "appTitle") }),
        h("span", { className: "pill accent", text: proj.name }),
        h("span", {
          className: storageClass,
          text: storageText,
          dataset: { testid: "storage-badge" }
        }),
        hasUnsavedTake &&
          h("span", {
            className: "pill warning",
            text: t(this.locale, "unsavedTakeBadge")
          })
      ),
      h(
        "div",
        { className: "topbar-actions" },
        h("button", {
          className: "btn sm",
          attrs: { type: "button" },
          dataset: { testid: "download-offline-html" },
          text: `⬇ ${t(this.locale, "downloadOfflineHtml")}`,
          on: { click: () => void this.downloadStandaloneHtml() }
        }),
        h("button", {
          className: "btn sm ghost",
          attrs: { type: "button" },
          text: t(this.locale, "shortcutsBtn"),
          on: {
            click: () => {
              this.showShortcutsModal = true;
              this.render();
            }
          }
        }),
        h(
          "select",
          {
            attrs: { "aria-label": t(this.locale, "langLabel") },
            dataset: { testid: "locale-select" },
            on: {
              change: (ev) => {
                const val = (ev.target as HTMLSelectElement).value as SupportedLocale;
                void this.switchLocale(val);
              }
            }
          },
          h("option", {
            text: "ES · Español",
            attrs: { value: "es", selected: this.locale === "es" }
          }),
          h("option", {
            text: "EN · English",
            attrs: { value: "en", selected: this.locale === "en" }
          })
        )
      )
    );
  }

  private renderNavTabs(): HTMLElement {
    const hasUnsavedTake = this.activeTake !== null && !this.activeTake.meta.confirmedSaved;
    const tabs: Array<{ id: WorkspaceTab; label: string; dot?: boolean }> = [
      { id: "projects", label: t(this.locale, "navProjects") },
      { id: "editor", label: t(this.locale, "navEditor") },
      { id: "prompter", label: t(this.locale, "navPrompter") },
      { id: "studio", label: t(this.locale, "navStudio") },
      { id: "review", label: t(this.locale, "navReview"), dot: hasUnsavedTake }
    ];

    return h(
      "nav",
      { className: "nav-tabs", attrs: { role: "tablist" } },
      ...tabs.map((item) =>
        h(
          "button",
          {
            className: "tab-btn",
            attrs: {
              type: "button",
              role: "tab",
              "aria-selected": this.tab === item.id ? "true" : "false"
            },
            dataset: { testid: `tab-${item.id}` },
            on: { click: () => this.switchTab(item.id) }
          },
          item.label,
          item.dot && h("span", { className: "tab-dot", attrs: { "aria-hidden": "true" } })
        )
      )
    );
  }

  private renderActiveTabView(proj: Project): HTMLElement {
    switch (this.tab) {
      case "projects":
        return this.renderProjectsView();
      case "editor":
        return this.renderEditorView(proj);
      case "prompter":
        return this.renderTeleprompterOnlyView(proj);
      case "studio":
        return this.renderStudioView(proj);
      case "review":
        return this.renderReviewView();
    }
  }

  // -------------------------------------------------------------------------
  // 1. VISTA DE PROYECTOS E INTERCAMBIO (JSON / MARKDOWN / IA)
  // -------------------------------------------------------------------------
  private renderProjectsView(): HTMLElement {
    const templates = getTemplatesForLocale(this.locale);

    return h(
      "div",
      { className: "blocks-stack" },
      h(
        "section",
        { className: "card" },
        h(
          "div",
          { className: "section-header" },
          h(
            "div",
            null,
            h("h2", { className: "section-title", text: t(this.locale, "projectsHeading") }),
            h("p", { className: "muted", text: t(this.locale, "projectsSub") })
          ),
          h(
            "div",
            { className: "toolbar-row" },
            h("button", {
              className: "btn primary",
              attrs: { type: "button" },
              dataset: { testid: "new-blank-project" },
              text: t(this.locale, "newBlankProject"),
              on: {
                click: async () => {
                  const blank = createEmptyProject({ locale: this.locale });
                  await this.storage.saveProject(blank);
                  this.projects = [blank, ...this.projects];
                  await this.selectProject(blank.id, "editor");
                }
              }
            }),
            h("button", {
              className: "btn",
              attrs: { type: "button" },
              dataset: { testid: "open-paste-ai" },
              text: t(this.locale, "pasteFromAiBtn"),
              on: {
                click: () => {
                  this.showPasteAiModal = true;
                  this.render();
                }
              }
            }),
            h("button", {
              className: "btn",
              attrs: { type: "button" },
              text: t(this.locale, "importJsonBtn"),
              on: { click: () => this.openFileImportPicker("json") }
            }),
            h("button", {
              className: "btn",
              attrs: { type: "button" },
              text: t(this.locale, "importTextMdBtn"),
              on: { click: () => this.openFileImportPicker("text") }
            })
          )
        ),
        h(
          "div",
          { className: "grid-cards" },
          ...this.projects.map((p) => {
            const isActive = p.id === this.activeProjectId;
            const dur = estimateProjectDuration(p.script.blocks, p.script.targetWordsPerMinute);
            return h(
              "article",
              {
                className: isActive ? "project-card active" : "project-card",
                dataset: { testid: "project-card" }
              },
              h(
                "div",
                null,
                h(
                  "div",
                  { className: "toolbar-row" },
                  h("h3", { text: p.name }),
                  isActive &&
                    h("span", { className: "pill accent", text: t(this.locale, "activeBadge") })
                ),
                p.description && h("p", { className: "muted", text: p.description }),
                h("p", {
                  className: "muted",
                  text: `${p.script.blocks.length} ${t(this.locale, "blocksCountLabel")} · ${dur.total.wordCount} ${t(this.locale, "wordsCountLabel")} · ${t(this.locale, "estDurationLabel")}: ${dur.total.formattedTime}`
                })
              ),
              h(
                "div",
                { className: "toolbar-row" },
                h("button", {
                  className: "btn sm primary",
                  attrs: { type: "button" },
                  text: t(this.locale, "openEditorBtn"),
                  on: { click: () => void this.selectProject(p.id, "editor") }
                }),
                h("button", {
                  className: "btn sm",
                  attrs: { type: "button" },
                  text: t(this.locale, "openPrompterBtn"),
                  on: { click: () => void this.selectProject(p.id, "prompter") }
                }),
                h("button", {
                  className: "btn sm ghost",
                  attrs: { type: "button" },
                  dataset: { testid: "export-project-json" },
                  text: t(this.locale, "exportJsonBtn"),
                  on: {
                    click: () => {
                      const json = exportProjectToJson(p);
                      this.triggerTextDownload(
                        `${p.id}.openprompter.json`,
                        json,
                        "application/json;charset=utf-8"
                      );
                    }
                  }
                }),
                h("button", {
                  className: "btn sm ghost",
                  attrs: { type: "button" },
                  text: t(this.locale, "exportMdBtn"),
                  on: {
                    click: () => {
                      const md = exportProjectToMarkdown(p);
                      this.triggerTextDownload(`${p.id}.md`, md, "text/markdown;charset=utf-8");
                    }
                  }
                }),
                h("button", {
                  className: "btn sm ghost",
                  attrs: { type: "button" },
                  text: t(this.locale, "duplicateProjectBtn"),
                  on: {
                    click: async () => {
                      const copy = importProjectFromJson(exportProjectToJson(p), {
                        assignNewId: true
                      });
                      copy.name = `${p.name} (${this.locale === "en" ? "copy" : "copia"})`;
                      await this.storage.saveProject(copy);
                      this.projects = [copy, ...this.projects];
                      this.render();
                    }
                  }
                }),
                this.projects.length > 1 &&
                  h("button", {
                    className: "btn sm ghost",
                    attrs: { type: "button" },
                    text: t(this.locale, "deleteProjectBtn"),
                    on: {
                      click: async () => {
                        if (!window.confirm(t(this.locale, "confirmDeleteProject"))) return;
                        await this.storage.deleteProject(p.id);
                        this.projects = this.projects.filter((item) => item.id !== p.id);
                        if (this.activeProjectId === p.id) {
                          this.activeProjectId = this.projects[0]?.id ?? "";
                          await this.storage.savePreferences({
                            locale: this.locale,
                            activeProjectId: this.activeProjectId
                          });
                        }
                        this.render();
                      }
                    }
                  })
              )
            );
          })
        )
      ),
      h(
        "section",
        { className: "card" },
        h("h2", { className: "section-title", text: t(this.locale, "fromTemplatesHeading") }),
        h(
          "div",
          { className: "grid-cards" },
          ...templates.map((tpl) =>
            h(
              "div",
              { className: "project-card" },
              h(
                "div",
                null,
                h("h3", { text: tpl.title }),
                h("p", { className: "muted", text: tpl.summary })
              ),
              h("button", {
                className: "btn sm",
                attrs: { type: "button" },
                text: t(this.locale, "useTemplateBtn"),
                on: {
                  click: async () => {
                    const created = tpl.build();
                    await this.storage.saveProject(created);
                    this.projects = [created, ...this.projects];
                    await this.selectProject(created.id, "editor");
                  }
                }
              })
            )
          )
        )
      )
    );
  }

  // -------------------------------------------------------------------------
  // 2. EDITOR DE GUIONES Y BLOQUES DINÁMICOS
  // -------------------------------------------------------------------------
  private renderEditorView(proj: Project): HTMLElement {
    const breakdown = estimateProjectDuration(proj.script.blocks, proj.script.targetWordsPerMinute);

    const totalBadge = h("span", {
      className: "pill accent",
      dataset: { testid: "total-duration-pill" },
      text: `${t(this.locale, "totalReadingTime")}: ${breakdown.total.formattedTime} (${breakdown.total.wordCount} ${t(this.locale, "wordsCountLabel")})`
    });

    const blockDurationBadges = new Map<string, HTMLElement>();

    const refreshLiveDurations = () => {
      const p = this.getActiveProject();
      const nextBreakdown = estimateProjectDuration(p.script.blocks, p.script.targetWordsPerMinute);
      totalBadge.textContent = `${t(this.locale, "totalReadingTime")}: ${nextBreakdown.total.formattedTime} (${nextBreakdown.total.wordCount} ${t(this.locale, "wordsCountLabel")})`;
      for (const b of nextBreakdown.blocks) {
        const pill = blockDurationBadges.get(b.blockId);
        if (pill) {
          pill.textContent = `${b.estimate.formattedTime} · ${b.estimate.wordCount} ${t(this.locale, "wordsCountLabel")}`;
        }
      }
    };

    return h(
      "section",
      { className: "card" },
      h(
        "div",
        { className: "section-header" },
        h(
          "div",
          { className: "toolbar-row" },
          h("h2", { className: "section-title", text: t(this.locale, "editorHeading") }),
          totalBadge
        ),
        h(
          "div",
          { className: "toolbar-row" },
          h("button", {
            className: "btn",
            attrs: { type: "button" },
            text: t(this.locale, "addBlockBtn"),
            dataset: { testid: "add-block-btn" },
            on: {
              click: () => {
                this.updateActiveProject((p) => {
                  const res = addScriptBlock(p);
                  this.selectedBlockId = res.createdBlock.id;
                  return res.project;
                });
              }
            }
          }),
          h("button", {
            className: "btn",
            attrs: { type: "button" },
            text: t(this.locale, "goToPrompterBtn"),
            on: { click: () => this.switchTab("prompter") }
          }),
          h("button", {
            className: "btn primary",
            attrs: { type: "button" },
            text: t(this.locale, "goToStudioBtn"),
            on: { click: () => this.switchTab("studio") }
          })
        )
      ),
      h(
        "div",
        { className: "meta-grid" },
        h(
          "label",
          { className: "field" },
          t(this.locale, "projectNameLabel"),
          h("input", {
            attrs: { type: "text", value: proj.name, maxlength: 160 },
            dataset: { testid: "project-name-input" },
            on: {
              input: (ev) => {
                const val = (ev.target as HTMLInputElement).value;
                this.updateActiveProject(
                  (p) => ({
                    ...p,
                    name: val.trim() || p.name,
                    script: { ...p.script, title: val.trim() || p.script.title }
                  }),
                  false
                );
              }
            }
          })
        ),
        h(
          "label",
          { className: "field" },
          t(this.locale, "projectDescLabel"),
          h("input", {
            attrs: { type: "text", value: proj.description ?? "", maxlength: 400 },
            on: {
              input: (ev) => {
                const val = (ev.target as HTMLInputElement).value;
                this.updateActiveProject(
                  (p) => ({
                    ...p,
                    ...(val.trim() ? { description: val.trim() } : {})
                  }),
                  false
                );
              }
            }
          })
        ),
        h(
          "label",
          { className: "field" },
          t(this.locale, "wpmLabel"),
          h("input", {
            attrs: {
              type: "number",
              min: 60,
              max: 300,
              value: proj.script.targetWordsPerMinute
            },
            on: {
              input: (ev) => {
                const num = Number((ev.target as HTMLInputElement).value);
                if (Number.isFinite(num) && num >= 60 && num <= 300) {
                  this.updateActiveProject(
                    (p) => ({
                      ...p,
                      script: { ...p.script, targetWordsPerMinute: Math.round(num) }
                    }),
                    false
                  );
                  refreshLiveDurations();
                }
              }
            }
          })
        )
      ),
      h(
        "div",
        { className: "blocks-stack" },
        ...proj.script.blocks.map((block, index) => {
          const est = breakdown.blocks[index]?.estimate;
          const blockPill = h("span", {
            className: "pill",
            text: `${est?.formattedTime ?? "00:00"} · ${est?.wordCount ?? 0} ${t(this.locale, "wordsCountLabel")}`
          });
          blockDurationBadges.set(block.id, blockPill);

          return h(
            "article",
            {
              className: "block-editor-card",
              dataset: { testid: "script-block-card", blockId: block.id }
            },
            h(
              "div",
              { className: "block-header-bar" },
              h(
                "div",
                { className: "toolbar-row", attrs: { style: "flex: 1;" } },
                h("input", {
                  className: "title-input",
                  attrs: {
                    type: "text",
                    value: block.title,
                    maxlength: 160,
                    "aria-label": t(this.locale, "blockNameLabel")
                  },
                  dataset: { testid: "block-title-input" },
                  on: {
                    input: (ev) => {
                      const val = (ev.target as HTMLInputElement).value;
                      this.updateActiveProject(
                        (p) => updateScriptBlock(p, block.id, { title: val }),
                        false
                      );
                    }
                  }
                }),
                blockPill
              ),
              h(
                "div",
                { className: "toolbar-row" },
                h("button", {
                  className: "btn sm ghost",
                  attrs: { type: "button", disabled: index === 0 },
                  dataset: { testid: "move-block-up" },
                  text: t(this.locale, "moveUpBtn"),
                  on: {
                    click: () => this.updateActiveProject((p) => moveScriptBlock(p, block.id, "up"))
                  }
                }),
                h("button", {
                  className: "btn sm ghost",
                  attrs: {
                    type: "button",
                    disabled: index === proj.script.blocks.length - 1
                  },
                  dataset: { testid: "move-block-down" },
                  text: t(this.locale, "moveDownBtn"),
                  on: {
                    click: () =>
                      this.updateActiveProject((p) => moveScriptBlock(p, block.id, "down"))
                  }
                }),
                h("button", {
                  className: "btn sm ghost",
                  attrs: { type: "button" },
                  dataset: { testid: "duplicate-block" },
                  text: t(this.locale, "duplicateBlockBtn"),
                  on: {
                    click: () =>
                      this.updateActiveProject((p) => duplicateScriptBlock(p, block.id).project)
                  }
                }),
                h("button", {
                  className: "btn sm ghost",
                  attrs: { type: "button" },
                  dataset: { testid: "delete-block" },
                  text: t(this.locale, "deleteBlockBtn"),
                  on: {
                    click: () => this.updateActiveProject((p) => removeScriptBlock(p, block.id))
                  }
                })
              )
            ),
            h(
              "label",
              { className: "field" },
              t(this.locale, "blockNotesLabel"),
              h("input", {
                attrs: { type: "text", value: block.notes ?? "", maxlength: 1000 },
                on: {
                  input: (ev) => {
                    const val = (ev.target as HTMLInputElement).value;
                    this.updateActiveProject(
                      (p) => updateScriptBlock(p, block.id, { notes: val }),
                      false
                    );
                  }
                }
              })
            ),
            h(
              "label",
              { className: "field" },
              t(this.locale, "blockTextLabel"),
              h("textarea", {
                attrs: {
                  placeholder: t(this.locale, "blockTextPlaceholder"),
                  rows: Math.max(3, Math.min(10, block.paragraphs.length * 2 + 1))
                },
                dataset: { testid: "block-textarea" },
                text: paragraphsToEditableText(block.paragraphs),
                on: {
                  input: (ev) => {
                    const raw = (ev.target as HTMLTextAreaElement).value;
                    const paragraphs = splitTextToParagraphs(raw);
                    this.updateActiveProject(
                      (p) => updateScriptBlock(p, block.id, { paragraphs }),
                      false
                    );
                    refreshLiveDurations();
                  }
                }
              })
            )
          );
        })
      )
    );
  }

  // -------------------------------------------------------------------------
  // 3. MODO SOLO TELEPROMPTER (SIN SOLICITAR CÁMARA NI MICRÓFONO)
  // -------------------------------------------------------------------------
  private renderTeleprompterOnlyView(proj: Project): HTMLElement {
    return h(
      "div",
      { className: "blocks-stack" },
      this.renderTeleprompterToolbar(proj, true),
      this.renderTeleprompterStage(proj)
    );
  }

  private renderTeleprompterToolbar(proj: Project, includePlayButtons: boolean): HTMLElement {
    const prefs = proj.teleprompter;
    const speedValueSpan = h("strong", { text: `${prefs.scrollSpeedPxPerSec}` });
    const fontValueSpan = h("strong", { text: `${prefs.fontSizePx}px` });
    const lhValueSpan = h("strong", { text: prefs.lineHeight.toFixed(2) });
    const widthValueSpan = h("strong", { text: `${prefs.readingWidthPercent}%` });
    const guidePosValueSpan = h("strong", { text: `${prefs.guideTopPercent}%` });

    if (includePlayButtons) {
      this.wakeLockPillEl = h("span", {
        className: "pill success",
        attrs: { hidden: !this.prompter.isWakeLockActive() },
        text: t(this.locale, "wakeLockActive")
      });

      this.scrollToggleBtnEl = h("button", {
        className: "btn primary",
        attrs: { type: "button" },
        dataset: { testid: "prompter-toggle-btn" },
        text: this.prompter.isScrolling()
          ? t(this.locale, "prompterPause")
          : t(this.locale, "prompterStart"),
        on: {
          click: () => {
            this.prompter.setSpeed(this.getActiveProject().teleprompter.scrollSpeedPxPerSec);
            this.prompter.toggle();
          }
        }
      });
    }

    const blockPickerSelect = h(
      "select",
      {
        attrs: {
          "aria-label": t(this.locale, "prompterSelectBlock"),
          style: "width: auto;",
          hidden: prefs.continuousBlocks
        },
        on: {
          change: (ev) => {
            this.selectedBlockId = (ev.target as HTMLSelectElement).value;
            const liveRecording = this.recorder.isRecording() || this.countdownRemaining !== null;
            if (liveRecording && this.prompterContentEl) {
              this.prompterContentEl.replaceChildren(
                ...this.buildPrompterParagraphNodes(this.getActiveProject())
              );
              this.prompter.nudgeBy(0);
            } else {
              this.prompter.reset();
              this.render();
            }
          }
        }
      },
      ...proj.script.blocks.map((b) =>
        h("option", {
          text: b.title,
          attrs: { value: b.id, selected: b.id === this.selectedBlockId }
        })
      )
    );

    return h(
      "div",
      { className: "prompter-controls" },
      includePlayButtons && this.scrollToggleBtnEl,
      includePlayButtons &&
        h("button", {
          className: "btn",
          attrs: { type: "button" },
          dataset: { testid: "prompter-reset-btn" },
          text: t(this.locale, "prompterReset"),
          on: { click: () => this.prompter.reset() }
        }),
      includePlayButtons &&
        h("button", {
          className: "btn ghost",
          attrs: { type: "button" },
          text: document.fullscreenElement
            ? t(this.locale, "prompterExitFullscreen")
            : t(this.locale, "prompterFullscreen"),
          on: { click: () => void this.toggleFullscreen() }
        }),
      h(
        "select",
        {
          attrs: {
            "aria-label": t(this.locale, "prompterContinuous"),
            style: "width: auto;"
          },
          on: {
            change: (ev) => {
              const continuous = (ev.target as HTMLSelectElement).value === "all";
              blockPickerSelect.hidden = continuous;
              const liveRecording = this.recorder.isRecording() || this.countdownRemaining !== null;
              if (liveRecording) {
                this.applyLiveTeleprompterPrefs({ continuousBlocks: continuous });
                if (this.prompterContentEl) {
                  this.prompterContentEl.replaceChildren(
                    ...this.buildPrompterParagraphNodes(this.getActiveProject())
                  );
                }
              } else {
                this.updateActiveProject((p) =>
                  updateTeleprompterPreferences(p, { continuousBlocks: continuous })
                );
              }
            }
          }
        },
        h("option", {
          text: t(this.locale, "prompterContinuous"),
          attrs: { value: "all", selected: prefs.continuousBlocks }
        }),
        h("option", {
          text: t(this.locale, "prompterSingleBlock"),
          attrs: { value: "single", selected: !prefs.continuousBlocks }
        })
      ),
      blockPickerSelect,
      h(
        "label",
        { className: "slider-inline" },
        t(this.locale, "prompterSpeed"),
        h("input", {
          attrs: {
            type: "range",
            min: 4,
            max: 160,
            value: prefs.scrollSpeedPxPerSec
          },
          dataset: { testid: "prompter-speed-slider" },
          on: {
            input: (ev) => {
              const v = Number((ev.target as HTMLInputElement).value);
              speedValueSpan.textContent = String(v);
              this.applyLiveTeleprompterPrefs({ scrollSpeedPxPerSec: v });
            }
          }
        }),
        speedValueSpan
      ),
      h(
        "label",
        { className: "slider-inline" },
        t(this.locale, "prompterFontSize"),
        h("input", {
          attrs: { type: "range", min: 18, max: 84, value: prefs.fontSizePx },
          dataset: { testid: "prompter-fontsize-slider" },
          on: {
            input: (ev) => {
              const v = Number((ev.target as HTMLInputElement).value);
              fontValueSpan.textContent = `${v}px`;
              this.applyLiveTeleprompterPrefs({ fontSizePx: v });
            }
          }
        }),
        fontValueSpan
      ),
      h(
        "label",
        { className: "slider-inline" },
        t(this.locale, "prompterLineHeight"),
        h("input", {
          attrs: {
            type: "range",
            min: 1.2,
            max: 2.2,
            step: 0.05,
            value: prefs.lineHeight
          },
          dataset: { testid: "prompter-lineheight-slider" },
          on: {
            input: (ev) => {
              const v = Number((ev.target as HTMLInputElement).value);
              lhValueSpan.textContent = v.toFixed(2);
              this.applyLiveTeleprompterPrefs({ lineHeight: v });
            }
          }
        }),
        lhValueSpan
      ),
      h(
        "label",
        { className: "slider-inline" },
        t(this.locale, "prompterWidth"),
        h("input", {
          attrs: {
            type: "range",
            min: 32,
            max: 100,
            value: prefs.readingWidthPercent
          },
          dataset: { testid: "prompter-width-slider" },
          on: {
            input: (ev) => {
              const v = Number((ev.target as HTMLInputElement).value);
              widthValueSpan.textContent = `${v}%`;
              this.applyLiveTeleprompterPrefs({ readingWidthPercent: v });
            }
          }
        }),
        widthValueSpan
      ),
      h(
        "label",
        { className: "slider-inline" },
        t(this.locale, "prompterGuidePos"),
        h("input", {
          attrs: {
            type: "range",
            min: 4,
            max: 65,
            value: prefs.guideTopPercent
          },
          dataset: { testid: "prompter-guide-pos-slider" },
          on: {
            input: (ev) => {
              const v = Number((ev.target as HTMLInputElement).value);
              guidePosValueSpan.textContent = `${v}%`;
              this.applyLiveTeleprompterPrefs({ guideTopPercent: v });
            }
          }
        }),
        guidePosValueSpan
      ),
      h(
        "label",
        { className: "check-field" },
        h("input", {
          attrs: { type: "checkbox", checked: prefs.compactReadingMode },
          dataset: { testid: "prompter-compact-toggle" },
          on: {
            change: (ev) => {
              this.applyLiveTeleprompterPrefs({
                compactReadingMode: (ev.target as HTMLInputElement).checked
              });
            }
          }
        }),
        t(this.locale, "prompterCompactMode")
      ),
      h(
        "label",
        { className: "check-field" },
        h("input", {
          attrs: { type: "checkbox", checked: prefs.mirrorHorizontal },
          dataset: { testid: "prompter-mirror-h" },
          on: {
            change: (ev) => {
              this.applyLiveTeleprompterPrefs({
                mirrorHorizontal: (ev.target as HTMLInputElement).checked
              });
            }
          }
        }),
        t(this.locale, "prompterMirrorH")
      ),
      h(
        "label",
        { className: "check-field" },
        h("input", {
          attrs: { type: "checkbox", checked: prefs.mirrorVertical },
          dataset: { testid: "prompter-mirror-v" },
          on: {
            change: (ev) => {
              this.applyLiveTeleprompterPrefs({
                mirrorVertical: (ev.target as HTMLInputElement).checked
              });
            }
          }
        }),
        t(this.locale, "prompterMirrorV")
      ),
      h(
        "label",
        { className: "check-field" },
        h("input", {
          attrs: { type: "checkbox", checked: prefs.showReadingGuide },
          dataset: { testid: "prompter-guide-toggle" },
          on: {
            change: (ev) => {
              this.applyLiveTeleprompterPrefs({
                showReadingGuide: (ev.target as HTMLInputElement).checked
              });
            }
          }
        }),
        t(this.locale, "prompterGuide")
      ),
      includePlayButtons && this.wakeLockPillEl
    );
  }

  private renderTeleprompterStage(proj: Project): HTMLElement {
    const prefs = proj.teleprompter;

    const contentClasses = [
      "prompter-content",
      prefs.compactReadingMode ? "compact-reading" : "",
      prefs.mirrorHorizontal ? "mirror-h" : "",
      prefs.mirrorVertical ? "mirror-v" : ""
    ]
      .filter(Boolean)
      .join(" ");

    const contentNode = h(
      "div",
      {
        className: contentClasses,
        attrs: {
          style: `font-size: ${prefs.fontSizePx}px; line-height: ${prefs.lineHeight}; max-width: ${prefs.readingWidthPercent}%;`
        },
        dataset: { testid: "prompter-content" }
      },
      ...this.buildPrompterParagraphNodes(proj)
    );

    this.prompterContentEl = contentNode;

    const scroller = h(
      "div",
      {
        className: "prompter-scroller",
        attrs: {
          tabindex: 0,
          role: "region",
          "aria-label": "Teleprompter"
        },
        dataset: { testid: "prompter-scroller" }
      },
      contentNode
    );

    this.prompter.setSpeed(prefs.scrollSpeedPxPerSec);
    this.prompter.attachContainer(scroller);

    const guide = h(
      "div",
      {
        className: "eye-line-guide",
        attrs: {
          hidden: !prefs.showReadingGuide,
          "aria-hidden": "true",
          style: `top: ${prefs.guideTopPercent}%;`
        },
        dataset: { testid: "eye-line-guide" }
      },
      h("span", { text: "▶" }),
      h("span", { className: "eye-line-tag", text: t(this.locale, "eyeLineHint") }),
      h("span", { text: "◀" })
    );
    this.prompterGuideEl = guide;

    return h("div", { className: "prompter-stage" }, guide, scroller);
  }

  // -------------------------------------------------------------------------
  // 4 & 5. ESTUDIO DE GRABACIÓN (CONFIGURACIÓN + HUD GRABACIÓN ACTIVA)
  // -------------------------------------------------------------------------
  private renderStudioView(proj: Project): HTMLElement {
    if (this.recorder.isRecording() || this.countdownRemaining !== null) {
      return this.renderActiveRecordingHud(proj);
    }

    const cfg = proj.recordingConfig;
    const isFileProtocol = window.location.protocol === "file:";
    const videoDevices = this.devices.filter((d) => d.kind === "videoinput");
    const audioDevices = this.devices.filter((d) => d.kind === "audioinput");
    const requestedDims = calculateTargetDimensions({
      aspect: cfg.aspect,
      quality: cfg.quality,
      customRatioWidth: cfg.customRatioWidth,
      customRatioHeight: cfg.customRatioHeight
    });

    this.sharedPreviewCanvas.classList.toggle("mirror", cfg.mirrorPreview);

    const micFill = h("div", {
      className: "mic-meter-fill",
      attrs: { style: `width: ${this.micLevelPercent}%;` }
    });
    this.micMeterFillEl = micFill;

    return h(
      "div",
      { className: "blocks-stack" },
      isFileProtocol &&
        h(
          "div",
          { className: "banner", dataset: { testid: "file-protocol-banner" } },
          h(
            "div",
            null,
            h("strong", { text: t(this.locale, "fileProtocolNoticeTitle") }),
            h("p", { className: "muted", text: t(this.locale, "fileProtocolNoticeBody") })
          )
        ),
      this.mediaErrorMessage &&
        h(
          "div",
          {
            className: "banner danger",
            attrs: { role: "alert" },
            dataset: { testid: "media-error-banner" }
          },
          h("span", { text: this.mediaErrorMessage }),
          h("button", {
            className: "btn sm",
            attrs: { type: "button" },
            text: t(this.locale, "navPrompter"),
            on: { click: () => this.switchTab("prompter") }
          })
        ),
      h(
        "div",
        { className: "studio-grid" },
        // Panel izquierdo: Configuración
        h(
          "section",
          { className: "card blocks-stack", attrs: { style: "margin: 0;" } },
          h("h2", { className: "section-title", text: t(this.locale, "studioSetupHeading") }),
          h(
            "div",
            { className: "form-grid-2" },
            h(
              "label",
              { className: "field" },
              t(this.locale, "studioModeLabel"),
              h(
                "select",
                {
                  dataset: { testid: "capture-mode-select" },
                  on: {
                    change: (ev) => {
                      const mode = (ev.target as HTMLSelectElement).value as CaptureMode;
                      this.recorder.releaseDevices();
                      this.updateActiveProject((p) => updateRecordingConfig(p, { mode }));
                    }
                  }
                },
                h("option", {
                  text: t(this.locale, "modeVideoAudio"),
                  attrs: { value: "video", selected: cfg.mode === "video" }
                }),
                h("option", {
                  text: t(this.locale, "modeAudioOnly"),
                  attrs: { value: "audio", selected: cfg.mode === "audio" }
                }),
                h("option", {
                  text: t(this.locale, "modeVideoSilent"),
                  attrs: { value: "silent", selected: cfg.mode === "silent" }
                })
              )
            ),
            h(
              "label",
              { className: "field" },
              t(this.locale, "countdownLabel"),
              h(
                "select",
                {
                  dataset: { testid: "countdown-select" },
                  on: {
                    change: (ev) => {
                      const secs = Number((ev.target as HTMLSelectElement).value);
                      this.updateActiveProject((p) =>
                        updateRecordingConfig(p, { countdownSeconds: secs })
                      );
                    }
                  }
                },
                h("option", {
                  text: t(this.locale, "countdownOff"),
                  attrs: { value: 0, selected: cfg.countdownSeconds === 0 }
                }),
                h("option", {
                  text: "3 s",
                  attrs: { value: 3, selected: cfg.countdownSeconds === 3 }
                }),
                h("option", {
                  text: "5 s",
                  attrs: { value: 5, selected: cfg.countdownSeconds === 5 }
                }),
                h("option", {
                  text: "10 s",
                  attrs: { value: 10, selected: cfg.countdownSeconds === 10 }
                })
              )
            )
          ),
          // Selectores de cámara y micrófono
          h(
            "div",
            { className: "form-grid-2" },
            cfg.mode !== "audio" &&
              h(
                "label",
                { className: "field" },
                t(this.locale, "cameraDeviceLabel"),
                h(
                  "select",
                  {
                    dataset: { testid: "camera-select" },
                    on: {
                      change: (ev) => {
                        const id = (ev.target as HTMLSelectElement).value;
                        this.recorder.releaseDevices();
                        this.updateActiveProject((p) => {
                          const next = { ...p.recordingConfig };
                          if (id) next.preferredVideoDeviceId = id;
                          else delete next.preferredVideoDeviceId;
                          return { ...p, recordingConfig: next };
                        });
                      }
                    }
                  },
                  h("option", {
                    text: t(this.locale, "defaultDeviceOption"),
                    attrs: { value: "", selected: !cfg.preferredVideoDeviceId }
                  }),
                  ...videoDevices.map((d) =>
                    h("option", {
                      text: d.label,
                      attrs: {
                        value: d.deviceId,
                        selected: cfg.preferredVideoDeviceId === d.deviceId
                      }
                    })
                  )
                )
              ),
            cfg.mode !== "silent" &&
              h(
                "label",
                { className: "field" },
                t(this.locale, "micDeviceLabel"),
                h(
                  "select",
                  {
                    dataset: { testid: "mic-select" },
                    on: {
                      change: (ev) => {
                        const id = (ev.target as HTMLSelectElement).value;
                        this.recorder.releaseDevices();
                        this.updateActiveProject((p) => {
                          const next = { ...p.recordingConfig };
                          if (id) next.preferredAudioDeviceId = id;
                          else delete next.preferredAudioDeviceId;
                          return { ...p, recordingConfig: next };
                        });
                      }
                    }
                  },
                  h("option", {
                    text: t(this.locale, "defaultDeviceOption"),
                    attrs: { value: "", selected: !cfg.preferredAudioDeviceId }
                  }),
                  ...audioDevices.map((d) =>
                    h("option", {
                      text: d.label,
                      attrs: {
                        value: d.deviceId,
                        selected: cfg.preferredAudioDeviceId === d.deviceId
                      }
                    })
                  )
                )
              )
          ),
          // Parámetros de formato de video
          cfg.mode !== "audio" &&
            h(
              "div",
              { className: "blocks-stack", attrs: { style: "margin: 0;" } },
              h(
                "div",
                { className: "form-grid-2" },
                h(
                  "label",
                  { className: "field" },
                  t(this.locale, "aspectLabel"),
                  h(
                    "select",
                    {
                      dataset: { testid: "aspect-select" },
                      on: {
                        change: (ev) => {
                          const aspect = (ev.target as HTMLSelectElement)
                            .value as AspectRatioPreset;
                          this.recorder.releaseDevices();
                          this.updateActiveProject((p) => updateRecordingConfig(p, { aspect }));
                        }
                      }
                    },
                    h("option", {
                      text: t(this.locale, "aspect16x9"),
                      attrs: { value: "16:9", selected: cfg.aspect === "16:9" }
                    }),
                    h("option", {
                      text: t(this.locale, "aspect9x16"),
                      attrs: { value: "9:16", selected: cfg.aspect === "9:16" }
                    }),
                    h("option", {
                      text: t(this.locale, "aspect4x3"),
                      attrs: { value: "4:3", selected: cfg.aspect === "4:3" }
                    }),
                    h("option", {
                      text: t(this.locale, "aspect3x4"),
                      attrs: { value: "3:4", selected: cfg.aspect === "3:4" }
                    }),
                    h("option", {
                      text: t(this.locale, "aspect1x1"),
                      attrs: { value: "1:1", selected: cfg.aspect === "1:1" }
                    }),
                    h("option", {
                      text: t(this.locale, "aspect21x9"),
                      attrs: { value: "21:9", selected: cfg.aspect === "21:9" }
                    }),
                    h("option", {
                      text: t(this.locale, "aspectCustom"),
                      attrs: { value: "custom", selected: cfg.aspect === "custom" }
                    })
                  )
                ),
                h(
                  "label",
                  { className: "field" },
                  t(this.locale, "qualityLabel"),
                  h(
                    "select",
                    {
                      dataset: { testid: "quality-select" },
                      on: {
                        change: (ev) => {
                          const quality = Number(
                            (ev.target as HTMLSelectElement).value
                          ) as QualityTier;
                          this.recorder.releaseDevices();
                          this.updateActiveProject((p) => updateRecordingConfig(p, { quality }));
                        }
                      }
                    },
                    ...([480, 720, 1080, 1440, 2160] as const).map((q) =>
                      h("option", {
                        text: `${q} px`,
                        attrs: { value: q, selected: cfg.quality === q }
                      })
                    )
                  )
                )
              ),
              cfg.aspect === "custom" &&
                h(
                  "div",
                  { className: "form-grid-2" },
                  h(
                    "label",
                    { className: "field" },
                    t(this.locale, "customWidthLabel"),
                    h("input", {
                      attrs: {
                        type: "number",
                        min: 1,
                        max: 100,
                        value: cfg.customRatioWidth
                      },
                      on: {
                        change: (ev) => {
                          const v = Math.max(
                            1,
                            Math.min(100, Number((ev.target as HTMLInputElement).value) || 16)
                          );
                          this.recorder.releaseDevices();
                          this.updateActiveProject((p) =>
                            updateRecordingConfig(p, { customRatioWidth: v })
                          );
                        }
                      }
                    })
                  ),
                  h(
                    "label",
                    { className: "field" },
                    t(this.locale, "customHeightLabel"),
                    h("input", {
                      attrs: {
                        type: "number",
                        min: 1,
                        max: 100,
                        value: cfg.customRatioHeight
                      },
                      on: {
                        change: (ev) => {
                          const v = Math.max(
                            1,
                            Math.min(100, Number((ev.target as HTMLInputElement).value) || 9)
                          );
                          this.recorder.releaseDevices();
                          this.updateActiveProject((p) =>
                            updateRecordingConfig(p, { customRatioHeight: v })
                          );
                        }
                      }
                    })
                  )
                ),
              h(
                "label",
                { className: "field" },
                t(this.locale, "fpsLabel"),
                h(
                  "select",
                  {
                    dataset: { testid: "fps-select" },
                    on: {
                      change: (ev) => {
                        const fps = Number(
                          (ev.target as HTMLSelectElement).value
                        ) as FrameRatePreset;
                        this.recorder.releaseDevices();
                        this.updateActiveProject((p) => updateRecordingConfig(p, { fps }));
                      }
                    }
                  },
                  ...([24, 30, 60] as const).map((f) =>
                    h("option", {
                      text: `${f} FPS`,
                      attrs: { value: f, selected: cfg.fps === f }
                    })
                  )
                )
              ),
              h(
                "label",
                { className: "check-field" },
                h("input", {
                  attrs: { type: "checkbox", checked: cfg.mirrorPreview },
                  on: {
                    change: (ev) => {
                      const mirrorPreview = (ev.target as HTMLInputElement).checked;
                      this.sharedPreviewCanvas.classList.toggle("mirror", mirrorPreview);
                      this.updateActiveProject(
                        (p) => updateRecordingConfig(p, { mirrorPreview }),
                        false
                      );
                    }
                  }
                }),
                t(this.locale, "cameraMirrorLabel")
              )
            ),
          h(
            "label",
            { className: "check-field" },
            h("input", {
              attrs: { type: "checkbox", checked: cfg.autoScrollOnRecord },
              on: {
                change: (ev) => {
                  const autoScrollOnRecord = (ev.target as HTMLInputElement).checked;
                  this.updateActiveProject(
                    (p) => updateRecordingConfig(p, { autoScrollOnRecord }),
                    false
                  );
                }
              }
            }),
            t(this.locale, "autoScrollOnRecordLabel")
          ),
          h(
            "div",
            { className: "toolbar-row" },
            h("button", {
              className: "btn",
              attrs: { type: "button" },
              dataset: { testid: "enable-devices-btn" },
              text: t(this.locale, "enableDevicesBtn"),
              on: { click: (ev) => void this.handleEnableDevices(ev) }
            }),
            this.recorder.isDevicesReady() &&
              h("button", {
                className: "btn ghost",
                attrs: { type: "button" },
                dataset: { testid: "release-devices-btn" },
                text: t(this.locale, "releaseDevicesBtn"),
                on: {
                  click: () => {
                    this.recorder.releaseDevices();
                    this.render();
                  }
                }
              }),
            h("button", {
              className: "btn ghost sm",
              attrs: { type: "button" },
              text: t(this.locale, "refreshDevicesBtn"),
              on: { click: () => void this.recorder.refreshDeviceList() }
            }),
            h("button", {
              className: "btn success",
              attrs: { type: "button", disabled: !this.recorder.isDevicesReady() },
              dataset: { testid: "start-recording-btn" },
              text: t(this.locale, "startRecordBtn"),
              on: { click: (ev) => this.handleStartRecordingButton(ev) }
            })
          )
        ),
        // Panel derecho: Vista previa + Medidor de micrófono + Diagnóstico honesto
        h(
          "section",
          { className: "card blocks-stack", attrs: { style: "margin: 0;" } },
          h("h2", { className: "section-title", text: t(this.locale, "diagHeading") }),
          cfg.mode !== "audio" &&
            h(
              "div",
              { className: "preview-box" },
              this.recorder.isDevicesReady()
                ? this.sharedPreviewCanvas
                : h("p", {
                    className: "muted",
                    text: t(this.locale, "diagPendingActivation")
                  })
            ),
          cfg.mode !== "silent" &&
            h(
              "div",
              null,
              h(
                "div",
                { className: "mic-meter-row" },
                h("span", {
                  className: "muted",
                  text: t(this.locale, "micActivityLabel")
                }),
                h(
                  "div",
                  {
                    className: "mic-meter-track",
                    attrs: {
                      role: "progressbar",
                      "aria-valuemin": 0,
                      "aria-valuemax": 100
                    },
                    dataset: { testid: "mic-meter" }
                  },
                  micFill
                )
              ),
              !this.recorder.isDevicesReady() &&
                h("small", { className: "muted", text: t(this.locale, "micSilentHint") })
            ),
          this.renderDiagnosticsSummary(cfg, requestedDims)
        )
      )
    );
  }

  private renderDiagnosticsSummary(
    cfg: Project["recordingConfig"],
    requestedDims: { width: number; height: number }
  ): HTMLElement {
    if (cfg.mode === "audio") {
      return h("p", {
        className: "muted",
        dataset: { testid: "diagnostics-summary" },
        text: `${t(this.locale, "diagAudioOnlyMode")}${this.diagnostics?.output?.mimeType ? ` · ${this.diagnostics.output.mimeType}` : ""}`
      });
    }

    const diag = this.diagnostics;
    const reqText = `${requestedDims.width} × ${requestedDims.height} px · ${cfg.fps} FPS`;
    const sensorText = diag?.actualSensor
      ? `${diag.actualSensor.width} × ${diag.actualSensor.height} px${diag.actualSensor.fps ? ` · ${diag.actualSensor.fps} FPS` : ""}${diag.actualSensor.deviceLabel ? ` (${diag.actualSensor.deviceLabel})` : ""}`
      : t(this.locale, "diagPendingActivation");

    const outText = diag?.output
      ? `${diag.output.width} × ${diag.output.height} px · ${diag.output.fps} FPS${diag.output.mimeType ? ` · ${diag.output.mimeType}` : ""}`
      : "—";

    return h(
      "div",
      { dataset: { testid: "diagnostics-summary" } },
      h(
        "table",
        { className: "diag-table" },
        h(
          "tbody",
          null,
          h(
            "tr",
            null,
            h("th", { text: t(this.locale, "diagRequested") }),
            h("td", { text: reqText, dataset: { testid: "diag-requested" } })
          ),
          h(
            "tr",
            null,
            h("th", { text: t(this.locale, "diagActualSensor") }),
            h("td", { text: sensorText, dataset: { testid: "diag-sensor" } })
          ),
          h(
            "tr",
            null,
            h("th", { text: t(this.locale, "diagEffectiveOutput") }),
            h("td", { text: outText, dataset: { testid: "diag-output" } })
          )
        )
      ),
      diag?.output?.upscaledFromSensor &&
        h(
          "div",
          {
            className: "banner warning",
            attrs: { style: "margin-top: 10px;" },
            dataset: { testid: "upscale-warning" }
          },
          h("span", { text: t(this.locale, "diagUpscaleWarning") })
        ),
      diag?.output &&
        !diag.output.upscaledFromSensor &&
        h("p", {
          className: "muted",
          attrs: { style: "margin-top: 8px;" },
          text: diag.output.usesCanvasCrop
            ? t(this.locale, "diagCropInfo")
            : t(this.locale, "diagNativeInfo")
        })
    );
  }

  private renderActiveRecordingHud(proj: Project): HTMLElement {
    const cfg = proj.recordingConfig;
    const inCountdown = this.countdownRemaining !== null;

    const clockSpan = h("span", {
      text: "00:00",
      dataset: { testid: "recording-clock" }
    });
    this.clockTextEl = clockSpan;

    const micFill = h("div", {
      className: "mic-meter-fill",
      attrs: { style: `width: ${this.micLevelPercent}%;` }
    });
    this.micMeterFillEl = micFill;

    this.sharedPreviewCanvas.classList.toggle("mirror", cfg.mirrorPreview);

    const stage = this.renderTeleprompterStage(proj);
    if (inCountdown) {
      stage.append(
        h(
          "div",
          { className: "countdown-overlay", dataset: { testid: "countdown-overlay" } },
          h("span", { className: "muted", text: t(this.locale, "recordingInCountdown") }),
          h("div", {
            className: "countdown-number",
            text: String(this.countdownRemaining)
          }),
          h("button", {
            className: "btn danger",
            attrs: { type: "button" },
            dataset: { testid: "cancel-countdown-btn" },
            text: t(this.locale, "cancelCountdownBtn"),
            on: { click: () => this.cancelCountdown() }
          })
        )
      );
    }

    this.wakeLockPillEl = h("span", {
      className: "pill success",
      attrs: { hidden: !this.prompter.isWakeLockActive() },
      text: t(this.locale, "wakeLockActive")
    });

    let hudScrollBtn: HTMLButtonElement | null = null;
    if (!inCountdown) {
      hudScrollBtn = h("button", {
        className: "btn sm",
        attrs: { type: "button" },
        dataset: { testid: "hud-scroll-toggle-btn" },
        text: this.prompter.isScrolling()
          ? t(this.locale, "prompterPause")
          : t(this.locale, "prompterStart"),
        on: {
          click: () => {
            this.prompter.setSpeed(this.getActiveProject().teleprompter.scrollSpeedPxPerSec);
            this.prompter.toggle();
          }
        }
      });
      this.scrollToggleBtnEl = hudScrollBtn;
    }

    const isCollapsedInitially = proj.teleprompter.recordingControlsCollapsed;
    const dockPanel = h(
      "div",
      {
        className: "recording-dock-panel",
        attrs: { hidden: isCollapsedInitially },
        dataset: { testid: "recording-controls-drawer" }
      },
      this.renderTeleprompterToolbar(proj, false)
    );

    const dockToggleBtn = h("button", {
      className: "recording-dock-toggle",
      attrs: {
        type: "button",
        "aria-expanded": isCollapsedInitially ? "false" : "true"
      },
      dataset: { testid: "toggle-recording-controls-btn" },
      text: isCollapsedInitially
        ? t(this.locale, "showRecordingControlsBtn")
        : t(this.locale, "hideRecordingControlsBtn"),
      on: {
        click: () => {
          const nextCollapsed = !dockPanel.hidden;
          dockPanel.hidden = nextCollapsed;
          dockToggleBtn.setAttribute("aria-expanded", nextCollapsed ? "false" : "true");
          dockToggleBtn.textContent = nextCollapsed
            ? t(this.locale, "showRecordingControlsBtn")
            : t(this.locale, "hideRecordingControlsBtn");
          this.applyLiveTeleprompterPrefs({ recordingControlsCollapsed: nextCollapsed });
        }
      }
    });

    const bottomDock = h(
      "div",
      { className: "recording-bottom-dock", dataset: { testid: "recording-bottom-dock" } },
      dockPanel,
      dockToggleBtn
    );

    return h(
      "div",
      { className: "active-recording-hud", dataset: { testid: "active-recording-hud" } },
      h(
        "div",
        { className: "hud-top-strip", dataset: { testid: "hud-top-strip" } },
        h(
          "div",
          { className: "toolbar-row" },
          cfg.mode !== "audio" &&
            h(
              "div",
              { className: "hud-pip-slot", dataset: { testid: "hud-pip-slot" } },
              this.sharedPreviewCanvas
            ),
          h(
            "div",
            { className: "rec-badge" },
            h("span", { className: "rec-dot", attrs: { "aria-hidden": "true" } }),
            h("span", {
              text: inCountdown
                ? `${t(this.locale, "recordingInCountdown")} ${this.countdownRemaining}s`
                : t(this.locale, "recordingActiveLabel")
            }),
            !inCountdown && clockSpan
          ),
          cfg.mode !== "silent" &&
            h("div", { className: "mic-meter-track", attrs: { style: "width: 90px;" } }, micFill),
          this.wakeLockPillEl
        ),
        h(
          "div",
          { className: "toolbar-row" },
          hudScrollBtn,
          inCountdown
            ? h("button", {
                className: "btn danger",
                attrs: { type: "button" },
                text: t(this.locale, "cancelCountdownBtn"),
                on: { click: () => this.cancelCountdown() }
              })
            : h("button", {
                className: "btn danger",
                attrs: { type: "button" },
                dataset: { testid: "stop-recording-btn" },
                text: t(this.locale, "stopRecordBtn"),
                on: { click: () => this.recorder.stopRecording() }
              })
        )
      ),
      stage,
      !inCountdown && bottomDock
    );
  }

  // -------------------------------------------------------------------------
  // 6. REVISIÓN, DESCARGA SEGURA Y RECUPERACIÓN DE TOMAS
  // -------------------------------------------------------------------------
  private renderReviewView(): HTMLElement {
    const take = this.activeTake;
    if (!take) {
      return h(
        "section",
        { className: "card blocks-stack" },
        h("h2", { className: "section-title", text: t(this.locale, "reviewHeading") }),
        h("p", { className: "muted", text: t(this.locale, "reviewEmpty") }),
        h(
          "div",
          { className: "toolbar-row" },
          h("button", {
            className: "btn primary",
            attrs: { type: "button" },
            text: t(this.locale, "newTakeBtn"),
            on: { click: () => this.switchTab("studio") }
          })
        )
      );
    }

    const sizeMb = (take.blob.size / (1024 * 1024)).toFixed(2);
    const dimsInfo =
      take.meta.mode !== "audio" && take.meta.width > 0
        ? ` · ${take.meta.width} × ${take.meta.height} px`
        : "";

    return h(
      "section",
      { className: "card blocks-stack", dataset: { testid: "review-take-panel" } },
      h(
        "div",
        { className: "section-header" },
        h("h2", { className: "section-title", text: t(this.locale, "reviewHeading") }),
        take.meta.confirmedSaved
          ? h("span", {
              className: "pill success",
              dataset: { testid: "take-saved-confirmed-badge" },
              text: t(this.locale, "savedConfirmedBadge")
            })
          : h("span", {
              className: "pill warning",
              text: t(this.locale, "unsavedTakeBadge")
            })
      ),
      take.wasInterrupted &&
        h(
          "div",
          {
            className: take.playable ? "banner warning" : "banner danger",
            attrs: { role: "status" },
            dataset: { testid: "recovery-banner" }
          },
          h("span", {
            text: take.playable
              ? t(this.locale, "recoveredPlayableBanner")
              : t(this.locale, "recoveredCorruptBanner")
          })
        ),
      take.playable &&
        h(
          "div",
          { className: "review-media-wrap" },
          take.meta.mode === "audio"
            ? h("audio", {
                attrs: { controls: true, src: take.objectUrl },
                dataset: { testid: "review-audio-player" }
              })
            : h("video", {
                attrs: { controls: true, playsinline: true, src: take.objectUrl },
                dataset: { testid: "review-video-player" }
              })
        ),
      h("p", {
        className: "muted",
        dataset: { testid: "take-file-info" },
        text: `${take.meta.filename} · ${sizeMb} MB${dimsInfo} · ${take.meta.mimeType}`
      }),
      h(
        "div",
        { className: "toolbar-row" },
        h("a", {
          className: "btn success",
          attrs: { href: take.objectUrl, download: take.meta.filename },
          dataset: { testid: "download-take-link" },
          text: t(this.locale, "downloadTakeBtn"),
          on: {
            click: () => {
              // No asumimos que el clic completó el diálogo del sistema operativo
              take.meta.downloadTriggered = true;
              void this.storage.updateActiveTakeMeta({ downloadTriggered: true });
              this.render();
            }
          }
        }),
        !take.meta.confirmedSaved &&
          h("button", {
            className: "btn primary",
            attrs: { type: "button" },
            dataset: { testid: "confirm-take-saved-btn" },
            text: t(this.locale, "confirmSavedBtn"),
            on: {
              click: () => {
                take.meta.confirmedSaved = true;
                void this.storage.updateActiveTakeMeta({ confirmedSaved: true });
                this.render();
              }
            }
          }),
        h("button", {
          className: "btn",
          attrs: { type: "button" },
          text: t(this.locale, "newTakeBtn"),
          on: { click: () => this.switchTab("studio") }
        }),
        h("button", {
          className: "btn ghost",
          attrs: { type: "button" },
          dataset: { testid: "discard-take-btn" },
          text: t(this.locale, "discardTakeBtn"),
          on: {
            click: async () => {
              if (!window.confirm(t(this.locale, "confirmDiscardTake"))) return;
              await this.storage.clearActiveTakeStorage();
              this.setActiveTakeSession(null);
              this.render();
            }
          }
        })
      ),
      take.meta.downloadTriggered &&
        !take.meta.confirmedSaved &&
        h("small", {
          className: "muted",
          text: t(this.locale, "downloadTriggeredHint")
        })
    );
  }

  // -------------------------------------------------------------------------
  // MODALES ACCESIBLES (ATAJOS DE TECLADO Y FLUJO IA SIN MCP)
  // -------------------------------------------------------------------------
  private renderShortcutsModal(): HTMLElement {
    return h(
      "div",
      {
        className: "modal-backdrop",
        attrs: { role: "dialog", "aria-modal": "true" },
        on: {
          click: (ev) => {
            if (ev.target === ev.currentTarget) {
              this.showShortcutsModal = false;
              this.render();
            }
          }
        }
      },
      h(
        "div",
        { className: "modal-card" },
        h("h2", { className: "section-title", text: t(this.locale, "shortcutsTitle") }),
        h(
          "ul",
          { className: "shortcuts-list" },
          h("li", { text: t(this.locale, "shortcutSpace") }),
          h("li", { text: t(this.locale, "shortcutReset") }),
          h("li", { text: t(this.locale, "shortcutSpeed") }),
          h("li", { text: t(this.locale, "shortcutScroll") }),
          h("li", { text: t(this.locale, "shortcutFont") }),
          h("li", { text: t(this.locale, "shortcutMirror") }),
          h("li", { text: t(this.locale, "shortcutGuide") }),
          h("li", { text: t(this.locale, "shortcutFullscreen") })
        ),
        h(
          "div",
          { className: "toolbar-row" },
          h("button", {
            className: "btn primary",
            attrs: { type: "button" },
            text: t(this.locale, "closeBtn"),
            on: {
              click: () => {
                this.showShortcutsModal = false;
                this.render();
              }
            }
          })
        )
      )
    );
  }

  private renderPasteAiModal(): HTMLElement {
    const textarea = h("textarea", {
      attrs: {
        rows: 11,
        placeholder: t(this.locale, "pasteTextareaPlaceholder")
      },
      dataset: { testid: "paste-ai-textarea" }
    });

    const copyStatus = h("small", { className: "muted" });

    return h(
      "div",
      {
        className: "modal-backdrop",
        attrs: { role: "dialog", "aria-modal": "true" },
        on: {
          click: (ev) => {
            if (ev.target === ev.currentTarget) {
              this.showPasteAiModal = false;
              this.render();
            }
          }
        }
      },
      h(
        "div",
        { className: "modal-card" },
        h("h2", { className: "section-title", text: t(this.locale, "pasteModalTitle") }),
        h("p", { className: "muted", text: t(this.locale, "pasteModalDesc") }),
        h(
          "div",
          { className: "toolbar-row" },
          h("button", {
            className: "btn sm",
            attrs: { type: "button" },
            text: t(this.locale, "copyAiPromptBtn"),
            on: {
              click: async () => {
                const prompt = buildSuggestedAiPrompt(this.locale);
                try {
                  await navigator.clipboard.writeText(prompt);
                  copyStatus.textContent = t(this.locale, "aiPromptCopied");
                } catch {
                  textarea.value = prompt;
                }
              }
            }
          }),
          copyStatus
        ),
        textarea,
        h(
          "div",
          { className: "toolbar-row" },
          h("button", {
            className: "btn primary",
            attrs: { type: "button" },
            dataset: { testid: "confirm-paste-ai-btn" },
            text: t(this.locale, "createFromPasteBtn"),
            on: {
              click: async () => {
                try {
                  const imported = importProjectFromTextOrMarkdown(textarea.value, {
                    locale: this.locale
                  });
                  await this.storage.saveProject(imported);
                  this.projects = [imported, ...this.projects];
                  this.showPasteAiModal = false;
                  await this.selectProject(imported.id, "editor");
                } catch (err) {
                  copyStatus.textContent = err instanceof Error ? err.message : String(err);
                }
              }
            }
          }),
          h("button", {
            className: "btn ghost",
            attrs: { type: "button" },
            text: t(this.locale, "cancelBtn"),
            on: {
              click: () => {
                this.showPasteAiModal = false;
                this.render();
              }
            }
          })
        )
      )
    );
  }
}
