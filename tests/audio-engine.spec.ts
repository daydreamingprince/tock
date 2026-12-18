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

test('starter presets are sixteen in order with valid clamped patches and metadata', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const load = (path: string): Promise<any> => import(/* @vite-ignore */ path);
    const presets = await load('/src/audio/presets.ts');
    const patch = await load('/src/audio/patch.ts');
    const limits = patch.PATCH_LIMITS;
    const within = (value: number, range: { min: number; max: number }) =>
      typeof value === 'number' && Number.isFinite(value) && value >= range.min && value <= range.max;

    const rows = presets.STARTER_PRESETS.map((entry: any) => ({
      id: entry.id,
      label: entry.label,
      blurb: entry.blurb,
      category: entry.category,
      useWhen: entry.useWhen,
      tags: entry.tags,
      set: entry.set,
      pairId: entry.pairId ?? null,
      valid:
        entry.patch.version === 1 &&
        entry.patch.name === entry.label &&
        within(entry.patch.lengthMs, limits.lengthMs) &&
        within(entry.patch.pitch.freq, limits.freq) &&
        within(entry.patch.pitch.dropSemitones, limits.dropSemitones) &&
        within(entry.patch.pitch.timeMs, limits.timeMs) &&
        within(entry.patch.osc.level, limits.oscLevel) &&
        within(entry.patch.noise.level, limits.noiseLevel) &&
        within(entry.patch.noise.decayMs, limits.noiseDecayMs) &&
        within(entry.patch.filter.cutoff, limits.cutoff) &&
        within(entry.patch.filter.q, limits.q) &&
        within(entry.patch.amp.attackMs, limits.attackMs) &&
        within(entry.patch.amp.decayMs, limits.decayMs) &&
        within(entry.patch.amp.releaseMs, limits.releaseMs) &&
        within(entry.patch.gain, limits.gain) &&
        within(entry.patch.seed, limits.seed),
    }));

    const toggleOn = presets.getStarter('toggle-on');
    const toggleOff = presets.getStarter('toggle-off');
    const filter = (options: any) => presets.filterStarterPresets(options).map((entry: any) => entry.id);

    return {
      rows,
      count: presets.STARTER_PRESETS.length,
      defaultName: presets.DEFAULT_PATCH.name,
      defaultMatches: JSON.stringify(presets.DEFAULT_PATCH) === JSON.stringify(presets.STARTER_PRESETS[0].patch),
      lookup: presets.getStarter('error-thud')?.id ?? null,
      missing: presets.getStarter('nope') ?? null,
      categories: presets.PRESET_CATEGORIES.map((entry: any) => ({ id: entry.id, label: entry.label })),
      sets: presets.PRESET_SETS.map((entry: any) => ({ id: entry.id, label: entry.label, blurb: entry.blurb })),
      pair: { on: toggleOn?.pairId ?? null, off: toggleOff?.pairId ?? null },
      allCount: filter({}),
      everyday: filter({ set: 'everyday' }),
      bench: filter({ set: 'bench' }),
      alerts: filter({ category: 'alert' }),
      queryClipboard: filter({ query: 'clipboard' }),
      queryLabelCase: filter({ query: 'COPY TICK' }),
      querySetCategory: filter({ query: 'message', set: 'everyday', category: 'alert' }),
      queryUseWhen: filter({ query: 'focus' }),
      queryTag: filter({ query: 'trash' }),
      queryNone: filter({ query: 'zzzz-no-match' }),
      empty: filter({ set: 'all', category: 'all', query: '  ' }),
    };
  });

  expect(result.count).toBe(16);
  expect(result.rows.slice(0, 8).map((row: any) => row.label)).toEqual([
    'Soft Tap',
    'Mechanical Click',
    'Toggle On',
    'Toggle Off',
    'Success Chime',
    'Error Thud',
    'Subtle Pop',
    'Notification Ping',
  ]);
  expect(result.rows.slice(0, 8).map((row: any) => row.id)).toEqual([
    'soft-tap',
    'mechanical-click',
    'toggle-on',
    'toggle-off',
    'success-chime',
    'error-thud',
    'subtle-pop',
    'notification-ping',
  ]);
  expect(result.rows.slice(8).map((row: any) => row.id)).toEqual([
    'copy-tick',
    'send-whoosh',
    'tab-switch',
    'checkmark',
    'warning-tap',
    'delete-snap',
    'focus-tick',
    'message-drop',
  ]);
  expect(result.rows.slice(8).map((row: any) => row.label)).toEqual([
    'Copy Tick',
    'Send Whoosh',
    'Tab Switch',
    'Checkmark',
    'Warning Tap',
    'Delete Snap',
    'Focus Tick',
    'Message Drop',
  ]);
  const ids = result.rows.map((row: any) => row.id);
  expect(new Set(ids).size).toBe(16);
  const validCategories = ['feedback', 'toggle', 'outcome', 'alert', 'navigation', 'input'];
  for (const row of result.rows) {
    expect(row.id).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    expect(row.blurb.length).toBeGreaterThan(10);
    expect(row.blurb).not.toContain('\u2014');
    expect(row.useWhen.length).toBeGreaterThan(10);
    expect(row.useWhen).not.toContain('\u2014');
    expect(validCategories).toContain(row.category);
    expect(['bench', 'everyday']).toContain(row.set);
    expect(Array.isArray(row.tags)).toBe(true);
    expect(row.tags.length).toBeGreaterThan(0);
    expect(row.valid).toBe(true);
  }
  expect(result.rows.filter((row: any) => row.set === 'bench')).toHaveLength(8);
  expect(result.rows.filter((row: any) => row.set === 'everyday')).toHaveLength(8);
  expect(result.pair).toEqual({ on: 'toggle-off', off: 'toggle-on' });
  expect(result.categories).toEqual([
    { id: 'all', label: 'All' },
    { id: 'feedback', label: 'Feedback' },
    { id: 'toggle', label: 'Toggle' },
    { id: 'outcome', label: 'Outcome' },
    { id: 'alert', label: 'Alert' },
    { id: 'navigation', label: 'Navigation' },
    { id: 'input', label: 'Input' },
  ]);
  expect(result.sets.map((entry: any) => entry.label)).toEqual(['Bench', 'Everyday']);
  expect(result.allCount).toHaveLength(16);
  expect(result.empty).toHaveLength(16);
  expect(result.everyday).toHaveLength(8);
  expect(result.bench).toHaveLength(8);
  expect(result.alerts.sort()).toEqual(['error-thud', 'message-drop', 'notification-ping', 'warning-tap']);
  expect(result.queryClipboard).toEqual(['copy-tick']);
  expect(result.queryLabelCase).toEqual(['copy-tick']);
  expect(result.querySetCategory).toEqual(['message-drop']);
  expect(result.queryUseWhen).toContain('focus-tick');
  expect(result.queryTag).toEqual(['delete-snap']);
  expect(result.queryNone).toEqual([]);
  expect(result.defaultName).toBe('Soft Tap');
  expect(result.defaultMatches).toBe(true);
  expect(result.lookup).toBe('error-thud');
  expect(result.missing).toBeNull();
});

