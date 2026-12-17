import { clampPatch, type TockPatch } from './patch';

export interface StarterPreset {
  id: string;
  label: string;
  blurb: string;
  patch: TockPatch;
}

const softTapPatch = clampPatch({
  version: 1,
  name: 'Soft Tap',
  osc: { wave: 'triangle', level: 0.95 },
  noise: { level: 0.55, decayMs: 40 },
  pitch: { freq: 420, dropSemitones: -7, timeMs: 18 },
  filter: { type: 'lowpass', cutoff: 4200, q: 1.0 },
  amp: { attackMs: 2, decayMs: 70, releaseMs: 30 },
  lengthMs: 110,
  gain: 0.5,
  seed: 1201,
});

export const STARTER_PRESETS: readonly StarterPreset[] = [
  {
    id: 'soft-tap',
    label: 'Soft Tap',
    blurb: 'A soft wood and paper tap for small confirmations.',
    patch: softTapPatch,
  },
  {
    id: 'mechanical-click',
    label: 'Mechanical Click',
    blurb: 'A crisp filtered click for mechanical presses.',
    patch: clampPatch({
      version: 1,
      name: 'Mechanical Click',
      osc: { wave: 'square', level: 0.85 },
      noise: { level: 1.0, decayMs: 24 },
      pitch: { freq: 1800, dropSemitones: -10, timeMs: 8 },
      filter: { type: 'bandpass', cutoff: 2400, q: 1.5 },
      amp: { attackMs: 1, decayMs: 45, releaseMs: 20 },
      lengthMs: 80,
      gain: 0.5,
      seed: 2302,
    }),
  },
  {
    id: 'toggle-on',
    label: 'Toggle On',
    blurb: 'A short rising blip for switches turning on.',
    patch: clampPatch({
      version: 1,
      name: 'Toggle On',
      osc: { wave: 'triangle', level: 0.95 },
      noise: { level: 0.25, decayMs: 16 },
      pitch: { freq: 520, dropSemitones: 7, timeMs: 26 },
      filter: { type: 'lowpass', cutoff: 5200, q: 1.2 },
      amp: { attackMs: 2, decayMs: 70, releaseMs: 28 },
      lengthMs: 120,
      gain: 0.48,
      seed: 3303,
    }),
  },
  {
    id: 'toggle-off',
    label: 'Toggle Off',
    blurb: 'A short falling blip for switches turning off.',
    patch: clampPatch({
      version: 1,
      name: 'Toggle Off',
      osc: { wave: 'sine', level: 0.95 },
      noise: { level: 0.3, decayMs: 14 },
      pitch: { freq: 680, dropSemitones: -9, timeMs: 24 },
      filter: { type: 'lowpass', cutoff: 3800, q: 1.3 },
      amp: { attackMs: 2, decayMs: 65, releaseMs: 28 },
      lengthMs: 110,
      gain: 0.48,
      seed: 4404,
    }),
  },
  {
    id: 'success-chime',
    label: 'Success Chime',
    blurb: 'A warm two-tone chime for successful actions.',
    patch: clampPatch({
      version: 1,
      name: 'Success Chime',
      osc: { wave: 'triangle', level: 1.0 },
      noise: { level: 0.1, decayMs: 10 },
      pitch: { freq: 880, dropSemitones: 5, timeMs: 60 },
      filter: { type: 'lowpass', cutoff: 9000, q: 0.8 },
      amp: { attackMs: 3, decayMs: 240, releaseMs: 100 },
      lengthMs: 420,
      gain: 0.48,
      seed: 5505,
    }),
  },
  {
    id: 'error-thud',
    label: 'Error Thud',
    blurb: 'A low, weighty thud for errors and failed actions.',
    patch: clampPatch({
      version: 1,
      name: 'Error Thud',
      osc: { wave: 'sine', level: 0.9 },
      noise: { level: 0.55, decayMs: 90 },
      pitch: { freq: 150, dropSemitones: -14, timeMs: 70 },
      filter: { type: 'lowpass', cutoff: 700, q: 1.0 },
      amp: { attackMs: 2, decayMs: 180, releaseMs: 80 },
      lengthMs: 360,
      gain: 0.5,
      seed: 6606,
    }),
  },
  {
    id: 'subtle-pop',
    label: 'Subtle Pop',
    blurb: 'A tiny rounded pop for lightweight toggles.',
    patch: clampPatch({
      version: 1,
      name: 'Subtle Pop',
      osc: { wave: 'triangle', level: 0.95 },
      noise: { level: 0.4, decayMs: 12 },
      pitch: { freq: 320, dropSemitones: -4, timeMs: 12 },
      filter: { type: 'lowpass', cutoff: 2600, q: 1.4 },
      amp: { attackMs: 1, decayMs: 45, releaseMs: 20 },
      lengthMs: 75,
      gain: 0.5,
      seed: 7707,
    }),
  },
  {
    id: 'notification-ping',
    label: 'Notification Ping',
    blurb: 'A clean, gentle ping for incoming notifications.',
    patch: clampPatch({
      version: 1,
      name: 'Notification Ping',
      osc: { wave: 'sine', level: 1.0 },
      noise: { level: 0.1, decayMs: 8 },
      pitch: { freq: 1320, dropSemitones: 0, timeMs: 10 },
      filter: { type: 'lowpass', cutoff: 9500, q: 0.9 },
      amp: { attackMs: 2, decayMs: 200, releaseMs: 90 },
      lengthMs: 380,
      gain: 0.46,
      seed: 8808,
    }),
  },
];

export const DEFAULT_PATCH: TockPatch = clampPatch(softTapPatch);

export function getStarter(id: string): StarterPreset | undefined {
  return STARTER_PRESETS.find((preset) => preset.id === id);
}
