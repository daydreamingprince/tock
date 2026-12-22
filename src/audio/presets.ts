import { clampPatch, type TockPatch } from './patch';

export type PresetCategory = 'feedback' | 'toggle' | 'outcome' | 'alert' | 'navigation' | 'input';
export type PresetSet = 'bench' | 'everyday';

export interface StarterPreset {
  id: string;
  label: string;
  blurb: string;
  category: PresetCategory;
  useWhen: string;
  tags: readonly string[];
  set: PresetSet;
  pairId?: string;
  patch: TockPatch;
}

export interface PresetCategoryOption {
  id: PresetCategory | 'all';
  label: string;
}

export interface PresetSetOption {
  id: PresetSet;
  label: string;
  blurb: string;
  count: number;
}

export const PRESET_CATEGORIES: readonly PresetCategoryOption[] = [
  { id: 'all', label: 'All' },
  { id: 'feedback', label: 'Feedback' },
  { id: 'toggle', label: 'Toggle' },
  { id: 'outcome', label: 'Outcome' },
  { id: 'alert', label: 'Alert' },
  { id: 'navigation', label: 'Navigation' },
  { id: 'input', label: 'Input' },
];

export const PRESET_SETS: readonly PresetSetOption[] = [
  { id: 'bench', label: 'Bench', blurb: 'The core studio sounds for everyday interface moments.', count: 8 },
  { id: 'everyday', label: 'Everyday', blurb: 'Light product cues for copy, send, tabs, and alerts.', count: 8 },
];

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
    category: 'feedback',
    useWhen: 'Use for small confirmations and gentle taps.',
    tags: ['tap', 'confirmation', 'soft', 'wood'],
    set: 'bench',
    patch: softTapPatch,
  },
  {
    id: 'mechanical-click',
    label: 'Mechanical Click',
    blurb: 'A crisp filtered click for mechanical presses.',
    category: 'feedback',
    useWhen: 'Use for key presses and deliberate button clicks.',
    tags: ['click', 'switch', 'mechanical', 'crisp'],
    set: 'bench',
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
    category: 'toggle',
    useWhen: 'Use when a switch or setting turns on.',
    tags: ['toggle', 'on', 'switch', 'rising'],
    set: 'bench',
    pairId: 'toggle-off',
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
    category: 'toggle',
    useWhen: 'Use when a switch or setting turns off.',
    tags: ['toggle', 'off', 'switch', 'falling'],
    set: 'bench',
    pairId: 'toggle-on',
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
    category: 'outcome',
    useWhen: 'Use when an action succeeds or finishes well.',
    tags: ['success', 'chime', 'positive', 'done'],
    set: 'bench',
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
    category: 'alert',
    useWhen: 'Use when a form or action fails and needs attention.',
    tags: ['error', 'thud', 'failure', 'low'],
    set: 'bench',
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
    category: 'toggle',
    useWhen: 'Use for lightweight toggles and quick state flips.',
    tags: ['pop', 'toggle', 'tiny', 'rounded'],
    set: 'bench',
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
    category: 'alert',
    useWhen: 'Use for incoming notifications that are not urgent.',
    tags: ['notification', 'ping', 'incoming', 'gentle'],
    set: 'bench',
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
  {
    id: 'copy-tick',
    label: 'Copy Tick',
    blurb: 'A bright, dry tick for copied text and values.',
    category: 'feedback',
    useWhen: 'Use when text copies to the clipboard.',
    tags: ['copy', 'clipboard', 'tick', 'confirm'],
    set: 'everyday',
    patch: clampPatch({
      version: 1,
      name: 'Copy Tick',
      osc: { wave: 'triangle', level: 1.0 },
      noise: { level: 0.6, decayMs: 12 },
      pitch: { freq: 1400, dropSemitones: -3, timeMs: 6 },
      filter: { type: 'lowpass', cutoff: 4600, q: 1.1 },
      amp: { attackMs: 1, decayMs: 45, releaseMs: 15 },
      lengthMs: 60,
      gain: 0.5,
      seed: 9109,
    }),
  },
  {
    id: 'send-whoosh',
    label: 'Send Whoosh',
    blurb: 'A soft airy sweep for messages leaving the composer.',
    category: 'feedback',
    useWhen: 'Use when a message or form finishes sending.',
    tags: ['send', 'whoosh', 'air', 'message'],
    set: 'everyday',
    patch: clampPatch({
      version: 1,
      name: 'Send Whoosh',
      osc: { wave: 'sine', level: 0.7 },
      noise: { level: 1.0, decayMs: 120 },
      pitch: { freq: 520, dropSemitones: -10, timeMs: 60 },
      filter: { type: 'lowpass', cutoff: 3600, q: 0.9 },
      amp: { attackMs: 4, decayMs: 140, releaseMs: 90 },
      lengthMs: 300,
      gain: 0.5,
      seed: 10210,
    }),
  },
  {
    id: 'tab-switch',
    label: 'Tab Switch',
    blurb: 'A compact two-step tone for moving between tabs.',
    category: 'navigation',
    useWhen: 'Use when switching tabs or views.',
    tags: ['tab', 'switch', 'view', 'navigation'],
    set: 'everyday',
    patch: clampPatch({
      version: 1,
      name: 'Tab Switch',
      osc: { wave: 'triangle', level: 0.85 },
      noise: { level: 0.2, decayMs: 18 },
      pitch: { freq: 760, dropSemitones: -5, timeMs: 20 },
      filter: { type: 'lowpass', cutoff: 4800, q: 1.2 },
      amp: { attackMs: 2, decayMs: 60, releaseMs: 30 },
      lengthMs: 130,
      gain: 0.4,
      seed: 11311,
    }),
  },
  {
    id: 'checkmark',
    label: 'Checkmark',
    blurb: 'A small rising confirmation for completed steps.',
    category: 'outcome',
    useWhen: 'Use when a task or step is marked complete.',
    tags: ['check', 'complete', 'done', 'success'],
    set: 'everyday',
    patch: clampPatch({
      version: 1,
      name: 'Checkmark',
      osc: { wave: 'triangle', level: 0.95 },
      noise: { level: 0.12, decayMs: 12 },
      pitch: { freq: 620, dropSemitones: 7, timeMs: 36 },
      filter: { type: 'lowpass', cutoff: 7200, q: 0.8 },
      amp: { attackMs: 3, decayMs: 180, releaseMs: 110 },
      lengthMs: 340,
      gain: 0.44,
      seed: 12412,
    }),
  },
  {
    id: 'warning-tap',
    label: 'Warning Tap',
    blurb: 'A firm mid tap that signals caution without alarm.',
    category: 'alert',
    useWhen: 'Use when something needs attention before continuing.',
    tags: ['warning', 'caution', 'alert', 'tap'],
    set: 'everyday',
    patch: clampPatch({
      version: 1,
      name: 'Warning Tap',
      osc: { wave: 'square', level: 0.9 },
      noise: { level: 0.6, decayMs: 30 },
      pitch: { freq: 300, dropSemitones: -5, timeMs: 14 },
      filter: { type: 'lowpass', cutoff: 2200, q: 1.6 },
      amp: { attackMs: 2, decayMs: 110, releaseMs: 50 },
      lengthMs: 200,
      gain: 0.5,
      seed: 13513,
    }),
  },
  {
    id: 'delete-snap',
    label: 'Delete Snap',
    blurb: 'A quick dry snap for removed items and dismissed chips.',
    category: 'feedback',
    useWhen: 'Use when an item is removed or discarded.',
    tags: ['delete', 'remove', 'snap', 'trash'],
    set: 'everyday',
    patch: clampPatch({
      version: 1,
      name: 'Delete Snap',
      osc: { wave: 'square', level: 0.8 },
      noise: { level: 1.0, decayMs: 35 },
      pitch: { freq: 240, dropSemitones: -12, timeMs: 10 },
      filter: { type: 'lowpass', cutoff: 2600, q: 1.0 },
      amp: { attackMs: 1, decayMs: 60, releaseMs: 25 },
      lengthMs: 95,
      gain: 0.5,
      seed: 14614,
    }),
  },
  {
    id: 'focus-tick',
    label: 'Focus Tick',
    blurb: 'A tiny high tick for fields and steps taking focus.',
    category: 'input',
    useWhen: 'Use when a field gains focus or a new step begins.',
    tags: ['focus', 'field', 'tick', 'input'],
    set: 'everyday',
    patch: clampPatch({
      version: 1,
      name: 'Focus Tick',
      osc: { wave: 'sine', level: 0.9 },
      noise: { level: 0.18, decayMs: 8 },
      pitch: { freq: 1100, dropSemitones: -2, timeMs: 8 },
      filter: { type: 'highpass', cutoff: 900, q: 0.7 },
      amp: { attackMs: 1, decayMs: 40, releaseMs: 20 },
      lengthMs: 70,
      gain: 0.4,
      seed: 15715,
    }),
  },
  {
    id: 'message-drop',
    label: 'Message Drop',
    blurb: 'A rounded falling note for new messages arriving.',
    category: 'alert',
    useWhen: 'Use when a new message lands in the inbox.',
    tags: ['message', 'inbox', 'drop', 'arrive'],
    set: 'everyday',
    patch: clampPatch({
      version: 1,
      name: 'Message Drop',
      osc: { wave: 'sine', level: 0.9 },
      noise: { level: 0.25, decayMs: 40 },
      pitch: { freq: 540, dropSemitones: -8, timeMs: 44 },
      filter: { type: 'lowpass', cutoff: 3000, q: 1.1 },
      amp: { attackMs: 3, decayMs: 150, releaseMs: 85 },
      lengthMs: 290,
      gain: 0.44,
      seed: 16816,
    }),
  },
];

export const DEFAULT_PATCH: TockPatch = clampPatch(softTapPatch);

export function getStarter(id: string): StarterPreset | undefined {
  return STARTER_PRESETS.find((preset) => preset.id === id);
}

export interface PresetFilter {
  query?: string;
  set?: PresetSet | 'all';
  category?: PresetCategory | 'all';
}

export function filterStarterPresets(filter: PresetFilter = {}): readonly StarterPreset[] {
  const query = (filter.query ?? '').trim().toLowerCase();
  const set = filter.set ?? 'all';
  const category = filter.category ?? 'all';
  return STARTER_PRESETS.filter((preset) => {
    if (set !== 'all' && preset.set !== set) {
      return false;
    }
    if (category !== 'all' && preset.category !== category) {
      return false;
    }
    if (query.length === 0) {
      return true;
    }
    const haystack = [preset.label, preset.blurb, preset.useWhen, preset.tags.join(' '), preset.category, preset.set]
      .join(' ')
      .toLowerCase();
    return haystack.includes(query);
  });
}
