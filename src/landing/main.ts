import '../styles/tokens.css';
import '../styles/base.css';
import './vendor/scrollcraft.css';
import '../styles/landing.css';

import { TockEngine, renderPatch } from '../audio/engine';
import { DEFAULT_PATCH, getStarter } from '../audio/presets';
import { clampPatch, slugifyName, type TockPatch } from '../audio/patch';
import { generateTsSnippet } from '../audio/snippet';
import { ScopeView } from '../studio/scope';
import { copyText } from '../shared/clipboard';
import { byTestId, clamp } from '../shared/dom';
import { loadPrefs } from '../shared/prefs';

interface StationDef {
  id: string;
  label: string;
  presetId: string;
  start: number;
  end: number;
}

const STATIONS: readonly StationDef[] = [
  { id: 'arrival', label: 'Arrival', presetId: 'soft-tap', start: 0, end: 0.08 },
  { id: 'tap', label: 'Tap', presetId: 'soft-tap', start: 0.08, end: 0.26 },
  { id: 'switch', label: 'Switch', presetId: 'toggle-on', start: 0.26, end: 0.42 },
  { id: 'chime', label: 'Chime', presetId: 'success-chime', start: 0.42, end: 0.54 },
  { id: 'thud', label: 'Thud', presetId: 'error-thud', start: 0.54, end: 0.82 },
  { id: 'export', label: 'Export', presetId: 'error-thud', start: 0.82, end: 1.0001 },
];

const LAST_STATION = STATIONS[STATIONS.length - 1] ?? {
  id: 'arrival',
  label: 'Arrival',
  presetId: 'soft-tap',
  start: 0,
  end: 1,
};

const DEFAULT_HINT = 'Not a video. This is the real bench. Scroll to retune, press Space to play.';
const SPACE_OFF_HINT = 'Space shortcut is off. Use Play to hear the patch.';
const PLAY_ERROR_TEXT =
  'Could not play this patch. Check that this browser allows audio, then try again.';
const EXPORT_DEFAULT_TEXT = '44.1 kHz mono WAV, trimmed to the audible tail.';
const COPY_LABEL = 'Copy TypeScript';
const DOWNLOAD_LABEL = 'Download .wav';
const READY_TEXT = 'Ready';
const SNIPPET_FALLBACK_LABEL = 'Select the code and copy it manually.';

const stageEl = document.querySelector<HTMLElement>('[data-sc-stage]');
if (!stageEl) {
  throw new Error('Missing landing stage.');
}
const stage: HTMLElement = stageEl;

const act = byTestId('landing-act');
const canvas = byTestId<HTMLCanvasElement>('landing-scope');
const trigger = byTestId<HTMLButtonElement>('landing-trigger');
const heroBtn = byTestId<HTMLButtonElement>('landing-hero-play');
const hintEl = document.querySelector<HTMLElement>('.landing-hint');
const statusEl = byTestId('landing-status');
const stationLabel = byTestId('landing-station-label');
const patchName = byTestId('landing-patch-name');
const durationEl = byTestId('landing-duration');
const freqEl = byTestId('landing-freq');
const dropEl = byTestId('landing-drop');
const cutoffEl = byTestId('landing-cutoff');
const noiseEl = byTestId('landing-noise');
const decayEl = byTestId('landing-decay');
const toggle = byTestId<HTMLButtonElement>('landing-toggle');
const toggleState = document.querySelector<HTMLElement>('[data-landing-toggle-state]');
const tapNoiseEl = document.querySelector<HTMLElement>('[data-landing-tap-noise]');
const tapDecayEl = document.querySelector<HTMLElement>('[data-landing-tap-decay]');
const exportStatus = byTestId('landing-export-status');
const snippetEl = byTestId<HTMLPreElement>('landing-snippet');
const downloadBtn = byTestId<HTMLButtonElement>('landing-download-wav');
const copyBtn = byTestId<HTMLButtonElement>('landing-copy-snippet');
const progress = byTestId('landing-progress');
const progressSpans = Array.from(progress.querySelectorAll<HTMLElement>('span'));
const stationArticles = Array.from(document.querySelectorAll<HTMLElement>('.landing-station'));

const spacePlays = loadPrefs().prefs.spacePlays;
if (hintEl) {
  hintEl.textContent = spacePlays ? DEFAULT_HINT : SPACE_OFF_HINT;
}

const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
const finePointerQuery = window.matchMedia('(hover: hover) and (pointer: fine)');

