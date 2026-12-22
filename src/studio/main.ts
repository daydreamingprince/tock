import '../styles/tokens.css';
import '../styles/base.css';
import '../styles/studio.css';

import { TockEngine } from '../audio/engine';
import {
  DEFAULT_PATCH,
  PRESET_CATEGORIES,
  PRESET_SETS,
  STARTER_PRESETS,
  filterStarterPresets,
  getStarter,
  type PresetCategory,
  type PresetSet,
} from '../audio/presets';
import {
  PATCH_LIMITS,
  clampPatch,
  patchFromHash,
  patchToHash,
  slugifyName,
  type FilterType,
  type TockPatch,
  type Waveform,
} from '../audio/patch';
import { mutatePatch } from '../audio/mutate';
import {
  EXPORT_FORMATS,
  generateExportText,
  type ExportFormat,
} from '../audio/snippet';
import { ScopeView } from './scope';
import { HashWriter } from './hash-sync';
import { RenderCache } from './render-cache';
import { EditHistory } from './history';
import { loadPrefs, savePrefs, type TockPrefs } from '../shared/prefs';
import { initContextTester } from './context-tester';
import { copyText } from '../shared/clipboard';
import {
  MAX_SAVED_PRESETS,
  loadSavedPresets,
  saveSavedPresets,
  type SavedPreset,
} from '../shared/storage';
import { byId, byTestId, clamp, linearToLog, logToLinear } from '../shared/dom';

type PatchSource = 'starter' | 'saved' | 'shared' | 'custom';
type StatusKind = 'neutral' | 'ok' | 'warning' | 'error';

interface StudioState {
  patch: TockPatch;
  activeSource: PatchSource;
  activePresetId: string | null;
  savedPresets: SavedPreset[];
  dirty: boolean;
  status: { text: string; kind: StatusKind };
}

interface Baseline {
  patch: TockPatch;
  source: PatchSource;
  activePresetId: string | null;
  label: string;
}

interface ResolvedHash {
  patch: TockPatch;
  source: PatchSource;
  activePresetId: string | null;
  status: { text: string; kind: StatusKind };
  invalid: boolean;
}

const DEFAULT_STATUS_TEXT = 'Ready';
const INVALID_HASH_TEXT =
  'That shared link was not valid, so Soft Tap is loaded. Pick a preset or copy a new link.';
const SHARED_STATUS_TEXT = 'Shared patch loaded. Press Space to hear it.';
const PLAY_ERROR_TEXT =
  'Could not play this patch. Check that this browser allows audio, then try again.';
const EXPORT_DEFAULT_TEXT = '44.1 kHz mono WAV, trimmed to the audible tail.';
const COPY_LABELS: Record<ExportFormat, string> = {
  function: 'Copy code',
  vanilla: 'Copy code',
  autowire: 'Copy code',
  agent: 'Copy prompt',
  json: 'Copy JSON',
};
const SNIPPET_LABELS: Record<ExportFormat, string> = {
  function: 'TypeScript preview',
  vanilla: 'TypeScript preview',
  autowire: 'TypeScript preview',
  agent: 'Agent prompt preview',
  json: 'Patch JSON preview',
};
const SNIPPET_HELP_LABELS: Record<ExportFormat, string> = {
  function: 'Read-only. Copy for a dependency-free playback function.',
  vanilla: 'Read-only. Copy for a dependency-free playback function.',
  autowire: 'Read-only. Copy for a dependency-free playback function.',
  agent: 'Read-only. Copy this brief into your coding agent.',
  json: 'Read-only. Copy this patch into your own runtime or backup.',
};
const SNIPPET_FALLBACK_LABELS: Record<ExportFormat, string> = {
  function: 'code',
  vanilla: 'code',
  autowire: 'code',
  agent: 'prompt',
  json: 'JSON',
};
const COPY_STATUS: Record<ExportFormat, string> = {
  function: 'TypeScript snippet copied.',
  vanilla: 'TypeScript snippet copied.',
  autowire: 'TypeScript snippet copied.',
  agent: 'Agent prompt copied.',
  json: 'Patch JSON copied.',
};

function resolveHash(): ResolvedHash {
  try {
    const hash = location.hash;
    if (!hash || hash === '#') {
      return {
        patch: clampPatch(DEFAULT_PATCH),
        source: 'starter',
        activePresetId: 'soft-tap',
        status: { text: DEFAULT_STATUS_TEXT, kind: 'neutral' },
        invalid: false,
      };
    }
    const parsed = patchFromHash(hash);
    if (parsed) {
      return {
        patch: clampPatch(parsed),
        source: 'shared',
        activePresetId: null,
        status: { text: SHARED_STATUS_TEXT, kind: 'ok' },
        invalid: false,
      };
    }
    return {
      patch: clampPatch(DEFAULT_PATCH),
      source: 'starter',
      activePresetId: 'soft-tap',
      status: { text: INVALID_HASH_TEXT, kind: 'error' },
      invalid: true,
    };
  } catch {
    return {
      patch: clampPatch(DEFAULT_PATCH),
      source: 'starter',
      activePresetId: 'soft-tap',
      status: { text: INVALID_HASH_TEXT, kind: 'error' },
      invalid: true,
    };
  }
}

const savedLoad = loadSavedPresets();
const prefsLoad = loadPrefs();
const initialHash = resolveHash();
let initialStatus = initialHash.status;
if (savedLoad.error) {
  initialStatus = {
    text: `${initialStatus.text} ${savedLoad.error}`,
    kind: 'error',
  };
}
if (prefsLoad.error) {
  initialStatus = {
    text: `${initialStatus.text} ${prefsLoad.error}`,
    kind: 'error',
  };
}

const state: StudioState = {
  patch: initialHash.patch,
  activeSource: initialHash.source,
  activePresetId: initialHash.activePresetId,
  savedPresets: savedLoad.presets,
  dirty: false,
  status: initialStatus,
};

let prefs: TockPrefs = prefsLoad.prefs;
const engine = new TockEngine();
engine.setMonitor(prefs.previewVolume, prefs.previewMuted);
const renderCache = new RenderCache(4);
let hashWriter = new HashWriter({ delayMs: 280 });
const scopeCanvas = byTestId<HTMLCanvasElement>('scope-canvas');
const reducedMotion =
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const scope = new ScopeView(scopeCanvas, { reducedMotion });
scope.attachEngine(engine);

