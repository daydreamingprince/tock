import { clampPatch, PATCH_LIMITS, type FilterType, type TockPatch, type Waveform } from './patch';

const WAVEFORMS: readonly Waveform[] = ['sine', 'triangle', 'square', 'sawtooth'];
const FILTER_TYPES: readonly FilterType[] = ['lowpass', 'highpass', 'bandpass'];

function unit(rng: () => number): number {
  const value = rng();
  if (!Number.isFinite(value)) {
    return 0.5;
  }
  return Math.min(0.999999, Math.max(0, value));
}

function uniform(rng: () => number, min: number, max: number): number {
  return min + unit(rng) * (max - min);
}

function logUniform(rng: () => number, min: number, max: number): number {
  return min * (max / min) ** unit(rng);
}

function pickDifferent<T>(rng: () => number, options: readonly T[], current: T): T {
  const start = Math.floor(unit(rng) * options.length) % options.length;
  const first = options[start] ?? options[0] ?? current;
  if (first !== current || options.length < 2) {
    return first;
  }
  return options[(start + 1) % options.length] ?? first;
}

export function mutatePatch(patch: TockPatch, rng: () => number = Math.random): TockPatch {
  const base = clampPatch(patch);

  const wave = pickDifferent(rng, WAVEFORMS, base.osc.wave);

  const freq = logUniform(rng, 110, 2200);
  const filterOptions = freq < 600 ? (['lowpass'] as const) : FILTER_TYPES;
  const filterType = pickDifferent(rng, filterOptions, base.filter.type);
  const dropSemitones = uniform(rng, -18, 4);
  const timeMs = uniform(rng, 2, 30);
  const noiseLevel = uniform(rng, 0.02, 0.4);
  const noiseDecayMs = uniform(rng, 10, 160);
  const rawCutoff = logUniform(rng, 500, 8000);
  // Keep the filter centered where the oscillator and noise stay audible.
  let cutoff = rawCutoff;
  if (filterType === 'lowpass') {
    cutoff = Math.max(rawCutoff, Math.min(8000, freq * 1.6));
  } else if (filterType === 'highpass') {
    cutoff = Math.min(rawCutoff, Math.max(500, freq * 0.85));
  } else {
    cutoff = freq * 2 ** uniform(rng, -0.35, 0.35);
  }
  cutoff = Math.min(8000, Math.max(500, cutoff));
  const q = uniform(rng, 0.3, 6);
  const attackMs = uniform(rng, 1, 12);
  const decayMs = uniform(rng, 30, 240);
  const releaseMs = uniform(rng, 20, 140);
  const gain = uniform(rng, 0.2, 0.45);

  const minLength = attackMs + decayMs + releaseMs + 10;
  let lengthMs = uniform(rng, 60, 500);
  if (lengthMs < minLength) {
    lengthMs = minLength;
  }
  if (lengthMs > 500) {
    lengthMs = 500;
  }

  const seed = Math.floor(uniform(rng, PATCH_LIMITS.seed.min, PATCH_LIMITS.seed.max + 1));
  const oldName = base.name.trim() || 'Patch';
  const candidate = `${oldName} variant`;
  const name = candidate.length > PATCH_LIMITS.nameLength.max ? candidate.slice(0, PATCH_LIMITS.nameLength.max) : candidate;

  return clampPatch({
    version: 1,
    name: name || 'Mutated patch',
    osc: { wave, level: Math.max(0.7, base.osc.level) },
    noise: { level: noiseLevel, decayMs: noiseDecayMs },
    pitch: { freq, dropSemitones, timeMs },
    filter: { type: filterType, cutoff, q },
    amp: { attackMs, decayMs, releaseMs },
    lengthMs,
    gain,
    seed: seed >= PATCH_LIMITS.seed.min ? seed : PATCH_LIMITS.seed.min,
  });
}
