import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  EXPORT_FORMATS,
  generateAgentPrompt,
  generateAutoWireHelper,
  generateExportText,
  generatePatchJson,
  generateTsSnippet,
  generateVanillaHelper,
  type ExportFormat,
} from '../src/audio/snippet';
import { STARTER_PRESETS, getStarter } from '../src/audio/presets';
import { clampPatch, type TockPatch } from '../src/audio/patch';

const tmpDir = join(process.cwd(), '.ai', 'tmp');

test.beforeAll(() => {
  mkdirSync(tmpDir, { recursive: true });
});

function nonEmptyLines(source: string): string[] {
  return source.split('\n').filter((line) => line.trim().length > 0);
}

function compileSnippet(filePath: string): { status: number | null; output: string } {
  // Run outside the project tree so the root tsconfig is not loaded while
  // still using the exact flags from the task brief with the local compiler.
  const tsc = join(process.cwd(), 'node_modules', '.bin', 'tsc');
  const result = spawnSync(
    tsc,
    [
      '--strict',
      '--noEmit',
      '--target',
      'ES2022',
      '--module',
      'ESNext',
      '--moduleResolution',
      'Bundler',
      '--lib',
      'ES2022,DOM',
      filePath,
    ],
    { cwd: tmpdir(), encoding: 'utf8' },
  );
  return {
    status: result.status,
    output: `${result.stdout ?? ''}${result.stderr ?? ''}`.trim(),
  };
}

function generatorFor(patch: TockPatch, format: ExportFormat): string {
  switch (format) {
    case 'vanilla':
      return generateVanillaHelper(patch);
    case 'autowire':
      return generateAutoWireHelper(patch);
    case 'agent':
      return generateAgentPrompt(patch);
    case 'json':
      return generatePatchJson(patch);
    case 'function':
      return generateTsSnippet(patch);
  }
}

function firstTsBlock(text: string): string {
  const match = text.match(/```ts\n([\s\S]*?)\n```/);
  expect(match, 'fenced ts block').not.toBeNull();
  return match?.[1] ?? '';
}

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

test('every starter preset generates a strict, self-contained 15 to 22 line snippet', async () => {
  test.setTimeout(240_000);
  expect(STARTER_PRESETS).toHaveLength(16);

  const snippets: string[] = [];

  for (const preset of STARTER_PRESETS) {
    const snippet = generateTsSnippet(preset.patch);
    snippets.push(snippet);

    const lines = nonEmptyLines(snippet);

    expect(snippet).not.toContain('import ');
    expect(snippet).not.toMatch(/^\s*import\s/m);
    expect(snippet).toContain('export function playTock(');
    expect(snippet).toContain('ctx: AudioContext');
    expect(snippet).toContain('ctx.createBufferSource()');
    expect(snippet).toContain('ctx.createOscillator()');
    expect(snippet).toContain('ctx.createBiquadFilter()');
    expect(snippet).toContain('ctx.destination');
    expect(snippet).not.toMatch(/NaN|Infinity|undefined/);
    expect(lines.length).toBeGreaterThanOrEqual(15);
    expect(lines.length).toBeLessThanOrEqual(22);

    expect(snippet).toContain(String(preset.patch.pitch.freq));
    expect(snippet).toContain(String(preset.patch.filter.cutoff));
    expect(snippet).toContain(String(preset.patch.seed));
    expect(snippet).toContain(`'${preset.patch.osc.wave}'`);
    expect(snippet).toContain(`'${preset.patch.filter.type}'`);

    const filePath = join(tmpDir, `${preset.id}.ts`);
    writeFileSync(filePath, `${snippet}\n`, 'utf8');
    const compiled = compileSnippet(filePath);
    expect(compiled.status, `${preset.id}: ${compiled.output}`).toBe(0);
    expect(compiled.output).toBe('');
  }

  expect(new Set(snippets).size).toBe(16);
});

test('snippet generator clamps out-of-range patch values before printing', async () => {
  const snippet = generateTsSnippet(hostile);
  expect(snippet).not.toMatch(/NaN|Infinity|undefined|99999|9999|999/);
  expect(snippet).toContain('2800');
  expect(snippet).toContain('12000');
  expect(snippet).toContain('when + 0.6 + 0.02');
  expect(snippet).toContain('setValueAtTime(0.5, when)');
  expect(snippet).toContain('let s = 1 >>> 0;');
  expect(nonEmptyLines(snippet).length).toBeLessThanOrEqual(22);

  const filePath = join(tmpDir, 'hostile.ts');
  writeFileSync(filePath, `${snippet}\n`, 'utf8');
  const compiled = compileSnippet(filePath);
  expect(compiled.status, `hostile: ${compiled.output}`).toBe(0);
  expect(compiled.output).toBe('');
});

