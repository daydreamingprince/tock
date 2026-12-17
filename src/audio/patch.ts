export type Waveform = 'sine' | 'triangle' | 'square' | 'sawtooth';

export type FilterType = 'lowpass' | 'highpass' | 'bandpass';

export interface TockPatch {
  version: 1;
  name: string;
  osc: { wave: Waveform; level: number };
  noise: { level: number; decayMs: number };
  pitch: { freq: number; dropSemitones: number; timeMs: number };
  filter: { type: FilterType; cutoff: number; q: number };
  amp: { attackMs: number; decayMs: number; releaseMs: number };
  lengthMs: number;
  gain: number;
  seed: number;
}

export const PATCH_LIMITS = {
  lengthMs: { min: 40, max: 600 },
  freq: { min: 80, max: 2800 },
  dropSemitones: { min: -24, max: 12 },
  timeMs: { min: 1, max: 80 },
  oscLevel: { min: 0, max: 1 },
  noiseLevel: { min: 0, max: 1 },
  noiseDecayMs: { min: 5, max: 180 },
  cutoff: { min: 120, max: 12000 },
  q: { min: 0.1, max: 10 },
  attackMs: { min: 1, max: 20 },
  decayMs: { min: 20, max: 400 },
  releaseMs: { min: 10, max: 180 },
  gain: { min: 0.1, max: 0.5 },
  seed: { min: 1, max: 2147483647 },
  nameLength: { min: 1, max: 40 },
} as const;

const WAVEFORMS: readonly Waveform[] = ['sine', 'triangle', 'square', 'sawtooth'];
const FILTER_TYPES: readonly FilterType[] = ['lowpass', 'highpass', 'bandpass'];

const FALLBACK_NAME = 'Untitled patch';
const DEFAULT_NAME = 'Soft Tap';

const DEFAULTS = {
  wave: 'triangle' as Waveform,
  oscLevel: 0.55,
  noiseLevel: 0.35,
  noiseDecayMs: 42,
  freq: 420,
  dropSemitones: -6,
  timeMs: 18,
  filterType: 'lowpass' as FilterType,
  cutoff: 3600,
  q: 1.2,
  attackMs: 2,
  decayMs: 90,
  releaseMs: 40,
  lengthMs: 140,
  gain: 0.32,
  seed: 20261217,
} as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readField(source: unknown, key: string): unknown {
  if (!isRecord(source)) {
    return undefined;
  }
  return source[key];
}

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  const parsed = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
  if (!Number.isFinite(parsed)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, parsed));
}

function readEnum<T extends string>(value: unknown, options: readonly T[], fallback: T): T {
  return typeof value === 'string' && (options as readonly string[]).includes(value) ? (value as T) : fallback;
}

function sanitizeName(value: unknown): string {
  const fallback = DEFAULT_NAME;
  const raw = typeof value === 'string' ? value : '';
  const trimmed = raw.replace(/\s+/g, ' ').trim().slice(0, PATCH_LIMITS.nameLength.max);
  return trimmed.length >= PATCH_LIMITS.nameLength.min ? trimmed : fallback;
}