test('clampPatch handles hostile input and keeps every field in safe ranges', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const load = (path: string): Promise<any> => import(/* @vite-ignore */ path);
    const { clampPatch, PATCH_LIMITS: limits } = await load('/src/audio/patch.ts');

    const isValid = (p: any): boolean => {
      const finite = (value: unknown) => typeof value === 'number' && Number.isFinite(value);
      const inRange = (value: number, range: { min: number; max: number }) =>
        finite(value) && value >= range.min && value <= range.max;
      return (
        p.version === 1 &&
        typeof p.name === 'string' &&
        p.name.length >= limits.nameLength.min &&
        p.name.length <= limits.nameLength.max &&
        ['sine', 'triangle', 'square', 'sawtooth'].includes(p.osc.wave) &&
        inRange(p.osc.level, limits.oscLevel) &&
        inRange(p.noise.level, limits.noiseLevel) &&
        inRange(p.noise.decayMs, limits.noiseDecayMs) &&
        inRange(p.pitch.freq, limits.freq) &&
        inRange(p.pitch.dropSemitones, limits.dropSemitones) &&
        inRange(p.pitch.timeMs, limits.timeMs) &&
        ['lowpass', 'highpass', 'bandpass'].includes(p.filter.type) &&
        inRange(p.filter.cutoff, limits.cutoff) &&
        inRange(p.filter.q, limits.q) &&
        inRange(p.amp.attackMs, limits.attackMs) &&
        inRange(p.amp.decayMs, limits.decayMs) &&
        inRange(p.amp.releaseMs, limits.releaseMs) &&
        inRange(p.lengthMs, limits.lengthMs) &&
        inRange(p.gain, limits.gain) &&
        Number.isInteger(p.seed) &&
        inRange(p.seed, limits.seed)
      );
    };

    const clamp = (input: unknown) => clampPatch(input);

    const hostile = [
      clamp(null),
      clamp(undefined),
      clamp(42),
      clamp('not a patch'),
      clamp([]),
      clamp({ lengthMs: Number.NaN, gain: Number.POSITIVE_INFINITY, pitch: { freq: Number.NaN } }),
      clamp({ pitch: { freq: '440', dropSemitones: '-6' }, lengthMs: '200', gain: '0.3' }),
      clamp({ lengthMs: -50, gain: -1, pitch: { freq: -100, dropSemitones: -100, timeMs: -5 } }),
      clamp({ osc: { wave: 'noise', level: 12 }, filter: { type: 'notch', cutoff: 999999, q: 99 } }),
      clamp({ lengthMs: 99999, pitch: { freq: 99999 }, filter: { q: 99 } }),
      clamp({ osc: { wave: 'sine', level: 0 }, noise: { level: 0 } }),
      clamp({ name: '' }),
      clamp({ name: '   ' }),
      clamp({ name: 'x'.repeat(120) }),
      clamp({ seed: 3.7 }),
    ];

    const validAll = hostile.every(isValid);
    const noneObject = hostile[0];
    const parseStrings = hostile[6];
    const negatives = hostile[7];
    const overMax = hostile[9];
    const silentSources = hostile[10];
    const emptyName = hostile[11];
    const longName = hostile[13];

    return {
      validAll,
      noneObjectName: noneObject.name,
      parseStrings: { freq: parseStrings.pitch.freq, drop: parseStrings.pitch.dropSemitones, lengthMs: parseStrings.lengthMs },
      negatives: { lengthMs: negatives.lengthMs, gain: negatives.gain, freq: negatives.pitch.freq },
      overMax: { lengthMs: overMax.lengthMs, freq: overMax.pitch.freq, q: overMax.filter.q },
      silentSources: { osc: silentSources.osc.level, noise: silentSources.noise.level },
      emptyNameLength: emptyName.name.length,
      longNameLength: longName.name.length,
      seedIsInt: Number.isInteger(hostile[14].seed),
    };
  });

  expect(result.validAll).toBe(true);
  expect(result.noneObjectName.length).toBeGreaterThan(0);
  expect(result.parseStrings).toEqual({ freq: 440, drop: -6, lengthMs: 200 });
  expect(result.negatives).toEqual({ lengthMs: 40, gain: 0.1, freq: 80 });
  expect(result.overMax).toEqual({ lengthMs: 600, freq: 2800, q: 10 });
  expect(result.silentSources.osc).toBeGreaterThanOrEqual(0.02);
  expect(result.emptyNameLength).toBeGreaterThan(0);
  expect(result.longNameLength).toBe(40);
  expect(result.seedIsInt).toBe(true);
});