const statusEl = byTestId<HTMLElement>('status');
const patchNameEl = byTestId<HTMLOutputElement>('patch-name');
const saveStateEl = byId<HTMLElement>('save-state');
const scopeDurationEl = byId<HTMLOutputElement>('scope-duration');
const scopePeakEl = byId<HTMLOutputElement>('scope-peak');
const seedEl = byId<HTMLOutputElement>('seed-value');
const starterList = byId<HTMLUListElement>('starter-presets');
const savedList = byId<HTMLUListElement>('saved-presets');
const savedEmpty = byId<HTMLElement>('saved-empty');
const saveForm = byId<HTMLFormElement>('save-form');
const saveNameInput = byTestId<HTMLInputElement>('save-name');
const saveErrorEl = byId<HTMLParagraphElement>('save-error');
const snippetPreview = byTestId<HTMLPreElement>('snippet-preview');
const exportStatusEl = byTestId<HTMLElement>('export-status');
const downloadButton = byTestId<HTMLButtonElement>('download-wav');
const copySnippetButton = byTestId<HTMLButtonElement>('copy-snippet');
const copyLinkButton = byTestId<HTMLButtonElement>('copy-link');
const playTrigger = byTestId<HTMLButtonElement>('play-trigger');
const mutateButton = byTestId<HTMLButtonElement>('mutate');
const cutoffInput = byTestId<HTMLInputElement>('control-cutoff');
const cutoffOutput = byId<HTMLOutputElement>('cutoff-value');
const waveGroup = byTestId<HTMLElement>('control-wave');
const filterGroup = byTestId<HTMLElement>('control-filter-type');
const previewMuteButton = byTestId<HTMLButtonElement>('preview-mute');
const previewVolumeInput = byTestId<HTMLInputElement>('preview-volume');
const previewVolumeValue = byId<HTMLOutputElement>('preview-volume-value');
const spaceToggle = byTestId<HTMLInputElement>('space-toggle');
const stickyTransport = byTestId<HTMLElement>('sticky-transport');
const stickyPatchName = byTestId<HTMLElement>('sticky-patch-name');
const stickyPlayButton = byTestId<HTMLButtonElement>('sticky-play');
const presetBlurbEl = byTestId<HTMLElement>('preset-active-blurb');
const presetUseWhenEl = byTestId<HTMLElement>('preset-use-when');
const presetSearch = byTestId<HTMLInputElement>('preset-search');
const presetSetFilter = byTestId<HTMLSelectElement>('preset-set-filter');
const presetCategoryFilter = byTestId<HTMLSelectElement>('preset-category-filter');
const presetCountEl = byTestId<HTMLElement>('preset-count');
const presetEmptyEl = byTestId<HTMLElement>('preset-empty');
const presetClearFilters = byTestId<HTMLButtonElement>('preset-clear-filters');
const exportTabsEl = byTestId<HTMLElement>('export-format-tabs');
const exportTabs = Array.from(document.querySelectorAll<HTMLButtonElement>('.export-tab'));
const exportFormatHint = byTestId<HTMLElement>('export-format-hint');
const snippetLabelEl = byId<HTMLElement>('snippet-label');
const snippetHelpEl = byId<HTMLElement>('snippet-help');
const shortcutsButton = byTestId<HTMLButtonElement>('shortcuts-button');
const shortcutsDialog = byTestId<HTMLDialogElement>('shortcuts-dialog');
const shortcutsClose = byTestId<HTMLButtonElement>('shortcuts-close');
const undoButton = byTestId<HTMLButtonElement>('undo');
const redoButton = byTestId<HTMLButtonElement>('redo');
const revertButton = byTestId<HTMLButtonElement>('revert');
const compareSetButton = byTestId<HTMLButtonElement>('compare-set');
const compareToggleButton = byTestId<HTMLButtonElement>('compare-toggle');
const compareStateEl = byTestId<HTMLElement>('compare-state');

let presetQuery = '';
let presetSet: PresetSet | 'all' = 'all';
let presetCategory: PresetCategory | 'all' = 'all';
let activeExportFormat: ExportFormat = 'function';

const editHistory = new EditHistory<TockPatch>(50);
let coalesceKey: string | null = null;
let coalesceAt = 0;
const COALESCE_MS = 450;
let compareB: TockPatch | null = null;
let compareShowingB = false;
let baseline: Baseline | null = {
  patch: clampPatch(state.patch),
  source: state.activeSource,
  activePresetId: state.activePresetId,
  label: state.patch.name,
};

function patchesEqual(a: TockPatch, b: TockPatch): boolean {
  return JSON.stringify(clampPatch(a)) === JSON.stringify(clampPatch(b));
}

function resetEditingState(): void {
  editHistory.clear();
  coalesceKey = null;
  coalesceAt = 0;
  compareShowingB = false;
}

function recordEdit(before: TockPatch, key: string | null = null): void {
  const snapshot = clampPatch(before);
  const now = performance.now();
  if (key !== null && key === coalesceKey && now - coalesceAt < COALESCE_MS) {
    coalesceAt = now;
    return;
  }
  editHistory.record(snapshot);
  coalesceKey = key;
  coalesceAt = now;
}

function updateToolbarState(): void {
  undoButton.disabled = !editHistory.canUndo;
  redoButton.disabled = !editHistory.canRedo;
  revertButton.disabled = !baseline || patchesEqual(state.patch, baseline.patch);
  compareToggleButton.disabled = !compareB;
  compareStateEl.textContent = compareB ? (compareShowingB ? 'Showing B' : 'A/B ready') : 'No B';
}

interface SliderBinding {
  testId: string;
  outputId: string;
  input: HTMLInputElement;
  output: HTMLOutputElement;
  min: number;
  max: number;
  step: number;
  get: (patch: TockPatch) => number;
  set: (patch: TockPatch, value: number) => void;
  format: (value: number, patch: TockPatch) => string;
}

const msFormat = (value: number): string => `${Math.round(value)} ms`;
const levelFormat = (value: number): string => value.toFixed(2);

