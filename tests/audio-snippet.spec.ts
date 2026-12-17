import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { generateTsSnippet } from '../src/audio/snippet';
import { STARTER_PRESETS } from '../src/audio/presets';
import type { TockPatch } from '../src/audio/patch';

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

test('every starter preset generates a strict, self-contained 15 to 22 line snippet', async () => {
  test.setTimeout(180_000);
  expect(STARTER_PRESETS).toHaveLength(8);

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

  expect(new Set(snippets).size).toBe(8);
});

test('snippet generator clamps out-of-range patch values before printing', async () => {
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
