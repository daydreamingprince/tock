export interface HashWriterOptions {
  delayMs?: number;
  commit?: (hash: string) => void;
  initialHash?: string;
}

type TimerHandle = ReturnType<typeof setTimeout>;

function defaultInitialHash(): string {
  if (typeof window === 'undefined' || typeof window.history === 'undefined') {
    return '';
  }
  return window.location.hash;
}

function defaultCommit(hash: string): void {
  if (typeof window === 'undefined' || typeof window.history === 'undefined') {
    return;
  }
  try {
    window.history.replaceState(window.history.state, '', hash);
  } catch {
    // Ignore history failures so continuous edits never break the studio.
  }
}

export class HashWriter {
  private readonly delayMs: number;
  private readonly commit: (hash: string) => void;
  private timer: TimerHandle | null = null;
  private pendingHash: string | null = null;
  private lastWritten: string;

  constructor(options: HashWriterOptions = {}) {
    this.delayMs = Number.isFinite(options.delayMs) ? Math.max(0, options.delayMs ?? 280) : 280;
    this.commit = options.commit ?? defaultCommit;
    this.lastWritten = options.initialHash ?? defaultInitialHash();
  }

  get pending(): boolean {
    return this.pendingHash !== null;
  }

  schedule(hash: string): void {
    if (!hash) {
      return;
    }
    if (hash === this.lastWritten) {
      this.cancel();
      return;
    }
    if (this.pendingHash === hash) {
      return;
    }
    this.pendingHash = hash;
    this.restartTimer();
  }

  flush(hash?: string): void {
    this.clearTimer();
    if (hash !== undefined) {
      if (!hash) {
        this.pendingHash = null;
        return;
      }
      this.pendingHash = hash;
    }
    const target = this.pendingHash;
    this.pendingHash = null;
    if (target === null || target === this.lastWritten) {
      return;
    }
    this.lastWritten = target;
    try {
      this.commit(target);
    } catch {
      // Keep the writer alive if a custom commit callback throws.
    }
  }

  cancel(): void {
    this.clearTimer();
    this.pendingHash = null;
  }

  private restartTimer(): void {
    this.clearTimer();
    this.timer = setTimeout(() => {
      this.timer = null;
      this.flush();
    }, this.delayMs);
  }

  private clearTimer(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }
}