const sliderBindings: SliderBinding[] = [
  {
    testId: 'control-osc-level',
    outputId: 'osc-level-value',
    input: byTestId<HTMLInputElement>('control-osc-level'),
    output: byId<HTMLOutputElement>('osc-level-value'),
    min: PATCH_LIMITS.oscLevel.min,
    max: PATCH_LIMITS.oscLevel.max,
    step: 0.01,
    get: (patch) => patch.osc.level,
    set: (patch, value) => {
      patch.osc.level = value;
    },
    format: levelFormat,
  },
  {
    testId: 'control-noise-level',
    outputId: 'noise-level-value',
    input: byTestId<HTMLInputElement>('control-noise-level'),
    output: byId<HTMLOutputElement>('noise-level-value'),
    min: PATCH_LIMITS.noiseLevel.min,
    max: PATCH_LIMITS.noiseLevel.max,
    step: 0.01,
    get: (patch) => patch.noise.level,
    set: (patch, value) => {
      patch.noise.level = value;
    },
    format: levelFormat,
  },
  {
    testId: 'control-freq',
    outputId: 'freq-value',
    input: byTestId<HTMLInputElement>('control-freq'),
    output: byId<HTMLOutputElement>('freq-value'),
    min: PATCH_LIMITS.freq.min,
    max: PATCH_LIMITS.freq.max,
    step: 1,
    get: (patch) => patch.pitch.freq,
    set: (patch, value) => {
      patch.pitch.freq = value;
    },
    format: (value) => `${Math.round(value)} Hz`,
  },
  {
    testId: 'control-drop',
    outputId: 'drop-value',
    input: byTestId<HTMLInputElement>('control-drop'),
    output: byId<HTMLOutputElement>('drop-value'),
    min: PATCH_LIMITS.dropSemitones.min,
    max: PATCH_LIMITS.dropSemitones.max,
    step: 1,
    get: (patch) => patch.pitch.dropSemitones,
    set: (patch, value) => {
      patch.pitch.dropSemitones = value;
    },
    format: (value) => {
      const rounded = Math.round(value);
      return `${rounded} ${Math.abs(rounded) === 1 ? 'semitone' : 'semitones'}`;
    },
  },
  {
    testId: 'control-drop-time',
    outputId: 'drop-time-value',
    input: byTestId<HTMLInputElement>('control-drop-time'),
    output: byId<HTMLOutputElement>('drop-time-value'),
    min: PATCH_LIMITS.timeMs.min,
    max: PATCH_LIMITS.timeMs.max,
    step: 1,
    get: (patch) => patch.pitch.timeMs,
    set: (patch, value) => {
      patch.pitch.timeMs = value;
    },
    format: msFormat,
  },
  {
    testId: 'control-attack',
    outputId: 'attack-value',
    input: byTestId<HTMLInputElement>('control-attack'),
    output: byId<HTMLOutputElement>('attack-value'),
    min: PATCH_LIMITS.attackMs.min,
    max: PATCH_LIMITS.attackMs.max,
    step: 1,
    get: (patch) => patch.amp.attackMs,
    set: (patch, value) => {
      patch.amp.attackMs = value;
    },
    format: msFormat,
  },
  {
    testId: 'control-decay',
    outputId: 'decay-value',
    input: byTestId<HTMLInputElement>('control-decay'),
    output: byId<HTMLOutputElement>('decay-value'),
    min: PATCH_LIMITS.decayMs.min,
    max: PATCH_LIMITS.decayMs.max,
    step: 1,
    get: (patch) => patch.amp.decayMs,
    set: (patch, value) => {
      patch.amp.decayMs = value;
    },
    format: msFormat,
  },
  {
    testId: 'control-release',
    outputId: 'release-value',
    input: byTestId<HTMLInputElement>('control-release'),
    output: byId<HTMLOutputElement>('release-value'),
    min: PATCH_LIMITS.releaseMs.min,
    max: PATCH_LIMITS.releaseMs.max,
    step: 1,
    get: (patch) => patch.amp.releaseMs,
    set: (patch, value) => {
      patch.amp.releaseMs = value;
    },
    format: msFormat,
  },
  {
    testId: 'control-gain',
    outputId: 'gain-value',
    input: byTestId<HTMLInputElement>('control-gain'),
    output: byId<HTMLOutputElement>('gain-value'),
    min: PATCH_LIMITS.gain.min,
    max: PATCH_LIMITS.gain.max,
    step: 0.01,
    get: (patch) => patch.gain,
    set: (patch, value) => {
      patch.gain = value;
    },
    format: (value) => {
      const db = 20 * Math.log10(Math.max(0.0001, value));
      return `${value.toFixed(2)} (${db.toFixed(1)} dB)`;
    },
  },
  {
    testId: 'control-noise-decay',
    outputId: 'noise-decay-value',
    input: byTestId<HTMLInputElement>('control-noise-decay'),
    output: byId<HTMLOutputElement>('noise-decay-value'),
    min: PATCH_LIMITS.noiseDecayMs.min,
    max: PATCH_LIMITS.noiseDecayMs.max,
    step: 1,
    get: (patch) => patch.noise.decayMs,
    set: (patch, value) => {
      patch.noise.decayMs = value;
    },
    format: msFormat,
  },
  {
    testId: 'control-q',
    outputId: 'q-value',
    input: byTestId<HTMLInputElement>('control-q'),
    output: byId<HTMLOutputElement>('q-value'),
    min: PATCH_LIMITS.q.min,
    max: PATCH_LIMITS.q.max,
    step: 0.1,
    get: (patch) => patch.filter.q,
    set: (patch, value) => {
      patch.filter.q = value;
    },
    format: (value) => `${value.toFixed(1)} Q`,
  },
];

function applyStatus(): void {
  statusEl.textContent = state.status.text;
  statusEl.dataset.kind = state.status.kind;
}

function setStatus(text: string, kind: StatusKind = 'neutral'): void {
  state.status = { text, kind };
  applyStatus();
}

function updateSaveState(): void {
  let text = 'Saved locally';
  let kind = 'saved';
  if (state.dirty) {
    text = 'Unsaved changes';
    kind = 'dirty';
  } else if (state.activeSource === 'shared') {
    text = 'Shared patch';
    kind = 'shared';
  }
  saveStateEl.textContent = text;
  saveStateEl.dataset.state = kind;
}

function updateMonitorUI(): void {
  previewMuteButton.textContent = prefs.previewMuted ? 'Unmute' : 'Mute';
  previewMuteButton.setAttribute('aria-pressed', String(prefs.previewMuted));
  previewVolumeInput.value = String(prefs.previewVolume);
  previewVolumeValue.textContent = `${Math.round(prefs.previewVolume * 100)}%`;
  spaceToggle.checked = prefs.spacePlays;
}

const PREFS_ERROR_TEXT =
  'Could not save preferences on this device. Check browser storage permissions or clear space, then try again.';

function persistPrefs(failureStatus = true): boolean {
  const saved = savePrefs(prefs);
  if (!saved.ok) {
    if (failureStatus) {
      setStatus(saved.error ?? PREFS_ERROR_TEXT, 'error');
    }
    return false;
  }
  return true;
}

let snippetTimer = 0;

function scheduleSnippet(): void {
  if (snippetTimer) {
    window.clearTimeout(snippetTimer);
  }
  snippetTimer = window.setTimeout(() => {
    snippetTimer = 0;
    updateSnippet();
  }, 80);
}

function updateSnippet(): void {
  snippetPreview.textContent = generateExportText(clampPatch(state.patch), activeExportFormat);
  snippetLabelEl.textContent = SNIPPET_LABELS[activeExportFormat];
  snippetHelpEl.textContent = SNIPPET_HELP_LABELS[activeExportFormat];
  const format = EXPORT_FORMATS.find((option) => option.id === activeExportFormat);
  exportFormatHint.textContent = format?.hint ?? '';
}

function setExportFormat(format: ExportFormat, focusTab = false): void {
  if (!EXPORT_FORMATS.some((option) => option.id === format)) {
    return;
  }
  activeExportFormat = format;
  for (const tab of exportTabs) {
    const selected = tab.dataset.exportFormat === format;
    tab.setAttribute('aria-selected', selected ? 'true' : 'false');
    tab.tabIndex = selected ? 0 : -1;
    if (selected && focusTab) {
      tab.focus();
    }
  }
  if (copyResetTimer) {
    window.clearTimeout(copyResetTimer);
    copyResetTimer = 0;
  }
  copySnippetButton.removeAttribute('aria-label');
  copySnippetButton.textContent = COPY_LABELS[format];
  updateSnippet();
}

