import '../styles/tokens.css';
import '../styles/base.css';
import '../styles/studio.css';

import { TockEngine, renderPatch } from '../audio/engine';
import { DEFAULT_PATCH, STARTER_PRESETS, getStarter } from '../audio/presets';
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
import { generateTsSnippet } from '../audio/snippet';
import { ScopeView } from './scope';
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
const initialHash = resolveHash();
let initialStatus = initialHash.status;
if (savedLoad.error) {
  initialStatus = {
    text: `${initialStatus.text} ${savedLoad.error}`,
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

const engine = new TockEngine();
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

function updateSnippet(): void {
  snippetPreview.textContent = generateTsSnippet(clampPatch(state.patch));
}

function syncControls(): void {
  patchNameEl.textContent = state.patch.name;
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
  starterList.replaceChildren();
  for (const preset of STARTER_PRESETS) {
    const item = document.createElement('li');
    item.className = 'preset-item';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'preset-btn';
    button.dataset.testid = `preset-${preset.id}`;
    const active = state.activeSource === 'starter' && state.activePresetId === preset.id;
    button.setAttribute('aria-pressed', active ? 'true' : 'false');
    if (active) {
      button.classList.add('is-active');
    }
    button.title = preset.blurb;
    const name = document.createElement('span');
    name.className = 'preset-btn__name';
    name.textContent = preset.label;
    const meta = document.createElement('span');
    meta.className = 'preset-btn__meta mono';
    meta.textContent = `${Math.round(preset.patch.lengthMs)} ms`;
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
}

function renderAll(): void {
  syncControls();
  updateSaveState();
  renderPresetLists();
  updateSnippet();
  scope.setPatch(state.patch);
  applyStatus();
}

function persistHash(): void {
  try {
    history.replaceState(null, '', patchToHash(state.patch));
  } catch {
    // Ignore history restrictions; the patch remains usable in this tab.
  }
}

let peakTimer = 0;
let peakToken = 0;

async function computePeak(token: number): Promise<void> {
  try {
    const result = await renderPatch(clampPatch(state.patch));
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
}

function markEdited(): void {
  const editingSaved =
    state.activeSource === 'saved' &&
    state.activePresetId !== null &&
    state.savedPresets.some((preset) => preset.id === state.activePresetId);
  if (!editingSaved) {
    state.activeSource = 'custom';
    state.activePresetId = null;
  }
  state.dirty = true;
  renderAll();
  persistHash();
  schedulePeak();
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
  saveNameInput.value = '';
  clearSaveError();
  setStatus(`Saved ${finalName} on this device.`, 'ok');
  renderAll();
  persistHash();
  schedulePeak();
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
    binding.set(state.patch, next);
    state.patch = clampPatch(state.patch);
    markEdited();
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
  state.patch.filter.cutoff = hz;
  state.patch = clampPatch(state.patch);
  markEdited();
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
  state.patch.osc.wave = value;
  state.patch = clampPatch(state.patch);
  markEdited();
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
  state.patch.filter.type = value;
  state.patch = clampPatch(state.patch);
  markEdited();
});

mutateButton.addEventListener('click', () => {
  state.patch = clampPatch(mutatePatch(state.patch));
  state.activeSource = 'custom';
  state.activePresetId = null;
  state.dirty = true;
  setStatus('Mutated patch ready. Press Space to hear it.', 'neutral');
  renderAll();
  persistHash();
  schedulePeak();
});

playTrigger.addEventListener('click', () => {
  void playActive();
});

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

window.addEventListener('keydown', (event) => {
  if (event.key !== ' ' && event.code !== 'Space') {
    return;
  }
  if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) {
    return;
  }
  if (isFormTarget(event.target)) {
    return;
  }
  event.preventDefault();
  void playActive();
});

let downloadBusy = false;
let copyResetTimer = 0;

const DOWNLOAD_LABEL = 'Download .wav';
const COPY_SNIPPET_LABEL = 'Copy TypeScript';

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
    const result = await renderPatch(patch);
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

copySnippetButton.addEventListener('click', async () => {
  const code = generateTsSnippet(clampPatch(state.patch));
  const copied = await copyText(code);
  if (copied) {
    copySnippetButton.textContent = 'Copied';
    exportStatusEl.textContent = 'TypeScript snippet copied.';
    if (copyResetTimer) {
      window.clearTimeout(copyResetTimer);
    }
    copyResetTimer = window.setTimeout(() => {
      copyResetTimer = 0;
      copySnippetButton.textContent = COPY_SNIPPET_LABEL;
      if (exportStatusEl.textContent === 'TypeScript snippet copied.') {
        exportStatusEl.textContent = EXPORT_DEFAULT_TEXT;
      }
    }, 1600);
    return;
  }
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
  const message = 'Could not copy automatically. The code is selected; copy it manually.';
  exportStatusEl.textContent = message;
  setStatus(message, 'error');
});

copyLinkButton.addEventListener('click', async () => {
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

const tester = initContextTester({
  onAction: () => {
    void playActive();
  },
});

function handleHashChange(): void {
  const resolved = resolveHash();
  loadPatch(resolved.patch, resolved.source, resolved.activePresetId, false);
  state.status = resolved.status;
  renderAll();
  schedulePeak();
}
window.addEventListener('hashchange', handleHashChange);

renderAll();
const initialPeakToken = ++peakToken;
void computePeak(initialPeakToken);

window.addEventListener('pagehide', () => {
  clearPlayTimer();
  if (peakTimer) {
    window.clearTimeout(peakTimer);
    peakTimer = 0;
  }
  if (copyResetTimer) {
    window.clearTimeout(copyResetTimer);
    copyResetTimer = 0;
  }
  scope.dispose();
  tester.dispose();
  engine.dispose();
});




