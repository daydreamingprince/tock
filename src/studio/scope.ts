import type { TockEngine } from '../audio/engine';
import type { TockPatch } from '../audio/patch';
import { computeEnvelope } from '../audio/analyze';

export interface ScopeViewOptions {
  reducedMotion?: boolean;
}

const FALLBACK_ACCENT = '#e2442b';
const FALLBACK_INK = '#191b1a';
const FALLBACK_SOFT = '#5b5f59';
const FALLBACK_LINE = '#c7c3b9';
const FALLBACK_SURFACE = '#f7f5f0';

export class ScopeView {
  private readonly canvas: HTMLCanvasElement;
  private readonly reducedMotion: boolean;
  private readonly ctx: CanvasRenderingContext2D | null;
  private patch: TockPatch | null = null;
  private engine: TockEngine | null = null;
  private observer: ResizeObserver | null = null;
  private rafId = 0;
  private liveUntil = 0;
  private width = 0;
  private height = 0;
  private dpr = 1;
  private samples = new Float32Array(0);
  private wave = new Uint8Array(0);
  private disposed = false;
  private colors = {
    accent: FALLBACK_ACCENT,
    ink: FALLBACK_INK,
    soft: FALLBACK_SOFT,
    line: FALLBACK_LINE,
    surface: FALLBACK_SURFACE,
  };

  constructor(canvas: HTMLCanvasElement, options: ScopeViewOptions = {}) {
    this.canvas = canvas;
    this.reducedMotion = options.reducedMotion === true;
    let ctx: CanvasRenderingContext2D | null = null;
    try {
      ctx = canvas.getContext('2d');
    } catch {
      ctx = null;
    }
    this.ctx = ctx;
    this.readColors();
    this.resize();
    if (typeof ResizeObserver !== 'undefined') {
      this.observer = new ResizeObserver(() => {
        if (this.disposed) {
          return;
        }
        this.resize();
        if (!this.isLive()) {
          this.drawEnvelope();
        }
      });
      this.observer.observe(canvas);
    }
  }

  setPatch(patch: TockPatch): void {
    this.patch = patch;
    this.updateLabel();
    if (!this.isLive()) {
      this.drawEnvelope();
    }
  }

  attachEngine(engine: TockEngine): void {
    this.engine = engine;
  }

  pulse(): void {
    if (this.disposed || !this.patch) {
      return;
    }
    if (this.reducedMotion) {
      this.stopLive();
      this.drawEnvelope();
      return;
    }
    this.liveUntil = performance.now() + this.patch.lengthMs + 50;
    if (this.rafId === 0) {
      this.rafId = requestAnimationFrame(this.frame);
    }
  }

  dispose(): void {
    this.disposed = true;
    this.stopLive();
    if (this.observer) {
      this.observer.disconnect();
      this.observer = null;
    }
  }

  private isLive(): boolean {
    return this.rafId !== 0;
  }

  private stopLive(): void {
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
  }

  private frame = (): void => {
    this.rafId = 0;
    if (this.disposed) {
      return;
    }
    const now = performance.now();
    if (!this.patch || now >= this.liveUntil) {
      this.drawEnvelope();
      return;
    }
    const analyser = this.engine?.getAnalyser() ?? null;
    if (!analyser) {
      this.drawEnvelope();
      return;
    }
    if (this.wave.length !== analyser.fftSize) {
      this.wave = new Uint8Array(analyser.fftSize);
    }
    analyser.getByteTimeDomainData(this.wave);
    this.drawLive();
    this.rafId = requestAnimationFrame(this.frame);
  };

  private readColors(): void {
    if (typeof getComputedStyle !== 'function') {
      return;
    }
    const style = getComputedStyle(this.canvas);
    const read = (name: string, fallback: string): string => {
      const value = style.getPropertyValue(name).trim();
      return value || fallback;
    };
    this.colors = {
      accent: read('--color-accent', FALLBACK_ACCENT),
      ink: read('--color-ink', FALLBACK_INK),
      soft: read('--color-ink-soft', FALLBACK_SOFT),
      line: read('--color-line', FALLBACK_LINE),
      surface: read('--color-surface', FALLBACK_SURFACE),
    };
  }