function categoryLabel(category: PresetCategory): string {
  return PRESET_CATEGORIES.find((option) => option.id === category)?.label ?? category;
}

function updatePresetActiveState(): void {
  for (const button of starterList.querySelectorAll<HTMLButtonElement>('.preset-btn')) {
    const id = button.dataset.presetId ?? '';
    const active = state.activeSource === 'starter' && state.activePresetId === id;
    button.setAttribute('aria-pressed', active ? 'true' : 'false');
    button.classList.toggle('is-active', active);
    button.classList.toggle('is-dirty', active && state.dirty);
  }
  for (const button of savedList.querySelectorAll<HTMLButtonElement>('.preset-btn')) {
    const id = button.dataset.presetId ?? '';
    const active = state.activeSource === 'saved' && state.activePresetId === id;
    button.setAttribute('aria-pressed', active ? 'true' : 'false');
    button.classList.toggle('is-active', active);
    button.classList.toggle('is-dirty', active && state.dirty);
  }
}

function updatePresetInfo(): void {
  if (state.activeSource === 'starter' && state.activePresetId) {
    const preset = getStarter(state.activePresetId);
    if (preset) {
      presetBlurbEl.textContent = preset.blurb;
      presetUseWhenEl.textContent = preset.useWhen;
      presetUseWhenEl.hidden = false;
      return;
    }
  }
  if (state.activeSource === 'saved' && state.activePresetId) {
    const preset = state.savedPresets.find((entry) => entry.id === state.activePresetId);
    if (preset) {
      presetBlurbEl.textContent = `Saved preset: ${preset.name}.`;
      presetUseWhenEl.textContent = '';
      presetUseWhenEl.hidden = true;
      return;
    }
  }
  if (state.activeSource === 'shared') {
    presetBlurbEl.textContent = 'Shared patch loaded from a link.';
  } else {
    presetBlurbEl.textContent = 'Custom patch. Tune it, then save it or copy the link.';
  }
  presetUseWhenEl.textContent = '';
  presetUseWhenEl.hidden = true;
}

function syncControls(): void {
  patchNameEl.textContent = state.patch.name;
  stickyPatchName.textContent = state.patch.name;
  scopeDurationEl.textContent = `${Math.round(state.patch.lengthMs)} ms`;
  seedEl.textContent = String(state.patch.seed);
  saveStateEl.textContent = state.dirty ? 'Unsaved changes' : 'Saved locally';

  const waveValue = state.patch.osc.wave;
  for (const input of waveGroup.querySelectorAll<HTMLInputElement>('input[type="radio"]')) {
    input.checked = input.value === waveValue;
  }
  const filterValue = state.patch.filter.type;
  for (const input of filterGroup.querySelectorAll<HTMLInputElement>('input[type="radio"]')) {
    input.checked = input.value === filterValue;
  }

  for (const binding of sliderBindings) {
    const value = binding.get(state.patch);
    const inputValue = String(value);
    if (binding.input.value !== inputValue) {
      binding.input.value = inputValue;
    }
    binding.output.textContent = binding.format(value, state.patch);
  }

  const cutoffMin = PATCH_LIMITS.cutoff.min;
  const cutoffMax = PATCH_LIMITS.cutoff.max;
  const cutoffPosition = Number(linearToLog(state.patch.filter.cutoff, cutoffMin, cutoffMax).toFixed(3));
  if (cutoffInput.value !== String(cutoffPosition)) {
    cutoffInput.value = String(cutoffPosition);
  }
  cutoffOutput.textContent = `${Math.round(state.patch.filter.cutoff)} Hz`;
}

function renderPresetLists(): void {
  const visible = filterStarterPresets({
    query: presetQuery,
    set: presetSet,
    category: presetCategory,
  });
  const filtersActive =
    presetQuery.trim().length > 0 || presetSet !== 'all' || presetCategory !== 'all';
  presetCountEl.textContent = filtersActive
    ? `${visible.length} of ${STARTER_PRESETS.length} presets`
    : `${STARTER_PRESETS.length} presets`;
  presetEmptyEl.hidden = visible.length > 0;

  starterList.replaceChildren();
  for (const preset of visible) {
    const item = document.createElement('li');
    item.className = 'preset-item';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'preset-btn';
    button.dataset.testid = `preset-${preset.id}`;
    button.dataset.presetId = preset.id;
    const active = state.activeSource === 'starter' && state.activePresetId === preset.id;
    button.setAttribute('aria-pressed', active ? 'true' : 'false');
    if (active) {
      button.classList.add('is-active');
    }
    button.title = `${preset.blurb} ${preset.useWhen}`;
    button.setAttribute('aria-label', `${preset.label}. ${preset.useWhen}`);
    const name = document.createElement('span');
    name.className = 'preset-btn__name';
    name.textContent = preset.label;
    const meta = document.createElement('span');
    meta.className = 'preset-btn__meta mono';
    meta.textContent = `${Math.round(preset.patch.lengthMs)} ms · ${categoryLabel(preset.category)}`;
    button.append(name, meta);
    button.addEventListener('click', () => {
      selectStarter(preset.id);
    });
    item.append(button);
    starterList.append(item);
  }

  savedList.replaceChildren();
  for (const preset of state.savedPresets) {
    const item = document.createElement('li');
    item.className = 'preset-item preset-item--saved';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'preset-btn';
    button.dataset.testid = `saved-preset-${preset.id}`;
    button.dataset.presetId = preset.id;
    const active = state.activeSource === 'saved' && state.activePresetId === preset.id;
    button.setAttribute('aria-pressed', active ? 'true' : 'false');
    if (active) {
      button.classList.add('is-active');
      if (state.dirty) {
        button.classList.add('is-dirty');
      }
    }
    button.title = `Load ${preset.name}`;
    const name = document.createElement('span');
    name.className = 'preset-btn__name';
    name.textContent = preset.name;
    const meta = document.createElement('span');
    meta.className = 'preset-btn__meta mono';
    meta.textContent = `${Math.round(preset.patch.lengthMs)} ms`;
    button.append(name, meta);
    button.addEventListener('click', () => {
      selectSaved(preset.id);
    });

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'preset-item__delete';
    remove.dataset.testid = `delete-preset-${preset.id}`;
    remove.setAttribute('aria-label', `Delete ${preset.name}`);
    remove.textContent = 'Delete';
    remove.addEventListener('click', () => {
      deleteSaved(preset.id);
    });

    item.append(button, remove);
    savedList.append(item);
  }
  savedEmpty.hidden = state.savedPresets.length > 0;
  updatePresetActiveState();
}