const engine = new TockEngine();
const scope = new ScopeView(canvas, { reducedMotion: motionQuery.matches });
scope.attachEngine(engine);

const softTapPatch = clampPatch(getStarter('soft-tap')?.patch ?? DEFAULT_PATCH);
let activePatch: TockPatch = softTapPatch;
let currentStationId: string | null = null;
let syncRaf = 0;
let pointerRaf = 0;
let playTimer = 0;
let heroTimer = 0;
let copyTimer = 0;
let downloadBusy = false;
const revokeTimers: number[] = [];
let pendingLightX = 0;
let pendingLightY = 0;

function setStatus(text: string, kind: 'neutral' | 'ok' | 'error'): void {
  statusEl.textContent = text;
  statusEl.dataset.kind = kind;
}

function formatSigned(value: number): string {
  const rounded = Math.round(value);
  return rounded > 0 ? `+${rounded}` : String(rounded);
}

function updateReadouts(patch: TockPatch): void {
  durationEl.textContent = `${Math.round(patch.lengthMs)} ms`;
  freqEl.textContent = `${Math.round(patch.pitch.freq)} Hz`;
  const drop = Math.round(patch.pitch.dropSemitones);
  dropEl.textContent = `${formatSigned(drop)} ${Math.abs(drop) === 1 ? 'semitone' : 'semitones'}`;
  cutoffEl.textContent = `${Math.round(patch.filter.cutoff)} Hz`;
  noiseEl.textContent = `Noise ${patch.noise.level.toFixed(2)}`;
  decayEl.textContent = `Decay ${Math.round(patch.amp.decayMs)} ms`;

  if (tapNoiseEl) {
    tapNoiseEl.textContent = patch.noise.level.toFixed(2);
  }
  if (tapDecayEl) {
    tapDecayEl.textContent = `${Math.round(patch.amp.decayMs)} ms`;
  }
}

function applyStation(station: StationDef): void {
  if (currentStationId === station.id) {
    return;
  }
  currentStationId = station.id;
  activePatch = clampPatch(getStarter(station.presetId)?.patch ?? DEFAULT_PATCH);

  stage.dataset.station = station.id;
  stationLabel.textContent = station.label;
  patchName.textContent = activePatch.name;
  for (const article of stationArticles) {
    article.dataset.active = article.dataset.station === station.id ? 'true' : 'false';
  }

  updateReadouts(activePatch);
  scope.setPatch(activePatch);
  canvas.setAttribute('aria-label', `Waveform preview for ${activePatch.name}`);

  const snippet = generateTsSnippet(activePatch);
  snippetEl.textContent = snippet;

  const stationIndex = STATIONS.findIndex((entry) => entry.id === station.id);
  progressSpans.forEach((span, index) => {
    span.dataset.active = index <= stationIndex ? 'true' : 'false';
  });
}

function stationForProgress(p: number): StationDef {
  for (const station of STATIONS) {
    if (p >= station.start && p < station.end) {
      return station;
    }
  }
  return LAST_STATION;
}

function syncScroll(): void {
  const total = act.offsetHeight - window.innerHeight;
  const rect = act.getBoundingClientRect();
  const p = total <= 0 ? 0 : clamp(-rect.top / total, 0, 1);
  applyStation(stationForProgress(p));
}

function scheduleSync(): void {
  if (syncRaf !== 0) {
    return;
  }
  syncRaf = requestAnimationFrame(() => {
    syncRaf = 0;
    syncScroll();
  });
}

async function playActive(): Promise<void> {
  const patch = activePatch;
  if (playTimer !== 0) {
    clearTimeout(playTimer);
    playTimer = 0;
  }
  try {
    await engine.play(patch);
  } catch {
    setStatus(PLAY_ERROR_TEXT, 'error');
    return;
  }
  scope.pulse();
  const playingText = `Playing ${Math.round(patch.lengthMs)} ms`;
  setStatus(playingText, 'ok');
  playTimer = window.setTimeout(() => {
    playTimer = 0;
    if (statusEl.textContent === playingText) {
      setStatus(READY_TEXT, 'neutral');
    }
  }, Math.round(patch.lengthMs) + 100);
}