test('hash and base64url helpers round trip and reject malformed input', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const load = (path: string): Promise<any> => import(/* @vite-ignore */ path);
    const patch = await load('/src/audio/patch.ts');
    const { STARTER_PRESETS } = await load('/src/audio/presets.ts');
    const source = { ...STARTER_PRESETS[4].patch, name: 'Chime \u00e9 \u2713' };
    const clamped = patch.clampPatch(source);
    const token = patch.encodePatch(clamped);
    const hash = patch.patchToHash(clamped);
    const roundTrip = patch.decodePatch(token);
    const fromHash = patch.patchFromHash(hash);

    const bytes = new TextEncoder().encode('{"not":"a patch"');
    const badJson = patch.decodePatch(btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''));
    const validJsonNonObject = (() => {
      const raw = new TextEncoder().encode('[1,2,3]');
      const b64 = btoa(String.fromCharCode(...raw)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
      return patch.decodePatch(b64);
    })();

    return {
      equals: JSON.stringify(roundTrip) === JSON.stringify(clamped) && JSON.stringify(fromHash) === JSON.stringify(clamped),
      tokenNoPadding: !token.includes('=') && /^[A-Za-z0-9_-]+$/.test(token),
      hashPrefix: hash.startsWith('#patch='),
      badJson,
      validJsonNonObject,
      badHashCases: [
        patch.patchFromHash(''),
        patch.patchFromHash('#patch='),
        patch.patchFromHash('#patch=%%%'),
        patch.patchFromHash('#patch=' + token.slice(0, Math.max(1, token.length - 6))),
        patch.patchFromHash('#patch=a'),
        patch.patchFromHash('patch=' + token),
        patch.patchFromHash('#other=' + token),
        patch.decodePatch(''),
        patch.decodePatch('***'),
      ],
      slugCases: [
        patch.slugifyName('Soft Tap'),
        patch.slugifyName('  Success   Chime!! '),
        patch.slugifyName('Caf\u00e9 Tock'),
        patch.slugifyName('---'),
        patch.slugifyName(''),
      ],
    };
  });

  expect(result.equals).toBe(true);
  expect(result.tokenNoPadding).toBe(true);
  expect(result.hashPrefix).toBe(true);
  expect(result.badJson).toBeNull();
  expect(result.validJsonNonObject).toBeNull();
  expect(result.badHashCases.every((value: unknown) => value === null)).toBe(true);
  expect(result.slugCases).toEqual(['soft-tap', 'success-chime', 'cafe-tock', 'patch', 'patch']);
});