function renderLivePatch(): void {
  syncControls();
  updateSaveState();
  updatePresetActiveState();
  updatePresetInfo();
  updateToolbarState();
  scope.setPatch(state.patch);
  applyStatus();
}

function renderAll(): void {
  renderLivePatch();
  renderPresetLists();
  updateSnippet();
}

function persistHash(immediate = true): void {
  const hash = patchToHash(state.patch);
  if (immediate) {
    hashWriter.flush(hash);
  } else {
    hashWriter.schedule(hash);
  }
}

let peakTimer = 0;
let peakToken = 0;

async function computePeak(token: number): Promise<void> {
  try {
    const result = await renderCache.get(clampPatch(state.patch));
    if (token === peakToken) {
      scopePeakEl.textContent = `${result.peakDb.toFixed(1)} dBFS`;
    }
  } catch {
    if (token === peakToken) {
      scopePeakEl.textContent = 'Peak unavailable';
    }
  }
}

function schedulePeak(): void {
  if (peakTimer) {
    window.clearTimeout(peakTimer);
  }
  const token = ++peakToken;
  peakTimer = window.setTimeout(() => {
    peakTimer = 0;
    void computePeak(token);
  }, 120);
}

function loadPatch(
  patch: TockPatch,
  source: PatchSource,
  activePresetId: string | null,
  dirty: boolean,
  name?: string,
): void {
  const next = name !== undefined ? clampPatch({ ...patch, name }) : clampPatch(patch);
  state.patch = next;
  state.activeSource = source;
  state.activePresetId = activePresetId;
  state.dirty = dirty;
  baseline = {
    patch: clampPatch(next),
    source,
    activePresetId,
    label: next.name,
  };
  resetEditingState();
}

function markEdited(
  immediateHash = false,
  before: TockPatch | null = null,
  key: string | null = null,
): void {
  if (before) {
    recordEdit(before, key);
  }
  compareShowingB = false;
  const editingSaved =
    state.activeSource === 'saved' &&
    state.activePresetId !== null &&
    state.savedPresets.some((preset) => preset.id === state.activePresetId);
  if (!editingSaved) {
    state.activeSource = 'custom';
    state.activePresetId = null;
  }
  state.dirty = true;
  renderLivePatch();
  if (immediateHash) {
    if (snippetTimer) {
      window.clearTimeout(snippetTimer);
      snippetTimer = 0;
    }
    updateSnippet();
  } else {
    scheduleSnippet();
  }
  persistHash(immediateHash);
  schedulePeak();
}

function restoreFromHistory(next: TockPatch, statusText: string): void {
  const clamped = clampPatch(next);
  if (baseline && patchesEqual(clamped, baseline.patch)) {
    state.patch = clamped;
    state.activeSource = baseline.source;
    state.activePresetId = baseline.activePresetId;
    state.dirty = false;
  } else {
    state.patch = clamped;
    state.activeSource = 'custom';
    state.activePresetId = null;
    state.dirty = true;
  }
  coalesceKey = null;
  compareShowingB = false;
  setStatus(statusText, 'neutral');
  renderAll();
  persistHash(true);
  schedulePeak();
  updateToolbarState();
}

function handleUndo(): void {
  const previous = editHistory.undo(clampPatch(state.patch));
  if (!previous) {
    return;
  }
  restoreFromHistory(previous, 'Undid change.');
}

function handleRedo(): void {
  const next = editHistory.redo(clampPatch(state.patch));
  if (!next) {
    return;
  }
  restoreFromHistory(next, 'Redid change.');
}

function handleRevert(): void {
  if (!baseline || patchesEqual(state.patch, baseline.patch)) {
    return;
  }
  const before = clampPatch(state.patch);
  recordEdit(before, null);
  state.patch = clampPatch(baseline.patch);
  state.activeSource = baseline.source;
  state.activePresetId = baseline.activePresetId;
  state.dirty = false;
  compareShowingB = false;
  coalesceKey = null;
  setStatus(`Reverted to ${baseline.label}.`, 'neutral');
  renderAll();
  persistHash(true);
  schedulePeak();
  updateToolbarState();
}

let playTimer = 0;

function clearPlayTimer(): void {
  if (playTimer) {
    window.clearTimeout(playTimer);
    playTimer = 0;
  }
}

async function playActive(): Promise<void> {
  const patch = clampPatch(state.patch);
  const ms = Math.round(patch.lengthMs);
  const playingText = `Playing ${ms} ms`;
  clearPlayTimer();
  try {
    await engine.play(patch);
    scope.pulse();
    setStatus(playingText, 'ok');
    playTimer = window.setTimeout(() => {
      playTimer = 0;
      if (state.status.text === playingText) {
        setStatus(DEFAULT_STATUS_TEXT, 'neutral');
      }
    }, patch.lengthMs + 100);
  } catch {
    setStatus(PLAY_ERROR_TEXT, 'error');
  }
}

function selectStarter(id: string): void {
  const preset = getStarter(id);
  if (!preset) {
    return;
  }
  loadPatch(preset.patch, 'starter', preset.id, false, preset.label);
  setStatus(DEFAULT_STATUS_TEXT, 'neutral');
  renderAll();
  persistHash();
  schedulePeak();
  void playActive();
}

function selectSaved(id: string): void {
  const preset = state.savedPresets.find((entry) => entry.id === id);
  if (!preset) {
    return;
  }
  loadPatch(preset.patch, 'saved', preset.id, false, preset.name);
  setStatus(DEFAULT_STATUS_TEXT, 'neutral');
  renderAll();
  persistHash();
  schedulePeak();
  void playActive();
}

function deleteSaved(id: string): void {
  const target = state.savedPresets.find((entry) => entry.id === id);
  if (!target) {
    return;
  }
  const next = state.savedPresets.filter((entry) => entry.id !== id);
  const persisted = saveSavedPresets(next);
  if (!persisted.ok) {
    setStatus(
      persisted.error ?? 'Could not update saved presets. Check browser storage permissions, then try again.',
      'error',
    );
    return;
  }
  state.savedPresets = next;
  if (state.activePresetId === id && state.activeSource === 'saved') {
    loadPatch(DEFAULT_PATCH, 'starter', 'soft-tap', false, 'Soft Tap');
    setStatus('Saved preset deleted. Soft Tap is loaded.', 'neutral');
    renderAll();
    persistHash();
    schedulePeak();
    return;
  }
  setStatus(`Deleted ${target.name}.`, 'neutral');
  renderAll();
}

function showSaveError(message: string): void {
  saveErrorEl.textContent = message;
  saveErrorEl.hidden = false;
  saveNameInput.setAttribute('aria-invalid', 'true');
  saveNameInput.focus();
  setStatus(message, 'error');
}

function showStorageError(message: string): void {
  saveErrorEl.textContent = message;
  saveErrorEl.hidden = false;
  saveNameInput.setAttribute('aria-invalid', 'false');
  setStatus(message, 'error');
}