async function playSoftTap(): Promise<void> {
  if (playTimer !== 0) {
    clearTimeout(playTimer);
    playTimer = 0;
  }
  engine.prime();
  if (heroTimer !== 0) {
    clearTimeout(heroTimer);
  }
  heroBtn.classList.add('is-playing');
  heroTimer = window.setTimeout(() => {
    heroTimer = 0;
    heroBtn.classList.remove('is-playing');
  }, Math.round(softTapPatch.lengthMs) + 100);
  try {
    await engine.play(softTapPatch);
  } catch {
    setStatus(PLAY_ERROR_TEXT, 'error');
    return;
  }
  scope.pulse();
  const playingText = `Playing ${Math.round(softTapPatch.lengthMs)} ms`;
  setStatus(playingText, 'ok');
  playTimer = window.setTimeout(() => {
    playTimer = 0;
    if (statusEl.textContent === playingText) {
      setStatus(READY_TEXT, 'neutral');
    }
  }, Math.round(softTapPatch.lengthMs) + 100);
}

function onHeroClick(): void {
  void playSoftTap();
}

function onTriggerClick(): void {
  void playActive();
}

function onKeyDown(event: KeyboardEvent): void {
  if (!spacePlays) {
    return;
  }
  if (event.key !== ' ' && event.code !== 'Space') {
    return;
  }
  if (event.repeat || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) {
    return;
  }
  if (event.defaultPrevented) {
    return;
  }
  const target = event.target;
  if (
    target instanceof Element &&
    target.closest(
      'input,textarea,select,button,a,[contenteditable],[contenteditable="true"],[role="switch"],[role="tab"]',
    )
  ) {
    return;
  }
  event.preventDefault();
  void playActive();
}

function onToggleClick(): void {
  const next = toggle.getAttribute('aria-checked') !== 'true';
  toggle.setAttribute('aria-checked', next ? 'true' : 'false');
  toggle.dataset.state = next ? 'on' : 'off';
  if (toggleState) {
    toggleState.textContent = next ? 'On' : 'Off';
  }
  void playActive();
}

function onPointerMove(event: PointerEvent): void {
  if (!finePointerQuery.matches || motionQuery.matches) {
    return;
  }
  const rect = stage.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) {
    return;
  }
  pendingLightX = clamp((event.clientX - rect.left) / rect.width, 0, 1) * 100;
  pendingLightY = clamp((event.clientY - rect.top) / rect.height, 0, 1) * 100;
  if (pointerRaf !== 0) {
    return;
  }
  pointerRaf = requestAnimationFrame(() => {
    pointerRaf = 0;
    stage.style.setProperty('--light-x', `${pendingLightX.toFixed(1)}%`);
    stage.style.setProperty('--light-y', `${pendingLightY.toFixed(1)}%`);
  });
}

function onPointerLeave(): void {
  if (pointerRaf !== 0) {
    cancelAnimationFrame(pointerRaf);
    pointerRaf = 0;
  }
  stage.style.removeProperty('--light-x');
  stage.style.removeProperty('--light-y');
}

function triggerDownload(url: string, filename: string): void {
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
}

async function onDownloadClick(): Promise<void> {
  if (downloadBusy) {
    return;
  }
  downloadBusy = true;
  const patch = activePatch;
  downloadBtn.disabled = true;
  downloadBtn.textContent = 'Rendering...';
  try {
    const result = await renderPatch(patch);
    const filename = `tock-${slugifyName(patch.name)}-${Math.round(result.durationMs)}ms.wav`;
    const blob = new Blob([result.wav], { type: 'audio/wav' });
    const url = URL.createObjectURL(blob);
    triggerDownload(url, filename);
    const revokeTimer = window.setTimeout(() => {
      URL.revokeObjectURL(url);
    }, 1000);
    revokeTimers.push(revokeTimer);
    exportStatus.textContent = `Downloaded ${filename} at 44.1 kHz mono, 16-bit.`;
  } catch {
    exportStatus.textContent = 'Could not render this WAV. Try a shorter patch or a current browser.';
  } finally {
    downloadBusy = false;
    downloadBtn.disabled = false;
    downloadBtn.textContent = DOWNLOAD_LABEL;
  }
}

function selectSnippet(): void {
  try {
    snippetEl.focus({ preventScroll: true });
    const range = document.createRange();
    range.selectNodeContents(snippetEl);
    const selection = window.getSelection();
    if (selection) {
      selection.removeAllRanges();
      selection.addRange(range);
    }
  } catch {
    // The status text still tells the visitor how to recover manually.
  }
}