test('analyze helpers compute peak, trim tails, cap length, and preview envelopes', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const load = (path: string): Promise<any> => import(/* @vite-ignore */ path);
    const analyze = await load('/src/audio/analyze.ts');
    const { DEFAULT_PATCH } = await load('/src/audio/presets.ts');
    const sr = 44100;

    const silence = new Float32Array(2000);
    const impulse = new Float32Array(2000);
    impulse[100] = 0.5;
    const trailing = new Float32Array(4000);
    trailing.fill(0.0005);
    trailing[50] = 0.4;
    const long = new Float32Array(60000);
    long.fill(0.0005);
    long[50000] = 0.6;
    const subThreshold = new Float32Array(1000);
    subThreshold.fill(0.0005);

    const trimmedImpulse = analyze.trimSamples(impulse, sr);
    const trimmedTrailing = analyze.trimSamples(trailing, sr);
    const trimmedCap = analyze.trimSamples(long, sr);
    const trimmedSilence = analyze.trimSamples(silence, sr);
    const trimmedSub = analyze.trimSamples(subThreshold, sr);

    const tail = Math.ceil(0.005 * sr);
    const cap = Math.ceil(0.65 * sr);

    const envelope = analyze.computeEnvelope(DEFAULT_PATCH, 256);
    const envelopeAgain = analyze.computeEnvelope(DEFAULT_PATCH, 256);
    let min = 1;
    let max = 0;
    for (const value of envelope) {
      min = Math.min(min, value);
      max = Math.max(max, value);
    }

    return {
      emptyPeakIsNegInf: analyze.computePeakDb(new Float32Array()) === Number.NEGATIVE_INFINITY,
      zeroPeakIsNegInf: analyze.computePeakDb(new Float32Array([0, 0])) === Number.NEGATIVE_INFINITY,
      halfPeakDb: analyze.computePeakDb(new Float32Array([-0.5, 0.25])),
      silenceLength: trimmedSilence.length,
      subLength: trimmedSub.length,
      impulseLength: trimmedImpulse.length,
      expectedImpulseLength: 101 + tail,
      impulseIsCopy: trimmedImpulse.buffer !== impulse.buffer,
      impulseFirst: trimmedImpulse[100] === 0.5,
      trailingLength: trimmedTrailing.length,
      expectedTrailingLength: 51 + tail,
      capLength: trimmedCap.length,
      capLimit: cap,
      envelopeLength: envelope.length,
      envelopeMin: min,
      envelopeMax: max,
      envelopeFirst: envelope[0],
      envelopeLast: envelope[envelope.length - 1],
      envelopeDeterministic: envelope.every((value: number, index: number) => value === envelopeAgain[index]),
      envelopeEmpty: analyze.computeEnvelope(DEFAULT_PATCH, 0).length,
    };
  });

  expect(result.emptyPeakIsNegInf).toBe(true);
  expect(result.zeroPeakIsNegInf).toBe(true);
  expect(Math.abs(result.halfPeakDb - 20 * Math.log10(0.5))).toBeLessThan(1e-3);
  expect(result.silenceLength).toBe(0);
  expect(result.subLength).toBe(0);
  expect(result.impulseLength).toBe(result.expectedImpulseLength);
  expect(result.impulseIsCopy).toBe(true);
  expect(result.impulseFirst).toBe(true);
  expect(result.trailingLength).toBe(result.expectedTrailingLength);
  expect(result.capLength).toBe(result.capLimit);
  expect(result.envelopeLength).toBe(256);
  expect(result.envelopeMin).toBeGreaterThanOrEqual(0);
  expect(result.envelopeMax).toBeLessThanOrEqual(1);
  expect(result.envelopeMax).toBeGreaterThan(0.85);
  expect(result.envelopeFirst).toBe(0);
  expect(result.envelopeLast).toBe(0);
  expect(result.envelopeDeterministic).toBe(true);
  expect(result.envelopeEmpty).toBe(0);
});