function clearSaveError(): void {
  saveErrorEl.textContent = '';
  saveErrorEl.hidden = true;
  saveNameInput.setAttribute('aria-invalid', 'false');
}

function uniqueSavedName(base: string): string {
  const used = new Set<string>();
  for (const preset of STARTER_PRESETS) {
    used.add(preset.label.toLowerCase());
  }
  for (const preset of state.savedPresets) {
    used.add(preset.name.toLowerCase());
  }
  const trimmed = base.trim().slice(0, 40) || 'Untitled patch';
  if (!used.has(trimmed.toLowerCase())) {
    return trimmed;
  }
  for (let n = 2; n <= 99; n += 1) {
    const suffix = ` ${n}`;
    const stem = trimmed.slice(0, Math.max(1, 40 - suffix.length)).trimEnd();
    const candidate = `${stem}${suffix}`;
    if (!used.has(candidate.toLowerCase())) {
      return candidate.slice(0, 40);
    }
  }
  const suffix = ` ${Date.now().toString(36).slice(-4)}`;
  return `${trimmed.slice(0, Math.max(1, 40 - suffix.length)).trimEnd()}${suffix}`;
}

let saveCounter = 0;

function createSavedId(): string {
  let id = '';
  do {
    saveCounter += 1;
    id = `saved-${Date.now().toString(36)}-${saveCounter.toString(36)}`;
  } while (state.savedPresets.some((entry) => entry.id === id));
  return id;
}

function handleSaveSubmit(event: SubmitEvent): void {
  event.preventDefault();
  const raw = saveNameInput.value.trim();
  if (!raw) {
    showSaveError('Enter a preset name before saving.');
    return;
  }

  const activeSaved =
    state.activeSource === 'saved' && state.activePresetId
      ? state.savedPresets.find((entry) => entry.id === state.activePresetId)
      : undefined;
  const updating = Boolean(
    activeSaved && activeSaved.name === raw && state.patch.name === activeSaved.name,
  );

  if (!updating && state.savedPresets.length >= MAX_SAVED_PRESETS) {
    showSaveError(
      `You have ${MAX_SAVED_PRESETS} saved presets, which is the limit. Delete a saved preset to make room, then save again.`,
    );
    return;
  }

  const finalName = updating && activeSaved ? activeSaved.name : uniqueSavedName(raw);
  const patchToSave = clampPatch({ ...state.patch, name: finalName });
  const now = Date.now();
  let id: string;
  let next: SavedPreset[];
  if (updating && activeSaved) {
    id = activeSaved.id;
    next = state.savedPresets.map((entry) =>
      entry.id === id
        ? { ...entry, name: finalName, patch: patchToSave, updatedAt: now }
        : entry,
    );
  } else {
    id = createSavedId();
    next = [
      ...state.savedPresets,
      { id, name: finalName, patch: patchToSave, updatedAt: now },
    ];
  }

  const persisted = saveSavedPresets(next);
  if (!persisted.ok) {
    showStorageError(
      persisted.error ??
        'Could not save presets on this device. Check browser storage permissions or clear space, then try again.',
    );
    return;
  }

  state.savedPresets = next;
  state.patch = patchToSave;
  state.activeSource = 'saved';
  state.activePresetId = id;
  state.dirty = false;
  baseline = {
    patch: clampPatch(patchToSave),
    source: 'saved',
    activePresetId: id,
    label: finalName,
  };
  resetEditingState();
  saveNameInput.value = '';
  clearSaveError();
  setStatus(`Saved ${finalName} on this device.`, 'ok');
  renderAll();
  persistHash();
  schedulePeak();
  updateToolbarState();
}

for (const binding of sliderBindings) {
  binding.input.min = String(binding.min);
  binding.input.max = String(binding.max);
  binding.input.step = String(binding.step);
  binding.input.addEventListener('input', () => {
    const raw = Number(binding.input.value);
    if (!Number.isFinite(raw)) {
      return;
    }
    const next = clamp(raw, binding.min, binding.max);
    const current = binding.get(state.patch);
    if (next === current) {
      binding.output.textContent = binding.format(current, state.patch);
      return;
    }
    const before = clampPatch(state.patch);
    binding.set(state.patch, next);
    state.patch = clampPatch(state.patch);
    markEdited(false, before, `slider:${binding.testId}`);
  });
  binding.input.addEventListener('change', () => {
    persistHash(true);
  });
}

cutoffInput.min = '0';
cutoffInput.max = '1';
cutoffInput.step = '0.001';
cutoffInput.addEventListener('input', () => {
  const position = Number(cutoffInput.value);
  if (!Number.isFinite(position)) {
    return;
  }
  const min = PATCH_LIMITS.cutoff.min;
  const max = PATCH_LIMITS.cutoff.max;
  const hz = clamp(Math.round(logToLinear(position, min, max)), min, max);
  if (hz === state.patch.filter.cutoff) {
    cutoffOutput.textContent = `${Math.round(state.patch.filter.cutoff)} Hz`;
    return;
  }
  const before = clampPatch(state.patch);
  state.patch.filter.cutoff = hz;
  state.patch = clampPatch(state.patch);
  markEdited(false, before, 'slider:control-cutoff');
});
cutoffInput.addEventListener('change', () => {
  persistHash(true);
});

waveGroup.addEventListener('change', (event) => {
  const target = event.target;
  if (!(target instanceof HTMLInputElement) || target.type !== 'radio' || !target.checked) {
    return;
  }
  const value = target.value as Waveform;
  if (state.patch.osc.wave === value) {
    return;
  }
  const before = clampPatch(state.patch);
  state.patch.osc.wave = value;
  state.patch = clampPatch(state.patch);
  markEdited(true, before, null);
});

filterGroup.addEventListener('change', (event) => {
  const target = event.target;
  if (!(target instanceof HTMLInputElement) || target.type !== 'radio' || !target.checked) {
    return;
  }
  const value = target.value as FilterType;
  if (state.patch.filter.type === value) {
    return;
  }
  const before = clampPatch(state.patch);
  state.patch.filter.type = value;
  state.patch = clampPatch(state.patch);
  markEdited(true, before, null);
});

mutateButton.addEventListener('click', () => {
  const before = clampPatch(state.patch);
  state.patch = clampPatch(mutatePatch(state.patch));
  state.activeSource = 'custom';
  state.activePresetId = null;
  state.dirty = true;
  compareShowingB = false;
  recordEdit(before, null);
  setStatus('Mutated patch ready. Press Space to hear it.', 'neutral');
  renderAll();
  persistHash();
  schedulePeak();
});

undoButton.addEventListener('click', () => {
  handleUndo();
});

redoButton.addEventListener('click', () => {
  handleRedo();
});

revertButton.addEventListener('click', () => {
  handleRevert();
});