test('all export formats compile strict and JSON matches the clamped patch', async () => {
  test.setTimeout(240_000);
  expect(EXPORT_FORMATS.map((format) => format.id)).toEqual(['function', 'vanilla', 'autowire', 'agent', 'json']);
  expect(EXPORT_FORMATS.map((format) => format.label)).toEqual([
    'Function',
    'Vanilla helper',
    'Auto-wire',
    'Agent prompt',
    'JSON',
  ]);

  const cases: Array<{ id: string; patch: TockPatch }> = [];
  for (const id of ['soft-tap', 'success-chime', 'error-thud']) {
    const preset = getStarter(id);
    expect(preset, id).toBeDefined();
    if (preset) {
      cases.push({ id, patch: preset.patch });
    }
  }
  cases.push({ id: 'hostile', patch: hostile });

  for (const item of cases) {
    const clamped = clampPatch(item.patch);
    for (const format of EXPORT_FORMATS) {
      const text = generateExportText(item.patch, format.id);
      expect(text).toBe(generatorFor(item.patch, format.id));
      const checkedSource = format.id === 'agent' ? firstTsBlock(text) : text;
      expect(checkedSource).not.toContain('import ');
      expect(checkedSource).not.toMatch(/^\s*import\s/m);
      expect(text).not.toMatch(/NaN|Infinity|undefined/);

      if (format.id === 'json') {
        const parsed = JSON.parse(text) as TockPatch;
        expect(parsed).toEqual(clamped);
        expect(parsed.version).toBe(1);
        expect(parsed.name).toBe(clamped.name);
        continue;
      }

      if (format.id === 'function') {
        expect(text).toContain('export function playTock(');
      } else if (format.id === 'vanilla') {
        expect(text).toContain('export async function unlockTock(');
        expect(text).toContain('export async function playTockNow(');
        expect(nonEmptyLines(text).length).toBeLessThanOrEqual(48);
      } else if (format.id === 'autowire') {
        expect(text).toContain('export async function unlockTock(');
        expect(text).toContain('export async function playTockNow(');
        expect(text).toContain('export function bindTock(');
        expect(nonEmptyLines(text).length).toBeLessThanOrEqual(65);
      } else {
        expect(text).toContain('export function bindTock(');
        expect(text).toContain('data-tock');
        expect(text).toContain('useEffect');
        expect(text).toContain('not every click');
        expect(text).toContain('hover');
        expect(text).toContain('gesture');
        expect(text).toContain('mute');
      }

      const filePath = join(tmpDir, `${item.id}-${format.id}.ts`);
      writeFileSync(filePath, `${checkedSource}\n`, 'utf8');
      const compiled = compileSnippet(filePath);
      expect(compiled.status, `${item.id}-${format.id}: ${compiled.output}`).toBe(0);
      expect(compiled.output).toBe('');
    }
  }
});


test('agent prompt includes starter metadata, usage, and wiring guardrails', async () => {
  for (const id of ['soft-tap', 'error-thud']) {
    const preset = getStarter(id);
    expect(preset, id).toBeDefined();
    if (!preset) {
      continue;
    }
    const prompt = generateAgentPrompt(preset.patch);
    expect(prompt).toContain(preset.patch.name);
    expect(prompt).toContain(`Sound: ${preset.patch.name} (${Math.round(preset.patch.lengthMs)} ms)`);
    expect(prompt).toContain(`Category: ${preset.category}`);
    expect(prompt).toContain(`Use it for: ${preset.useWhen}`);
    expect(prompt).toContain('export function bindTock(');
    expect(prompt).toContain('data-tock');
    expect(prompt).toContain('<button type="button" data-tock>Save</button>');
    expect(prompt).toContain("import { bindTock } from './tock';");
    expect(prompt).toContain('const unbind = bindTock();');
    expect(prompt).toContain('useEffect(() => bindTock(), [])');
    expect(prompt).toContain('not every click');
    expect(prompt).toContain('hover');
    expect(prompt).toContain('typing');
    expect(prompt).toContain('scrolling');
    expect(prompt).toContain('streamed token');
    expect(prompt).toContain('gesture');
    expect(prompt).toContain('mute');
    expect(prompt).toContain('framework or runtime dependency');
    expect(prompt).toContain('console for errors');
    expect(prompt).not.toContain('\u2014');
    expect(generateExportText(preset.patch, 'agent')).toBe(prompt);
  }
});

test('agent prompt clamps custom patches and embeds a strict-compiling helper', async () => {
  const softTap = getStarter('soft-tap');
  expect(softTap).toBeDefined();
  const custom = {
    ...softTap!.patch,
    name: '  Launch   Cue  ',
    lengthMs: 99999,
    gain: 99,
  } as unknown as TockPatch;
  const clamped = clampPatch(custom);
  const prompt = generateAgentPrompt(custom);

  expect(clamped.name).toBe('Launch Cue');
  expect(prompt).toContain('Task: add the "Launch Cue" sound');
  expect(prompt).toContain('Sound: Launch Cue (600 ms)');
  expect(prompt).toContain('Category: custom');
  expect(prompt).toContain('Use it for: Use for a short interface cue that supports the action on screen.');
  expect(prompt).not.toContain('99999');
  expect(prompt).not.toContain(softTap!.useWhen);

  const helper = firstTsBlock(prompt);
  expect(helper).toBe(generateAutoWireHelper(custom));
  expect(helper).toContain('0.5 * v');

  const filePath = join(tmpDir, 'custom-agent-helper.ts');
  writeFileSync(filePath, `${helper}\n`, 'utf8');
  const compiled = compileSnippet(filePath);
  expect(compiled.status, `custom-agent-helper: ${compiled.output}`).toBe(0);
  expect(compiled.output).toBe('');
});
