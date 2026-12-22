import { test, expect } from '@playwright/test';

const consoleErrors: string[] = [];

test.beforeEach(async ({ page }) => {
  consoleErrors.length = 0;
  page.on('console', (message) => {
    if (message.type() === 'error') {
      consoleErrors.push(`console: ${message.text()}`);
    }
  });
  page.on('pageerror', (error) => {
    consoleErrors.push(`pageerror: ${error.message}`);
  });
  await page.goto('/');
});

test.afterEach(() => {
  expect(consoleErrors).toEqual([]);
});

test('prefs normalize defaults, clamp volume, and fill partial objects', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const load = (path: string): Promise<any> => import(/* @vite-ignore */ path);
    const prefs = await load('/src/shared/prefs.ts');
    return {
      key: prefs.PREFS_KEY,
      defaults: prefs.DEFAULT_PREFS,
      exports: Object.keys(prefs).sort(),
      nonObjects: [
        prefs.normalizePrefs(null),
        prefs.normalizePrefs(undefined),
        prefs.normalizePrefs(42),
        prefs.normalizePrefs('nope'),
        prefs.normalizePrefs([]),
      ],
      partial: prefs.normalizePrefs({ previewMuted: true }),
      clampedHigh: prefs.normalizePrefs({ previewVolume: 9, previewMuted: false, spacePlays: false }),
      clampedLow: prefs.normalizePrefs({ previewVolume: -4 }),
      nanVolume: prefs.normalizePrefs({ previewVolume: Number.NaN }),
      stringVolume: prefs.normalizePrefs({ previewVolume: '0.5' }),
      wrongBooleans: prefs.normalizePrefs({ previewMuted: 'yes', spacePlays: 0 }),
      valid: prefs.normalizePrefs({ previewVolume: 0.35, previewMuted: true, spacePlays: false }),
    };
  });

  expect(result.key).toBe('tock.prefs.v1');
  expect(result.defaults).toEqual({ previewVolume: 1, previewMuted: false, spacePlays: true });
  expect(result.exports).toEqual(
    ['DEFAULT_PREFS', 'PREFS_KEY', 'loadPrefs', 'normalizePrefs', 'savePrefs'].sort(),
  );
  for (const value of result.nonObjects) {
    expect(value).toEqual({ previewVolume: 1, previewMuted: false, spacePlays: true });
  }
  expect(result.partial).toEqual({ previewVolume: 1, previewMuted: true, spacePlays: true });
  expect(result.clampedHigh).toEqual({ previewVolume: 1, previewMuted: false, spacePlays: false });
  expect(result.clampedLow).toEqual({ previewVolume: 0, previewMuted: false, spacePlays: true });
  expect(result.nanVolume).toEqual({ previewVolume: 1, previewMuted: false, spacePlays: true });
  expect(result.stringVolume).toEqual({ previewVolume: 1, previewMuted: false, spacePlays: true });
  expect(result.wrongBooleans).toEqual({ previewVolume: 1, previewMuted: false, spacePlays: true });
  expect(result.valid).toEqual({ previewVolume: 0.35, previewMuted: true, spacePlays: false });
});

test('prefs load and save round trip under tock.prefs.v1 with normalization', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const load = (path: string): Promise<any> => import(/* @vite-ignore */ path);
    const prefs = await load('/src/shared/prefs.ts');
    localStorage.removeItem('tock.prefs.v1');

    const missing = prefs.loadPrefs();
    const save = prefs.savePrefs({ previewVolume: 4, previewMuted: true, spacePlays: false });
    const raw = localStorage.getItem('tock.prefs.v1');
    const loaded = prefs.loadPrefs();

    localStorage.setItem('tock.prefs.v1', JSON.stringify({ previewVolume: 0.2 }));
    const partialLoaded = prefs.loadPrefs();

    localStorage.setItem('tock.prefs.v1', JSON.stringify({ previewVolume: -2, previewMuted: 'x' }));
    const clampedLoaded = prefs.loadPrefs();

    const savePartial = prefs.savePrefs({ previewVolume: 0.5 } as any);
    const rawPartial = localStorage.getItem('tock.prefs.v1');

    localStorage.removeItem('tock.prefs.v1');
    return { missing, save, raw, loaded, partialLoaded, clampedLoaded, savePartial, rawPartial };
  });

  expect(result.missing).toEqual({
    prefs: { previewVolume: 1, previewMuted: false, spacePlays: true },
    error: null,
  });
  expect(result.save).toEqual({ ok: true, error: null });
  expect(JSON.parse(result.raw ?? 'null')).toEqual({ previewVolume: 1, previewMuted: true, spacePlays: false });
  expect(result.loaded).toEqual({
    prefs: { previewVolume: 1, previewMuted: true, spacePlays: false },
    error: null,
  });
  expect(result.partialLoaded).toEqual({
    prefs: { previewVolume: 0.2, previewMuted: false, spacePlays: true },
    error: null,
  });
  expect(result.clampedLoaded).toEqual({
    prefs: { previewVolume: 0, previewMuted: false, spacePlays: true },
    error: null,
  });
  expect(result.savePartial).toEqual({ ok: true, error: null });
  expect(JSON.parse(result.rawPartial ?? 'null')).toEqual({ previewVolume: 0.5, previewMuted: false, spacePlays: true });
});