export function clampPatch(input: unknown): TockPatch {
  const oscSource = readField(input, 'osc');
  const noiseSource = readField(input, 'noise');
  const pitchSource = readField(input, 'pitch');
  const filterSource = readField(input, 'filter');
  const ampSource = readField(input, 'amp');

  const wave = readEnum(readField(oscSource, 'wave'), WAVEFORMS, DEFAULTS.wave);
  let oscLevel = clampNumber(readField(oscSource, 'level'), PATCH_LIMITS.oscLevel.min, PATCH_LIMITS.oscLevel.max, DEFAULTS.oscLevel);
  let noiseLevel = clampNumber(readField(noiseSource, 'level'), PATCH_LIMITS.noiseLevel.min, PATCH_LIMITS.noiseLevel.max, DEFAULTS.noiseLevel);

  // Keep at least one audible source so a hostile patch can never stay silent.
  if (oscLevel < 0.02 && noiseLevel < 0.02) {
    oscLevel = 0.05;
  }

  const seedRaw = clampNumber(readField(input, 'seed'), PATCH_LIMITS.seed.min, PATCH_LIMITS.seed.max, DEFAULTS.seed);

  const normalizedInput = typeof readField(input, 'name') === 'string' ? readField(input, 'name') : DEFAULT_NAME;

  return {
    version: 1,
    name: sanitizeName(normalizedInput),
    osc: {
      wave,
      level: oscLevel,
    },
    noise: {
      level: noiseLevel,
      decayMs: clampNumber(readField(noiseSource, 'decayMs'), PATCH_LIMITS.noiseDecayMs.min, PATCH_LIMITS.noiseDecayMs.max, DEFAULTS.noiseDecayMs),
    },
    pitch: {
      freq: clampNumber(readField(pitchSource, 'freq'), PATCH_LIMITS.freq.min, PATCH_LIMITS.freq.max, DEFAULTS.freq),
      dropSemitones: clampNumber(
        readField(pitchSource, 'dropSemitones'),
        PATCH_LIMITS.dropSemitones.min,
        PATCH_LIMITS.dropSemitones.max,
        DEFAULTS.dropSemitones,
      ),
      timeMs: clampNumber(readField(pitchSource, 'timeMs'), PATCH_LIMITS.timeMs.min, PATCH_LIMITS.timeMs.max, DEFAULTS.timeMs),
    },
    filter: {
      type: readEnum(readField(filterSource, 'type'), FILTER_TYPES, DEFAULTS.filterType),
      cutoff: clampNumber(readField(filterSource, 'cutoff'), PATCH_LIMITS.cutoff.min, PATCH_LIMITS.cutoff.max, DEFAULTS.cutoff),
      q: clampNumber(readField(filterSource, 'q'), PATCH_LIMITS.q.min, PATCH_LIMITS.q.max, DEFAULTS.q),
    },
    amp: {
      attackMs: clampNumber(readField(ampSource, 'attackMs'), PATCH_LIMITS.attackMs.min, PATCH_LIMITS.attackMs.max, DEFAULTS.attackMs),
      decayMs: clampNumber(readField(ampSource, 'decayMs'), PATCH_LIMITS.decayMs.min, PATCH_LIMITS.decayMs.max, DEFAULTS.decayMs),
      releaseMs: clampNumber(readField(ampSource, 'releaseMs'), PATCH_LIMITS.releaseMs.min, PATCH_LIMITS.releaseMs.max, DEFAULTS.releaseMs),
    },
    lengthMs: clampNumber(readField(input, 'lengthMs'), PATCH_LIMITS.lengthMs.min, PATCH_LIMITS.lengthMs.max, DEFAULTS.lengthMs),
    gain: clampNumber(readField(input, 'gain'), PATCH_LIMITS.gain.min, PATCH_LIMITS.gain.max, DEFAULTS.gain),
    seed: Math.round(seedRaw),
  };
}

const BASE64URL_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

function bytesToBase64Url(bytes: Uint8Array): string {
  let output = '';
  let index = 0;

  while (index < bytes.length) {
    const byte1 = bytes[index++] ?? 0;
    const hasByte2 = index < bytes.length;
    const byte2 = hasByte2 ? bytes[index++] ?? 0 : 0;
    const hasByte3 = index < bytes.length;
    const byte3 = hasByte3 ? bytes[index++] ?? 0 : 0;

    output += BASE64URL_ALPHABET[byte1 >> 2];
    output += BASE64URL_ALPHABET[((byte1 & 0x03) << 4) | (byte2 >> 4)];
    if (hasByte2) {
      output += BASE64URL_ALPHABET[((byte2 & 0x0f) << 2) | (byte3 >> 6)];
    }
    if (hasByte3) {
      output += BASE64URL_ALPHABET[byte3 & 0x3f];
    }
  }

  return output;
}

function base64UrlToBytes(token: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]*$/.test(token)) {
    return null;
  }
  if (token.length % 4 === 1) {
    return null;
  }

  const lookup = new Map<string, number>();
  for (let i = 0; i < BASE64URL_ALPHABET.length; i += 1) {
    lookup.set(BASE64URL_ALPHABET[i] ?? '', i);
  }

  const bytes: number[] = [];
  let buffer = 0;
  let bits = 0;

  for (const char of token) {
    const value = lookup.get(char);
    if (value === undefined) {
      return null;
    }
    buffer = (buffer << 6) | value;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((buffer >> bits) & 0xff);
    }
  }

  return new Uint8Array(bytes);
}

export function encodePatch(patch: TockPatch): string {
  const normalized = clampPatch(patch);
  const json = JSON.stringify(normalized);
  const bytes = new TextEncoder().encode(json);
  return bytesToBase64Url(bytes);
}

export function decodePatch(token: string): TockPatch | null {
  if (typeof token !== 'string' || token.length === 0) {
    return null;
  }
  const bytes = base64UrlToBytes(token.trim());
  if (!bytes || bytes.length === 0) {
    return null;
  }
  try {
    const json = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    const parsed: unknown = JSON.parse(json);
    if (!isRecord(parsed)) {
      return null;
    }
    return clampPatch(parsed);
  } catch {
    return null;
  }
}

export function patchToHash(patch: TockPatch): string {
  return `#patch=${encodePatch(patch)}`;
}

export function patchFromHash(hash: string): TockPatch | null {
  if (typeof hash !== 'string' || !hash.startsWith('#patch=')) {
    return null;
  }
  return decodePatch(hash.slice('#patch='.length));
}

export function slugifyName(name: string): string {
  const slug = name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug.length > 0 ? slug : 'patch';
}