compareSetButton.addEventListener('click', () => {
  compareB = clampPatch(state.patch);
  compareShowingB = false;
  setStatus('B saved for comparison.', 'neutral');
  updateToolbarState();
});

compareToggleButton.addEventListener('click', () => {
  if (!compareB) {
    return;
  }
  const current = clampPatch(state.patch);
  const nextB = clampPatch(compareB);
  state.patch = nextB;
  compareB = current;
  compareShowingB = !compareShowingB;
  state.activeSource = 'custom';
  state.activePresetId = null;
  state.dirty = baseline ? !patchesEqual(state.patch, baseline.patch) : true;
  coalesceKey = null;
  setStatus(compareShowingB ? 'Showing B.' : 'Showing A.', 'neutral');
  renderAll();
  persistHash(true);
  schedulePeak();
  updateToolbarState();
});

playTrigger.addEventListener('click', () => {
  void playActive();
});

const PREWARM_SELECTOR =
  '.preset-btn,[data-testid="play-trigger"],[data-testid="sticky-play"],[data-testid="test-toggle"],[data-testid="test-button"],[data-testid="test-checkbox"],[data-testid^="test-tab-"],[data-testid="test-toast-trigger"]';

function handlePrewarmPointerDown(event: PointerEvent): void {
  const target = event.target;
  if (target instanceof Element && target.closest(PREWARM_SELECTOR)) {
    engine.prime();
  }
}
document.addEventListener('pointerdown', handlePrewarmPointerDown, {
  capture: true,
  passive: true,
});

stickyPlayButton.addEventListener('click', () => {
  engine.prime();
  void playActive();
});

const mobileQuery = window.matchMedia('(max-width: 900px)');
let triggerVisible = true;

function updateTransport(): void {
  const show = mobileQuery.matches && !triggerVisible;
  stickyTransport.hidden = !show;
  document.body.classList.toggle('has-transport', show);
}

let triggerObserver: IntersectionObserver | null = null;
if (typeof IntersectionObserver === 'function') {
  triggerObserver = new IntersectionObserver(
    (entries) => {
      const entry = entries[entries.length - 1];
      triggerVisible = entry ? entry.isIntersecting : true;
      updateTransport();
    },
    { threshold: 0.01 },
  );
  triggerObserver.observe(playTrigger);
}
mobileQuery.addEventListener('change', updateTransport);

function isFormTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) {
    return false;
  }
  return Boolean(
    target.closest(
      'input, textarea, select, button, a, [contenteditable=""], [contenteditable="true"], [role="switch"], [role="tab"]',
    ),
  );
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) {
    return false;
  }
  return Boolean(
    target.closest(
      'input, textarea, select, [contenteditable=""], [contenteditable="true"], [role="textbox"]',
    ),
  );
}

function openShortcuts(): void {
  if (shortcutsDialog.open) {
    return;
  }
  try {
    shortcutsDialog.showModal();
  } catch {
    shortcutsDialog.setAttribute('open', '');
  }
}

function closeShortcuts(): void {
  if (shortcutsDialog.open) {
    try {
      shortcutsDialog.close();
    } catch {
      shortcutsDialog.removeAttribute('open');
    }
  } else {
    shortcutsDialog.removeAttribute('open');
  }
}

function toggleShortcuts(): void {
  if (shortcutsDialog.open) {
    closeShortcuts();
  } else {
    openShortcuts();
  }
}

window.addEventListener('keydown', (event) => {
  const isSpace = event.key === ' ' || event.code === 'Space';
  if (isSpace) {
    if (!prefs.spacePlays) {
      return;
    }
    if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) {
      return;
    }
    if (isFormTarget(event.target)) {
      return;
    }
    event.preventDefault();
    engine.prime();
    void playActive();
    return;
  }

  if (shortcutsDialog.open) {
    return;
  }

  if (event.key.toLowerCase() === 'z' && (event.metaKey || event.ctrlKey) && !event.altKey) {
    if (isEditableTarget(event.target)) {
      return;
    }
    event.preventDefault();
    if (event.shiftKey) {
      handleRedo();
    } else {
      handleUndo();
    }
    return;
  }

  if (isEditableTarget(event.target) || event.metaKey || event.ctrlKey || event.altKey || event.repeat) {
    return;
  }

  if (event.key === '?' || (event.key === '/' && event.shiftKey)) {
    event.preventDefault();
    toggleShortcuts();
    return;
  }

  if (event.key === 'm' || event.key === 'M') {
    event.preventDefault();
    mutateButton.click();
    return;
  }

  if (event.key === 'r' || event.key === 'R') {
    if (!revertButton.disabled) {
      event.preventDefault();
      handleRevert();
    }
    return;
  }

  if (event.key >= '1' && event.key <= '8') {
    const preset = STARTER_PRESETS[Number(event.key) - 1];
    if (preset) {
      event.preventDefault();
      selectStarter(preset.id);
    }
  }
});

let downloadBusy = false;
let copyResetTimer = 0;

const DOWNLOAD_LABEL = 'Download .wav';

downloadButton.addEventListener('click', async () => {
  if (downloadBusy) {
    return;
  }
  downloadBusy = true;
  downloadButton.disabled = true;
  downloadButton.setAttribute('aria-busy', 'true');
  downloadButton.textContent = 'Rendering...';
  try {
    const patch = clampPatch(state.patch);
    const result = await renderCache.get(patch);
    const blob = new Blob([result.wav], { type: 'audio/wav' });
    const filename = `tock-${slugifyName(patch.name)}-${Math.round(result.durationMs)}ms.wav`;
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    anchor.rel = 'noopener';
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => {
      URL.revokeObjectURL(url);
    }, 1000);
    exportStatusEl.textContent = `Downloaded ${filename} at 44.1 kHz mono, 16-bit.`;
  } catch {
    const message = 'Could not render this WAV. Try a shorter patch or a current browser.';
    exportStatusEl.textContent = message;
    setStatus(message, 'error');
  } finally {
    downloadBusy = false;
    downloadButton.disabled = false;
    downloadButton.removeAttribute('aria-busy');
    downloadButton.textContent = DOWNLOAD_LABEL;
  }
});

function selectSnippet(): void {
  snippetPreview.focus();
  try {
    const range = document.createRange();
    range.selectNodeContents(snippetPreview);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
  } catch {
    // Selection is a convenience; the status still gives manual recovery.
  }
}