test('prefs recover from malformed JSON, storage throws, and missing storage', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const load = (path: string): Promise<any> => import(/* @vite-ignore */ path);
    const prefs = await load('/src/shared/prefs.ts');
    const defaults = { previewVolume: 1, previewMuted: false, spacePlays: true };

    localStorage.setItem('tock.prefs.v1', '{not json');
    const badJson = prefs.loadPrefs();

    localStorage.setItem('tock.prefs.v1', '[1,2,3]');
    const arrayJson = prefs.loadPrefs();

    localStorage.setItem('tock.prefs.v1', '"text"');
    const textJson = prefs.loadPrefs();

    localStorage.setItem('tock.prefs.v1', JSON.stringify(defaults));
    const originalGetItem = Storage.prototype.getItem;
    const originalSetItem = Storage.prototype.setItem;
    Storage.prototype.getItem = () => {
      throw new Error('SecurityError');
    };
    const throwingLoad = prefs.loadPrefs();
    Storage.prototype.getItem = originalGetItem;

    Storage.prototype.setItem = () => {
      throw new Error('QuotaExceededError');
    };
    const throwingSave = prefs.savePrefs({ previewVolume: 0.5, previewMuted: true, spacePlays: false });
    Storage.prototype.setItem = originalSetItem;

    const descriptor = Object.getOwnPropertyDescriptor(window, 'localStorage');
    Object.defineProperty(window, 'localStorage', { value: undefined, configurable: true });
    const missingLoad = prefs.loadPrefs();
    const missingSave = prefs.savePrefs(defaults);
    if (descriptor) {
      Object.defineProperty(window, 'localStorage', descriptor);
    }

    const pick = (value: any) => ({ prefs: value.prefs ?? null, error: typeof value.error === 'string' ? value.error : value.error ?? null, ok: value.ok ?? null });
    const out = {
      badJson: pick(badJson),
      arrayJson: pick(arrayJson),
      textJson: pick(textJson),
      throwingLoad: pick(throwingLoad),
      throwingSave: pick(throwingSave),
      missingLoad: pick(missingLoad),
      missingSave: pick(missingSave),
    };
    localStorage.removeItem('tock.prefs.v1');
    return out;
  });

  for (const value of [result.badJson, result.arrayJson, result.textJson]) {
    expect(value.prefs).toEqual({ previewVolume: 1, previewMuted: false, spacePlays: true });
    expect(typeof value.error).toBe('string');
    expect(value.error.length).toBeGreaterThan(10);
  }
  expect(result.throwingLoad.prefs).toEqual({ previewVolume: 1, previewMuted: false, spacePlays: true });
  expect(result.throwingLoad.error).toMatch(/storage|preferences/i);
  expect(result.throwingSave).toEqual({ prefs: null, error: expect.any(String), ok: false });
  expect(result.throwingSave.error).toMatch(/save preferences|storage|permissions/i);
  expect(result.missingLoad).toEqual({ prefs: { previewVolume: 1, previewMuted: false, spacePlays: true }, error: null, ok: null });
  expect(result.missingSave.ok).toBe(false);
  expect(result.missingSave.error).toMatch(/storage|permissions/i);
});