test('all sixteen starter presets render valid, trimmed, non-clipping WAVs', async ({ page }) => {
  const rows = await page.evaluate(async () => {
    const load = (path: string): Promise<any> => import(/* @vite-ignore */ path);
    const engine = await load('/src/audio/engine.ts');
    const { STARTER_PRESETS } = await load('/src/audio/presets.ts');
    const ascii = (wav: ArrayBuffer, offset: number, length: number) =>
      String.fromCharCode(...new Uint8Array(wav, offset, length));
    const view = (wav: ArrayBuffer, offset: number, littleEndian = true) => new DataView(wav).getUint32(offset, littleEndian);

    const results = [];
    for (const preset of STARTER_PRESETS) {
      const render = await engine.renderPatch(preset.patch);
      const threshold = 10 ** (-60 / 20);
      let lastAbove = -1;
      for (let i = render.samples.length - 1; i >= 0; i -= 1) {
        if (Math.abs(render.samples[i]) > threshold) {
          lastAbove = i;
          break;
        }
      }
      const extraTail = render.samples.length - (lastAbove + 1);
      results.push({
        id: preset.id,
        label: preset.label,
        sampleRate: render.sampleRate,
        durationMs: render.durationMs,
        peakDb: render.peakDb,
        samplesLength: render.samples.length,
        wavBytes: render.wav.byteLength,
        riff: ascii(render.wav, 0, 4),
        wave: ascii(render.wav, 8, 4),
        fmt: ascii(render.wav, 12, 4),
        data: ascii(render.wav, 36, 4),
        channels: new DataView(render.wav).getUint16(22, true),
        bits: new DataView(render.wav).getUint16(34, true),
        dataLength: view(render.wav, 40),
        durationMatchesSamples: Math.abs(render.durationMs - (render.samples.length / render.sampleRate) * 1000) < 1e-6,
        lastAbove,
        extraTail,
        tailLimit: Math.ceil(0.005 * render.sampleRate),
        notClipped: render.peakDb <= -0.01,
      });
    }
    return results;
  });

  expect(rows).toHaveLength(16);
  for (const row of rows) {
    expect(row.riff).toBe('RIFF');
    expect(row.wave).toBe('WAVE');
    expect(row.fmt).toBe('fmt ');
    expect(row.data).toBe('data');
    expect(row.channels).toBe(1);
    expect(row.bits).toBe(16);
    expect(row.sampleRate).toBe(44100);
    expect(row.wavBytes).toBe(44 + row.samplesLength * 2);
    expect(row.dataLength).toBe(row.samplesLength * 2);
    expect(row.durationMs).toBeGreaterThanOrEqual(10);
    expect(row.durationMs).toBeLessThanOrEqual(650);
    expect(row.durationMatchesSamples).toBe(true);
    expect(row.peakDb).toBeGreaterThan(-24);
    expect(row.peakDb).toBeLessThanOrEqual(-5.5);
    expect(row.notClipped).toBe(true);
    expect(row.lastAbove).toBeGreaterThanOrEqual(0);
    expect(row.extraTail).toBeGreaterThan(0);
    expect(row.extraTail).toBeLessThanOrEqual(row.tailLimit);
  }
  expect(rows.every((row: any) => row.peakDb > -24 && row.peakDb <= -5.5)).toBe(true);
});

