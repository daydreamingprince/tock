import { test, expect } from '@playwright/test';
import { EditHistory } from '../src/studio/history';
import { HashWriter } from '../src/studio/hash-sync';
import { RenderCache } from '../src/studio/render-cache';
import { clampPatch, type TockPatch } from '../src/audio/patch';
import { getStarter } from '../src/audio/presets';
import type { RenderResult } from '../src/audio/engine';

const softTap = getStarter('soft-tap')!.patch;
const successChime = getStarter('success-chime')!.patch;
const errorThud = getStarter('error-thud')!.patch;

function resultFor(patch: TockPatch): RenderResult {
  return {
    wav: new ArrayBuffer(0),
    samples: new Float32Array([0]),
    sampleRate: 44100,
    durationMs: patch.lengthMs,
    peakDb: -12,
  };
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

test('EditHistory supports undo, redo, branch clearing, limits, defaults, and clear', () => {
  const history = new EditHistory<number>();
  expect(history.canUndo).toBe(false);
  expect(history.canRedo).toBe(false);
  expect(history.undo(0)).toBeNull();
  expect(history.redo(0)).toBeNull();

  history.record(1);
  history.record(2);
  expect(history.canUndo).toBe(true);
  expect(history.undo(3)).toBe(2);
  expect(history.undo(2)).toBe(1);
  expect(history.undo(1)).toBeNull();
  expect(history.canUndo).toBe(false);
  expect(history.canRedo).toBe(true);
  expect(history.redo(1)).toBe(2);
  expect(history.redo(2)).toBe(3);
  expect(history.redo(3)).toBeNull();
  expect(history.canRedo).toBe(false);

  // A new edit clears the redo stack.
  history.record(4);
  expect(history.undo(5)).toBe(4);
  expect(history.canRedo).toBe(true);
  history.record(4);
  expect(history.canRedo).toBe(false);
  expect(history.redo(6)).toBeNull();

  // limit 3 evicts the oldest snapshot.
  const limited = new EditHistory<number>(3);
  limited.record(1);
  limited.record(2);
  limited.record(3);
  limited.record(4);
  expect(limited.undo(5)).toBe(4);
  expect(limited.undo(4)).toBe(3);
  expect(limited.undo(3)).toBe(2);
  expect(limited.undo(2)).toBeNull();
  expect(new EditHistory<number>(0).canUndo).toBe(false);

  // Default limit is 50.
  const deep = new EditHistory<number>();
  for (let i = 1; i <= 60; i += 1) {
    deep.record(i);
  }
  for (let i = 60; i >= 11; i -= 1) {
    expect(deep.undo(i + 1)).toBe(i);
  }
  expect(deep.undo(11)).toBeNull();

  history.clear();
  expect(history.canUndo).toBe(false);
  expect(history.canRedo).toBe(false);
  expect(history.undo(1)).toBeNull();
  expect(history.redo(1)).toBeNull();
});

test('HashWriter debounces, dedupes, flushes immediately, and cancels', async () => {
  const commits: string[] = [];
  const writer = new HashWriter({
    delayMs: 25,
    commit: (hash) => commits.push(hash),
    initialHash: '#start',
  });

  writer.schedule('#a');
  writer.schedule('#a');
  writer.schedule('#a');
  expect(writer.pending).toBe(true);
  await wait(60);
  expect(commits).toEqual(['#a']);
  expect(writer.pending).toBe(false);

  const rapid: string[] = [];
  const burst = new HashWriter({
    delayMs: 25,
    commit: (hash) => rapid.push(hash),
    initialHash: '#start',
  });
  for (let i = 0; i < 200; i += 1) {
    burst.schedule(`#patch=${i}`);
  }
  expect(burst.pending).toBe(true);
  await wait(60);
  expect(rapid).toEqual(['#patch=199']);
  expect(burst.pending).toBe(false);

  // Initial hash and repeated identical hashes never commit.
  const deduped: string[] = [];
  const dedupeWriter = new HashWriter({
    delayMs: 10,
    commit: (hash) => deduped.push(hash),
    initialHash: '#start',
  });
  dedupeWriter.schedule('#start');
  expect(dedupeWriter.pending).toBe(false);
  dedupeWriter.flush('#start');
  dedupeWriter.schedule('');
  dedupeWriter.flush('');
  await wait(30);
  expect(deduped).toEqual([]);

  // flush(hash) writes at once and cancels the pending timer.
  const flushed: string[] = [];
  const flushWriter = new HashWriter({
    delayMs: 30,
    commit: (hash) => flushed.push(hash),
    initialHash: '',
  });
  flushWriter.schedule('#old');
  flushWriter.flush('#new');
  expect(flushed).toEqual(['#new']);
  expect(flushWriter.pending).toBe(false);
  await wait(50);
  expect(flushed).toEqual(['#new']);

  flushWriter.schedule('#next');
  flushWriter.flush();
  expect(flushed).toEqual(['#new', '#next']);
  expect(flushWriter.pending).toBe(false);
  await wait(50);
  expect(flushed).toEqual(['#new', '#next']);

  // cancel drops pending work.
  flushWriter.schedule('#dropped');
  expect(flushWriter.pending).toBe(true);
  flushWriter.cancel();
  expect(flushWriter.pending).toBe(false);
  await wait(50);
  expect(flushed).toEqual(['#new', '#next']);

  // Default delay is 280 ms: still pending well before the timer fires.
  const delayed: string[] = [];
  const defaultWriter = new HashWriter({
    commit: (hash) => delayed.push(hash),
    initialHash: '',
  });
  defaultWriter.schedule('#late');
  await wait(100);
  expect(delayed).toEqual([]);
  expect(defaultWriter.pending).toBe(true);
  defaultWriter.flush();
  expect(delayed).toEqual(['#late']);
});

test('HashWriter default commit calls history.replaceState with the current state and hash', async ({
  page,
}) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const originalReplace = history.replaceState;
    originalReplace.call(history, { tock: 'state' }, '', location.pathname + location.search + location.hash);
    const expectedState = history.state;
    const calls: Array<{ state: unknown; title: string; url: string }> = [];
    history.replaceState = function patchedReplaceState(
      this: History,
      state: unknown,
      title: string,
      url?: string | URL | null,
    ): void {
      calls.push({ state, title, url: String(url ?? '') });
      originalReplace.call(this, state, title, url ?? null);
    };
    try {
      const load = (path: string): Promise<any> => import(/* @vite-ignore */ path);
      const mod = await load('/src/studio/hash-sync.ts');
      const writer = new mod.HashWriter({ delayMs: 5, initialHash: '#start' });
      writer.flush('#patch=next');
      await new Promise((resolve) => setTimeout(resolve, 20));
      return {
        calls,
        sameState: calls[0]?.state === expectedState,
        currentHash: location.hash,
      };
    } finally {
      history.replaceState = originalReplace;
    }
  });

  expect(result.calls).toHaveLength(1);
  expect(result.calls[0]?.title).toBe('');
  expect(result.calls[0]?.url).toBe('#patch=next');
  expect(result.sameState).toBe(true);
  expect(result.currentHash).toBe('#patch=next');
});

