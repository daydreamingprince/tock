import type { TockPatch } from './patch';

const SILENCE_DB = -60;
const TAIL_MS = 5;
const MAX_LENGTH_MS = 650;
const FLOOR = 0.0001;

export function computePeakDb(samples: Float32Array): number {
  if (samples.length === 0) {
    return -Infinity;
  }
  let peak = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const value = Math.abs(samples[i] ?? 0);
    if (value > peak) {
      peak = value;
    }
  }
  if (peak <= 0) {
    return -Infinity;
  }
  return 20 * Math.log10(peak);
}

export function trimSamples(samples: Float32Array, sampleRate: number): Float32Array {
  if (samples.length === 0 || sampleRate <= 0) {
    return new Float32Array(0);
  }
  const threshold = 10 ** (SILENCE_DB / 20);
  let last = -1;
  for (let i = samples.length - 1; i >= 0; i -= 1) {
    if (Math.abs(samples[i] ?? 0) > threshold) {
      last = i;
      break;
    }
  }
  if (last === -1) {
    return new Float32Array(0);
  }
  const tail = Math.ceil((TAIL_MS / 1000) * sampleRate);
  const cap = Math.ceil((MAX_LENGTH_MS / 1000) * sampleRate);
  const end = Math.min(samples.length, last + 1 + tail, cap);
  return samples.slice(0, end);
}

// Shared amplitude curve used by the engine and the idle scope preview.
// Attack ramps linearly from near silence to 1, decay falls exponentially to
// the floor, and release ramps linearly to exact zero at lengthMs.
export function envelopeValueAt(timeMs: number, patch: TockPatch): number {
  const lengthMs = patch.lengthMs;
  if (timeMs <= 0) {
    return 0;
  }
  if (timeMs >= lengthMs) {
    return 0;
  }
  const attackMs = Math.min(patch.amp.attackMs, lengthMs);
  const releaseStartMs = Math.max(attackMs, lengthMs - patch.amp.releaseMs);
  const decayEndMs = Math.max(attackMs, Math.min(attackMs + patch.amp.decayMs, releaseStartMs));

  if (timeMs <= attackMs) {
    return attackMs > 0 ? timeMs / attackMs : 1;
  }
  if (timeMs <= decayEndMs) {
    if (decayEndMs <= attackMs) {
      return 1;
    }
    const progress = (timeMs - attackMs) / (decayEndMs - attackMs);
    return FLOOR * (1 / FLOOR) ** (1 - progress);
  }
  if (timeMs <= releaseStartMs) {
    return FLOOR;
  }
  const releaseSpan = lengthMs - releaseStartMs;
  if (releaseSpan <= 0) {
    return 0;
  }
  return FLOOR * ((lengthMs - timeMs) / releaseSpan);
}

export function computeEnvelope(patch: TockPatch, sampleCount: number): Float32Array {
  const count = Math.max(0, Math.floor(sampleCount));
  const preview = new Float32Array(count);
  if (count === 0) {
    return preview;
  }
  const lengthMs = Math.max(1, patch.lengthMs);
  for (let i = 0; i < count; i += 1) {
    const timeMs = count === 1 ? 0 : (i / (count - 1)) * lengthMs;
    preview[i] = Math.min(1, Math.max(0, envelopeValueAt(timeMs, patch)));
  }
  return preview;
}