test('TockEngine is lazy, creates one context, caps voices, and exposes an analyser', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const load = (path: string): Promise<any> => import(/* @vite-ignore */ path);
    const Original = window.AudioContext;
    let created = 0;
    class TrackedContext extends Original {
      constructor() {
        super();
        created += 1;
      }
    }
    (window as any).AudioContext = TrackedContext;

    const engineModule = await load('/src/audio/engine.ts');
    const { DEFAULT_PATCH, STARTER_PRESETS } = await load('/src/audio/presets.ts');
    const createdAfterImport = created;

    const engine = new engineModule.TockEngine();
    const createdAfterConstruct = created;
    const analyserBefore = engine.getAnalyser();

    await engine.ensureContext();
    const createdAfterEnsure = created;
    const analyserAfter = engine.getAnalyser();
    const analyserFft = analyserAfter ? analyserAfter.fftSize : 0;
    const analyserBins = analyserAfter ? analyserAfter.frequencyBinCount : 0;

    let thrown = '';
    try {
      await Promise.all(
        Array.from({ length: 10 }, (_, index) => engine.play(STARTER_PRESETS[index % STARTER_PRESETS.length].patch)),
      );
    } catch (error) {
      thrown = error instanceof Error ? error.message : String(error);
    }
    const voicesAfter = (engine as any).voices.length;
    const createdAfterPlays = created;

    engine.dispose();
    const analyserAfterDispose = engine.getAnalyser();
    const voicesAfterDispose = (engine as any).voices.length;

    await engine.play(DEFAULT_PATCH);
    const createdAfterRestart = created;
    engine.dispose();

    return {
      createdAfterImport,
      createdAfterConstruct,
      analyserBefore,
      createdAfterEnsure,
      hasAnalyser: analyserAfter !== null,
      analyserFft,
      analyserBins,
      thrown,
      voicesAfter,
      createdAfterPlays,
      analyserAfterDispose,
      voicesAfterDispose,
      createdAfterRestart,
    };
  });

  expect(result.createdAfterImport).toBe(0);
  expect(result.createdAfterConstruct).toBe(0);
  expect(result.analyserBefore).toBeNull();
  expect(result.createdAfterEnsure).toBe(1);
  expect(result.hasAnalyser).toBe(true);
  expect(result.analyserFft).toBe(2048);
  expect(result.analyserBins).toBeGreaterThan(0);
  expect(result.thrown).toBe('');
  expect(result.voicesAfter).toBeLessThanOrEqual(6);
  expect(result.createdAfterPlays).toBe(1);
  expect(result.analyserAfterDispose).toBeNull();
  expect(result.voicesAfterDispose).toBe(0);
  expect(result.createdAfterRestart).toBe(2);
});

test('mutatePatch keeps 60 deterministic runs in safe ranges and audible', async ({ page }) => {
  test.setTimeout(60_000);
  const result = await page.evaluate(async () => {
    const load = (path: string): Promise<any> => import(/* @vite-ignore */ path);
    const mutateModule = await load('/src/audio/mutate.ts');
    const engine = await load('/src/audio/engine.ts');
    const { STARTER_PRESETS } = await load('/src/audio/presets.ts');

    let state = 0x1234abcd;
    const rng = () => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return state / 4294967296;
    };

    const waves = ['sine', 'triangle', 'square', 'sawtooth'];
    const filters = ['lowpass', 'highpass', 'bandpass'];
    const inRange = (value: number, min: number, max: number) =>
      typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;

    const violations: string[] = [];
    const renders: Array<{ index: number; peakDb: number; durationMs: number }> = [];
    let current = STARTER_PRESETS[0].patch;

    for (let i = 0; i < 60; i += 1) {
      current = mutateModule.mutatePatch(current, rng);
      const p = current;
      const checks: Array<[string, boolean]> = [
        ['version', p.version === 1],
        ['name', typeof p.name === 'string' && p.name.length >= 1 && p.name.length <= 40],
        ['name variant', p.name.endsWith(' variant') || p.name.length === 40],
        ['wave', waves.includes(p.osc.wave)],
        ['filter', filters.includes(p.filter.type)],
        ['freq', inRange(p.pitch.freq, 110, 2200)],
        ['drop', inRange(p.pitch.dropSemitones, -18, 4)],
        ['time', inRange(p.pitch.timeMs, 2, 30)],
        ['noise level', inRange(p.noise.level, 0.02, 0.4)],
        ['noise decay', inRange(p.noise.decayMs, 10, 160)],
        ['cutoff', inRange(p.filter.cutoff, 500, 8000)],
        ['q', inRange(p.filter.q, 0.3, 6)],
        ['attack', inRange(p.amp.attackMs, 1, 12)],
        ['decay', inRange(p.amp.decayMs, 30, 240)],
        ['release', inRange(p.amp.releaseMs, 20, 140)],
        ['length', inRange(p.lengthMs, 60, 500)],
        ['length fits envelope', p.lengthMs >= p.amp.attackMs + p.amp.decayMs + p.amp.releaseMs + 10 - 1e-6],
        ['gain', inRange(p.gain, 0.2, 0.45)],
        ['seed', Number.isInteger(p.seed) && p.seed >= 1 && p.seed <= 2147483647],
      ];
      for (const [label, ok] of checks) {
        if (!ok) {
          violations.push(`${i}:${label}`);
        }
      }
      const render = await engine.renderPatch(p);
      renders.push({ index: i, peakDb: render.peakDb, durationMs: render.durationMs });
    }

    const clampedHostile = mutateModule.mutatePatch({ lengthMs: -5, pitch: { freq: Number.NaN } }, rng);

    return {
      violations,
      renders,
      hostileFreq: clampedHostile.pitch.freq,
      hostileLength: clampedHostile.lengthMs,
      allAudible: renders.every((row) => Number.isFinite(row.peakDb) && row.peakDb > -40 && row.peakDb <= 0),
      durationsValid: renders.every((row) => row.durationMs > 0 && row.durationMs <= 650),
    };
  });

  expect(result.violations).toEqual([]);
  expect(result.renders).toHaveLength(60);
  expect(result.allAudible).toBe(true);
  expect(result.durationsValid).toBe(true);
  expect(result.hostileFreq).toBeGreaterThanOrEqual(80);
  expect(result.hostileLength).toBeGreaterThanOrEqual(40);
});