test('RenderCache dedupes by clamped patch, refreshes LRU, evicts rejections, and clears', async () => {
  let calls = 0;
  const cache = new RenderCache(2);
  let release!: (value: RenderResult) => void;
  const gate = new Promise<RenderResult>((resolve) => {
    release = resolve;
  });

  const first = cache.get(softTap, () => {
    calls += 1;
    return gate;
  });
  const second = cache.get({ ...softTap }, () => {
    calls += 1;
    return gate;
  });
  expect(calls).toBe(1);
  expect(second).toBe(first);
  expect(cache.size).toBe(1);
  const value = resultFor(softTap);
  release(value);
  expect(await first).toBe(value);
  expect(await second).toBe(value);
  expect(await cache.get(softTap, async () => resultFor(errorThud))).toBe(value);
  expect(calls).toBe(1);

  const names: string[] = [];
  const track = async (patch: TockPatch): Promise<RenderResult> => {
    names.push(patch.name);
    return resultFor(patch);
  };
  await cache.get(successChime, track);
  expect(names).toEqual(['Success Chime']);
  // Hit soft-tap to refresh it; success-chime is now least recently used.
  await cache.get(softTap, track);
  await cache.get(errorThud, track);
  expect(names).toEqual(['Success Chime', 'Error Thud']);
  expect(cache.size).toBe(2);
  await cache.get(softTap, track);
  await cache.get(errorThud, track);
  expect(names).toEqual(['Success Chime', 'Error Thud']);
  await cache.get(successChime, track);
  expect(names).toEqual(['Success Chime', 'Error Thud', 'Success Chime']);

  cache.clear();
  expect(cache.size).toBe(0);
  let afterClear = 0;
  await cache.get(errorThud, async () => {
    afterClear += 1;
    return resultFor(errorThud);
  });
  expect(afterClear).toBe(1);
  expect(cache.size).toBe(1);

  // A rejection removes only the entry it created.
  let attempts = 0;
  const rejectCache = new RenderCache();
  const fail = async (): Promise<RenderResult> => {
    attempts += 1;
    if (attempts === 1) {
      throw new Error('render failed');
    }
    return resultFor(softTap);
  };
  await expect(rejectCache.get(softTap, fail)).rejects.toThrow('render failed');
  expect(rejectCache.size).toBe(0);
  await rejectCache.get(softTap, fail);
  expect(attempts).toBe(2);
  expect(rejectCache.size).toBe(1);

  let rejectLate!: (error: Error) => void;
  const lateCache = new RenderCache();
  const late = lateCache.get(
    softTap,
    () =>
      new Promise<RenderResult>((_, reject) => {
        rejectLate = reject;
      }),
  );
  lateCache.clear();
  let replacementCalls = 0;
  await lateCache.get(softTap, async () => {
    replacementCalls += 1;
    return resultFor(softTap);
  });
  rejectLate(new Error('late failure'));
  await expect(late).rejects.toThrow('late failure');
  expect(lateCache.size).toBe(1);
  await lateCache.get(softTap, async () => {
    replacementCalls += 1;
    return resultFor(softTap);
  });
  expect(replacementCalls).toBe(1);
});