async function onCopyClick(): Promise<void> {
  if (copyTimer !== 0) {
    clearTimeout(copyTimer);
    copyTimer = 0;
  }
  const snippet = generateTsSnippet(activePatch);
  const copied = await copyText(snippet);
  if (copied) {
    copyBtn.textContent = 'Copied';
    exportStatus.textContent = 'TypeScript snippet copied.';
  } else {
    selectSnippet();
    exportStatus.textContent = SNIPPET_FALLBACK_LABEL;
    if (copyBtn.getAttribute('aria-label') !== SNIPPET_FALLBACK_LABEL) {
      copyBtn.setAttribute('aria-label', SNIPPET_FALLBACK_LABEL);
    }
  }
  copyTimer = window.setTimeout(() => {
    copyTimer = 0;
    copyBtn.textContent = COPY_LABEL;
    copyBtn.removeAttribute('aria-label');
  }, 1600);
}

let scrollCraftRequested = false;
let idleHandle: number | null = null;
let idleTimer: number | null = null;

function mountScrollCraft(): void {
  if (scrollCraftRequested) {
    return;
  }
  scrollCraftRequested = true;
  void import('./vendor/scrollcraft.js')
    .then(() => {
      try {
        window.ScrollCraft?.mount(document.body);
      } catch {
        // Keep the page-local bench working if the engine cannot mount.
      }
    })
    .catch(() => undefined);
}

function onFirstGesture(): void {
  mountScrollCraft();
}

function onPrewarmPointerDown(event: PointerEvent): void {
  const target = event.target;
  if (!(target instanceof Element)) {
    return;
  }
  if (
    target.closest(
      '[data-testid="landing-hero-play"],[data-testid="landing-trigger"],[data-testid="landing-toggle"]',
    )
  ) {
    engine.prime();
  }
}

function onPageHide(): void {
  if (idleHandle !== null && typeof window.cancelIdleCallback === 'function') {
    window.cancelIdleCallback(idleHandle);
    idleHandle = null;
  }
  if (idleTimer !== null) {
    clearTimeout(idleTimer);
    idleTimer = null;
  }
  window.removeEventListener('pointerdown', onFirstGesture, { capture: true });
  window.removeEventListener('keydown', onFirstGesture, { capture: true });
  document.removeEventListener('pointerdown', onPrewarmPointerDown, { capture: true });
  if (syncRaf !== 0) {
    cancelAnimationFrame(syncRaf);
    syncRaf = 0;
  }
  if (pointerRaf !== 0) {
    cancelAnimationFrame(pointerRaf);
    pointerRaf = 0;
  }
  if (playTimer !== 0) {
    clearTimeout(playTimer);
    playTimer = 0;
  }
  if (heroTimer !== 0) {
    clearTimeout(heroTimer);
    heroTimer = 0;
  }
  heroBtn.classList.remove('is-playing');
  if (copyTimer !== 0) {
    clearTimeout(copyTimer);
    copyTimer = 0;
  }
  for (const timer of revokeTimers) {
    clearTimeout(timer);
  }
  revokeTimers.length = 0;
  scope.dispose();
  engine.dispose();
}

heroBtn.addEventListener('click', onHeroClick);
trigger.addEventListener('click', onTriggerClick);
toggle.addEventListener('click', onToggleClick);
downloadBtn.addEventListener('click', () => {
  void onDownloadClick();
});
copyBtn.addEventListener('click', () => {
  void onCopyClick();
});
window.addEventListener('keydown', onKeyDown);
window.addEventListener('scroll', scheduleSync, { passive: true });
window.addEventListener('resize', scheduleSync, { passive: true });
window.addEventListener('pagehide', onPageHide);
stage.addEventListener('pointermove', onPointerMove);
stage.addEventListener('pointerleave', onPointerLeave);
document.addEventListener('pointerdown', onPrewarmPointerDown, { capture: true, passive: true });
window.addEventListener('pointerdown', onFirstGesture, { capture: true, passive: true, once: true });
window.addEventListener('keydown', onFirstGesture, { capture: true, once: true });

if (typeof window.requestIdleCallback === 'function') {
  idleHandle = window.requestIdleCallback(
    () => {
      idleHandle = null;
      mountScrollCraft();
    },
    { timeout: 2500 },
  );
} else {
  idleTimer = window.setTimeout(() => {
    idleTimer = null;
    mountScrollCraft();
  }, 1200);
}

setStatus(READY_TEXT, 'neutral');
exportStatus.textContent = EXPORT_DEFAULT_TEXT;
applyStation(STATIONS[0] ?? LAST_STATION);
syncScroll();
scheduleSync();
requestAnimationFrame(scheduleSync);
if (document.fonts) {
  void document.fonts.ready.then(scheduleSync).catch(() => undefined);
}