test('TockEngine prime creates one context without scheduling sound and reuses it', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const load = (path: string): Promise<any> => import(/* @vite-ignore */ path);
    const Original = window.AudioContext;
    let created = 0;
    let oscillators = 0;
    let bufferSources = 0;
    class TrackedContext extends Original {
      constructor() {
        super();
        created += 1;
      }
      createOscillator() {
        oscillators += 1;
        return super.createOscillator();
      }
      createBufferSource() {
        bufferSources += 1;
        return super.createBufferSource();
      }
    }
    (window as any).AudioContext = TrackedContext;

    const engineModule = await load('/src/audio/engine.ts');
    const { DEFAULT_PATCH } = await load('/src/audio/presets.ts');
    const engine = new engineModule.TockEngine();
    const createdBeforePrime = created;

    engine.prime();
    engine.prime();
    await new Promise((resolve) => setTimeout(resolve, 20));
    const afterPrime = {
      created,
      oscillators,
      bufferSources,
      voices: (engine as any).voices.length,
      analyser: engine.getAnalyser(),
    };

    await engine.play(DEFAULT_PATCH);
    const afterPlay = {
      created,
      oscillators,
      bufferSources,
      voices: (engine as any).voices.length,
    };

    engine.dispose();
    engine.dispose();
    const afterDispose = { analyser: engine.getAnalyser(), voices: (engine as any).voices.length };
    (window as any).AudioContext = Original;

    return {
      createdBeforePrime,
      afterPrime: {
        created: afterPrime.created,
        oscillators: afterPrime.oscillators,
        bufferSources: afterPrime.bufferSources,
        voices: afterPrime.voices,
        hasAnalyser: afterPrime.analyser !== null,
      },
      afterPlay,
      afterDispose,
    };
  });

  expect(result.createdBeforePrime).toBe(0);
  expect(result.afterPrime).toEqual({
    created: 1,
    oscillators: 0,
    bufferSources: 0,
    voices: 0,
    hasAnalyser: true,
  });
  expect(result.afterPlay.created).toBe(1);
  expect(result.afterPlay.oscillators).toBe(1);
  expect(result.afterPlay.bufferSources).toBe(1);
  expect(result.afterPlay.voices).toBeGreaterThanOrEqual(1);
  expect(result.afterDispose).toEqual({ analyser: null, voices: 0 });
});