test('RenderCache passes clamped patches to render and defaults to four entries', async () => {
  const hostile = {
    version: 1,
    name: 'Hostile',
    osc: { wave: 'square', level: 50 },
    noise: { level: -4, decayMs: 9999 },
    pitch: { freq: 99999, dropSemitones: -500, timeMs: 9999 },
    filter: { type: 'lowpass', cutoff: 999999, q: 999 },
    amp: { attackMs: -10, decayMs: 9999, releaseMs: 9999 },
    lengthMs: 99999,
    gain: 99,
    seed: 0,
  } as unknown as TockPatch;

  const received: TockPatch[] = [];
  const cache = new RenderCache();
  const rendered = await cache.get(hostile, async (patch) => {
    received.push(patch);
    return resultFor(patch);
  });
  expect(rendered.durationMs).toBe(600);
  expect(received).toHaveLength(1);
  const receivedPatch = received[0];
  expect(receivedPatch).toEqual(clampPatch(hostile));
  expect(receivedPatch?.gain).toBe(0.5);
  expect(receivedPatch?.lengthMs).toBe(600);
  expect(receivedPatch?.pitch.freq).toBe(2800);
  expect(receivedPatch?.seed).toBe(1);
  let extraCalls = 0;
  await cache.get(clampPatch(hostile), async (patch) => {
    extraCalls += 1;
    return resultFor(patch);
  });
  expect(extraCalls).toBe(0);

  for (let i = 0; i < 4; i += 1) {
    const distinct = clampPatch({ ...softTap, name: `Cue ${i}` });
    await cache.get(distinct, async (patch) => resultFor(patch));
  }
  expect(cache.size).toBe(4);
});
