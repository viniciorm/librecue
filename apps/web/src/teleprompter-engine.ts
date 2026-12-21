export interface TeleprompterScrollCallbacks {
  onScrollingChange?: (scrolling: boolean) => void;
  onWakeLockChange?: (active: boolean) => void;
}

export interface LogicalReadingBookmark {
  paraKey: string | null;
  intraRatio: number;
  overallProgress: number;
}

/**
 * Motor de desplazamiento de teleprompter:
 * - Solo ejecuta `requestAnimationFrame` mientras `scrolling === true` (cero gasto de CPU en reposo).
 * - Sincroniza desplazamientos manuales (rueda, táctil, barra o flechas) sin saltos ni tirones.
 * - Gestiona `Screen Wake Lock API` cuando el navegador lo soporta.
 */
export class TeleprompterEngine {
  private container: HTMLElement | null = null;
  private scrolling = false;
  private speedPxPerSec = 28;
  private position = 0;
  private lastAppliedScrollTop = 0;
  private previousTimestamp = 0;
  private rafId: number | null = null;
  private wakeLockSentinel: WakeLockSentinel | null = null;
  private wantWakeLock = false;
  private callbacks: TeleprompterScrollCallbacks;

  private readonly handleManualScroll = () => {
    if (!this.container) return;
    const current = this.container.scrollTop;
    if (Math.abs(current - this.lastAppliedScrollTop) > 1.5) {
      this.position = current;
      this.lastAppliedScrollTop = current;
    }
  };

  private readonly handleVisibilityChange = () => {
    if (document.visibilityState === "visible" && this.wantWakeLock) {
      void this.acquireWakeLock();
    }
  };

