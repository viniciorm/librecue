import {
  type AspectRatioPreset,
  addScriptBlock,
  buildRecordingFilename,
  type CaptureMode,
  type ConcreteLayoutMode,
  calculateTargetDimensions,
  createEmptyProject,
  DEFAULT_FLOATING_CAMERA_CONFIG,
  type DeviceLayoutProfilesMap,
  duplicateScriptBlock,
  estimateProjectDuration,
  exportProjectToJson,
  exportProjectToMarkdown,
  type FloatingCameraPreferences,
  type FloatingCameraShape,
  type FloatingCameraSizePreset,
  type FrameRatePreset,
  generateId,
  getDefaultProfileForMode,
  getTemplatesForLocale,
  type HorizontalAlign,
  importProjectBundleFromJson,
  importProjectFromJson,
  importProjectFromTextOrMarkdown,
  isScreenCaptureMode,
  type LayoutMode,
  type LayoutProfile,
  type MediaStreamDiagnostics,
  modeUsesCamera,
  modeUsesMicrophone,
  moveScriptBlock,
  type PreviewPosition,
  type Project,
  paragraphsToEditableText,
  type QualityTier,
  removeScriptBlock,
  resolveAutoLayoutMode,
  type SupportedLocale,
  splitTextToParagraphs,
  type TeleprompterPreferences,
  touchProject,
  updateRecordingConfig,
  updateScriptBlock,
  updateTeleprompterPreferences
} from "@openprompter/core";
import { h } from "./dom.js";
import {
  type FloatingPrompterStateSnapshot,
  FloatingTeleprompterController
} from "./floating-teleprompter.js";
import { buildSuggestedAiPrompt, t } from "./i18n.js";
import { McpBridgeClient } from "./mcp-bridge-client.js";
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
  private readonly floatingPrompter: FloatingTeleprompterController;
  private readonly recorder: RecorderEngine;
  private readonly mcpBridge: McpBridgeClient;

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
  private isStudioRehearsal = false;
  private recordFromCurrentPosition = false;
  private showShortcutsModal = false;
  private showPasteAiModal = false;
  private toastMessage: string | null = null;
  private saveDebounceTimer: ReturnType<typeof setTimeout> | null = null;
  private prefsSaveDebounceTimer: ReturnType<typeof setTimeout> | null = null;
  private resizeDebounceTimer: ReturnType<typeof setTimeout> | null = null;

  private preferredLayoutMode: LayoutMode = "auto";
  private deviceProfiles: DeviceLayoutProfilesMap = {};
  private floatingCameraDefaults: FloatingCameraPreferences = {
    ...DEFAULT_FLOATING_CAMERA_CONFIG
  };
  private lastResolvedConcreteMode: ConcreteLayoutMode = "notebook";
  private lastIsLandscapeViewport = true;
  private lastWasWideDesktopCorridor = true;
  private liveFloatingCamQuickBtnEl: HTMLButtonElement | null = null;
  private liveFloatingCamVisibleInputEl: HTMLInputElement | null = null;

  // Control de concurrencia optimista y retención de cambios MCP durante grabación o conflicto
  private readonly lastSyncedRevisionByProject = new Map<string, string>();
  private readonly dirtyBaseRevisionByProject = new Map<string, string>();
  private readonly pendingRemoteDecisions = new Map<
    string,
    { remoteProject: Project; reason: "recording" | "conflict" }
  >();

  // Elementos multimedia persistentes para no interrumpir stream entre Configuración y Grabación Activa
  private readonly hiddenSourceVideo: HTMLVideoElement;
  private readonly sharedPreviewCanvas: HTMLCanvasElement;
  private mcpStatusMountEl: HTMLElement | null = null;
  private micMeterFillEl: HTMLElement | null = null;
  private clockTextEl: HTMLElement | null = null;
  private scrollToggleBtnEl: HTMLButtonElement | null = null;
  private wakeLockPillEl: HTMLElement | null = null;
  private prompterContentEl: HTMLElement | null = null;
  private prompterGuideEl: HTMLElement | null = null;
  private prompterScrollerEl: HTMLElement | null = null;
  private liveSpeedSliders: HTMLInputElement[] = [];
  private liveSpeedBadges: HTMLElement[] = [];
  private liveEffectiveWpmBadges: HTMLElement[] = [];
  private liveFontSliders: HTMLInputElement[] = [];
  private liveFontBadges: HTMLElement[] = [];
  private liveCompactCheckboxes: HTMLInputElement[] = [];
  private liveRecordFromCurrentCheckboxes: HTMLInputElement[] = [];
  private studioSampleTextEl: HTMLElement | null = null;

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
          if (this.scrollToggleBtnEl.dataset.compactIcon === "1") {
            this.scrollToggleBtnEl.textContent = scrolling ? "⏸" : "▶";
          } else {
            this.scrollToggleBtnEl.textContent = scrolling
              ? t(this.locale, "prompterPause")
              : t(this.locale, "prompterStart");
          }
        }
        this.floatingPrompter.syncScrollingButton(scrolling, this.locale);
      },
      onWakeLockChange: (active) => {
        if (this.wakeLockPillEl) {
          this.wakeLockPillEl.hidden = !active;
        }
      }
    });

    this.floatingPrompter = new FloatingTeleprompterController(this.prompter, {
      getMainScroller: () => this.prompterScrollerEl,
      getReadingAnchorOffsetPx: (proj) => this.getReadingAnchorOffsetPx(proj),
      onToggleScroll: () => {
        this.prompter.setSpeed(this.getActiveProject().teleprompter.scrollSpeedPxPerSec);
        this.prompter.toggle();
      },
      onResetScroll: () => {
        this.prompter.reset();
      },
      onStepSpeed: (dir) => {
        const cur = this.getActiveProject().teleprompter.scrollSpeedPxPerSec;
        this.applyLiveTeleprompterPrefs({
          scrollSpeedPxPerSec: this.stepProportionalSpeed(cur, dir)
        });
      },
      onStepFontSize: (dir) => {
        const cur = this.getActiveProject().teleprompter.fontSizePx;
        this.applyLiveTeleprompterPrefs({ fontSizePx: this.stepFontSize(cur, dir) });
      },
      onNudgeScroll: (deltaPx) => {
        this.prompter.nudgeBy(deltaPx);
      },
      onStartRecording: (ev) => {
        this.handleStartRecordingButton(ev);
      },
      onStopRecording: () => {
        if (this.recorder.isRecording()) {
          this.recorder.stopRecording();
        }
      },
      onCancelCountdown: () => {
        if (this.countdownRemaining !== null) {
          this.cancelCountdown();
        }
      },
      onBlockedPopup: () => {
        this.showToast(t(this.locale, "floatingPrompterBlockedToast"));
      },
      onOpenStateChanged: () => {
        this.rerenderPreservingReadingState();
      }
    });

    this.recorder = new RecorderEngine({
      onDevicesUpdated: (list) => {
        this.devices = list;
        if (
          this.tab === "studio" &&
          !this.isStudioRehearsal &&
          !this.recorder.isRecording() &&
          this.countdownRemaining === null
        ) {
          this.render();
        }
      },
      onDiagnosticsChanged: (diag) => {
        this.diagnostics = diag;
        this.reportLiveSessionTelemetry();
        if (
          this.tab === "studio" &&
          !this.isStudioRehearsal &&
          !this.recorder.isRecording() &&
          this.countdownRemaining === null
        ) {
          this.render();
        } else if (this.floatingPrompter.isOpen()) {
          this.floatingPrompter.syncState(this.buildFloatingPrompterSnapshot());
        }
      },
      onMicLevel: (pct) => {
        this.micLevelPercent = pct;
        if (this.micMeterFillEl) {
          this.micMeterFillEl.style.width = `${pct}%`;
        }
      },
      onScreenShareEnded: () => {
        if (this.countdownRemaining !== null) {
          this.cancelCountdown(false, true, false);
        }
        if (this.isStudioRehearsal) {
          this.prompter.pause(false);
          this.prompter.requestRecordingWakeLock(false);
          this.isStudioRehearsal = false;
        }
        this.render();
      },
      onChunk: (index, chunk) => {
        if (this.currentRecordingTakeId) {
          void this.storage.appendActiveTakeChunk(this.currentRecordingTakeId, index, chunk);
        }
      },
      onRecordingComplete: (result) => {
        this.stopRecordingClock();
        this.isStudioRehearsal = false;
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
        this.isStudioRehearsal = false;
        this.prompter.pause(false);
        this.recorder.releaseDevices();
        this.mediaErrorMessage = this.formatMediaError(err);
        this.render();
      }
    });

    this.recorder.bindElements(this.hiddenSourceVideo, this.sharedPreviewCanvas);

    this.mcpBridge = new McpBridgeClient({
      onConnectionStateChange: () => {
        // Jamás tocar el DOM ni interrumpir MediaRecorder durante una grabación o cuenta regresiva activa
        if (this.recorder.isRecording() || this.countdownRemaining !== null) {
          return;
        }
        if (this.mcpStatusMountEl?.isConnected) {
          this.refreshMcpHeaderStatusInPlace();
        } else {
          this.rerenderPreservingReadingState();
        }
      },
      onReconnectedSyncRequested: async () => {
        await this.reconcileWithServerOnConnect();
      },
      onProjectAck: ({ projectId, updatedAt }) => {
        this.lastSyncedRevisionByProject.set(projectId, updatedAt);
        const currentLocal = this.projects.find((p) => p.id === projectId);
        if (!currentLocal || currentLocal.updatedAt === updatedAt) {
          this.dirtyBaseRevisionByProject.delete(projectId);
        } else {
          this.dirtyBaseRevisionByProject.set(projectId, updatedAt);
        }
        this.persistSyncTrackingState();
        this.reportLiveSessionTelemetry();
        this.refreshMcpHeaderStatusInPlace();
      },
      onRemoteSyncConflict: ({ projectId, serverProject }) => {
        const localProj = this.projects.find((p) => p.id === projectId);
        if (localProj && this.areProjectsContentEqual(localProj, serverProject)) {
          this.lastSyncedRevisionByProject.set(projectId, serverProject.updatedAt);
          this.dirtyBaseRevisionByProject.delete(projectId);
          this.persistSyncTrackingState();
          this.reportLiveSessionTelemetry();
          this.refreshMcpHeaderStatusInPlace();
          return;
        }
        this.pendingRemoteDecisions.set(projectId, {
          remoteProject: serverProject,
          reason: "conflict"
        });
        this.reportLiveSessionTelemetry();
        this.rerenderPreservingReadingState();
      },
      onRemoteProjectUpsert: (incoming) => {
        const existingLocal = this.projects.find((p) => p.id === incoming.id);
        if (existingLocal && this.areProjectsContentEqual(existingLocal, incoming)) {
          this.lastSyncedRevisionByProject.set(incoming.id, incoming.updatedAt);
          if (existingLocal.updatedAt === incoming.updatedAt) {
            this.dirtyBaseRevisionByProject.delete(incoming.id);
          }
          this.persistSyncTrackingState();
          this.refreshMcpHeaderStatusInPlace();
          return;
        }

        const isRecordingThisProject =
          this.activeProjectId === incoming.id &&
          (this.recorder.isRecording() || this.countdownRemaining !== null);

        if (isRecordingThisProject) {
          // Prohibido modificar el texto que lee el usuario durante una grabación sin confirmación explícita
          this.pendingRemoteDecisions.set(incoming.id, {
            remoteProject: incoming,
            reason: "recording"
          });
          this.reportLiveSessionTelemetry();
          this.rerenderPreservingReadingState();
          return;
        }

        const hasLocalUnsyncedWork =
          Boolean(existingLocal) &&
          (this.dirtyBaseRevisionByProject.has(incoming.id) ||
            this.pendingRemoteDecisions.has(incoming.id) ||
            (this.activeProjectId === incoming.id && this.saveDebounceTimer !== null));

        if (hasLocalUnsyncedWork) {
          // Evitar sobrescritura silenciosa de cambios locales concurrentes
          this.pendingRemoteDecisions.set(incoming.id, {
            remoteProject: incoming,
            reason: "conflict"
          });
          this.reportLiveSessionTelemetry();
          this.rerenderPreservingReadingState();
          return;
        }

        this.applyAcceptedRemoteProject(incoming);
      },
      onRemoteNavigate: (nav) => {
        // Frontera estricta: jamás interrumpir una grabación activa ni activar dispositivos automáticamente
        if (this.recorder.isRecording() || this.countdownRemaining !== null) {
          return;
        }
        const target = this.projects.find((p) => p.id === nav.projectId);
        if (!target) return;
        this.prompter.pause();
        if (nav.view !== "studio") {
          this.isStudioRehearsal = false;
          this.prompter.requestRecordingWakeLock(false);
          if (this.recorder.isDevicesReady()) {
            this.recorder.releaseDevices();
          }
        }
        this.activeProjectId = target.id;
        this.selectedBlockId =
          (nav.blockId && target.script.blocks.find((b) => b.id === nav.blockId)?.id) ||
          target.script.blocks[0]?.id ||
          "";
        this.lastResolvedConcreteMode = this.resolveConcreteLayoutMode(
          target.teleprompter.layoutMode
        );
        this.tab = nav.view;
        void this.persistAppPreferences();
        this.render();
      }
    });
  }

  async start(): Promise<void> {
    // Limpiar sincrónicamente cualquier #bridgeToken de location.hash en el primer ciclo de arranque
    const bridgeDiscovery = this.mcpBridge.discoverFromLocation();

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
    this.preferredLayoutMode = prefs.preferredLayoutMode;
    this.deviceProfiles = { ...prefs.deviceProfiles };
    if (prefs.floatingCameraDefaults) {
      this.floatingCameraDefaults = { ...prefs.floatingCameraDefaults };
    }
    document.documentElement.lang = this.locale;

    let loadedProjects = await this.storage.loadProjects();
    if (this.mcpBridge.getConnectionState() !== "inactive") {
      this.restorePersistedSyncTrackingState();
    }
    this.projects = loadedProjects;

    if (bridgeDiscovery.active) {
      await this.reconcileWithServerOnConnect();
      loadedProjects = this.projects;
    }

    if (loadedProjects.length === 0) {
      const seedTemplateId = this.locale === "en" ? "pitch-2min-en" : "pitch-2min-es";
      const tpl =
        getTemplatesForLocale(this.locale).find((item) => item.id === seedTemplateId) ??
        getTemplatesForLocale(this.locale)[0];
      const baseSeed = tpl ? tpl.build() : createEmptyProject({ locale: this.locale });
      const initialConcrete = this.resolveConcreteLayoutMode(this.preferredLayoutMode);
      const initialProject = this.applyFloatingCameraDefaultsToProject(
        this.applyProfileToProject(
          baseSeed,
          this.preferredLayoutMode,
          this.getEffectiveProfileForMode(initialConcrete)
        )
      );
      await this.storage.saveProject(initialProject);
      loadedProjects = [initialProject];
    }

    this.projects = loadedProjects;
    const bridgeRequestedProj = bridgeDiscovery.initialProjectId
      ? loadedProjects.find((p) => p.id === bridgeDiscovery.initialProjectId)
      : undefined;
    const preferred =
      bridgeRequestedProj ?? loadedProjects.find((p) => p.id === prefs.activeProjectId);
    const active = preferred ?? loadedProjects[0] ?? createEmptyProject({ locale: this.locale });
    this.activeProjectId = active.id;
    this.selectedBlockId =
      (bridgeDiscovery.initialBlockId &&
        active.script.blocks.find((b) => b.id === bridgeDiscovery.initialBlockId)?.id) ||
      active.script.blocks[0]?.id ||
      "";
    if (bridgeDiscovery.initialView) {
      this.tab = bridgeDiscovery.initialView;
    }
    this.lastResolvedConcreteMode = this.resolveConcreteLayoutMode(active.teleprompter.layoutMode);
    this.lastIsLandscapeViewport = this.isLandscapeViewport();
    this.lastWasWideDesktopCorridor = typeof window === "undefined" || window.innerWidth >= 720;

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
    if (bridgeDiscovery.active) {
      void this.mcpBridge.connectWebSocket();
    }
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

  private loadOrSaveSyncStorageKey(): string {
    return "openprompter.mcp.syncState.v1";
  }

  private restorePersistedSyncTrackingState(): void {
    if (typeof window === "undefined") return;
    try {
      const raw = window.localStorage?.getItem(this.loadOrSaveSyncStorageKey());
      if (!raw) return;
      const parsed = JSON.parse(raw) as {
        lastSynced?: Record<string, string>;
        dirtyBase?: Record<string, string>;
      };
      if (parsed.lastSynced && typeof parsed.lastSynced === "object") {
        for (const [k, v] of Object.entries(parsed.lastSynced)) {
          if (typeof v === "string") this.lastSyncedRevisionByProject.set(k, v);
        }
      }
      if (parsed.dirtyBase && typeof parsed.dirtyBase === "object") {
        for (const [k, v] of Object.entries(parsed.dirtyBase)) {
          if (typeof v === "string") this.dirtyBaseRevisionByProject.set(k, v);
        }
      }
    } catch {
      // Ignorar si localStorage está restringido
    }
  }

  private persistSyncTrackingState(): void {
    if (typeof window === "undefined" || !this.mcpBridge.isLoopbackOrigin()) return;
    try {
      const payload = {
        lastSynced: Object.fromEntries(this.lastSyncedRevisionByProject.entries()),
        dirtyBase: Object.fromEntries(this.dirtyBaseRevisionByProject.entries())
      };
      window.localStorage?.setItem(this.loadOrSaveSyncStorageKey(), JSON.stringify(payload));
    } catch {
      // Ignorar
    }
  }

  /**
   * Reconcilia de forma no destructiva los proyectos locales con el servidor MCP al arrancar o reconectar:
   * - Si el usuario editó mientras el servidor estaba apagado (`dirtyBase === remote.updatedAt`),
   *   sincroniza automáticamente los cambios pendientes (`fast-forward`) sin perder nada.
   * - Si ambas partes modificaron mientras estaban desconectadas (o existe divergencia previa sin base conocida),
   *   conserva intacta la versión local en pantalla y activa `Conflicto de versiones` para decisión explícita.
   */
  private async reconcileWithServerOnConnect(): Promise<void> {
    // Vaciar cualquier debounce local pendiente hacia IndexedDB antes de comparar
    if (this.saveDebounceTimer) {
      clearTimeout(this.saveDebounceTimer);
      this.saveDebounceTimer = null;
      const activeLocal = this.projects.find((p) => p.id === this.activeProjectId);
      if (activeLocal) {
        await this.storage.saveProject(activeLocal);
      }
    }

    const canonicalProjects = await this.mcpBridge.fetchCanonicalProjects();
    if (!canonicalProjects) {
      return;
    }

    const mergedById = new Map<string, Project>();
    for (const localProj of this.projects) {
      mergedById.set(localProj.id, localProj);
    }
    const seenRemoteIds = new Set<string>();
    let uiNeedsRefresh = false;

    for (const remoteProj of canonicalProjects) {
      seenRemoteIds.add(remoteProj.id);
      const localProj = mergedById.get(remoteProj.id);

      if (!localProj) {
        mergedById.set(remoteProj.id, remoteProj);
        this.lastSyncedRevisionByProject.set(remoteProj.id, remoteProj.updatedAt);
        await this.storage.saveProject(remoteProj);
        uiNeedsRefresh = true;
        continue;
      }

      if (this.areProjectsContentEqual(localProj, remoteProj)) {
        this.lastSyncedRevisionByProject.set(remoteProj.id, remoteProj.updatedAt);
        this.dirtyBaseRevisionByProject.delete(remoteProj.id);
        continue;
      }

      const dirtyBase = this.dirtyBaseRevisionByProject.get(remoteProj.id);
      const isActiveRecording =
        this.activeProjectId === remoteProj.id &&
        (this.recorder.isRecording() || this.countdownRemaining !== null);

      if (dirtyBase) {
        if (dirtyBase === remoteProj.updatedAt && !this.pendingRemoteDecisions.has(remoteProj.id)) {
          // Edición offline limpia del usuario: el servidor sigue en la revisión base -> sincronizar automáticamente
          const putRes = await this.mcpBridge.putProjectHttp(localProj, {
            expectedUpdatedAt: dirtyBase
          });
          if (putRes.status === "saved") {
            mergedById.set(localProj.id, putRes.project);
            await this.storage.saveProject(putRes.project);
            this.lastSyncedRevisionByProject.set(localProj.id, putRes.project.updatedAt);
            this.dirtyBaseRevisionByProject.delete(localProj.id);
            uiNeedsRefresh = true;
          } else if (putRes.status === "conflict" && putRes.serverProject) {
            this.pendingRemoteDecisions.set(localProj.id, {
              remoteProject: putRes.serverProject,
              reason: "conflict"
            });
            uiNeedsRefresh = true;
          }
        } else {
          // Ambas partes cambiaron mientras estaban desconectadas: conservar edición local y pedir decisión explícita
          this.pendingRemoteDecisions.set(localProj.id, {
            remoteProject: remoteProj,
            reason: "conflict"
          });
          uiNeedsRefresh = true;
        }
        continue;
      }

      // No había dirtyBase registrado, pero localProj es más reciente (p. ej. edición previa antes de reconectar sesión)
      if (localProj.updatedAt > remoteProj.updatedAt) {
        this.lastSyncedRevisionByProject.set(remoteProj.id, remoteProj.updatedAt);
        this.dirtyBaseRevisionByProject.set(localProj.id, remoteProj.updatedAt);
        this.pendingRemoteDecisions.set(localProj.id, {
          remoteProject: remoteProj,
          reason: isActiveRecording ? "recording" : "conflict"
        });
        uiNeedsRefresh = true;
        continue;
      }

      // El servidor tiene una versión más nueva y el usuario no tenía cambios locales pendientes
      if (isActiveRecording) {
        this.pendingRemoteDecisions.set(remoteProj.id, {
          remoteProject: remoteProj,
          reason: "recording"
        });
        uiNeedsRefresh = true;
      } else {
        mergedById.set(remoteProj.id, remoteProj);
        this.lastSyncedRevisionByProject.set(remoteProj.id, remoteProj.updatedAt);
        await this.storage.saveProject(remoteProj);
        uiNeedsRefresh = true;
      }
    }

    // Sincronizar también proyectos nuevos creados localmente mientras el servidor MCP estaba apagado
    for (const [id, dirtyBase] of [...this.dirtyBaseRevisionByProject.entries()]) {
      if (seenRemoteIds.has(id) || this.pendingRemoteDecisions.has(id)) continue;
      const localOnly = mergedById.get(id);
      if (localOnly && dirtyBase === "__local_new__") {
        const putRes = await this.mcpBridge.putProjectHttp(localOnly);
        if (putRes.status === "saved") {
          mergedById.set(id, putRes.project);
          await this.storage.saveProject(putRes.project);
          this.lastSyncedRevisionByProject.set(id, putRes.project.updatedAt);
          this.dirtyBaseRevisionByProject.delete(id);
          uiNeedsRefresh = true;
        }
      }
    }

    this.projects = [...mergedById.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    this.persistSyncTrackingState();

    if (this.recorder.isRecording() || this.countdownRemaining !== null) {
      if (this.pendingRemoteDecisions.has(this.activeProjectId)) {
        this.rerenderPreservingReadingState();
      }
      return;
    }

    if (uiNeedsRefresh) {
      this.rerenderPreservingReadingState();
    } else {
      this.refreshMcpHeaderStatusInPlace();
    }
  }

  private areProjectsContentEqual(a: Project, b: Project): boolean {
    const normA = { ...a, updatedAt: "", script: { ...a.script, updatedAt: "" } };
    const normB = { ...b, updatedAt: "", script: { ...b.script, updatedAt: "" } };
    return JSON.stringify(normA) === JSON.stringify(normB);
  }

  private applyAcceptedRemoteProject(incoming: Project): void {
    void this.storage.saveProject(incoming);
    this.lastSyncedRevisionByProject.set(incoming.id, incoming.updatedAt);
    this.dirtyBaseRevisionByProject.delete(incoming.id);
    this.pendingRemoteDecisions.delete(incoming.id);
    this.persistSyncTrackingState();

    const prevActive =
      this.activeProjectId === incoming.id
        ? this.projects.find((p) => p.id === incoming.id)
        : undefined;
    const exists = this.projects.some((p) => p.id === incoming.id);
    this.projects = exists
      ? this.projects.map((p) => (p.id === incoming.id ? incoming : p))
      : [incoming, ...this.projects];

    if (this.activeProjectId === incoming.id) {
      if (!incoming.script.blocks.some((b) => b.id === this.selectedBlockId)) {
        this.selectedBlockId = incoming.script.blocks[0]?.id ?? "";
      }
      this.lastResolvedConcreteMode = this.resolveConcreteLayoutMode(
        incoming.teleprompter.layoutMode
      );
      if (this.recorder.isDevicesReady() && !this.recorder.isRecording()) {
        const prevCfg = prevActive?.recordingConfig;
        const nextCfg = incoming.recordingConfig;
        const streamChanged =
          prevCfg &&
          (prevCfg.mode !== nextCfg.mode ||
            prevCfg.aspect !== nextCfg.aspect ||
            prevCfg.quality !== nextCfg.quality ||
            prevCfg.fps !== nextCfg.fps ||
            prevCfg.captureSystemAudio !== nextCfg.captureSystemAudio);
        if (streamChanged) {
          this.recorder.releaseDevices();
        } else {
          this.recorder.updateLiveConfig(nextCfg);
        }
      }
    }
    this.reportLiveSessionTelemetry();
    this.rerenderPreservingReadingState();
  }

  private acceptRemotePendingDecision(projectId: string): void {
    const pending = this.pendingRemoteDecisions.get(projectId);
    if (!pending) return;
    if (this.saveDebounceTimer && this.activeProjectId === projectId) {
      clearTimeout(this.saveDebounceTimer);
      this.saveDebounceTimer = null;
    }
    this.applyAcceptedRemoteProject(pending.remoteProject);
  }

  private keepLocalPendingDecision(projectId: string): void {
    const pending = this.pendingRemoteDecisions.get(projectId);
    const localProj = this.projects.find((p) => p.id === projectId);
    if (!pending || !localProj) return;
    if (this.saveDebounceTimer && this.activeProjectId === projectId) {
      clearTimeout(this.saveDebounceTimer);
      this.saveDebounceTimer = null;
    }
    const baseAfter =
      pending.remoteProject.updatedAt > localProj.updatedAt
        ? touchProject({ ...localProj, updatedAt: pending.remoteProject.updatedAt })
        : touchProject(localProj);
    this.projects = this.projects.map((p) => (p.id === projectId ? baseAfter : p));
    this.pendingRemoteDecisions.delete(projectId);
    this.dirtyBaseRevisionByProject.set(projectId, pending.remoteProject.updatedAt);
    this.persistSyncTrackingState();
    void this.storage.saveProject(baseAfter);
    const sentWs = this.mcpBridge.pushProjectUpdate(baseAfter, { forceOverwrite: true });
    if (!sentWs) {
      void this.mcpBridge.putProjectHttp(baseAfter).then((res) => {
        if (res.status === "saved") {
          this.lastSyncedRevisionByProject.set(projectId, res.project.updatedAt);
          this.dirtyBaseRevisionByProject.delete(projectId);
          this.persistSyncTrackingState();
          this.refreshMcpHeaderStatusInPlace();
        }
      });
    }
    this.reportLiveSessionTelemetry();
    this.rerenderPreservingReadingState();
  }

  private forkLocalAndAcceptRemoteDecision(projectId: string): void {
    const pending = this.pendingRemoteDecisions.get(projectId);
    const localProj = this.projects.find((p) => p.id === projectId);
    if (!pending || !localProj) return;
    if (this.saveDebounceTimer && this.activeProjectId === projectId) {
      clearTimeout(this.saveDebounceTimer);
      this.saveDebounceTimer = null;
    }

    const copySuffix = this.locale === "en" ? "Local copy" : "Copia local";
    const nowIso = new Date().toISOString();
    const forked: Project = touchProject({
      ...localProj,
      id: generateId("proj"),
      name: `${localProj.name} (${copySuffix})`.slice(0, 160),
      createdAt: nowIso
    });
    this.projects = [forked, ...this.projects];
    this.dirtyBaseRevisionByProject.set(forked.id, "__local_new__");
    this.persistSyncTrackingState();
    void this.storage.saveProject(forked);
    if (!this.mcpBridge.pushProjectUpdate(forked, { forceOverwrite: true })) {
      void this.mcpBridge.putProjectHttp(forked);
    }

    this.applyAcceptedRemoteProject(pending.remoteProject);
  }

  private updateActiveProject(mutator: (current: Project) => Project, reRender = true): void {
    const current = this.getActiveProject();
    if (
      this.mcpBridge.getConnectionState() !== "inactive" &&
      !this.dirtyBaseRevisionByProject.has(current.id)
    ) {
      const baseRev = this.lastSyncedRevisionByProject.get(current.id) ?? "__local_new__";
      this.dirtyBaseRevisionByProject.set(current.id, baseRev);
      this.persistSyncTrackingState();
    }
    const rawMutated = mutator(current);
    const updated =
      rawMutated.updatedAt > current.updatedAt ? rawMutated : touchProject(rawMutated);
    this.projects = this.projects.map((p) => (p.id === updated.id ? updated : p));
    if (!updated.script.blocks.some((b) => b.id === this.selectedBlockId)) {
      this.selectedBlockId = updated.script.blocks[0]?.id ?? "";
    }
    this.reportLiveSessionTelemetry();
    this.scheduleProjectSave(updated);
    if (reRender) {
      this.render();
    } else {
      this.refreshMcpHeaderStatusInPlace();
    }
  }

  private scheduleProjectSave(project: Project): void {
    if (this.saveDebounceTimer) {
      clearTimeout(this.saveDebounceTimer);
    }
    this.saveDebounceTimer = setTimeout(() => {
      this.saveDebounceTimer = null;
      void this.storage.saveProject(project);
      if (this.pendingRemoteDecisions.has(project.id)) {
        return;
      }
      const baseRev = this.dirtyBaseRevisionByProject.get(project.id);
      this.mcpBridge.pushProjectUpdate(
        project,
        baseRev && baseRev !== "__local_new__" ? { expectedUpdatedAt: baseRev } : undefined
      );
    }, 180);
  }

  private reportLiveSessionTelemetry(): void {
    if (!this.mcpBridge.isActiveSession()) return;
    const proj = this.getActiveProject();
    const block = this.getSelectedBlock(proj);
    const state = this.recorder.isRecording()
      ? ("recording" as const)
      : this.countdownRemaining !== null
        ? ("countdown" as const)
        : this.recorder.isDevicesReady()
          ? ("devices_ready" as const)
          : this.tab === "review" && this.activeTake !== null
            ? ("review" as const)
            : ("idle" as const);

    const hasUnsyncedLocalEdits =
      this.dirtyBaseRevisionByProject.has(proj.id) ||
      this.pendingRemoteDecisions.has(proj.id) ||
      this.saveDebounceTimer !== null;

    this.mcpBridge.pushStatusUpdate({
      state,
      activeProjectId: proj.id,
      activeBlockId: block?.id ?? null,
      elapsedSeconds: this.recorder.getElapsedSeconds(),
      diagnostics: this.diagnostics,
      hasUnsyncedLocalEdits
    });
  }

  private schedulePreferencesSave(): void {
    if (this.prefsSaveDebounceTimer) {
      clearTimeout(this.prefsSaveDebounceTimer);
    }
    this.prefsSaveDebounceTimer = setTimeout(() => {
      void this.persistAppPreferences();
    }, 180);
  }

  private async persistAppPreferences(): Promise<void> {
    await this.storage.savePreferences({
      locale: this.locale,
      activeProjectId: this.activeProjectId,
      preferredLayoutMode: this.preferredLayoutMode,
      deviceProfiles: this.deviceProfiles,
      floatingCameraDefaults: this.floatingCameraDefaults
    });
  }

  private flushPendingSaves(): void {
    if (this.saveDebounceTimer) {
      clearTimeout(this.saveDebounceTimer);
      this.saveDebounceTimer = null;
      const active = this.projects.find((p) => p.id === this.activeProjectId);
      if (active) {
        void this.storage.saveProject(active);
      }
    }
    if (this.prefsSaveDebounceTimer) {
      clearTimeout(this.prefsSaveDebounceTimer);
      this.prefsSaveDebounceTimer = null;
      void this.persistAppPreferences();
    }
  }

  private applyFloatingCameraDefaultsToProject(project: Project): Project {
    const d = this.floatingCameraDefaults;
    return updateRecordingConfig(project, {
      floatingCameraVisible: d.visible,
      floatingCameraShape: d.shape,
      floatingCameraCorner: d.corner,
      floatingCameraSize: d.size,
      floatingCameraCustomScalePct: d.customScalePct,
      floatingCameraMarginPct: d.marginPct,
      mirrorPreview: d.mirrorPreview,
      mirrorRecordedVideo: d.mirrorRecordedVideo
    });
  }

  private syncFloatingCameraDefaultsFromConfig(cfg: Project["recordingConfig"]): void {
    this.floatingCameraDefaults = {
      visible: cfg.floatingCameraVisible,
      shape: cfg.floatingCameraShape,
      corner: cfg.floatingCameraCorner,
      size: cfg.floatingCameraSize,
      customScalePct: cfg.floatingCameraCustomScalePct,
      marginPct: cfg.floatingCameraMarginPct,
      mirrorPreview: cfg.mirrorPreview,
      mirrorRecordedVideo: cfg.mirrorRecordedVideo
    };
    this.schedulePreferencesSave();
  }

  private applyLiveRecordingOverlayPatch(patch: Partial<Project["recordingConfig"]>): void {
    this.updateActiveProject((p) => updateRecordingConfig(p, patch), false);
    const updatedCfg = this.getActiveProject().recordingConfig;
    this.syncFloatingCameraDefaultsFromConfig(updatedCfg);
    this.recorder.updateLiveConfig(updatedCfg);
    if (patch.floatingCameraVisible !== undefined) {
      if (this.liveFloatingCamQuickBtnEl) {
        this.liveFloatingCamQuickBtnEl.textContent = updatedCfg.floatingCameraVisible
          ? t(this.locale, "floatingCamHideQuickBtn")
          : t(this.locale, "floatingCamShowQuickBtn");
      }
      if (this.liveFloatingCamVisibleInputEl) {
        this.liveFloatingCamVisibleInputEl.checked = updatedCfg.floatingCameraVisible;
      }
    }
  }

  private renderCameraMirrorChecks(cfg: Project["recordingConfig"]): HTMLElement {
    return h(
      "div",
      { className: "blocks-stack", attrs: { style: "gap: 6px; margin: 0;" } },
      h(
        "label",
        { className: "check-field" },
        h("input", {
          attrs: { type: "checkbox", checked: cfg.mirrorPreview },
          dataset: { testid: "camera-mirror-preview-toggle" },
          on: {
            change: (ev) => {
              const mirrorPreview = (ev.target as HTMLInputElement).checked;
              this.applyLiveRecordingOverlayPatch({ mirrorPreview });
            }
          }
        }),
        t(this.locale, "cameraMirrorLabel")
      ),
      h(
        "label",
        { className: "check-field" },
        h("input", {
          attrs: { type: "checkbox", checked: cfg.mirrorRecordedVideo },
          dataset: { testid: "camera-mirror-record-toggle" },
          on: {
            change: (ev) => {
              const mirrorRecordedVideo = (ev.target as HTMLInputElement).checked;
              this.applyLiveRecordingOverlayPatch({ mirrorRecordedVideo });
            }
          }
        }),
        t(this.locale, "cameraMirrorRecordLabel")
      )
    );
  }

  private renderFloatingCameraControls(proj: Project, isLiveHud: boolean): HTMLElement {
    const cfg = proj.recordingConfig;
    const isScreenCam = cfg.mode === "screen_cam";

    if (!isScreenCam) {
      return h(
        "div",
        {
          className: "blocks-stack",
          attrs: {
            style: isLiveHud
              ? "margin-top: 8px; padding-top: 8px; border-top: 1px solid var(--border);"
              : "margin: 0;"
          },
          dataset: { testid: "camera-mirror-controls" }
        },
        this.renderCameraMirrorChecks(cfg)
      );
    }

    const scaleValueBadge = h("strong", {
      text: `${Math.round(cfg.floatingCameraCustomScalePct)}%`,
      dataset: { testid: "floating-cam-custom-scale-value" }
    });
    const customScaleField = h(
      "label",
      {
        className: "field",
        attrs: { hidden: cfg.floatingCameraSize !== "custom" },
        dataset: { testid: "floating-cam-custom-scale-field" }
      },
      h(
        "span",
        { className: "toolbar-row", attrs: { style: "justify-content: space-between;" } },
        h("span", { text: t(this.locale, "floatingCamCustomScaleLabel") }),
        scaleValueBadge
      ),
      h("input", {
        attrs: {
          type: "range",
          min: 10,
          max: 48,
          step: 1,
          value: cfg.floatingCameraCustomScalePct
        },
        dataset: { testid: "floating-cam-custom-scale-input" },
        on: {
          input: (ev) => {
            const pct = Math.max(
              10,
              Math.min(48, Number((ev.target as HTMLInputElement).value) || 22)
            );
            scaleValueBadge.textContent = `${Math.round(pct)}%`;
            this.applyLiveRecordingOverlayPatch({
              floatingCameraSize: "custom",
              floatingCameraCustomScalePct: pct
            });
          }
        }
      })
    );

    const marginValueBadge = h("strong", {
      text: `${cfg.floatingCameraMarginPct}%`,
      dataset: { testid: "floating-cam-margin-value" }
    });

    const visibleCheckbox = h("input", {
      attrs: { type: "checkbox", checked: cfg.floatingCameraVisible },
      dataset: { testid: "floating-cam-visible-toggle" },
      on: {
        change: (ev) => {
          const floatingCameraVisible = (ev.target as HTMLInputElement).checked;
          this.applyLiveRecordingOverlayPatch({ floatingCameraVisible });
        }
      }
    });
    if (isLiveHud) {
      this.liveFloatingCamVisibleInputEl = visibleCheckbox;
    }

    return h(
      "div",
      {
        className: "blocks-stack",
        attrs: {
          style: isLiveHud
            ? "margin-top: 8px; padding-top: 8px; border-top: 1px solid var(--border); gap: 8px;"
            : "padding: 12px; border: 1px solid var(--border); border-radius: 10px; gap: 10px;"
        },
        dataset: { testid: "floating-camera-controls" }
      },
      h(
        "div",
        { className: "toolbar-row", attrs: { style: "justify-content: space-between;" } },
        h("strong", { text: t(this.locale, "floatingCamSectionHeading") }),
        h("button", {
          className: "btn sm ghost",
          attrs: { type: "button" },
          dataset: { testid: "floating-cam-reset-btn" },
          text: t(this.locale, "floatingCamResetBtn"),
          on: {
            click: () => {
              const d = DEFAULT_FLOATING_CAMERA_CONFIG;
              const resetMutator = () => {
                this.applyLiveRecordingOverlayPatch({
                  floatingCameraVisible: d.visible,
                  floatingCameraShape: d.shape,
                  floatingCameraCorner: d.corner,
                  floatingCameraSize: d.size,
                  floatingCameraCustomScalePct: d.customScalePct,
                  floatingCameraMarginPct: d.marginPct,
                  mirrorPreview: d.mirrorPreview,
                  mirrorRecordedVideo: d.mirrorRecordedVideo
                });
              };
              if (isLiveHud) {
                this.rerenderPreservingReadingState(resetMutator);
              } else {
                resetMutator();
                this.render();
              }
            }
          }
        })
      ),
      h(
        "label",
        { className: "check-field" },
        visibleCheckbox,
        t(this.locale, "floatingCamVisibleLabel")
      ),
      h(
        "div",
        { className: "form-grid-2" },
        h(
          "label",
          { className: "field" },
          t(this.locale, "floatingCamShapeLabel"),
          h(
            "select",
            {
              dataset: { testid: "floating-cam-shape-select" },
              on: {
                change: (ev) => {
                  const shape = (ev.target as HTMLSelectElement).value as FloatingCameraShape;
                  this.applyLiveRecordingOverlayPatch({ floatingCameraShape: shape });
                }
              }
            },
            h("option", {
              text: t(this.locale, "floatingCamShapeCircle"),
              attrs: { value: "circle", selected: cfg.floatingCameraShape === "circle" }
            }),
            h("option", {
              text: t(this.locale, "floatingCamShapeRect"),
              attrs: { value: "rounded_rect", selected: cfg.floatingCameraShape === "rounded_rect" }
            })
          )
        ),
        h(
          "label",
          { className: "field" },
          t(this.locale, "floatingCamCornerLabel"),
          h(
            "select",
            {
              dataset: { testid: "floating-cam-corner-select" },
              on: {
                change: (ev) => {
                  const corner = (ev.target as HTMLSelectElement).value as PreviewPosition;
                  this.applyLiveRecordingOverlayPatch({ floatingCameraCorner: corner });
                }
              }
            },
            h("option", {
              text: t(this.locale, "posBottomRight"),
              attrs: {
                value: "bottom-right",
                selected: cfg.floatingCameraCorner === "bottom-right"
              }
            }),
            h("option", {
              text: t(this.locale, "posBottomLeft"),
              attrs: { value: "bottom-left", selected: cfg.floatingCameraCorner === "bottom-left" }
            }),
            h("option", {
              text: t(this.locale, "posTopRight"),
              attrs: { value: "top-right", selected: cfg.floatingCameraCorner === "top-right" }
            }),
            h("option", {
              text: t(this.locale, "posTopLeft"),
              attrs: { value: "top-left", selected: cfg.floatingCameraCorner === "top-left" }
            })
          )
        )
      ),
      h(
        "div",
        { className: "form-grid-2" },
        h(
          "label",
          { className: "field" },
          t(this.locale, "floatingCamSizeLabel"),
          h(
            "select",
            {
              dataset: { testid: "floating-cam-size-select" },
              on: {
                change: (ev) => {
                  const size = (ev.target as HTMLSelectElement).value as FloatingCameraSizePreset;
                  customScaleField.hidden = size !== "custom";
                  this.applyLiveRecordingOverlayPatch({ floatingCameraSize: size });
                }
              }
            },
            h("option", {
              text: t(this.locale, "floatingCamSizeSmall"),
              attrs: { value: "small", selected: cfg.floatingCameraSize === "small" }
            }),
            h("option", {
              text: t(this.locale, "floatingCamSizeMedium"),
              attrs: { value: "medium", selected: cfg.floatingCameraSize === "medium" }
            }),
            h("option", {
              text: t(this.locale, "floatingCamSizeLarge"),
              attrs: { value: "large", selected: cfg.floatingCameraSize === "large" }
            }),
            h("option", {
              text: t(this.locale, "floatingCamSizeCustom"),
              attrs: { value: "custom", selected: cfg.floatingCameraSize === "custom" }
            })
          )
        ),
        h(
          "label",
          { className: "field" },
          h(
            "span",
            { className: "toolbar-row", attrs: { style: "justify-content: space-between;" } },
            h("span", { text: t(this.locale, "floatingCamMarginLabel") }),
            marginValueBadge
          ),
          h("input", {
            attrs: {
              type: "range",
              min: 1,
              max: 12,
              step: 0.5,
              value: cfg.floatingCameraMarginPct
            },
            dataset: { testid: "floating-cam-margin-input" },
            on: {
              input: (ev) => {
                const marginPct = Math.max(
                  1,
                  Math.min(12, Number((ev.target as HTMLInputElement).value) || 3)
                );
                marginValueBadge.textContent = `${marginPct}%`;
                this.applyLiveRecordingOverlayPatch({ floatingCameraMarginPct: marginPct });
              }
            }
          })
        )
      ),
      customScaleField,
      this.renderCameraMirrorChecks(cfg)
    );
  }

  private buildQuickFloatingCamToggleButton(cfg: Project["recordingConfig"]): HTMLButtonElement {
    const btn = h("button", {
      className: "btn sm ghost",
      attrs: { type: "button" },
      dataset: { testid: "hud-quick-toggle-floating-cam-btn" },
      text: cfg.floatingCameraVisible
        ? t(this.locale, "floatingCamHideQuickBtn")
        : t(this.locale, "floatingCamShowQuickBtn"),
      on: {
        click: () => {
          const current = this.getActiveProject().recordingConfig.floatingCameraVisible;
          this.applyLiveRecordingOverlayPatch({ floatingCameraVisible: !current });
        }
      }
    });
    this.liveFloatingCamQuickBtnEl = btn;
    return btn;
  }

  private isLandscapeViewport(): boolean {
    if (typeof window === "undefined") return true;
    return window.innerWidth > window.innerHeight;
  }

  private resolveConcreteLayoutMode(mode: LayoutMode): ConcreteLayoutMode {
    if (mode !== "auto") {
      return mode;
    }
    const vw = typeof window !== "undefined" ? window.innerWidth : 1280;
    const vh = typeof window !== "undefined" ? window.innerHeight : 720;
    const coarsePointer =
      typeof window !== "undefined" && Boolean(window.matchMedia?.("(pointer: coarse)")?.matches);
    return resolveAutoLayoutMode({
      viewportWidth: vw,
      viewportHeight: vh,
      coarsePointer
    });
  }

  private getEffectiveProfileForMode(concrete: ConcreteLayoutMode): LayoutProfile {
    const saved = this.deviceProfiles[concrete];
    if (saved) {
      return { ...saved };
    }
    return getDefaultProfileForMode(concrete);
  }

  private extractProfileFromTeleprompter(tp: TeleprompterPreferences): LayoutProfile {
    return {
      horizontalAlign: tp.horizontalAlign,
      horizontalOffsetPercent: tp.horizontalOffsetPercent,
      verticalOffsetPx: tp.verticalOffsetPx,
      guideTopPercent: tp.guideTopPercent,
      readingWidthPercent: tp.readingWidthPercent,
      fontSizePx: tp.fontSizePx,
      lineHeight: tp.lineHeight,
      scrollSpeedPxPerSec: tp.scrollSpeedPxPerSec,
      compactReadingMode: tp.compactReadingMode,
      mirrorHorizontal: tp.mirrorHorizontal,
      mirrorVertical: tp.mirrorVertical,
      showReadingGuide: tp.showReadingGuide,
      showPreview: tp.showPreview,
      previewPosition: tp.previewPosition,
      controlsCollapsed: tp.recordingControlsCollapsed,
      preferFullscreen: tp.preferFullscreen,
      showBlockTitles: tp.showBlockTitles,
      showBlockNotes: tp.showBlockNotes
    };
  }

  private applyProfileToProject(
    project: Project,
    layoutMode: LayoutMode,
    profile: LayoutProfile
  ): Project {
    return updateTeleprompterPreferences(project, {
      layoutMode,
      horizontalAlign: profile.horizontalAlign,
      horizontalOffsetPercent: profile.horizontalOffsetPercent,
      verticalOffsetPx: profile.verticalOffsetPx,
      guideTopPercent: profile.guideTopPercent,
      readingWidthPercent: profile.readingWidthPercent,
      fontSizePx: profile.fontSizePx,
      lineHeight: profile.lineHeight,
      scrollSpeedPxPerSec: profile.scrollSpeedPxPerSec,
      compactReadingMode: profile.compactReadingMode,
      mirrorHorizontal: profile.mirrorHorizontal,
      mirrorVertical: profile.mirrorVertical,
      showReadingGuide: profile.showReadingGuide,
      showPreview: profile.showPreview,
      previewPosition: profile.previewPosition,
      recordingControlsCollapsed: profile.controlsCollapsed,
      preferFullscreen: profile.preferFullscreen,
      showBlockTitles: profile.showBlockTitles,
      showBlockNotes: profile.showBlockNotes,
      hideFloatingChrome: false
    });
  }

  private getConcreteModeLabel(mode: ConcreteLayoutMode): string {
    switch (mode) {
      case "standard":
        return t(this.locale, "layoutStandard");
      case "notebook":
        return t(this.locale, "layoutNotebook");
      case "mobile":
        return t(this.locale, "layoutMobile");
      case "desktop":
        return t(this.locale, "layoutDesktop");
      case "hardware":
        return t(this.locale, "layoutHardware");
    }
  }

  private getLayoutModeDescription(mode: LayoutMode): string {
    switch (mode) {
      case "auto":
        return t(this.locale, "layoutDescAuto");
      case "standard":
        return t(this.locale, "layoutDescStandard");
      case "notebook":
        return t(this.locale, "layoutDescNotebook");
      case "mobile":
        return t(this.locale, "layoutDescMobile");
      case "desktop":
        return t(this.locale, "layoutDescDesktop");
      case "hardware":
        return t(this.locale, "layoutDescHardware");
    }
  }

  private getReadingAnchorOffsetPx(proj: Project): number {
    const concrete = this.resolveConcreteLayoutMode(proj.teleprompter.layoutMode);
    if (concrete === "standard") {
      return 20;
    }
    return Math.max(4, proj.teleprompter.verticalOffsetPx + 6);
  }

  private rerenderPreservingReadingState(mutator?: () => void): void {
    const wasInLiveReader =
      this.tab === "prompter" ||
      (this.tab === "studio" &&
        (this.isStudioRehearsal ||
          this.recorder.isRecording() ||
          this.countdownRemaining !== null));
    const prevProj = this.getActiveProject();
    const prevAnchor = this.getReadingAnchorOffsetPx(prevProj);
    const bookmark = wasInLiveReader ? this.prompter.captureLogicalPosition(prevAnchor) : null;

    mutator?.();
    this.render();

    const nowInLiveReader =
      this.tab === "prompter" ||
      (this.tab === "studio" &&
        (this.isStudioRehearsal ||
          this.recorder.isRecording() ||
          this.countdownRemaining !== null));

    if (wasInLiveReader && nowInLiveReader && bookmark) {
      const nextProj = this.getActiveProject();
      const nextAnchor = this.getReadingAnchorOffsetPx(nextProj);
      this.prompter.restoreLogicalPosition(bookmark, nextAnchor);
    }
  }

  private switchLayoutMode(nextMode: LayoutMode): void {
    this.rerenderPreservingReadingState(() => {
      this.preferredLayoutMode = nextMode;
      const concrete = this.resolveConcreteLayoutMode(nextMode);
      this.lastResolvedConcreteMode = concrete;
      this.lastIsLandscapeViewport = this.isLandscapeViewport();
      const profile = this.getEffectiveProfileForMode(concrete);
      this.updateActiveProject((p) => this.applyProfileToProject(p, nextMode, profile), false);
      this.schedulePreferencesSave();
    });
  }

  private resetActiveLayoutModeDefaults(): void {
    this.rerenderPreservingReadingState(() => {
      const proj = this.getActiveProject();
      const currentMode = proj.teleprompter.layoutMode;
      const concrete = this.resolveConcreteLayoutMode(currentMode);
      delete this.deviceProfiles[concrete];
      const defaults = getDefaultProfileForMode(concrete);
      this.updateActiveProject((p) => this.applyProfileToProject(p, currentMode, defaults), false);
      this.schedulePreferencesSave();
    });
  }

  private async switchLocale(nextLocale: SupportedLocale): Promise<void> {
    this.locale = nextLocale;
    document.documentElement.lang = nextLocale;
    await this.persistAppPreferences();
    this.render();
  }

  private async selectProject(
    projectId: string,
    targetTab: WorkspaceTab = "editor"
  ): Promise<void> {
    this.prompter.pause();
    if (targetTab !== "studio") {
      this.isStudioRehearsal = false;
      this.prompter.requestRecordingWakeLock(false);
      if (this.recorder.isDevicesReady()) {
        this.recorder.releaseDevices();
      }
    }
    this.activeProjectId = projectId;
    const proj = this.getActiveProject();
    this.selectedBlockId = proj.script.blocks[0]?.id ?? "";
    this.lastResolvedConcreteMode = this.resolveConcreteLayoutMode(proj.teleprompter.layoutMode);
    await this.persistAppPreferences();
    this.tab = targetTab;
    this.render();
  }

  private switchTab(nextTab: WorkspaceTab): void {
    if (this.recorder.isRecording() || this.countdownRemaining !== null) {
      return;
    }
    if ((this.tab === "prompter" || this.isStudioRehearsal) && nextTab !== this.tab) {
      this.prompter.pause(false);
    }
    if (nextTab !== "studio") {
      this.isStudioRehearsal = false;
      this.prompter.requestRecordingWakeLock(false);
      // Al salir de «Grabación» o del «Modo ensayo» hacia cualquier otra vista,
      // liberar siempre cámara, micrófono y AudioContext activos.
      if (this.recorder.isDevicesReady()) {
        this.recorder.releaseDevices();
      }
    }
    this.mediaErrorMessage = null;
    this.tab = nextTab;
    this.render();
  }

  private attachGlobalListeners(): void {
    window.addEventListener("beforeunload", (ev) => {
      this.flushPendingSaves();
      const hasUnsavedTake = this.activeTake !== null && !this.activeTake.meta.confirmedSaved;
      if (this.recorder.isRecording() || this.countdownRemaining !== null || hasUnsavedTake) {
        ev.preventDefault();
        ev.returnValue = "";
      }
    });

    window.addEventListener("pagehide", () => {
      this.flushPendingSaves();
      this.floatingPrompter.close();
      this.mcpBridge.destroy();
      this.prompter.destroy();
      this.recorder.destroy();
      this.hiddenSourceVideo.remove();
      if (this.activeTake?.objectUrl) {
        URL.revokeObjectURL(this.activeTake.objectUrl);
      }
    });

    document.addEventListener("fullscreenchange", () => {
      this.rerenderPreservingReadingState();
    });

    const handleViewportChange = () => {
      if (this.resizeDebounceTimer) {
        clearTimeout(this.resizeDebounceTimer);
      }
      this.resizeDebounceTimer = setTimeout(() => {
        const proj = this.getActiveProject();
        const mode = proj.teleprompter.layoutMode;
        const nextConcrete = this.resolveConcreteLayoutMode(mode);
        const nextLandscape = this.isLandscapeViewport();
        const nextWideCorridor = typeof window === "undefined" || window.innerWidth >= 720;

        if (mode === "auto" && nextConcrete !== this.lastResolvedConcreteMode) {
          this.rerenderPreservingReadingState(() => {
            this.lastResolvedConcreteMode = nextConcrete;
            this.lastIsLandscapeViewport = nextLandscape;
            this.lastWasWideDesktopCorridor = nextWideCorridor;
            const baseProfile = this.getEffectiveProfileForMode(nextConcrete);
            const preservedProfile: LayoutProfile = {
              ...baseProfile,
              fontSizePx: proj.teleprompter.fontSizePx,
              scrollSpeedPxPerSec: proj.teleprompter.scrollSpeedPxPerSec,
              lineHeight: proj.teleprompter.lineHeight,
              showBlockTitles: proj.teleprompter.showBlockTitles,
              showBlockNotes: proj.teleprompter.showBlockNotes,
              controlsCollapsed: proj.teleprompter.recordingControlsCollapsed
            };
            this.updateActiveProject(
              (p) => this.applyProfileToProject(p, "auto", preservedProfile),
              false
            );
          });
          return;
        }

        if (nextConcrete === "mobile" && nextLandscape !== this.lastIsLandscapeViewport) {
          this.lastIsLandscapeViewport = nextLandscape;
          this.lastWasWideDesktopCorridor = nextWideCorridor;
          this.rerenderPreservingReadingState();
          return;
        }

        if (
          (nextConcrete === "notebook" || nextConcrete === "desktop") &&
          nextWideCorridor !== this.lastWasWideDesktopCorridor
        ) {
          this.lastWasWideDesktopCorridor = nextWideCorridor;
          this.rerenderPreservingReadingState();
        }
      }, 90);
    };

    window.addEventListener("resize", handleViewportChange);
    window.addEventListener("orientationchange", handleViewportChange);

    window.addEventListener("keydown", (ev) => {
      if (ev.key === "Escape") {
        if (this.showShortcutsModal || this.showPasteAiModal) {
          this.showShortcutsModal = false;
          this.showPasteAiModal = false;
          this.render();
          return;
        }
        const activeProj = this.getActiveProject();
        if (activeProj.teleprompter.hideFloatingChrome) {
          this.rerenderPreservingReadingState(() => {
            this.updateActiveProject(
              (p) => updateTeleprompterPreferences(p, { hideFloatingChrome: false }),
              false
            );
          });
          return;
        }
        if (this.countdownRemaining !== null) {
          this.cancelCountdown();
          return;
        }
      }

      const target = ev.target as HTMLElement | null;
      const inputType =
        target?.tagName === "INPUT" ? ((target as HTMLInputElement).type || "").toLowerCase() : "";
      const isTextEntryTarget =
        target !== null &&
        (target.tagName === "TEXTAREA" ||
          target.isContentEditable ||
          (target.tagName === "INPUT" &&
            !["range", "checkbox", "radio", "button"].includes(inputType)));

      if (isTextEntryTarget) return;

      const isSelectTarget = target?.tagName === "SELECT";
      const isRangeTarget = target?.tagName === "INPUT" && inputType === "range";

      if (ev.key === "?") {
        ev.preventDefault();
        this.showShortcutsModal = !this.showShortcutsModal;
        this.render();
        return;
      }

      const inTeleprompterContext =
        this.tab === "prompter" ||
        (this.tab === "studio" && (this.isStudioRehearsal || this.recorder.isRecording()));
      if (!inTeleprompterContext) return;

      const proj = this.getActiveProject();

      if (ev.code === "Space" && !isSelectTarget) {
        ev.preventDefault();
        this.prompter.setSpeed(proj.teleprompter.scrollSpeedPxPerSec);
        this.prompter.toggle();
      } else if (ev.key === "r" || ev.key === "R") {
        ev.preventDefault();
        this.prompter.reset();
      } else if (ev.key === "ArrowUp" && ev.shiftKey) {
        ev.preventDefault();
        const nextSpeed = this.stepProportionalSpeed(proj.teleprompter.scrollSpeedPxPerSec, 1);
        this.applyLiveTeleprompterPrefs({ scrollSpeedPxPerSec: nextSpeed });
      } else if (ev.key === "ArrowDown" && ev.shiftKey) {
        ev.preventDefault();
        const nextSpeed = this.stepProportionalSpeed(proj.teleprompter.scrollSpeedPxPerSec, -1);
        this.applyLiveTeleprompterPrefs({ scrollSpeedPxPerSec: nextSpeed });
      } else if (ev.key === "ArrowUp" && !isSelectTarget && !isRangeTarget) {
        ev.preventDefault();
        this.prompter.nudgeBy(-64);
      } else if (ev.key === "ArrowDown" && !isSelectTarget && !isRangeTarget) {
        ev.preventDefault();
        this.prompter.nudgeBy(64);
      } else if (ev.key === "+" || ev.key === "=" || ev.code === "NumpadAdd") {
        ev.preventDefault();
        const nextFont = this.stepFontSize(proj.teleprompter.fontSizePx, 1);
        this.applyLiveTeleprompterPrefs({ fontSizePx: nextFont });
      } else if (ev.key === "-" || ev.key === "_" || ev.code === "NumpadSubtract") {
        ev.preventDefault();
        const nextFont = this.stepFontSize(proj.teleprompter.fontSizePx, -1);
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

  private buildContentTransform(prefs: TeleprompterPreferences): string {
    const parts: string[] = [];
    if (prefs.horizontalOffsetPercent !== 0) {
      parts.push(`translateX(${prefs.horizontalOffsetPercent}%)`);
    }
    if (prefs.mirrorHorizontal && prefs.mirrorVertical) {
      parts.push("scale(-1, -1)");
    } else if (prefs.mirrorHorizontal) {
      parts.push("scaleX(-1)");
    } else if (prefs.mirrorVertical) {
      parts.push("scaleY(-1)");
    }
    return parts.join(" ");
  }

  private computeGuideStyle(prefs: TeleprompterPreferences): string {
    const guideHeightPx = Math.max(44, Math.round(prefs.fontSizePx * prefs.lineHeight + 10));
    return `top: clamp(0px, ${prefs.guideTopPercent}%, calc(100% - ${guideHeightPx}px)); height: ${guideHeightPx}px;`;
  }

  private computeScrollerInlineStyle(
    prefs: TeleprompterPreferences,
    concrete: ConcreteLayoutMode,
    isRecordingContext: boolean
  ): string {
    if (concrete === "standard") {
      return "";
    }

    if (concrete === "mobile") {
      const isLandscape = this.isLandscapeViewport();
      const showMobilePreview =
        isRecordingContext &&
        this.getActiveProject().recordingConfig.mode !== "audio" &&
        prefs.showPreview;
      if (isLandscape) {
        const railOnLeft = prefs.horizontalAlign === "right";
        const leftInset = railOnLeft
          ? "calc(env(safe-area-inset-left, 0px) + 168px)"
          : "calc(env(safe-area-inset-left, 0px) + 14px)";
        const rightInset = railOnLeft
          ? "calc(env(safe-area-inset-right, 0px) + 14px)"
          : "calc(env(safe-area-inset-right, 0px) + 168px)";
        return `top: 0px; bottom: 0px; left: ${leftInset}; right: ${rightInset}; padding: calc(env(safe-area-inset-top, 0px) + ${prefs.verticalOffsetPx}px) 10px 0 10px;`;
      }
      const bottomClearancePx = showMobilePreview ? 214 : 144;
      return `top: 0px; left: 0px; right: 0px; bottom: calc(env(safe-area-inset-bottom, 0px) + ${bottomClearancePx}px); padding: calc(env(safe-area-inset-top, 0px) + ${prefs.verticalOffsetPx}px) calc(env(safe-area-inset-right, 0px) + 14px) 0 calc(env(safe-area-inset-left, 0px) + 14px);`;
    }

    if (concrete === "hardware") {
      const sidePad = prefs.hideFloatingChrome ? "32px" : "clamp(20px, 14vw, 184px)";
      return `padding: ${prefs.verticalOffsetPx}px ${sidePad} 0 ${sidePad};`;
    }

    // Notebook y Escritorio: corredor lateral simétrico >= 184px en pantallas >= 720px para cero superposición con vista previa (132x76) y controles
    const wideViewport = typeof window === "undefined" || window.innerWidth >= 720;
    const sidePad = wideViewport ? "188px" : "16px";
    return `padding: ${prefs.verticalOffsetPx}px ${sidePad} 0 ${sidePad};`;
  }

  private stepProportionalSpeed(currentPxPerSec: number, direction: -1 | 1): number {
    const delta = Math.max(1, Math.round(currentPxPerSec * 0.15));
    return Math.max(4, Math.min(160, Math.round(currentPxPerSec + direction * delta)));
  }

  private stepFontSize(currentPx: number, direction: -1 | 1): number {
    return Math.max(18, Math.min(84, Math.round(currentPx + direction * 2)));
  }

  private estimateEffectiveWpmForProject(proj: Project): number {
    const prefs = proj.teleprompter;
    const blocksToRead = prefs.continuousBlocks
      ? proj.script.blocks
      : [this.getSelectedBlock(proj)].filter((b): b is NonNullable<typeof b> => Boolean(b));

    let totalWords = 0;
    for (const blk of blocksToRead) {
      for (const p of blk.paragraphs) {
        const words = p.trim().split(/\s+/).filter(Boolean).length;
        totalWords += words;
      }
    }

    if (this.prompterContentEl?.isConnected && totalWords > 0) {
      const paras = Array.from(
        this.prompterContentEl.querySelectorAll<HTMLElement>(".prompter-paragraph:not(.muted)")
      );
      const first = paras[0];
      const last = paras[paras.length - 1];
      if (first && last) {
        const totalHeightPx = last.offsetTop + last.offsetHeight - first.offsetTop;
        if (totalHeightPx > 12) {
          const wordsPerPx = totalWords / totalHeightPx;
          return Math.max(5, Math.round(wordsPerPx * prefs.scrollSpeedPxPerSec * 60));
        }
      }
    }

    // Estimación geométrica cuando el escenario de lectura aún no está montado (p. ej. Configuración de Grabación)
    const vw = typeof window !== "undefined" ? window.innerWidth : 1280;
    const concrete = this.resolveConcreteLayoutMode(prefs.layoutMode);
    const corridorPx =
      concrete === "standard"
        ? Math.max(320, Math.min(1200, vw - 84))
        : concrete === "mobile"
          ? Math.max(260, vw - 36)
          : Math.max(320, vw >= 720 ? vw - 376 : vw - 32);

    const colWidthPx = prefs.compactReadingMode
      ? Math.min(Math.round(corridorPx * 0.92), Math.max(540, Math.round(prefs.fontSizePx * 13.5)))
      : Math.max(220, Math.round(corridorPx * (prefs.readingWidthPercent / 100)));

    const approxWordsPerLine = Math.max(1.4, (colWidthPx / (prefs.fontSizePx * 0.54 * 5.8)) * 0.76);
    const lineHeightPx = Math.max(18, prefs.fontSizePx * prefs.lineHeight);
    return Math.max(
      5,
      Math.round((prefs.scrollSpeedPxPerSec / lineHeightPx) * approxWordsPerLine * 60)
    );
  }

  private formatEffectiveWpmLabel(proj: Project): string {
    const estWpm = this.estimateEffectiveWpmForProject(proj);
    return `~${estWpm} ${t(this.locale, "effectiveWpmSuffix")}`;
  }

  private syncAllLiveReadingControls(): void {
    const proj = this.getActiveProject();
    const prefs = proj.teleprompter;
    const speedStr = String(Math.round(prefs.scrollSpeedPxPerSec));
    const speedLabel = `${Math.round(prefs.scrollSpeedPxPerSec)} px/s`;
    const fontStr = String(Math.round(prefs.fontSizePx));
    const fontLabel = `${Math.round(prefs.fontSizePx)}px`;
    const wpmLabel = this.formatEffectiveWpmLabel(proj);

    for (const sl of this.liveSpeedSliders) {
      if (sl.value !== speedStr) sl.value = speedStr;
    }
    for (const badge of this.liveSpeedBadges) {
      badge.textContent = speedLabel;
    }
    for (const wpmBadge of this.liveEffectiveWpmBadges) {
      wpmBadge.textContent = wpmLabel;
    }
    for (const fsl of this.liveFontSliders) {
      if (fsl.value !== fontStr) fsl.value = fontStr;
    }
    for (const fBadge of this.liveFontBadges) {
      fBadge.textContent = fontLabel;
    }
    for (const cb of this.liveCompactCheckboxes) {
      cb.checked = prefs.compactReadingMode;
    }
    for (const rcb of this.liveRecordFromCurrentCheckboxes) {
      rcb.checked = this.recordFromCurrentPosition;
    }
    if (this.studioSampleTextEl) {
      this.studioSampleTextEl.style.fontSize = `${prefs.fontSizePx}px`;
      this.studioSampleTextEl.style.lineHeight = String(prefs.lineHeight);
    }
    if (this.floatingPrompter.isOpen()) {
      this.floatingPrompter.syncState(this.buildFloatingPrompterSnapshot());
    }
  }

  private applyLiveTeleprompterPrefs(
    patch: Parameters<typeof updateTeleprompterPreferences>[1]
  ): void {
    const reflowAffectsBookmark =
      patch.fontSizePx !== undefined ||
      patch.lineHeight !== undefined ||
      patch.readingWidthPercent !== undefined ||
      patch.compactReadingMode !== undefined ||
      patch.verticalOffsetPx !== undefined;

    const prevProj = this.getActiveProject();
    const hasMountedScroller = Boolean(this.prompterScrollerEl?.isConnected);
    const bookmark =
      reflowAffectsBookmark && hasMountedScroller
        ? this.prompter.captureLogicalPosition(this.getReadingAnchorOffsetPx(prevProj))
        : null;

    this.updateActiveProject((p) => updateTeleprompterPreferences(p, patch), false);
    const proj = this.getActiveProject();
    const prefs = proj.teleprompter;
    const concrete = this.resolveConcreteLayoutMode(prefs.layoutMode);

    this.deviceProfiles[concrete] = this.extractProfileFromTeleprompter(prefs);
    this.schedulePreferencesSave();

    this.prompter.setSpeed(prefs.scrollSpeedPxPerSec);
    if (this.prompterContentEl) {
      this.prompterContentEl.style.fontSize = `${prefs.fontSizePx}px`;
      this.prompterContentEl.style.lineHeight = String(prefs.lineHeight);
      this.prompterContentEl.style.maxWidth = `${prefs.readingWidthPercent}%`;
      this.prompterContentEl.style.transform = this.buildContentTransform(prefs);
      this.prompterContentEl.classList.toggle("compact-reading", prefs.compactReadingMode);
      this.prompterContentEl.classList.toggle("mirror-h", prefs.mirrorHorizontal);
      this.prompterContentEl.classList.toggle("mirror-v", prefs.mirrorVertical);
      this.prompterContentEl.classList.toggle("align-left", prefs.horizontalAlign === "left");
      this.prompterContentEl.classList.toggle("align-center", prefs.horizontalAlign === "center");
      this.prompterContentEl.classList.toggle("align-right", prefs.horizontalAlign === "right");
    }
    if (this.prompterScrollerEl && concrete !== "standard") {
      const isRecordingCtx =
        this.tab === "studio" &&
        (this.isStudioRehearsal || this.recorder.isRecording() || this.countdownRemaining !== null);
      this.prompterScrollerEl.setAttribute(
        "style",
        this.computeScrollerInlineStyle(prefs, concrete, isRecordingCtx)
      );
    }
    if (this.prompterGuideEl) {
      this.prompterGuideEl.hidden = !prefs.showReadingGuide;
      this.prompterGuideEl.setAttribute("style", this.computeGuideStyle(prefs));
    }
    if (bookmark && hasMountedScroller) {
      this.prompter.restoreLogicalPosition(bookmark, this.getReadingAnchorOffsetPx(proj));
    }
    this.syncAllLiveReadingControls();
  }

  private refreshPrompterDomPreservingPosition(): void {
    if (this.floatingPrompter.isOpen()) {
      this.floatingPrompter.syncState(this.buildFloatingPrompterSnapshot());
    }
    if (!this.prompterContentEl) return;
    const proj = this.getActiveProject();
    const anchor = this.getReadingAnchorOffsetPx(proj);
    const bookmark = this.prompter.captureLogicalPosition(anchor);
    const concrete = this.resolveConcreteLayoutMode(proj.teleprompter.layoutMode);
    this.prompterContentEl.replaceChildren(
      ...this.buildPrompterParagraphNodes(proj, concrete !== "standard")
    );
    this.prompter.restoreLogicalPosition(bookmark, anchor);
  }

  private buildPrompterParagraphNodes(proj: Project, flushFirstBlock = false): HTMLElement[] {
    const prefs = proj.teleprompter;
    const blocksToRead = prefs.continuousBlocks
      ? proj.script.blocks
      : [this.getSelectedBlock(proj)].filter((b): b is NonNullable<typeof b> => Boolean(b));

    const items = blocksToRead.flatMap((blk, blkIdx) => {
      const nodes: HTMLElement[] = [];
      // UX-003: Títulos de bloque y notas escénicas ocultos por defecto (0 px de espacio vertical cuando están desactivados)
      const renderBlockTitle =
        prefs.showBlockTitles &&
        !(flushFirstBlock && blkIdx === 0 && !prefs.showBlockTitles) &&
        (prefs.continuousBlocks ? blocksToRead.length >= 1 : true);
      if (renderBlockTitle) {
        nodes.push(h("div", { className: "prompter-block-divider", text: blk.title }));
      }
      if (prefs.showBlockNotes && blk.notes) {
        nodes.push(h("div", { className: "prompter-cue", text: blk.notes }));
      }
      if (blk.paragraphs.length === 0) {
        nodes.push(
          h("p", {
            className: "prompter-paragraph muted",
            dataset: { paraKey: `${blk.id}:empty` },
            text: t(this.locale, "emptyBlockPlaceholder")
          })
        );
      } else {
        for (const [pIdx, para] of blk.paragraphs.entries()) {
          nodes.push(
            h("p", {
              className: "prompter-paragraph",
              dataset: { paraKey: `${blk.id}:${pIdx}` },
              text: para
            })
          );
        }
      }
      return nodes;
    });

    items.push(h("div", { className: "prompter-bottom-spacer" }));
    return items;
  }

  private async toggleFullscreen(): Promise<void> {
    const docEl = document.documentElement;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (typeof docEl.requestFullscreen === "function") {
        await docEl.requestFullscreen();
      }
    } catch {
      // Ignorar silenciosamente si el navegador móvil restringe Fullscreen API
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
      case "display_unsupported":
        return t(this.locale, "errDisplayMediaUnsupported");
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
    // 1. Si estamos en aplicación web servida por HTTP/HTTPS, intentar descargar el librecue.html compilado
    if (window.location.protocol === "http:" || window.location.protocol === "https:") {
      for (const candidateUrl of ["./librecue.html", "./openprompter.html"]) {
        try {
          const res = await fetch(candidateUrl, { cache: "no-store" });
          if (res.ok) {
            const text = await res.text();
            if (text.includes("<!DOCTYPE html") || text.includes("<html")) {
              this.triggerTextDownload("librecue.html", text, "text/html;charset=utf-8");
              return;
            }
          }
        } catch {
          // Continuar al siguiente candidato o fallback de serialización limpia
        }
      }
    }

    // 2. En ejecución directa desde librecue.html (file://) o entorno dev:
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
    this.triggerTextDownload("librecue.html", serialized, "text/html;charset=utf-8");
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
            let imported: Project;
            if (mode === "json") {
              const bundle = importProjectBundleFromJson(raw, { assignNewId: true });
              imported = bundle.project;
              if (bundle.deviceProfiles) {
                this.deviceProfiles = { ...this.deviceProfiles, ...bundle.deviceProfiles };
                await this.persistAppPreferences();
              }
            } else {
              imported = importProjectFromTextOrMarkdown(raw, {
                fallbackName: file.name.replace(/\.[^.]+$/, ""),
                locale: this.locale
              });
            }
            await this.storage.saveProject(imported);
            this.mcpBridge.pushProjectUpdate(imported);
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
      this.sharedPreviewCanvas.classList.remove("mirror");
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

  private handlePrepareRecordingButton(ev: MouseEvent): void {
    if (!ev.isTrusted || !this.recorder.isDevicesReady()) return;
    this.mediaErrorMessage = null;
    this.prompter.pause(false);
    this.prompter.reset();
    this.isStudioRehearsal = true;
    this.prompter.requestRecordingWakeLock(true);
    this.render();
  }

  private exitRehearsalMode(): void {
    this.prompter.pause(false);
    this.prompter.requestRecordingWakeLock(false);
    this.isStudioRehearsal = false;
    if (this.recorder.isDevicesReady()) {
      this.recorder.releaseDevices();
    }
    this.render();
  }

  private buildRecordFromCurrentPosToggle(): HTMLElement {
    const cb = h("input", {
      attrs: {
        type: "checkbox",
        checked: this.recordFromCurrentPosition
      },
      dataset: { testid: "record-from-current-pos-toggle" },
      on: {
        change: (ev) => {
          this.recordFromCurrentPosition = (ev.target as HTMLInputElement).checked;
          for (const other of this.liveRecordFromCurrentCheckboxes) {
            other.checked = this.recordFromCurrentPosition;
          }
        }
      }
    }) as HTMLInputElement;
    this.liveRecordFromCurrentCheckboxes.push(cb);

    return h(
      "label",
      { className: "rehearsal-pos-check" },
      cb,
      h("span", { text: t(this.locale, "recordFromCurrentPosLabel") })
    );
  }

  private handleStartRecordingButton(ev: MouseEvent): void {
    if (!ev.isTrusted || !this.recorder.isDevicesReady()) return;

    if (this.activeTake && !this.activeTake.meta.confirmedSaved) {
      const ok = window.confirm(t(this.locale, "confirmOverwriteUnsavedTake"));
      if (!ok) return;
    }

    const proj = this.getActiveProject();
    this.prompter.pause(true);
    if (!this.recordFromCurrentPosition) {
      this.prompter.reset();
    }

    if (proj.recordingConfig.countdownSeconds <= 0) {
      this.beginActualRecording(ev.isTrusted);
      return;
    }

    this.rerenderPreservingReadingState(() => {
      this.isStudioRehearsal = false;
      this.countdownRemaining = proj.recordingConfig.countdownSeconds;
    });

    this.countdownInterval = setInterval(() => {
      if (this.countdownRemaining === null) return;
      this.countdownRemaining -= 1;
      if (this.countdownRemaining <= 0) {
        this.beginActualRecording(true);
      } else {
        this.rerenderPreservingReadingState();
      }
    }, 1000);
  }

  private cancelCountdown(
    reRender = true,
    releaseHardware = false,
    returnToRehearsal = true
  ): void {
    if (this.countdownInterval !== null) {
      clearInterval(this.countdownInterval);
      this.countdownInterval = null;
    }
    const shouldResumeRehearsal =
      returnToRehearsal && !releaseHardware && this.recorder.isDevicesReady();
    const clearMutator = () => {
      this.countdownRemaining = null;
      if (releaseHardware) {
        this.isStudioRehearsal = false;
        this.prompter.requestRecordingWakeLock(false);
        if (this.recorder.isDevicesReady()) {
          this.recorder.releaseDevices();
        }
      } else if (shouldResumeRehearsal) {
        this.isStudioRehearsal = true;
      }
    };

    if (reRender) {
      this.rerenderPreservingReadingState(clearMutator);
    } else {
      clearMutator();
    }
  }

  private beginActualRecording(isTrustedFlow: boolean): void {
    const proj = this.getActiveProject();
    const block = this.getSelectedBlock(proj);
    const wasInLiveReader =
      this.tab === "studio" &&
      (this.isStudioRehearsal || this.countdownRemaining !== null || this.recorder.isRecording());
    const anchorOffset = this.getReadingAnchorOffsetPx(proj);
    const bookmark =
      wasInLiveReader && this.recordFromCurrentPosition
        ? this.prompter.captureLogicalPosition(anchorOffset)
        : null;

    if (this.countdownInterval !== null) {
      clearInterval(this.countdownInterval);
      this.countdownInterval = null;
    }
    this.countdownRemaining = null;
    this.isStudioRehearsal = false;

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

      if (bookmark) {
        this.prompter.restoreLogicalPosition(bookmark, this.getReadingAnchorOffsetPx(proj));
      } else {
        this.prompter.reset();
      }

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

  private formatRecordingClock(): string {
    const secs = this.recorder.getElapsedSeconds();
    const mm = String(Math.floor(secs / 60)).padStart(2, "0");
    const ss = String(secs % 60).padStart(2, "0");
    return `${mm}:${ss}`;
  }

  private buildFloatingPrompterSnapshot(): FloatingPrompterStateSnapshot {
    return {
      project: this.getActiveProject(),
      selectedBlockId: this.selectedBlockId,
      locale: this.locale,
      isStudioRehearsal: this.isStudioRehearsal,
      isRecording: this.recorder.isRecording(),
      countdownRemaining: this.countdownRemaining,
      isDevicesReady: this.recorder.isDevicesReady(),
      clockText: this.formatRecordingClock(),
      diagnostics: this.diagnostics
    };
  }

  private buildFloatingPrompterToggleButton(compact = false): HTMLButtonElement {
    const isOpen = this.floatingPrompter.isOpen();
    const fullLabel = isOpen
      ? t(this.locale, "closeFloatingPrompterBtn")
      : t(this.locale, "openFloatingPrompterBtn");
    return h("button", {
      className: isOpen ? "btn sm primary" : "btn sm ghost",
      attrs: {
        type: "button",
        title: fullLabel,
        "aria-label": fullLabel,
        "aria-pressed": isOpen ? "true" : "false"
      },
      dataset: { testid: "toggle-floating-prompter-btn" },
      text: compact ? (isOpen ? "✕⧉" : "⧉") : fullLabel,
      on: {
        click: (ev) => {
          void this.floatingPrompter.toggle(ev, this.buildFloatingPrompterSnapshot());
        }
      }
    });
  }

  private renderScreenPrompterCaptureNotice(cfg: Project["recordingConfig"]): HTMLElement | null {
    if (!isScreenCaptureMode(cfg.mode)) return null;
    const surface = this.diagnostics?.actualSensor?.displaySurface;
    if (surface === "window" || surface === "browser") {
      return h(
        "div",
        {
          className: "banner",
          attrs: { role: "status" },
          dataset: { testid: "window-capture-pip-safe-note" }
        },
        h("span", { text: t(this.locale, "windowCapturePipSafeNote") })
      );
    }
    return h(
      "div",
      {
        className: "banner warning",
        attrs: { role: "status" },
        dataset: { testid: "monitor-capture-pip-warning" }
      },
      h("span", { text: t(this.locale, "monitorCapturePipWarning") })
    );
  }

  private startRecordingClock(): void {
    this.stopRecordingClock();
    this.recordingClockInterval = setInterval(() => {
      const formatted = this.formatRecordingClock();
      if (this.clockTextEl) {
        this.clockTextEl.textContent = formatted;
      }
      if (this.floatingPrompter.isOpen()) {
        this.floatingPrompter.updateClockOnly(formatted);
      }
      this.reportLiveSessionTelemetry();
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
    this.prompterScrollerEl = null;
    this.mcpStatusMountEl = null;
    this.liveSpeedSliders = [];
    this.liveSpeedBadges = [];
    this.liveEffectiveWpmBadges = [];
    this.liveFontSliders = [];
    this.liveFontBadges = [];
    this.liveCompactCheckboxes = [];
    this.liveRecordFromCurrentCheckboxes = [];
    this.studioSampleTextEl = null;

    const proj = this.getActiveProject();
    const concreteMode = this.resolveConcreteLayoutMode(proj.teleprompter.layoutMode);
    const isBusyRecording =
      this.isStudioRehearsal || this.recorder.isRecording() || this.countdownRemaining !== null;
    const isImmersiveSoloPrompter = this.tab === "prompter" && concreteMode !== "standard";
    const hideGlobalHeader = isBusyRecording || isImmersiveSoloPrompter;

    const shell = h(
      "div",
      { className: hideGlobalHeader ? "app-shell recording-mode" : "app-shell" },
      !hideGlobalHeader && this.renderTopBar(proj),
      !hideGlobalHeader && this.renderNavTabs(),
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
      this.renderPendingMcpDecisionBanner(proj, hideGlobalHeader),
      this.renderActiveTabView(proj),
      this.showShortcutsModal && this.renderShortcutsModal(),
      this.showPasteAiModal && this.renderPasteAiModal()
    );

    this.root.replaceChildren(shell);
    this.syncAllLiveReadingControls();
    this.reportLiveSessionTelemetry();
  }

  private renderPendingMcpDecisionBanner(
    proj: Project,
    floatingOverlay: boolean
  ): HTMLElement | null {
    const decision = this.pendingRemoteDecisions.get(proj.id);
    if (!decision) return null;

    const titleKey =
      decision.reason === "recording" ? "mcpRecordingHoldTitle" : "mcpConflictHoldTitle";

    return h(
      "div",
      {
        className: floatingOverlay ? "mcp-decision-floating" : "banner warning mcp-decision-banner",
        attrs: { role: "alert" },
        dataset: {
          testid: "mcp-conflict-banner",
          reason: decision.reason
        }
      },
      h("span", { text: t(this.locale, titleKey) }),
      h(
        "div",
        { className: "mcp-decision-actions" },
        h("button", {
          className: "btn sm primary",
          attrs: { type: "button" },
          dataset: { testid: "mcp-conflict-keep-local" },
          text: t(this.locale, "mcpKeepLocalBtn"),
          on: { click: () => this.keepLocalPendingDecision(proj.id) }
        }),
        h("button", {
          className: "btn sm",
          attrs: { type: "button" },
          dataset: { testid: "mcp-conflict-accept-remote" },
          text: t(this.locale, "mcpAcceptRemoteBtn"),
          on: { click: () => this.acceptRemotePendingDecision(proj.id) }
        }),
        decision.reason === "conflict" &&
          h("button", {
            className: "btn sm ghost",
            attrs: { type: "button" },
            dataset: { testid: "mcp-conflict-fork-local" },
            text: t(this.locale, "mcpForkAndAcceptBtn"),
            on: { click: () => this.forkLocalAndAcceptRemoteDecision(proj.id) }
          })
      )
    );
  }

  private buildMcpStatusClusterChildren(): Array<HTMLElement | false | null> {
    const connState = this.mcpBridge.getConnectionState();
    if (connState === "inactive") {
      return [];
    }

    const hasConflict = [...this.pendingRemoteDecisions.values()].some(
      (d) => d.reason === "conflict"
    );
    const hasPendingSync =
      this.dirtyBaseRevisionByProject.size > 0 || this.saveDebounceTimer !== null;

    let badgeClass = "pill success";
    let badgeText = t(this.locale, "mcpConnectedBadge");
    let badgeState = "connected";

    if (hasConflict) {
      badgeClass = "pill danger";
      badgeText = t(this.locale, "mcpConflictBadge");
      badgeState = "conflict";
    } else if (connState === "connected") {
      if (hasPendingSync) {
        badgeClass = "pill warning";
        badgeText = t(this.locale, "mcpPendingSyncBadge");
        badgeState = "pending_sync";
      } else {
        badgeClass = "pill success";
        badgeText = t(this.locale, "mcpConnectedBadge");
        badgeState = "connected";
      }
    } else if (connState === "reconnecting") {
      badgeClass = "pill warning";
      badgeText = t(this.locale, "mcpReconnectingBadge");
      badgeState = "reconnecting";
    } else {
      badgeClass = "pill warning";
      badgeText = t(this.locale, "mcpDisconnectedBadge");
      badgeState = "disconnected";
    }

    const showCompanionPendingPill =
      !hasConflict &&
      hasPendingSync &&
      (connState === "reconnecting" || connState === "disconnected");

    const hasCreds = this.mcpBridge.hasCredentials();

    return [
      h("span", {
        className: badgeClass,
        text: badgeText,
        dataset: {
          testid: "mcp-sync-badge",
          mcpState: badgeState
        }
      }),
      showCompanionPendingPill &&
        h("span", {
          className: "pill accent",
          text: t(this.locale, "mcpPendingSyncBadge"),
          dataset: {
            testid: "mcp-pending-sync-badge",
            mcpState: "pending_sync"
          }
        }),
      (connState === "reconnecting" || connState === "disconnected") &&
        h("button", {
          className: "btn sm ghost",
          attrs: { type: "button" },
          dataset: { testid: "mcp-reconnect-btn" },
          text: hasCreds ? t(this.locale, "mcpReconnectBtn") : t(this.locale, "mcpPairBtn"),
          on: {
            click: async () => {
              if (this.mcpBridge.hasCredentials()) {
                await this.mcpBridge.reconnectNow();
                return;
              }
              const raw = window.prompt(t(this.locale, "mcpPairPrompt"));
              if (!raw) return;
              const ok = await this.mcpBridge.pairWithCodeOrUrl(raw);
              if (!ok) {
                this.showToast(t(this.locale, "mcpPairFailedToast"));
              }
            }
          }
        }),
      (connState === "connected" || (connState === "reconnecting" && hasCreds)) &&
        h("button", {
          className: "btn sm ghost",
          attrs: { type: "button" },
          dataset: { testid: "mcp-revoke-btn" },
          text: t(this.locale, "mcpDisconnectRevokeBtn"),
          on: {
            click: () => {
              void this.mcpBridge.disconnectAndRevokeSession();
            }
          }
        })
    ];
  }

  private refreshMcpHeaderStatusInPlace(): void {
    if (!this.mcpStatusMountEl?.isConnected) return;
    const children = this.buildMcpStatusClusterChildren().filter((n): n is HTMLElement =>
      Boolean(n)
    );
    this.mcpStatusMountEl.replaceChildren(...children);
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
        (() => {
          const mount = h(
            "span",
            { className: "mcp-status-cluster" },
            ...this.buildMcpStatusClusterChildren()
          );
          this.mcpStatusMountEl = mount;
          return mount;
        })(),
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
                  const baseBlank = createEmptyProject({ locale: this.locale });
                  const concrete = this.resolveConcreteLayoutMode(this.preferredLayoutMode);
                  const blank = this.applyFloatingCameraDefaultsToProject(
                    this.applyProfileToProject(
                      baseBlank,
                      this.preferredLayoutMode,
                      this.getEffectiveProfileForMode(concrete)
                    )
                  );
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
                      const json = exportProjectToJson(p, this.deviceProfiles);
                      this.triggerTextDownload(
                        `${p.id}.librecue.json`,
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
                          await this.persistAppPreferences();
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
                    const baseCreated = tpl.build();
                    const concrete = this.resolveConcreteLayoutMode(this.preferredLayoutMode);
                    const created = this.applyFloatingCameraDefaultsToProject(
                      this.applyProfileToProject(
                        baseCreated,
                        this.preferredLayoutMode,
                        this.getEffectiveProfileForMode(concrete)
                      )
                    );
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
          }),
          h("small", { className: "field-hint", text: t(this.locale, "wpmDurationHint") })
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

  private buildLayoutModeSelectNode(
    currentMode: LayoutMode,
    testid = "layout-mode-select"
  ): HTMLSelectElement {
    const suggestedConcrete = this.resolveConcreteLayoutMode("auto");
    const suggestedLabel = this.getConcreteModeLabel(suggestedConcrete);
    return h(
      "select",
      {
        attrs: { "aria-label": t(this.locale, "layoutModeLabel") },
        dataset: { testid },
        on: {
          change: (ev) => {
            const next = (ev.target as HTMLSelectElement).value as LayoutMode;
            this.switchLayoutMode(next);
          }
        }
      },
      h("option", {
        text: `${t(this.locale, "layoutAuto")} (${t(this.locale, "layoutSuggestedPrefix")}: ${suggestedLabel})`,
        attrs: { value: "auto", selected: currentMode === "auto" }
      }),
      h("option", {
        text: t(this.locale, "layoutStandard"),
        attrs: { value: "standard", selected: currentMode === "standard" }
      }),
      h("option", {
        text: t(this.locale, "layoutNotebook"),
        attrs: { value: "notebook", selected: currentMode === "notebook" }
      }),
      h("option", {
        text: t(this.locale, "layoutMobile"),
        attrs: { value: "mobile", selected: currentMode === "mobile" }
      }),
      h("option", {
        text: t(this.locale, "layoutDesktop"),
        attrs: { value: "desktop", selected: currentMode === "desktop" }
      }),
      h("option", {
        text: t(this.locale, "layoutHardware"),
        attrs: { value: "hardware", selected: currentMode === "hardware" }
      })
    );
  }

  private renderLayoutSelectorBar(proj: Project): HTMLElement {
    const mode = proj.teleprompter.layoutMode;
    return h(
      "div",
      { className: "layout-selector-bar", dataset: { testid: "layout-selector-bar" } },
      h(
        "div",
        { className: "layout-selector-main" },
        h("strong", { text: `${t(this.locale, "layoutModeLabel")}:` }),
        this.buildLayoutModeSelectNode(mode, "layout-mode-select"),
        h("p", {
          className: "layout-desc-text",
          dataset: { testid: "layout-mode-description" },
          text: this.getLayoutModeDescription(mode)
        })
      ),
      h(
        "div",
        { className: "toolbar-row" },
        h("button", {
          className: "btn sm ghost",
          attrs: { type: "button" },
          dataset: { testid: "reset-mode-defaults-btn" },
          text: t(this.locale, "resetModeDefaultsBtn"),
          on: { click: () => this.resetActiveLayoutModeDefaults() }
        }),
        this.buildFloatingPrompterToggleButton(false),
        h("button", {
          className: "btn sm ghost",
          attrs: { type: "button" },
          dataset: { testid: "fullscreen-toggle-btn" },
          text: document.fullscreenElement
            ? t(this.locale, "prompterExitFullscreen")
            : t(this.locale, "prompterFullscreen"),
          on: { click: () => void this.toggleFullscreen() }
        })
      )
    );
  }

  // -------------------------------------------------------------------------
  // 3. MODO SOLO TELEPROMPTER (SIN SOLICITAR CÁMARA NI MICRÓFONO)
  // -------------------------------------------------------------------------
  private renderTeleprompterOnlyView(proj: Project): HTMLElement {
    const concrete = this.resolveConcreteLayoutMode(proj.teleprompter.layoutMode);
    if (concrete !== "standard") {
      return this.renderImmersivePrompterExperience(proj, concrete, false);
    }
    return h(
      "div",
      { className: "blocks-stack" },
      this.renderLayoutSelectorBar(proj),
      this.renderTeleprompterToolbar(proj, true),
      this.renderTeleprompterStage(proj, "standard", false)
    );
  }

  private buildQuickReadingHudControls(
    prefs: TeleprompterPreferences,
    variant: "stacked" | "inline" | "mobile-font-only"
  ): HTMLElement {
    const fontValueEl = h("span", {
      className: "hud-quick-value",
      dataset: { testid: "hud-font-value" },
      text: `${Math.round(prefs.fontSizePx)}px`
    });
    this.liveFontBadges.push(fontValueEl);

    const fontDecBtn = h("button", {
      className: "stepper-btn",
      attrs: {
        type: "button",
        title: t(this.locale, "fontDecAria"),
        "aria-label": t(this.locale, "fontDecAria")
      },
      dataset: { testid: "hud-font-dec-btn" },
      text: "A−",
      on: {
        click: () => {
          const cur = this.getActiveProject().teleprompter.fontSizePx;
          this.applyLiveTeleprompterPrefs({ fontSizePx: this.stepFontSize(cur, -1) });
        }
      }
    });

    const fontIncBtn = h("button", {
      className: "stepper-btn",
      attrs: {
        type: "button",
        title: t(this.locale, "fontIncAria"),
        "aria-label": t(this.locale, "fontIncAria")
      },
      dataset: { testid: "hud-font-inc-btn" },
      text: "A+",
      on: {
        click: () => {
          const cur = this.getActiveProject().teleprompter.fontSizePx;
          this.applyLiveTeleprompterPrefs({ fontSizePx: this.stepFontSize(cur, 1) });
        }
      }
    });

    if (variant === "mobile-font-only") {
      return h(
        "div",
        {
          className: "hud-quick-reading-row inline",
          dataset: { testid: "hud-quick-reading-controls" }
        },
        fontDecBtn,
        fontIncBtn
      );
    }

    const speedValueEl = h("span", {
      className: "hud-quick-value",
      dataset: { testid: "hud-speed-value" },
      text: `${Math.round(prefs.scrollSpeedPxPerSec)} px/s`
    });
    this.liveSpeedBadges.push(speedValueEl);

    const speedDecBtn = h("button", {
      className: "stepper-btn",
      attrs: {
        type: "button",
        title: t(this.locale, "speedDecAria"),
        "aria-label": t(this.locale, "speedDecAria")
      },
      dataset: { testid: "hud-speed-dec-btn" },
      text: "−",
      on: {
        click: () => {
          const cur = this.getActiveProject().teleprompter.scrollSpeedPxPerSec;
          this.applyLiveTeleprompterPrefs({
            scrollSpeedPxPerSec: this.stepProportionalSpeed(cur, -1)
          });
        }
      }
    });

    const speedIncBtn = h("button", {
      className: "stepper-btn",
      attrs: {
        type: "button",
        title: t(this.locale, "speedIncAria"),
        "aria-label": t(this.locale, "speedIncAria")
      },
      dataset: { testid: "hud-speed-inc-btn" },
      text: "+",
      on: {
        click: () => {
          const cur = this.getActiveProject().teleprompter.scrollSpeedPxPerSec;
          this.applyLiveTeleprompterPrefs({
            scrollSpeedPxPerSec: this.stepProportionalSpeed(cur, 1)
          });
        }
      }
    });

    if (variant === "inline") {
      return h(
        "div",
        {
          className: "toolbar-row",
          dataset: { testid: "hud-quick-reading-controls" }
        },
        h(
          "div",
          { className: "hud-quick-reading-row inline" },
          fontDecBtn,
          fontValueEl,
          fontIncBtn
        ),
        h(
          "div",
          { className: "hud-quick-reading-row inline" },
          speedDecBtn,
          speedValueEl,
          speedIncBtn
        )
      );
    }

    return h(
      "div",
      {
        className: "hud-quick-reading-group",
        dataset: { testid: "hud-quick-reading-controls" }
      },
      h("div", { className: "hud-quick-reading-row" }, fontDecBtn, fontValueEl, fontIncBtn),
      h("div", { className: "hud-quick-reading-row" }, speedDecBtn, speedValueEl, speedIncBtn)
    );
  }

  private renderStudioReadingQuickCard(proj: Project): HTMLElement {
    const prefs = proj.teleprompter;
    const speedBadge = h("strong", {
      dataset: { testid: "studio-speed-value" },
      text: `${Math.round(prefs.scrollSpeedPxPerSec)} px/s`
    });
    this.liveSpeedBadges.push(speedBadge);

    const wpmBadge = h("span", {
      className: "pace-subpill",
      dataset: { testid: "studio-effective-wpm" },
      text: this.formatEffectiveWpmLabel(proj)
    });
    this.liveEffectiveWpmBadges.push(wpmBadge);

    const studioSpeedSlider = h("input", {
      attrs: {
        type: "range",
        min: 4,
        max: 160,
        step: 1,
        value: Math.round(prefs.scrollSpeedPxPerSec),
        "aria-label": t(this.locale, "prompterSpeed")
      },
      dataset: { testid: "studio-speed-slider" },
      on: {
        input: (ev) => {
          const v = Number((ev.target as HTMLInputElement).value);
          this.applyLiveTeleprompterPrefs({ scrollSpeedPxPerSec: v });
        }
      }
    });
    this.liveSpeedSliders.push(studioSpeedSlider);

    const fontBadge = h("strong", {
      dataset: { testid: "studio-fontsize-value" },
      text: `${Math.round(prefs.fontSizePx)}px`
    });
    this.liveFontBadges.push(fontBadge);

    const studioFontSlider = h("input", {
      attrs: {
        type: "range",
        min: 18,
        max: 84,
        step: 1,
        value: Math.round(prefs.fontSizePx),
        "aria-label": t(this.locale, "prompterFontSize")
      },
      dataset: { testid: "studio-fontsize-slider" },
      on: {
        input: (ev) => {
          const v = Number((ev.target as HTMLInputElement).value);
          this.applyLiveTeleprompterPrefs({ fontSizePx: v });
        }
      }
    });
    this.liveFontSliders.push(studioFontSlider);

    const firstSpokenLine =
      proj.script.blocks.flatMap((b) => b.paragraphs).find((p) => p.trim().length > 0) ??
      t(this.locale, "studioReadingSampleFallback");

    const sampleLineEl = h("p", {
      className: "studio-reading-sample",
      attrs: {
        style: `font-size: ${prefs.fontSizePx}px; line-height: ${prefs.lineHeight};`
      },
      dataset: { testid: "studio-font-sample" },
      text: firstSpokenLine
    });
    this.studioSampleTextEl = sampleLineEl;

    return h(
      "div",
      { className: "studio-reading-box", dataset: { testid: "studio-reading-quick-card" } },
      h("strong", {
        attrs: { style: "font-size: 13px;" },
        text: t(this.locale, "studioReadingHeading")
      }),
      h(
        "div",
        { className: "toolbar-row" },
        h(
          "div",
          { className: "slider-inline" },
          h("span", { text: t(this.locale, "prompterSpeed") }),
          h("button", {
            className: "stepper-btn",
            attrs: {
              type: "button",
              title: t(this.locale, "speedDecAria"),
              "aria-label": t(this.locale, "speedDecAria")
            },
            dataset: { testid: "studio-speed-dec-btn" },
            text: "−",
            on: {
              click: () => {
                const cur = this.getActiveProject().teleprompter.scrollSpeedPxPerSec;
                this.applyLiveTeleprompterPrefs({
                  scrollSpeedPxPerSec: this.stepProportionalSpeed(cur, -1)
                });
              }
            }
          }),
          studioSpeedSlider,
          h("button", {
            className: "stepper-btn",
            attrs: {
              type: "button",
              title: t(this.locale, "speedIncAria"),
              "aria-label": t(this.locale, "speedIncAria")
            },
            dataset: { testid: "studio-speed-inc-btn" },
            text: "+",
            on: {
              click: () => {
                const cur = this.getActiveProject().teleprompter.scrollSpeedPxPerSec;
                this.applyLiveTeleprompterPrefs({
                  scrollSpeedPxPerSec: this.stepProportionalSpeed(cur, 1)
                });
              }
            }
          }),
          speedBadge,
          wpmBadge
        ),
        h(
          "div",
          { className: "slider-inline" },
          h("span", { text: t(this.locale, "prompterFontSize") }),
          h("button", {
            className: "stepper-btn",
            attrs: {
              type: "button",
              title: t(this.locale, "fontDecAria"),
              "aria-label": t(this.locale, "fontDecAria")
            },
            dataset: { testid: "studio-font-dec-btn" },
            text: "A−",
            on: {
              click: () => {
                const cur = this.getActiveProject().teleprompter.fontSizePx;
                this.applyLiveTeleprompterPrefs({ fontSizePx: this.stepFontSize(cur, -1) });
              }
            }
          }),
          studioFontSlider,
          h("button", {
            className: "stepper-btn",
            attrs: {
              type: "button",
              title: t(this.locale, "fontIncAria"),
              "aria-label": t(this.locale, "fontIncAria")
            },
            dataset: { testid: "studio-font-inc-btn" },
            text: "A+",
            on: {
              click: () => {
                const cur = this.getActiveProject().teleprompter.fontSizePx;
                this.applyLiveTeleprompterPrefs({ fontSizePx: this.stepFontSize(cur, 1) });
              }
            }
          }),
          fontBadge
        )
      ),
      h("div", { className: "studio-reading-sample-wrap" }, sampleLineEl)
    );
  }

  private renderTeleprompterToolbar(proj: Project, includePlayButtons: boolean): HTMLElement {
    const prefs = proj.teleprompter;
    const concrete = this.resolveConcreteLayoutMode(prefs.layoutMode);
    const speedValueSpan = h("strong", {
      dataset: { testid: "prompter-speed-value" },
      text: `${Math.round(prefs.scrollSpeedPxPerSec)} px/s`
    });
    this.liveSpeedBadges.push(speedValueSpan);

    const effectiveWpmSpan = h("span", {
      className: "pace-subpill",
      dataset: { testid: "prompter-effective-wpm" },
      text: this.formatEffectiveWpmLabel(proj)
    });
    this.liveEffectiveWpmBadges.push(effectiveWpmSpan);

    const fontValueSpan = h("strong", {
      dataset: { testid: "prompter-fontsize-value" },
      text: `${Math.round(prefs.fontSizePx)}px`
    });
    this.liveFontBadges.push(fontValueSpan);

    const lhValueSpan = h("strong", { text: prefs.lineHeight.toFixed(2) });
    const widthValueSpan = h("strong", { text: `${prefs.readingWidthPercent}%` });
    const guidePosValueSpan = h("strong", { text: `${prefs.guideTopPercent}%` });
    const vertOffsetValueSpan = h("strong", { text: `${prefs.verticalOffsetPx}px` });
    const horizOffsetValueSpan = h("strong", { text: `${prefs.horizontalOffsetPercent}%` });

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
            const flushFirst = concrete !== "standard";
            if (liveRecording && this.prompterContentEl) {
              this.prompterContentEl.replaceChildren(
                ...this.buildPrompterParagraphNodes(this.getActiveProject(), flushFirst)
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
      !includePlayButtons &&
        this.buildLayoutModeSelectNode(prefs.layoutMode, "drawer-layout-select"),
      !includePlayButtons &&
        h("button", {
          className: "btn sm ghost",
          attrs: { type: "button" },
          dataset: { testid: "drawer-reset-mode-btn" },
          text: t(this.locale, "resetModeDefaultsBtn"),
          on: { click: () => this.resetActiveLayoutModeDefaults() }
        }),
      !includePlayButtons &&
        h("button", {
          className: "btn sm ghost",
          attrs: { type: "button" },
          dataset: { testid: "drawer-fullscreen-btn" },
          text: document.fullscreenElement
            ? t(this.locale, "prompterExitFullscreen")
            : t(this.locale, "prompterFullscreen"),
          on: { click: () => void this.toggleFullscreen() }
        }),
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
              const flushFirst = concrete !== "standard";
              if (liveRecording) {
                this.applyLiveTeleprompterPrefs({ continuousBlocks: continuous });
                if (this.prompterContentEl) {
                  this.prompterContentEl.replaceChildren(
                    ...this.buildPrompterParagraphNodes(this.getActiveProject(), flushFirst)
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
      (() => {
        const speedSlider = h("input", {
          attrs: {
            type: "range",
            min: 4,
            max: 160,
            step: 1,
            value: Math.round(prefs.scrollSpeedPxPerSec),
            "aria-label": t(this.locale, "prompterSpeed")
          },
          dataset: { testid: "prompter-speed-slider" },
          on: {
            input: (ev) => {
              const v = Number((ev.target as HTMLInputElement).value);
              this.applyLiveTeleprompterPrefs({ scrollSpeedPxPerSec: v });
            }
          }
        });
        this.liveSpeedSliders.push(speedSlider);

        return h(
          "div",
          { className: "slider-inline" },
          h("span", { text: t(this.locale, "prompterSpeed") }),
          h("button", {
            className: "stepper-btn",
            attrs: {
              type: "button",
              title: t(this.locale, "speedDecAria"),
              "aria-label": t(this.locale, "speedDecAria")
            },
            dataset: { testid: "prompter-speed-dec-btn" },
            text: "−",
            on: {
              click: () => {
                const cur = this.getActiveProject().teleprompter.scrollSpeedPxPerSec;
                this.applyLiveTeleprompterPrefs({
                  scrollSpeedPxPerSec: this.stepProportionalSpeed(cur, -1)
                });
              }
            }
          }),
          speedSlider,
          h("button", {
            className: "stepper-btn",
            attrs: {
              type: "button",
              title: t(this.locale, "speedIncAria"),
              "aria-label": t(this.locale, "speedIncAria")
            },
            dataset: { testid: "prompter-speed-inc-btn" },
            text: "+",
            on: {
              click: () => {
                const cur = this.getActiveProject().teleprompter.scrollSpeedPxPerSec;
                this.applyLiveTeleprompterPrefs({
                  scrollSpeedPxPerSec: this.stepProportionalSpeed(cur, 1)
                });
              }
            }
          }),
          speedValueSpan,
          effectiveWpmSpan
        );
      })(),
      (() => {
        const fontSlider = h("input", {
          attrs: {
            type: "range",
            min: 18,
            max: 84,
            step: 1,
            value: Math.round(prefs.fontSizePx),
            "aria-label": t(this.locale, "prompterFontSize")
          },
          dataset: { testid: "prompter-fontsize-slider" },
          on: {
            input: (ev) => {
              const v = Number((ev.target as HTMLInputElement).value);
              this.applyLiveTeleprompterPrefs({ fontSizePx: v });
            }
          }
        });
        this.liveFontSliders.push(fontSlider);

        return h(
          "div",
          { className: "slider-inline" },
          h("span", { text: t(this.locale, "prompterFontSize") }),
          h("button", {
            className: "stepper-btn",
            attrs: {
              type: "button",
              title: t(this.locale, "fontDecAria"),
              "aria-label": t(this.locale, "fontDecAria")
            },
            dataset: { testid: "prompter-font-dec-btn" },
            text: "A−",
            on: {
              click: () => {
                const cur = this.getActiveProject().teleprompter.fontSizePx;
                this.applyLiveTeleprompterPrefs({ fontSizePx: this.stepFontSize(cur, -1) });
              }
            }
          }),
          fontSlider,
          h("button", {
            className: "stepper-btn",
            attrs: {
              type: "button",
              title: t(this.locale, "fontIncAria"),
              "aria-label": t(this.locale, "fontIncAria")
            },
            dataset: { testid: "prompter-font-inc-btn" },
            text: "A+",
            on: {
              click: () => {
                const cur = this.getActiveProject().teleprompter.fontSizePx;
                this.applyLiveTeleprompterPrefs({ fontSizePx: this.stepFontSize(cur, 1) });
              }
            }
          }),
          fontValueSpan
        );
      })(),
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
            min: 28,
            max: 100,
            value: prefs.readingWidthPercent
          },
          dataset: { testid: "prompter-width-slider" },
          on: {
            input: (ev) => {
              const v = Number((ev.target as HTMLInputElement).value);
              widthValueSpan.textContent = `${v}%`;
              const wasCompact = this.getActiveProject().teleprompter.compactReadingMode;
              this.applyLiveTeleprompterPrefs(
                wasCompact
                  ? { readingWidthPercent: v, compactReadingMode: false }
                  : { readingWidthPercent: v }
              );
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
            min: 0,
            max: 70,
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
      concrete !== "standard" &&
        h(
          "label",
          { className: "slider-inline" },
          t(this.locale, "prompterVerticalOffset"),
          h("input", {
            attrs: {
              type: "range",
              min: 0,
              max: 200,
              value: prefs.verticalOffsetPx
            },
            dataset: { testid: "prompter-vertical-offset-slider" },
            on: {
              input: (ev) => {
                const v = Number((ev.target as HTMLInputElement).value);
                vertOffsetValueSpan.textContent = `${v}px`;
                this.applyLiveTeleprompterPrefs({ verticalOffsetPx: v });
              }
            }
          }),
          vertOffsetValueSpan
        ),
      (concrete === "desktop" || concrete === "mobile") &&
        h(
          "label",
          { className: "slider-inline" },
          t(this.locale, "prompterHorizontalAlign"),
          h(
            "select",
            {
              attrs: { style: "width: auto;" },
              dataset: { testid: "prompter-align-select" },
              on: {
                change: (ev) => {
                  const align = (ev.target as HTMLSelectElement).value as HorizontalAlign;
                  if (concrete === "mobile" && this.isLandscapeViewport()) {
                    this.rerenderPreservingReadingState(() => {
                      this.applyLiveTeleprompterPrefs({ horizontalAlign: align });
                    });
                  } else {
                    this.applyLiveTeleprompterPrefs({ horizontalAlign: align });
                  }
                }
              }
            },
            h("option", {
              text: t(this.locale, "alignLeft"),
              attrs: { value: "left", selected: prefs.horizontalAlign === "left" }
            }),
            h("option", {
              text: t(this.locale, "alignCenter"),
              attrs: { value: "center", selected: prefs.horizontalAlign === "center" }
            }),
            h("option", {
              text: t(this.locale, "alignRight"),
              attrs: { value: "right", selected: prefs.horizontalAlign === "right" }
            })
          )
        ),
      (concrete === "desktop" || concrete === "mobile") &&
        h(
          "label",
          { className: "slider-inline" },
          t(this.locale, "prompterHorizontalOffset"),
          h("input", {
            attrs: {
              type: "range",
              min: -35,
              max: 35,
              value: prefs.horizontalOffsetPercent
            },
            dataset: { testid: "prompter-horizontal-offset-slider" },
            on: {
              input: (ev) => {
                const v = Number((ev.target as HTMLInputElement).value);
                horizOffsetValueSpan.textContent = `${v}%`;
                this.applyLiveTeleprompterPrefs({ horizontalOffsetPercent: v });
              }
            }
          }),
          horizOffsetValueSpan
        ),
      (concrete === "desktop" || concrete === "mobile") &&
        h(
          "label",
          { className: "slider-inline" },
          t(this.locale, "previewPosLabel"),
          h(
            "select",
            {
              attrs: { style: "width: auto;" },
              dataset: { testid: "prompter-preview-pos-select" },
              on: {
                change: (ev) => {
                  const pos = (ev.target as HTMLSelectElement).value as PreviewPosition;
                  this.rerenderPreservingReadingState(() => {
                    this.applyLiveTeleprompterPrefs({ previewPosition: pos });
                  });
                }
              }
            },
            h("option", {
              text: t(this.locale, "posTopLeft"),
              attrs: { value: "top-left", selected: prefs.previewPosition === "top-left" }
            }),
            h("option", {
              text: t(this.locale, "posTopRight"),
              attrs: { value: "top-right", selected: prefs.previewPosition === "top-right" }
            }),
            h("option", {
              text: t(this.locale, "posBottomLeft"),
              attrs: { value: "bottom-left", selected: prefs.previewPosition === "bottom-left" }
            }),
            h("option", {
              text: t(this.locale, "posBottomRight"),
              attrs: { value: "bottom-right", selected: prefs.previewPosition === "bottom-right" }
            })
          )
        ),
      concrete !== "standard" &&
        h(
          "label",
          { className: "check-field" },
          h("input", {
            attrs: { type: "checkbox", checked: prefs.showPreview },
            dataset: { testid: "prompter-show-preview-toggle" },
            on: {
              change: (ev) => {
                const checked = (ev.target as HTMLInputElement).checked;
                this.rerenderPreservingReadingState(() => {
                  this.applyLiveTeleprompterPrefs({ showPreview: checked });
                });
              }
            }
          }),
          t(this.locale, "previewShowLabel")
        ),
      (() => {
        const compactCheckbox = h("input", {
          attrs: { type: "checkbox", checked: prefs.compactReadingMode },
          dataset: { testid: "prompter-compact-toggle" },
          on: {
            change: (ev) => {
              this.applyLiveTeleprompterPrefs({
                compactReadingMode: (ev.target as HTMLInputElement).checked
              });
            }
          }
        });
        this.liveCompactCheckboxes.push(compactCheckbox);
        return h(
          "label",
          { className: "check-field" },
          compactCheckbox,
          t(this.locale, "prompterCompactMode")
        );
      })(),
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
          attrs: { type: "checkbox", checked: prefs.showBlockTitles },
          dataset: { testid: "prompter-show-titles-toggle" },
          on: {
            change: (ev) => {
              const checked = (ev.target as HTMLInputElement).checked;
              this.applyLiveTeleprompterPrefs({ showBlockTitles: checked });
              this.refreshPrompterDomPreservingPosition();
            }
          }
        }),
        t(this.locale, "prompterShowTitles")
      ),
      h(
        "label",
        { className: "check-field" },
        h("input", {
          attrs: { type: "checkbox", checked: prefs.showBlockNotes },
          dataset: { testid: "prompter-show-notes-toggle" },
          on: {
            change: (ev) => {
              const checked = (ev.target as HTMLInputElement).checked;
              this.applyLiveTeleprompterPrefs({ showBlockNotes: checked });
              this.refreshPrompterDomPreservingPosition();
            }
          }
        }),
        t(this.locale, "prompterShowNotes")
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
      concrete === "hardware" &&
        h("button", {
          className: "btn sm ghost",
          attrs: { type: "button" },
          dataset: { testid: "hide-floating-controls-btn" },
          text: t(this.locale, "hideAllControlsBtn"),
          on: {
            click: () => {
              this.rerenderPreservingReadingState(() => {
                this.updateActiveProject(
                  (p) => updateTeleprompterPreferences(p, { hideFloatingChrome: true }),
                  false
                );
              });
            }
          }
        }),
      includePlayButtons && this.wakeLockPillEl
    );
  }

  private renderTeleprompterStage(
    proj: Project,
    concrete: ConcreteLayoutMode,
    isRecordingContext: boolean
  ): HTMLElement {
    const prefs = proj.teleprompter;
    const flushFirstBlock = concrete !== "standard";

    const contentClasses = [
      "prompter-content",
      `align-${prefs.horizontalAlign}`,
      prefs.compactReadingMode ? "compact-reading" : "",
      prefs.mirrorHorizontal ? "mirror-h" : "",
      prefs.mirrorVertical ? "mirror-v" : ""
    ]
      .filter(Boolean)
      .join(" ");

    const transformStr = this.buildContentTransform(prefs);
    const contentStyle = [
      `font-size: ${prefs.fontSizePx}px`,
      `line-height: ${prefs.lineHeight}`,
      `max-width: ${prefs.readingWidthPercent}%`,
      transformStr ? `transform: ${transformStr}` : ""
    ]
      .filter(Boolean)
      .join("; ");

    const contentNode = h(
      "div",
      {
        className: contentClasses,
        attrs: { style: contentStyle },
        dataset: { testid: "prompter-content" }
      },
      ...this.buildPrompterParagraphNodes(proj, flushFirstBlock)
    );

    this.prompterContentEl = contentNode;

    const scrollerStyle = this.computeScrollerInlineStyle(prefs, concrete, isRecordingContext);
    const scroller = h(
      "div",
      {
        className: "prompter-scroller",
        attrs: {
          tabindex: 0,
          role: "region",
          "aria-label": "Teleprompter",
          ...(scrollerStyle ? { style: scrollerStyle } : {})
        },
        dataset: { testid: "prompter-scroller" }
      },
      contentNode
    );
    this.prompterScrollerEl = scroller;

    this.prompter.setSpeed(prefs.scrollSpeedPxPerSec);
    if (this.floatingPrompter.isOpen()) {
      this.prompter.setMirrorContainer(scroller);
    } else {
      this.prompter.attachContainer(scroller);
    }

    const guide = h(
      "div",
      {
        className: "eye-line-guide",
        attrs: {
          hidden: !prefs.showReadingGuide,
          "aria-hidden": "true",
          style: this.computeGuideStyle(prefs)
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

  private renderImmersivePrompterExperience(
    proj: Project,
    concrete: ConcreteLayoutMode,
    isRecordingContext: boolean
  ): HTMLElement {
    const prefs = proj.teleprompter;
    const cfg = proj.recordingConfig;
    const inCountdown = isRecordingContext && this.countdownRemaining !== null;
    const inRehearsal =
      isRecordingContext && this.isStudioRehearsal && !this.recorder.isRecording() && !inCountdown;
    const isLandscape = this.isLandscapeViewport();

    if (isRecordingContext) {
      this.sharedPreviewCanvas.classList.remove("mirror");
    }
    this.liveFloatingCamQuickBtnEl = null;
    this.liveFloatingCamVisibleInputEl = null;
    const floatingCamQuickBtn =
      isRecordingContext && !inCountdown && cfg.mode === "screen_cam"
        ? this.buildQuickFloatingCamToggleButton(cfg)
        : null;

    const clockSpan = h("span", {
      text: this.formatRecordingClock(),
      dataset: { testid: "recording-clock" }
    });
    if (isRecordingContext) {
      this.clockTextEl = clockSpan;
    }

    const micFill = h("div", {
      className: "mic-meter-fill",
      attrs: { style: `width: ${this.micLevelPercent}%;` }
    });
    if (isRecordingContext) {
      this.micMeterFillEl = micFill;
    }

    this.wakeLockPillEl = h("span", {
      className: "pill success",
      attrs: { hidden: !this.prompter.isWakeLockActive() },
      text: t(this.locale, "wakeLockActive")
    });

    let scrollBtn: HTMLButtonElement | null = null;
    if (!inCountdown) {
      scrollBtn = h("button", {
        className: "btn sm primary",
        attrs: { type: "button" },
        dataset: {
          testid: isRecordingContext ? "hud-scroll-toggle-btn" : "prompter-toggle-btn"
        },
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
      this.scrollToggleBtnEl = scrollBtn;
    }

    const stage = this.renderTeleprompterStage(proj, concrete, isRecordingContext);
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

    const isCollapsedInitially = prefs.recordingControlsCollapsed;
    const dockPanel = h(
      "div",
      {
        className: "recording-dock-panel",
        attrs: { hidden: isCollapsedInitially },
        dataset: { testid: "recording-controls-drawer" }
      },
      this.renderTeleprompterToolbar(proj, false),
      isRecordingContext &&
        modeUsesCamera(cfg.mode) &&
        this.renderFloatingCameraControls(proj, true)
    );

    const dockToggleBtn = h("button", {
      className: concrete === "mobile" ? "btn sm" : "recording-dock-toggle",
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
          if (dockToggleBtn.dataset.compactIcon !== "1") {
            dockToggleBtn.textContent = nextCollapsed
              ? t(this.locale, "showRecordingControlsBtn")
              : t(this.locale, "hideRecordingControlsBtn");
          }
          this.applyLiveTeleprompterPrefs({ recordingControlsCollapsed: nextCollapsed });
        }
      }
    });

    const hideChrome = concrete === "hardware" && prefs.hideFloatingChrome && !inCountdown;
    const rootClasses = [
      "immersive-prompter-root",
      `mode-${concrete}`,
      isLandscape ? "is-landscape" : "is-portrait"
    ].join(" ");

    if (hideChrome) {
      return h(
        "div",
        {
          className: rootClasses,
          dataset: {
            testid: isRecordingContext ? "active-recording-hud" : "immersive-prompter-root",
            layoutMode: concrete
          }
        },
        stage,
        h("button", {
          className: "chrome-reveal-btn",
          attrs: { type: "button" },
          dataset: { testid: "show-floating-controls-btn" },
          text: t(this.locale, "showAllControlsBtn"),
          on: {
            click: () => {
              this.rerenderPreservingReadingState(() => {
                this.updateActiveProject(
                  (p) => updateTeleprompterPreferences(p, { hideFloatingChrome: false }),
                  false
                );
              });
            }
          }
        })
      );
    }

    // Distribución específica Modo Celular (vertical vs horizontal)
    if (concrete === "mobile") {
      const compactMobileRehearsalDock = !isLandscape && inRehearsal;
      if (compactMobileRehearsalDock && scrollBtn) {
        scrollBtn.dataset.compactIcon = "1";
        scrollBtn.textContent = this.prompter.isScrolling() ? "⏸" : "▶";
        scrollBtn.setAttribute(
          "aria-label",
          this.prompter.isScrolling()
            ? t(this.locale, "prompterPause")
            : t(this.locale, "prompterStart")
        );
      }
      if (compactMobileRehearsalDock) {
        dockToggleBtn.dataset.compactIcon = "1";
        dockToggleBtn.textContent = "⚙";
        dockToggleBtn.setAttribute(
          "aria-label",
          isCollapsedInitially
            ? t(this.locale, "showRecordingControlsBtn")
            : t(this.locale, "hideRecordingControlsBtn")
        );
      }

      const showVideoPreview = isRecordingContext && cfg.mode !== "audio" && prefs.showPreview;
      const previewToggleLabel = prefs.showPreview
        ? t(this.locale, "previewHideBtn")
        : t(this.locale, "previewShowBtn");
      const previewToggleBtn =
        isRecordingContext &&
        cfg.mode !== "audio" &&
        h("button", {
          className: "btn sm ghost",
          attrs: {
            type: "button",
            "aria-label": previewToggleLabel,
            title: previewToggleLabel
          },
          dataset: { testid: "mobile-preview-toggle-btn" },
          text: compactMobileRehearsalDock ? (prefs.showPreview ? "👁" : "👁‍🗨") : previewToggleLabel,
          on: {
            click: () => {
              this.rerenderPreservingReadingState(() => {
                this.applyLiveTeleprompterPrefs({ showPreview: !prefs.showPreview });
              });
            }
          }
        });

      const primaryRecordOrStopBtn = isRecordingContext
        ? inCountdown
          ? h("button", {
              className: "btn sm danger",
              attrs: { type: "button" },
              text: t(this.locale, "cancelCountdownBtn"),
              on: { click: () => this.cancelCountdown() }
            })
          : inRehearsal
            ? h("button", {
                className: "btn sm danger",
                attrs: {
                  type: "button",
                  "aria-label": t(this.locale, "startRecordBtn")
                },
                dataset: { testid: "start-recording-btn" },
                text: isLandscape
                  ? t(this.locale, "startRecordBtn")
                  : t(this.locale, "startRecordShortBtn"),
                on: { click: (ev) => this.handleStartRecordingButton(ev) }
              })
            : h("button", {
                className: "btn sm danger",
                attrs: { type: "button" },
                dataset: { testid: "stop-recording-btn" },
                text: t(this.locale, "stopRecordBtn"),
                on: { click: () => this.recorder.stopRecording() }
              })
        : h("button", {
            className: "btn sm ghost",
            attrs: { type: "button" },
            dataset: { testid: "exit-immersive-btn" },
            text: t(this.locale, "exitImmersiveBtn"),
            on: { click: () => this.switchTab("editor") }
          });

      if (isLandscape) {
        const railSideClass = prefs.horizontalAlign === "right" ? "rail-left" : "rail-right";
        return h(
          "div",
          {
            className: rootClasses,
            dataset: {
              testid: isRecordingContext ? "active-recording-hud" : "immersive-prompter-root",
              layoutMode: concrete
            }
          },
          stage,
          !inCountdown &&
            h(
              "div",
              { className: "recording-bottom-dock", dataset: { testid: "recording-bottom-dock" } },
              dockPanel
            ),
          h(
            "aside",
            {
              className: `mobile-landscape-rail ${railSideClass}`,
              dataset: { testid: "mobile-landscape-rail" }
            },
            h(
              "div",
              { className: "blocks-stack", attrs: { style: "gap: 6px; margin: 0;" } },
              showVideoPreview &&
                h(
                  "div",
                  { className: "hud-pip-slot", dataset: { testid: "hud-pip-slot" } },
                  this.sharedPreviewCanvas
                ),
              isRecordingContext &&
                (inRehearsal
                  ? h(
                      "div",
                      {
                        className: "floating-rehearsal-mini",
                        dataset: { testid: "rehearsal-mode-badge" }
                      },
                      h("span", { className: "rehearsal-dot", attrs: { "aria-hidden": "true" } }),
                      h("span", { text: t(this.locale, "rehearsalShortBadge") })
                    )
                  : h(
                      "div",
                      { className: "floating-rec-mini" },
                      h("span", { className: "rec-dot", attrs: { "aria-hidden": "true" } }),
                      h("span", { text: "REC" }),
                      !inCountdown && clockSpan
                    )),
              isRecordingContext &&
                (modeUsesMicrophone(cfg.mode) ||
                  (isScreenCaptureMode(cfg.mode) && cfg.captureSystemAudio)) &&
                h("div", { className: "mic-meter-track" }, micFill),
              inRehearsal &&
                h("button", {
                  className: "btn sm ghost",
                  attrs: { type: "button" },
                  dataset: { testid: "exit-rehearsal-btn" },
                  text: t(this.locale, "exitRehearsalBtn"),
                  on: { click: () => this.exitRehearsalMode() }
                }),
              this.buildLayoutModeSelectNode(prefs.layoutMode, "live-layout-select")
            ),
            h(
              "div",
              { className: "blocks-stack", attrs: { style: "gap: 6px; margin: 0;" } },
              scrollBtn,
              !inCountdown && this.buildQuickReadingHudControls(prefs, "stacked"),
              (!isRecordingContext || inRehearsal) &&
                h("button", {
                  className: "btn sm",
                  attrs: { type: "button" },
                  dataset: { testid: "prompter-reset-btn" },
                  text: t(this.locale, "prompterReset"),
                  on: { click: () => this.prompter.reset() }
                }),
              previewToggleBtn,
              floatingCamQuickBtn,
              !inCountdown && this.buildFloatingPrompterToggleButton(false),
              !inCountdown && dockToggleBtn,
              inRehearsal && this.buildRecordFromCurrentPosToggle(),
              primaryRecordOrStopBtn
            )
          )
        );
      }

      // Modo Celular en orientación vertical (Portrait)
      const previewOnLeft =
        prefs.previewPosition === "top-left" || prefs.previewPosition === "bottom-left";
      return h(
        "div",
        {
          className: rootClasses,
          dataset: {
            testid: isRecordingContext ? "active-recording-hud" : "immersive-prompter-root",
            layoutMode: concrete
          }
        },
        stage,
        showVideoPreview &&
          h(
            "div",
            {
              className: previewOnLeft
                ? "mobile-floating-preview pos-left"
                : "mobile-floating-preview",
              dataset: { testid: "hud-pip-slot" }
            },
            this.sharedPreviewCanvas
          ),
        !inCountdown &&
          h(
            "div",
            { className: "recording-bottom-dock", dataset: { testid: "recording-bottom-dock" } },
            dockPanel
          ),
        inRehearsal
          ? h(
              "div",
              {
                className: "mobile-touch-dock is-stacked",
                dataset: { testid: "mobile-touch-dock" }
              },
              h(
                "div",
                { className: "mobile-dock-row" },
                h("button", {
                  className: "btn sm ghost",
                  attrs: { type: "button" },
                  dataset: { testid: "exit-rehearsal-btn" },
                  text: t(this.locale, "exitRehearsalBtn"),
                  on: { click: () => this.exitRehearsalMode() }
                }),
                h(
                  "div",
                  {
                    className: "floating-rehearsal-mini",
                    dataset: { testid: "rehearsal-mode-badge" }
                  },
                  h("span", { className: "rehearsal-dot", attrs: { "aria-hidden": "true" } }),
                  h("span", { text: t(this.locale, "rehearsalShortBadge") })
                ),
                (modeUsesMicrophone(cfg.mode) ||
                  (isScreenCaptureMode(cfg.mode) && cfg.captureSystemAudio)) &&
                  h(
                    "div",
                    {
                      className: "mic-meter-track",
                      attrs: { style: "width: 44px; flex: 0 0 44px;" }
                    },
                    micFill
                  ),
                this.buildRecordFromCurrentPosToggle()
              ),
              h(
                "div",
                { className: "mobile-dock-row" },
                scrollBtn,
                h("button", {
                  className: "btn sm",
                  attrs: {
                    type: "button",
                    "aria-label": t(this.locale, "prompterReset")
                  },
                  dataset: { testid: "prompter-reset-btn" },
                  text: "↺",
                  on: { click: () => this.prompter.reset() }
                }),
                this.buildQuickReadingHudControls(prefs, "mobile-font-only"),
                previewToggleBtn,
                floatingCamQuickBtn,
                dockToggleBtn,
                primaryRecordOrStopBtn
              )
            )
          : h(
              "div",
              { className: "mobile-touch-dock", dataset: { testid: "mobile-touch-dock" } },
              isRecordingContext
                ? h(
                    "div",
                    { className: "floating-rec-mini" },
                    h("span", { className: "rec-dot", attrs: { "aria-hidden": "true" } }),
                    !inCountdown && clockSpan
                  )
                : primaryRecordOrStopBtn,
              scrollBtn,
              !isRecordingContext &&
                h("button", {
                  className: "btn sm",
                  attrs: { type: "button" },
                  dataset: { testid: "prompter-reset-btn" },
                  text: "↺",
                  on: { click: () => this.prompter.reset() }
                }),
              !inCountdown && this.buildQuickReadingHudControls(prefs, "mobile-font-only"),
              previewToggleBtn,
              floatingCamQuickBtn,
              !inCountdown && dockToggleBtn,
              isRecordingContext && primaryRecordOrStopBtn
            )
      );
    }

    // Distribuciones Notebook, Escritorio y Teleprompter físico
    const previewCorner: PreviewPosition =
      concrete === "desktop" ? prefs.previewPosition : "top-left";
    const controlsCorner: PreviewPosition =
      previewCorner === "top-right" ? "top-left" : "top-right";
    const showVideoPreview =
      isRecordingContext && cfg.mode !== "audio" && prefs.showPreview && concrete !== "hardware";

    const statusStack = h(
      "div",
      {
        className: `floating-corner-stack pos-${previewCorner}`,
        dataset: { testid: "floating-preview-stack" }
      },
      showVideoPreview &&
        h(
          "div",
          { className: "hud-pip-slot", dataset: { testid: "hud-pip-slot" } },
          this.sharedPreviewCanvas
        ),
      isRecordingContext
        ? inRehearsal
          ? h(
              "div",
              { className: "floating-pill-card" },
              h(
                "div",
                {
                  className: "floating-rehearsal-mini",
                  dataset: { testid: "rehearsal-mode-badge" }
                },
                h("span", { className: "rehearsal-dot", attrs: { "aria-hidden": "true" } }),
                h("span", { text: t(this.locale, "rehearsalModeBadge") })
              ),
              (modeUsesMicrophone(cfg.mode) ||
                (isScreenCaptureMode(cfg.mode) && cfg.captureSystemAudio)) &&
                h(
                  "div",
                  { className: "mic-meter-track", attrs: { style: "width: 118px;" } },
                  micFill
                ),
              this.wakeLockPillEl,
              h("button", {
                className: "btn sm ghost",
                attrs: { type: "button" },
                dataset: { testid: "exit-rehearsal-btn" },
                text: t(this.locale, "exitRehearsalBtn"),
                on: { click: () => this.exitRehearsalMode() }
              })
            )
          : h(
              "div",
              { className: "floating-pill-card" },
              h(
                "div",
                { className: "floating-rec-mini" },
                h("span", { className: "rec-dot", attrs: { "aria-hidden": "true" } }),
                h("span", {
                  text: inCountdown
                    ? `${this.countdownRemaining}s`
                    : t(this.locale, "recordingActiveLabel")
                }),
                !inCountdown && clockSpan
              ),
              (modeUsesMicrophone(cfg.mode) ||
                (isScreenCaptureMode(cfg.mode) && cfg.captureSystemAudio)) &&
                h(
                  "div",
                  { className: "mic-meter-track", attrs: { style: "width: 118px;" } },
                  micFill
                ),
              this.wakeLockPillEl
            )
        : h(
            "div",
            { className: "floating-pill-card" },
            h("button", {
              className: "btn sm ghost",
              attrs: { type: "button" },
              dataset: { testid: "exit-immersive-btn" },
              text: t(this.locale, "exitImmersiveBtn"),
              on: { click: () => this.switchTab("editor") }
            }),
            this.wakeLockPillEl
          )
    );

    const actionsStack = h(
      "div",
      {
        className: `floating-corner-stack pos-${controlsCorner}`,
        dataset: { testid: "floating-controls-stack" }
      },
      h(
        "div",
        { className: "floating-pill-card" },
        this.buildLayoutModeSelectNode(prefs.layoutMode, "live-layout-select"),
        h(
          "div",
          { className: "floating-btn-row" },
          scrollBtn,
          !inCountdown &&
            h("button", {
              className: "btn sm",
              attrs: {
                type: "button",
                title: t(this.locale, "prompterReset"),
                "aria-label": t(this.locale, "prompterReset")
              },
              dataset: { testid: "prompter-reset-btn" },
              text: "↺",
              on: { click: () => this.prompter.reset() }
            }),
          !inCountdown && this.buildFloatingPrompterToggleButton(true),
          h("button", {
            className: "btn sm ghost",
            attrs: {
              type: "button",
              title: t(this.locale, "prompterFullscreen"),
              "aria-label": t(this.locale, "prompterFullscreen")
            },
            dataset: { testid: "fullscreen-toggle-btn" },
            text: "⛶",
            on: { click: () => void this.toggleFullscreen() }
          })
        ),
        !inCountdown && this.buildQuickReadingHudControls(prefs, "stacked"),
        floatingCamQuickBtn,
        concrete === "hardware" &&
          h("button", {
            className: "btn sm ghost",
            attrs: { type: "button" },
            dataset: { testid: "quick-hide-controls-btn" },
            text: t(this.locale, "hideAllControlsBtn"),
            on: {
              click: () => {
                this.rerenderPreservingReadingState(() => {
                  this.updateActiveProject(
                    (p) => updateTeleprompterPreferences(p, { hideFloatingChrome: true }),
                    false
                  );
                });
              }
            }
          }),
        inRehearsal && this.buildRecordFromCurrentPosToggle(),
        isRecordingContext &&
          (inCountdown
            ? h("button", {
                className: "btn sm danger",
                attrs: { type: "button" },
                text: t(this.locale, "cancelCountdownBtn"),
                on: { click: () => this.cancelCountdown() }
              })
            : inRehearsal
              ? h("button", {
                  className: "btn sm danger rehearsal-record-cta",
                  attrs: { type: "button" },
                  dataset: { testid: "start-recording-btn" },
                  text: t(this.locale, "startRecordBtn"),
                  on: { click: (ev) => this.handleStartRecordingButton(ev) }
                })
              : h("button", {
                  className: "btn sm danger",
                  attrs: { type: "button" },
                  dataset: { testid: "stop-recording-btn" },
                  text: t(this.locale, "stopRecordBtn"),
                  on: { click: () => this.recorder.stopRecording() }
                }))
      )
    );

    const bottomDock = h(
      "div",
      { className: "recording-bottom-dock", dataset: { testid: "recording-bottom-dock" } },
      dockPanel,
      dockToggleBtn
    );

    return h(
      "div",
      {
        className: rootClasses,
        dataset: {
          testid: isRecordingContext ? "active-recording-hud" : "immersive-prompter-root",
          layoutMode: concrete
        }
      },
      stage,
      statusStack,
      actionsStack,
      !inCountdown && bottomDock
    );
  }

  // -------------------------------------------------------------------------
  // 4 & 5. ESTUDIO DE GRABACIÓN (CONFIGURACIÓN + HUD GRABACIÓN ACTIVA)
  // -------------------------------------------------------------------------
  private renderStudioView(proj: Project): HTMLElement {
    if (this.isStudioRehearsal || this.recorder.isRecording() || this.countdownRemaining !== null) {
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

    this.sharedPreviewCanvas.classList.remove("mirror");

    const micFill = h("div", {
      className: "mic-meter-fill",
      attrs: { style: `width: ${this.micLevelPercent}%;` }
    });
    this.micMeterFillEl = micFill;

    return h(
      "div",
      { className: "blocks-stack" },
      this.renderLayoutSelectorBar(proj),
      this.floatingPrompter.isOpen() &&
        h(
          "div",
          {
            className: "banner",
            attrs: { role: "status" },
            dataset: { testid: "floating-prompter-active-banner" }
          },
          h("span", { text: t(this.locale, "floatingActiveInMainBanner") }),
          this.floatingPrompter.getVenue() &&
            h("span", {
              className: "pill accent",
              dataset: { testid: "main-floating-venue-pill" },
              text:
                this.floatingPrompter.getVenue() === "document-pip"
                  ? t(this.locale, "floatingVenueDocPip")
                  : t(this.locale, "floatingVenuePopup")
            })
        ),
      this.renderScreenPrompterCaptureNotice(cfg),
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
                }),
                h("option", {
                  text: t(this.locale, "modeScreenCam"),
                  attrs: { value: "screen_cam", selected: cfg.mode === "screen_cam" }
                }),
                h("option", {
                  text: t(this.locale, "modeScreenMic"),
                  attrs: { value: "screen_mic", selected: cfg.mode === "screen_mic" }
                }),
                h("option", {
                  text: t(this.locale, "modeScreenOnly"),
                  attrs: { value: "screen_only", selected: cfg.mode === "screen_only" }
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
            modeUsesCamera(cfg.mode) &&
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
            modeUsesMicrophone(cfg.mode) &&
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
              isScreenCaptureMode(cfg.mode) &&
                h(
                  "label",
                  { className: "check-field" },
                  h("input", {
                    attrs: { type: "checkbox", checked: cfg.captureSystemAudio },
                    dataset: { testid: "system-audio-toggle" },
                    on: {
                      change: (ev) => {
                        const captureSystemAudio = (ev.target as HTMLInputElement).checked;
                        this.recorder.releaseDevices();
                        this.updateActiveProject((p) =>
                          updateRecordingConfig(p, { captureSystemAudio })
                        );
                      }
                    }
                  }),
                  t(this.locale, "captureSystemAudioLabel")
                ),
              modeUsesCamera(cfg.mode) && this.renderFloatingCameraControls(proj, false)
            ),
          this.renderStudioReadingQuickCard(proj),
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
              text: isScreenCaptureMode(cfg.mode)
                ? t(this.locale, "enableScreenDevicesBtn")
                : t(this.locale, "enableDevicesBtn"),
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
              className: "btn primary",
              attrs: { type: "button", disabled: !this.recorder.isDevicesReady() },
              dataset: { testid: "prepare-recording-btn" },
              text: t(this.locale, "prepareRecordBtn"),
              on: { click: (ev) => this.handlePrepareRecordingButton(ev) }
            })
          )
        ),
        // Panel derecho: Vista previa de composición + Medidor de micrófono + Diagnóstico honesto
        h(
          "section",
          { className: "card blocks-stack", attrs: { style: "margin: 0;" } },
          h("h2", {
            className: "section-title",
            text: isScreenCaptureMode(cfg.mode)
              ? t(this.locale, "finalCompositionHeading")
              : t(this.locale, "diagHeading")
          }),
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
          modeUsesCamera(cfg.mode) &&
            this.recorder.isDevicesReady() &&
            h(
              "label",
              { className: "check-field" },
              h("input", {
                attrs: {
                  type: "checkbox",
                  checked: this.recorder.isPreviewExactRecordedOutput()
                },
                dataset: { testid: "preview-exact-recorded-toggle" },
                on: {
                  change: (ev) => {
                    this.recorder.setPreviewExactRecordedOutput(
                      (ev.target as HTMLInputElement).checked
                    );
                  }
                }
              }),
              t(this.locale, "previewExactRecordedToggle")
            ),
          (modeUsesMicrophone(cfg.mode) ||
            (isScreenCaptureMode(cfg.mode) && cfg.captureSystemAudio)) &&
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
    const isScreen = isScreenCaptureMode(cfg.mode);
    const reqText = `${requestedDims.width} × ${requestedDims.height} px · ${cfg.fps} FPS`;
    const surfaceBadge = diag?.actualSensor?.displaySurface
      ? ` [${diag.actualSensor.displaySurface}]`
      : "";
    const sensorText = diag?.actualSensor
      ? `${diag.actualSensor.width} × ${diag.actualSensor.height} px${diag.actualSensor.fps ? ` · ${diag.actualSensor.fps} FPS` : ""}${surfaceBadge}${diag.actualSensor.deviceLabel ? ` (${diag.actualSensor.deviceLabel})` : ""}`
      : t(this.locale, "diagPendingActivation");

    const outText = diag?.output
      ? `${diag.output.width} × ${diag.output.height} px · ${diag.output.fps} FPS${diag.output.mimeType ? ` · ${diag.output.mimeType}` : ""}`
      : "—";

    const camOverlay = diag?.secondaryCameraSensor;
    const camOverlayText = camOverlay
      ? `${camOverlay.width} × ${camOverlay.height} px${camOverlay.fps ? ` · ${camOverlay.fps} FPS` : ""}${camOverlay.deviceLabel ? ` (${camOverlay.deviceLabel})` : ""}`
      : null;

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
            h("th", {
              text: isScreen
                ? t(this.locale, "diagDisplaySurface")
                : t(this.locale, "diagActualSensor")
            }),
            h("td", { text: sensorText, dataset: { testid: "diag-sensor" } })
          ),
          camOverlayText &&
            h(
              "tr",
              null,
              h("th", { text: t(this.locale, "diagOverlayCamera") }),
              h("td", { text: camOverlayText, dataset: { testid: "diag-overlay-camera" } })
            ),
          isScreen &&
            diag?.systemAudioRequested &&
            h(
              "tr",
              null,
              h("th", { text: t(this.locale, "diagSystemAudio") }),
              h("td", {
                text: diag.systemAudioCaptured
                  ? t(this.locale, "diagSystemAudioCaptured")
                  : t(this.locale, "diagSystemAudioUnavailable"),
                dataset: { testid: "diag-system-audio" }
              })
            ),
          h(
            "tr",
            null,
            h("th", { text: t(this.locale, "diagEffectiveOutput") }),
            h("td", { text: outText, dataset: { testid: "diag-output" } })
          )
        )
      ),
      isScreen &&
        diag?.output &&
        h("p", {
          className: "muted",
          attrs: { style: "margin-top: 8px;" },
          dataset: { testid: "diag-background-fps-note" },
          text: t(this.locale, "diagBackgroundFpsNote")
        }),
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
    const concrete = this.resolveConcreteLayoutMode(proj.teleprompter.layoutMode);
    if (concrete !== "standard") {
      return this.renderImmersivePrompterExperience(proj, concrete, true);
    }

    const cfg = proj.recordingConfig;
    const inCountdown = this.countdownRemaining !== null;
    const inRehearsal = this.isStudioRehearsal && !this.recorder.isRecording() && !inCountdown;

    const clockSpan = h("span", {
      text: this.formatRecordingClock(),
      dataset: { testid: "recording-clock" }
    });
    this.clockTextEl = clockSpan;

    const micFill = h("div", {
      className: "mic-meter-fill",
      attrs: { style: `width: ${this.micLevelPercent}%;` }
    });
    this.micMeterFillEl = micFill;

    this.sharedPreviewCanvas.classList.remove("mirror");
    this.liveFloatingCamQuickBtnEl = null;
    this.liveFloatingCamVisibleInputEl = null;
    const floatingCamQuickBtn =
      !inCountdown && cfg.mode === "screen_cam"
        ? this.buildQuickFloatingCamToggleButton(cfg)
        : null;

    const stage = this.renderTeleprompterStage(proj, "standard", true);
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
      this.renderTeleprompterToolbar(proj, false),
      modeUsesCamera(cfg.mode) && this.renderFloatingCameraControls(proj, true)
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
          if (dockToggleBtn.dataset.compactIcon !== "1") {
            dockToggleBtn.textContent = nextCollapsed
              ? t(this.locale, "showRecordingControlsBtn")
              : t(this.locale, "hideRecordingControlsBtn");
          }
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
        {
          className: inRehearsal ? "hud-top-strip is-rehearsal" : "hud-top-strip",
          dataset: { testid: "hud-top-strip" }
        },
        h(
          "div",
          { className: "toolbar-row" },
          cfg.mode !== "audio" &&
            h(
              "div",
              { className: "hud-pip-slot", dataset: { testid: "hud-pip-slot" } },
              this.sharedPreviewCanvas
            ),
          inRehearsal
            ? h(
                "div",
                { className: "rehearsal-badge", dataset: { testid: "rehearsal-mode-badge" } },
                h("span", { className: "rehearsal-dot", attrs: { "aria-hidden": "true" } }),
                h("span", { text: t(this.locale, "rehearsalModeBadge") })
              )
            : h(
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
          (modeUsesMicrophone(cfg.mode) ||
            (isScreenCaptureMode(cfg.mode) && cfg.captureSystemAudio)) &&
            h("div", { className: "mic-meter-track", attrs: { style: "width: 90px;" } }, micFill),
          inRehearsal &&
            h("button", {
              className: "btn sm ghost",
              attrs: { type: "button" },
              dataset: { testid: "exit-rehearsal-btn" },
              text: t(this.locale, "exitRehearsalBtn"),
              on: { click: () => this.exitRehearsalMode() }
            }),
          this.wakeLockPillEl
        ),
        h(
          "div",
          { className: "toolbar-row" },
          !inCountdown && this.buildQuickReadingHudControls(proj.teleprompter, "inline"),
          this.buildLayoutModeSelectNode(proj.teleprompter.layoutMode, "live-layout-select"),
          floatingCamQuickBtn,
          !inCountdown && this.buildFloatingPrompterToggleButton(true),
          h("button", {
            className: "btn sm ghost",
            attrs: {
              type: "button",
              title: t(this.locale, "prompterFullscreen"),
              "aria-label": t(this.locale, "prompterFullscreen")
            },
            dataset: { testid: "fullscreen-toggle-btn" },
            text: "⛶",
            on: { click: () => void this.toggleFullscreen() }
          }),
          hudScrollBtn,
          !inCountdown &&
            h("button", {
              className: "btn sm",
              attrs: {
                type: "button",
                title: t(this.locale, "prompterReset"),
                "aria-label": t(this.locale, "prompterReset")
              },
              dataset: { testid: "prompter-reset-btn" },
              text: "↺",
              on: { click: () => this.prompter.reset() }
            }),
          inRehearsal && this.buildRecordFromCurrentPosToggle(),
          inCountdown
            ? h("button", {
                className: "btn danger",
                attrs: { type: "button" },
                text: t(this.locale, "cancelCountdownBtn"),
                on: { click: () => this.cancelCountdown() }
              })
            : inRehearsal
              ? h("button", {
                  className: "btn danger",
                  attrs: { type: "button" },
                  dataset: { testid: "start-recording-btn" },
                  text: t(this.locale, "startRecordBtn"),
                  on: { click: (ev) => this.handleStartRecordingButton(ev) }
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
      this.floatingPrompter.isOpen() && this.renderScreenPrompterCaptureNotice(cfg),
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
                  const rawValue = textarea.value;
                  const trimmedVal = rawValue.trim();
                  let imported: Project;
                  if (trimmedVal.startsWith("{") && trimmedVal.endsWith("}")) {
                    const bundle = importProjectBundleFromJson(trimmedVal, { assignNewId: true });
                    imported = bundle.project;
                    if (bundle.deviceProfiles) {
                      this.deviceProfiles = { ...this.deviceProfiles, ...bundle.deviceProfiles };
                      await this.persistAppPreferences();
                    }
                  } else {
                    imported = importProjectFromTextOrMarkdown(rawValue, {
                      locale: this.locale
                    });
                  }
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