copySnippetButton.addEventListener('click', async () => {
  const format = activeExportFormat;
  const text = generateExportText(clampPatch(state.patch), format);
  const copied = await copyText(text);
  if (copied) {
    copySnippetButton.removeAttribute('aria-label');
    copySnippetButton.textContent = 'Copied';
    exportStatusEl.textContent = COPY_STATUS[format];
    if (copyResetTimer) {
      window.clearTimeout(copyResetTimer);
    }
    copyResetTimer = window.setTimeout(() => {
      copyResetTimer = 0;
      copySnippetButton.textContent = COPY_LABELS[activeExportFormat];
      copySnippetButton.removeAttribute('aria-label');
      if (exportStatusEl.textContent === COPY_STATUS[format]) {
        exportStatusEl.textContent = EXPORT_DEFAULT_TEXT;
      }
    }, 1600);
    return;
  }
  selectSnippet();
  const message = `Could not copy automatically. The ${SNIPPET_FALLBACK_LABELS[format]} is selected; copy it manually.`;
  copySnippetButton.setAttribute('aria-label', message);
  exportStatusEl.textContent = message;
  setStatus(message, 'error');
  if (copyResetTimer) {
    window.clearTimeout(copyResetTimer);
  }
  copyResetTimer = window.setTimeout(() => {
    copyResetTimer = 0;
    copySnippetButton.textContent = COPY_LABELS[activeExportFormat];
    copySnippetButton.removeAttribute('aria-label');
  }, 1600);
});

copyLinkButton.addEventListener('click', async () => {
  persistHash(true);
  const copied = await copyText(location.href);
  if (copied) {
    setStatus('Link copied', 'ok');
  } else {
    setStatus('Could not copy the link. Select the address bar and copy it manually.', 'error');
  }
});

saveForm.addEventListener('submit', (event) => {
  handleSaveSubmit(event as SubmitEvent);
});
saveNameInput.addEventListener('input', () => {
  if (!saveErrorEl.hidden && saveNameInput.getAttribute('aria-invalid') === 'true') {
    clearSaveError();
  }
});

presetSearch.addEventListener('input', () => {
  presetQuery = presetSearch.value;
  renderPresetLists();
});

presetSetFilter.addEventListener('change', () => {
  const value = presetSetFilter.value;
  presetSet = PRESET_SETS.some((option) => option.id === value) ? (value as PresetSet) : 'all';
  renderPresetLists();
});

presetCategoryFilter.addEventListener('change', () => {
  const value = presetCategoryFilter.value;
  const option = PRESET_CATEGORIES.find((entry) => entry.id === value);
  presetCategory = option ? (option.id as PresetCategory | 'all') : 'all';
  renderPresetLists();
});

presetClearFilters.addEventListener('click', () => {
  presetQuery = '';
  presetSet = 'all';
  presetCategory = 'all';
  presetSearch.value = '';
  presetSetFilter.value = 'all';
  presetCategoryFilter.value = 'all';
  renderPresetLists();
  presetSearch.focus();
  setStatus('Filters cleared.', 'neutral');
});

for (const tab of exportTabs) {
  tab.addEventListener('click', () => {
    const format = tab.dataset.exportFormat;
    if (format) {
      setExportFormat(format as ExportFormat);
    }
  });
}

exportTabsEl.addEventListener('keydown', (event) => {
  const keys = ['ArrowRight', 'ArrowLeft', 'Home', 'End'];
  if (!keys.includes(event.key) || exportTabs.length === 0) {
    return;
  }
  const focusedIndex = exportTabs.findIndex((tab) => tab === event.target);
  const currentIndex =
    focusedIndex >= 0
      ? focusedIndex
      : exportTabs.findIndex((tab) => tab.dataset.exportFormat === activeExportFormat);
  let nextIndex = currentIndex < 0 ? 0 : currentIndex;
  if (event.key === 'ArrowRight') {
    nextIndex = (nextIndex + 1) % exportTabs.length;
  } else if (event.key === 'ArrowLeft') {
    nextIndex = (nextIndex - 1 + exportTabs.length) % exportTabs.length;
  } else if (event.key === 'Home') {
    nextIndex = 0;
  } else if (event.key === 'End') {
    nextIndex = exportTabs.length - 1;
  }
  event.preventDefault();
  const nextTab = exportTabs[nextIndex];
  const format = nextTab?.dataset.exportFormat;
  if (format) {
    setExportFormat(format as ExportFormat, true);
  }
});

shortcutsButton.addEventListener('click', () => {
  openShortcuts();
});

shortcutsClose.addEventListener('click', () => {
  closeShortcuts();
});

shortcutsDialog.addEventListener('click', (event) => {
  if (event.target === shortcutsDialog) {
    closeShortcuts();
  }
});

shortcutsDialog.addEventListener('close', () => {
  if (shortcutsButton.isConnected && !shortcutsButton.hidden) {
    shortcutsButton.focus();
  }
});

previewMuteButton.addEventListener('click', () => {
  prefs = { ...prefs, previewMuted: !prefs.previewMuted };
  engine.setMonitor(prefs.previewVolume, prefs.previewMuted);
  updateMonitorUI();
  if (persistPrefs()) {
    setStatus(prefs.previewMuted ? 'Monitor muted.' : 'Monitor unmuted.', 'neutral');
  }
});

previewVolumeInput.addEventListener('input', () => {
  const raw = Number(previewVolumeInput.value);
  if (!Number.isFinite(raw)) {
    return;
  }
  const volume = clamp(raw, 0, 1);
  prefs = { ...prefs, previewVolume: volume };
  engine.setMonitor(volume, prefs.previewMuted);
  previewVolumeValue.textContent = `${Math.round(volume * 100)}%`;
  persistPrefs();
  updateMonitorUI();
});

spaceToggle.addEventListener('change', () => {
  prefs = { ...prefs, spacePlays: spaceToggle.checked };
  updateMonitorUI();
  if (persistPrefs()) {
    setStatus(
      prefs.spacePlays ? 'Space shortcut on.' : 'Space shortcut off. Use Play to play.',
      'neutral',
    );
  }
});

const tester = initContextTester({
  onAction: () => {
    void playActive();
  },
});

function handleHashChange(): void {
  hashWriter.cancel();
  const resolved = resolveHash();
  loadPatch(resolved.patch, resolved.source, resolved.activePresetId, false);
  state.status = resolved.status;
  renderAll();
  schedulePeak();
  hashWriter = new HashWriter({ delayMs: 280 });
}
window.addEventListener('hashchange', handleHashChange);

updateMonitorUI();
updateTransport();
setExportFormat('function');
renderAll();
const initialPeakToken = ++peakToken;
void computePeak(initialPeakToken);

window.addEventListener('pagehide', () => {
  persistHash(true);
  hashWriter.cancel();
  clearPlayTimer();
  if (peakTimer) {
    window.clearTimeout(peakTimer);
    peakTimer = 0;
  }
  if (snippetTimer) {
    window.clearTimeout(snippetTimer);
    snippetTimer = 0;
  }
  if (copyResetTimer) {
    window.clearTimeout(copyResetTimer);
    copyResetTimer = 0;
  }
  triggerObserver?.disconnect();
  mobileQuery.removeEventListener('change', updateTransport);
  document.removeEventListener('pointerdown', handlePrewarmPointerDown, { capture: true });
  scope.dispose();
  tester.dispose();
  engine.dispose();
});




