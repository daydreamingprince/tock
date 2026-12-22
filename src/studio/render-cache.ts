import { renderPatch, type RenderResult } from '../audio/engine';
import { clampPatch, type TockPatch } from '../audio/patch';

export class RenderCache {
  private readonly limit: number;
  private readonly entries = new Map<string, Promise<RenderResult>>();

  constructor(limit = 4) {
    const normalized = Number.isFinite(limit) ? Math.floor(limit) : 4;
    this.limit = Math.max(1, normalized);
  }

  get size(): number {
    return this.entries.size;
  }

  get(
    patch: TockPatch,
    render: (patch: TockPatch) => Promise<RenderResult> = renderPatch,
  ): Promise<RenderResult> {
    const clamped = clampPatch(patch);
    const key = JSON.stringify(clamped);
    const existing = this.entries.get(key);
    if (existing) {
      this.entries.delete(key);
      this.entries.set(key, existing);
      return existing;
    }

    let raw: Promise<RenderResult>;
    try {
      raw = Promise.resolve(render(clamped));
    } catch (error) {
      raw = Promise.reject(error);
    }

    let entry: Promise<RenderResult>;
    entry = raw.catch((error: unknown) => {
      if (this.entries.get(key) === entry) {
        this.entries.delete(key);
      }
      throw error;
    });
    this.entries.set(key, entry);
    while (this.entries.size > this.limit) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) {
        break;
      }
      this.entries.delete(oldest);
    }
    return entry;
  }

  clear(): void {
    this.entries.clear();
  }
}