  constructor(callbacks: TeleprompterScrollCallbacks = {}) {
    this.callbacks = callbacks;
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", this.handleVisibilityChange);
    }
  }

  attachContainer(el: HTMLElement | null): void {
    if (this.container) {
      this.container.removeEventListener("scroll", this.handleManualScroll);
    }
    this.container = el;
    if (el) {
      this.position = el.scrollTop;
      this.lastAppliedScrollTop = el.scrollTop;
      el.addEventListener("scroll", this.handleManualScroll, { passive: true });
    }
  }

  isScrolling(): boolean {
    return this.scrolling;
  }

  isWakeLockActive(): boolean {
    return this.wakeLockSentinel !== null && !this.wakeLockSentinel.released;
  }

  setSpeed(pxPerSec: number): void {
    this.speedPxPerSec = Math.max(4, Math.min(160, pxPerSec));
  }

  start(): void {
    if (this.scrolling) return;
    if (this.container) {
      // Si ya estaba abajo del todo, reiniciar arriba automáticamente al pulsar Iniciar
      const atBottom =
        this.container.scrollTop + this.container.clientHeight >= this.container.scrollHeight - 2;
      if (atBottom) {
        this.container.scrollTop = 0;
      }
      this.position = this.container.scrollTop;
      this.lastAppliedScrollTop = this.container.scrollTop;
    }
    this.scrolling = true;
    this.previousTimestamp = 0;
    this.wantWakeLock = true;
    void this.acquireWakeLock();
    this.callbacks.onScrollingChange?.(true);
    this.scheduleNextFrame();
  }

  pause(keepWakeLock = false): void {
    if (!this.scrolling && !this.rafId) {
      if (!keepWakeLock) {
        this.wantWakeLock = false;
        void this.releaseWakeLock();
      }
      return;
    }
    this.scrolling = false;
    this.previousTimestamp = 0;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (!keepWakeLock) {
      this.wantWakeLock = false;
      void this.releaseWakeLock();
    }
    this.callbacks.onScrollingChange?.(false);
  }

  toggle(): void {
    if (this.scrolling) {
      this.pause();
    } else {
      this.start();
    }
  }

  reset(): void {
    this.pause();
    this.position = 0;
    this.lastAppliedScrollTop = 0;
    if (this.container) {
      this.container.scrollTop = 0;
    }
  }

  nudgeBy(deltaPx: number): void {
    if (!this.container) return;
    const maxScroll = Math.max(0, this.container.scrollHeight - this.container.clientHeight);
    const next = Math.max(0, Math.min(maxScroll, this.container.scrollTop + deltaPx));
    this.position = next;
    this.lastAppliedScrollTop = next;
    this.container.scrollTop = next;
  }

  /**
   * Captura la posición lógica actual del guion (párrafo activo + proporción interna)
   * para preservar el punto exacto de lectura aunque cambie el modo de distribución,
   * el ancho de columna, el tamaño tipográfico o la orientación de la pantalla.
   */
  captureLogicalPosition(anchorOffsetPx = 18): LogicalReadingBookmark {
    const el = this.container;
    if (!el || el.scrollTop <= 1) {
      return { paraKey: null, intraRatio: 0, overallProgress: 0 };
    }

    const maxScroll = Math.max(1, el.scrollHeight - el.clientHeight);
    const overallProgress = Math.max(0, Math.min(1, el.scrollTop / maxScroll));
    const anchorY = el.scrollTop + Math.max(0, anchorOffsetPx);

    const nodes = el.querySelectorAll<HTMLElement>("[data-para-key]");
    let matched: HTMLElement | null = null;
    for (const node of nodes) {
      if (node.offsetTop <= anchorY + 4) {
        matched = node;
      } else {
        if (!matched) matched = node;
        break;
      }
    }

    if (!matched?.dataset.paraKey) {
      return { paraKey: null, intraRatio: 0, overallProgress };
    }

    const intraRatio = Math.max(
      0,
      Math.min(1, (anchorY - matched.offsetTop) / Math.max(1, matched.offsetHeight))
    );

    return {
      paraKey: matched.dataset.paraKey,
      intraRatio,
      overallProgress
    };
  }

  /**
   * Restaura una posición lógica previamente capturada tras un cambio de layout u orientación.
   */
  restoreLogicalPosition(bookmark: LogicalReadingBookmark, anchorOffsetPx = 18): void {
    const el = this.container;
    if (!el) return;

    if (!bookmark.paraKey && bookmark.overallProgress <= 0) {
      el.scrollTop = 0;
      this.position = 0;
      this.lastAppliedScrollTop = 0;
      return;
    }

    const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight);
    let nextScroll = bookmark.overallProgress * maxScroll;

    if (bookmark.paraKey) {
      const nodes = el.querySelectorAll<HTMLElement>("[data-para-key]");
      for (const node of nodes) {
        if (node.dataset.paraKey === bookmark.paraKey) {
          const targetAnchorY = node.offsetTop + bookmark.intraRatio * node.offsetHeight;
          nextScroll = targetAnchorY - Math.max(0, anchorOffsetPx);
          break;
        }
      }
    }

    const clamped = Math.max(0, Math.min(maxScroll, nextScroll));
    el.scrollTop = clamped;
    this.position = clamped;
    this.lastAppliedScrollTop = clamped;
  }

  requestRecordingWakeLock(active: boolean): void {
    this.wantWakeLock = active || this.scrolling;
    if (this.wantWakeLock) {
      void this.acquireWakeLock();
    } else {
      void this.releaseWakeLock();
    }
  }

  destroy(): void {
    this.pause(false);
    this.attachContainer(null);
    if (typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", this.handleVisibilityChange);
    }
  }

  private scheduleNextFrame(): void {
    if (!this.scrolling || this.rafId !== null) return;
    this.rafId = requestAnimationFrame((timestamp) => {
      this.rafId = null;
      this.tick(timestamp);
    });
  }

  private tick(timestamp: number): void {
    if (!this.scrolling) return;

    const el = this.container;
    if (el) {
      if (Math.abs(el.scrollTop - this.lastAppliedScrollTop) > 1.5) {
        this.position = el.scrollTop;
      }

      if (this.previousTimestamp > 0) {
        const dtMs = Math.min(timestamp - this.previousTimestamp, 100);
        this.position += (dtMs * this.speedPxPerSec) / 1000;
        el.scrollTop = this.position;
        this.lastAppliedScrollTop = el.scrollTop;

        if (el.scrollTop + el.clientHeight >= el.scrollHeight - 1.5) {
          this.pause();
          return;
        }
      }
      this.previousTimestamp = timestamp;
    }

    this.scheduleNextFrame();
  }

  private async acquireWakeLock(): Promise<void> {
    if (this.isWakeLockActive()) return;
    try {
      if (typeof navigator !== "undefined" && "wakeLock" in navigator && navigator.wakeLock) {
        const sentinel = await navigator.wakeLock.request("screen");
        this.wakeLockSentinel = sentinel;
        sentinel.addEventListener("release", () => {
          this.callbacks.onWakeLockChange?.(false);
        });
        this.callbacks.onWakeLockChange?.(true);
      }
    } catch {
      this.wakeLockSentinel = null;
      this.callbacks.onWakeLockChange?.(false);
    }
  }

  private async releaseWakeLock(): Promise<void> {
    if (!this.wakeLockSentinel) return;
    const current = this.wakeLockSentinel;
    this.wakeLockSentinel = null;
    try {
      await current.release();
    } catch {
      // Ignorar errores de liberación al cerrar pestaña
    }
    this.callbacks.onWakeLockChange?.(false);
  }
}