  private resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    const cssWidth = Math.max(1, Math.floor(rect.width || 320));
    const cssHeight = Math.max(1, Math.floor(rect.height || 180));
    const dpr = Math.min(3, Math.max(1, window.devicePixelRatio || 1));
    this.width = cssWidth;
    this.height = cssHeight;
    this.dpr = dpr;
    const pixelWidth = Math.round(cssWidth * dpr);
    const pixelHeight = Math.round(cssHeight * dpr);
    if (this.canvas.width !== pixelWidth || this.canvas.height !== pixelHeight) {
      this.canvas.width = pixelWidth;
      this.canvas.height = pixelHeight;
    }
    this.samples = new Float32Array(Math.max(2, Math.min(1024, cssWidth)));
  }

  private updateLabel(): void {
    if (!this.patch) {
      return;
    }
    const ms = Math.round(this.patch.lengthMs);
    this.canvas.setAttribute(
      'aria-label',
      `Envelope preview for ${this.patch.name}, ${ms} milliseconds. Press Play to hear it.`,
    );
  }

  private prepareContext(): CanvasRenderingContext2D | null {
    if (!this.ctx) {
      return null;
    }
    const { width, height, dpr } = this;
    if (width <= 0 || height <= 0) {
      return null;
    }
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.ctx.clearRect(0, 0, width, height);
    this.ctx.fillStyle = this.colors.surface;
    this.ctx.fillRect(0, 0, width, height);
    return this.ctx;
  }

  private drawGrid(ctx: CanvasRenderingContext2D, baselineY: number): void {
    const { width, height, colors } = this;
    ctx.save();
    ctx.strokeStyle = colors.line;
    ctx.lineWidth = 1;
    ctx.globalAlpha = 0.55;
    ctx.beginPath();
    for (let i = 1; i < 4; i += 1) {
      const x = Math.round((width * i) / 4) + 0.5;
      ctx.moveTo(x, 8);
      ctx.lineTo(x, height - 14);
    }
    ctx.moveTo(8, 8.5);
    ctx.lineTo(width - 8, 8.5);
    ctx.moveTo(8, Math.round(height / 2) + 0.5);
    ctx.lineTo(width - 8, Math.round(height / 2) + 0.5);
    ctx.stroke();
    ctx.globalAlpha = 0.9;
    ctx.beginPath();
    ctx.moveTo(8, Math.round(baselineY) + 0.5);
    ctx.lineTo(width - 8, Math.round(baselineY) + 0.5);
    ctx.stroke();
    ctx.restore();
  }

  private drawLabels(ctx: CanvasRenderingContext2D, mode: string): void {
    const { width, height, colors, patch } = this;
    const ms = patch ? Math.round(patch.lengthMs) : 0;
    ctx.save();
    ctx.font = '10px "Fragment Mono", ui-monospace, monospace';
    ctx.textBaseline = 'bottom';
    ctx.fillStyle = colors.soft;
    ctx.textAlign = 'left';
    ctx.fillText('0 ms', 10, height - 3);
    ctx.textAlign = 'right';
    ctx.fillText(`${ms} ms`, width - 10, height - 3);
    ctx.textAlign = 'right';
    ctx.fillStyle = mode === 'live' ? colors.accent : colors.soft;
    ctx.fillText(mode === 'live' ? 'LIVE' : 'ENVELOPE', width - 10, 18);
    ctx.restore();
  }

  private drawEnvelope(): void {
    const ctx = this.prepareContext();
    if (!ctx || !this.patch) {
      return;
    }
    if (this.samples.length === 0) {
      this.resize();
    }
    const { width, height, colors } = this;
    const baselineY = height - 16;
    const topPad = 14;
    const amplitude = Math.max(1, baselineY - topPad);
    const left = 8;
    const right = width - 8;
    this.drawGrid(ctx, baselineY);

    const count = this.samples.length;
    const envelope = computeEnvelope(this.patch, count);
    const span = Math.max(1, right - left);

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(left, baselineY);
    for (let i = 0; i < count; i += 1) {
      const value = Math.min(1, Math.max(0, envelope[i] ?? 0));
      const x = left + (i / Math.max(1, count - 1)) * span;
      const y = baselineY - value * amplitude;
      ctx.lineTo(x, y);
    }
    ctx.lineTo(right, baselineY);
    ctx.closePath();
    ctx.fillStyle = colors.accent;
    ctx.globalAlpha = 0.12;
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.beginPath();
    for (let i = 0; i < count; i += 1) {
      const value = Math.min(1, Math.max(0, envelope[i] ?? 0));
      const x = left + (i / Math.max(1, count - 1)) * span;
      const y = baselineY - value * amplitude;
      if (i === 0) {
        ctx.moveTo(x, y);
      } else {
        ctx.lineTo(x, y);
      }
    }
    ctx.strokeStyle = colors.accent;
    ctx.lineWidth = 2.2;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.stroke();
    ctx.restore();

    this.drawLabels(ctx, 'envelope');
  }

  private drawLive(): void {
    const ctx = this.prepareContext();
    if (!ctx) {
      return;
    }
    const { width, height, colors, wave } = this;
    const baselineY = height - 16;
    const centerY = Math.round(height / 2);
    this.drawGrid(ctx, baselineY);

    if (wave.length > 0) {
      const left = 8;
      const right = width - 8;
      const span = Math.max(1, right - left);
      const amplitude = Math.max(1, Math.min(centerY - 12, height * 0.34));
      ctx.save();
      ctx.beginPath();
      const step = Math.max(1, Math.floor(wave.length / Math.max(1, Math.floor(span))));
      let first = true;
      for (let i = 0; i < wave.length; i += step) {
        const sample = ((wave[i] ?? 128) - 128) / 128;
        const x = left + (i / Math.max(1, wave.length - 1)) * span;
        const y = centerY - sample * amplitude;
        if (first) {
          ctx.moveTo(x, y);
          first = false;
        } else {
          ctx.lineTo(x, y);
        }
      }
      ctx.strokeStyle = colors.accent;
      ctx.lineWidth = 2;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.stroke();
      ctx.restore();
    }

    this.drawLabels(ctx, 'live');
  }
}