test('TockEngine monitor gain applies before and after context creation without muting scope or renders', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const load = (path: string): Promise<any> => import(/* @vite-ignore */ path);
    const engineModule = await load('/src/audio/engine.ts');
    const { DEFAULT_PATCH } = await load('/src/audio/presets.ts');
    const engine = new engineModule.TockEngine();

    engine.setMonitor(5, false);
    engine.setMonitor(Number.NaN, false);
    const storedFallback = { volume: (engine as any).monitorVolume, muted: (engine as any).monitorMuted };

    const engine2 = new engineModule.TockEngine();
    engine2.setMonitor(0.4, false);
    const beforeContext = { previewGain: (engine2 as any).previewGain, volume: (engine2 as any).monitorVolume };
    await engine2.ensureContext();
    const gainBefore = (engine2 as any).previewGain.gain.value;
    const analyser = engine2.getAnalyser();
    const fft = analyser ? analyser.fftSize : 0;

    engine2.setMonitor(0.25, true);
    const gainMuted = (engine2 as any).previewGain.gain.value;
    const analyserWhileMuted = engine2.getAnalyser() !== null;
    await engine2.play(DEFAULT_PATCH);
    const voicesMuted = (engine2 as any).voices.length;
    const render = await engineModule.renderPatch(DEFAULT_PATCH);
    const peakWhileMuted = render.peakDb;

    engine2.setMonitor(-3, false);
    const gainClampedLow = (engine2 as any).previewGain.gain.value;
    engine2.setMonitor(0.6, false);
    const gainUpdated = (engine2 as any).previewGain.gain.value;
    engine2.setMonitor(2, false);
    const gainClampedHigh = (engine2 as any).previewGain.gain.value;

    engine2.dispose();
    const afterDispose = {
      analyser: engine2.getAnalyser(),
      previewGain: (engine2 as any).previewGain,
    };
    engine.dispose();

    return {
      storedFallback,
      beforeContext: { previewGainIsNull: beforeContext.previewGain === null, volume: beforeContext.volume },
      gainBefore,
      fft,
      gainMuted,
      analyserWhileMuted,
      voicesMuted,
      peakWhileMuted,
      gainClampedLow,
      gainUpdated,
      gainClampedHigh,
      afterDispose,
    };
  });

  expect(result.storedFallback).toEqual({ volume: 1, muted: false });
  expect(result.beforeContext).toEqual({ previewGainIsNull: true, volume: 0.4 });
  expect(result.gainBefore).toBeCloseTo(0.4, 5);
  expect(result.fft).toBe(2048);
  expect(result.gainMuted).toBe(0);
  expect(result.analyserWhileMuted).toBe(true);
  expect(result.voicesMuted).toBeGreaterThanOrEqual(1);
  expect(result.peakWhileMuted).toBeLessThanOrEqual(-5.5);
  expect(result.peakWhileMuted).toBeGreaterThan(-24);
  expect(result.gainClampedLow).toBe(0);
  expect(result.gainUpdated).toBeCloseTo(0.6, 5);
  expect(result.gainClampedHigh).toBe(1);
  expect(result.afterDispose).toEqual({ analyser: null, previewGain: null });
});

test('TockEngine resumes interrupted and suspended contexts and replaces closed ones', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const load = (path: string): Promise<any> => import(/* @vite-ignore */ path);
    const Original = window.AudioContext;
    const instances: any[] = [];
    class FakeParam {
      value = 1;
      setValueAtTime(value: number) {
        this.value = value;
      }
      cancelScheduledValues() {}
    }
    class FakeNode {
      connect() {
        return this;
      }
      disconnect() {}
    }
    class FakeContext {
      state = 'interrupted';
      currentTime = 0;
      destination = new FakeNode();
      resumeCalls = 0;
      constructor() {
        instances.push(this);
      }
      createAnalyser() {
        const node = new FakeNode() as any;
        node.fftSize = 0;
        return node;
      }
      createGain() {
        const node = new FakeNode() as any;
        node.gain = new FakeParam();
        return node;
      }
      resume() {
        this.resumeCalls += 1;
        this.state = 'running';
        return Promise.resolve();
      }
      close() {
        return Promise.resolve();
      }
    }
    (window as any).AudioContext = FakeContext;

    const engineModule = await load('/src/audio/engine.ts');
    const engine = new engineModule.TockEngine();
    await engine.ensureContext();
    const afterCreate = { count: instances.length, resumeCalls: instances[0].resumeCalls, state: instances[0].state };

    instances[0].state = 'interrupted';
    await engine.ensureContext();
    const afterInterrupted = { count: instances.length, resumeCalls: instances[0].resumeCalls, state: instances[0].state };

    instances[0].state = 'suspended';
    await engine.ensureContext();
    const afterSuspended = { count: instances.length, resumeCalls: instances[0].resumeCalls, state: instances[0].state };

    instances[0].state = 'closed';
    await engine.ensureContext();
    const afterClosed = { count: instances.length, ctxMatchesSecond: (engine as any).ctx === instances[1] };

    engine.prime();
    const afterPrimeExisting = { count: instances.length, resumeCalls: instances[1].resumeCalls };

    engine.dispose();
    engine.dispose();
    (window as any).AudioContext = Original;
    return { afterCreate, afterInterrupted, afterSuspended, afterClosed, afterPrimeExisting };
  });

  expect(result.afterCreate).toEqual({ count: 1, resumeCalls: 1, state: 'running' });
  expect(result.afterInterrupted).toEqual({ count: 1, resumeCalls: 2, state: 'running' });
  expect(result.afterSuspended).toEqual({ count: 1, resumeCalls: 3, state: 'running' });
  expect(result.afterClosed).toEqual({ count: 2, ctxMatchesSecond: true });
  expect(result.afterPrimeExisting.count).toBe(2);
});
