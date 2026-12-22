import { clampPatch, type TockPatch } from './patch';
import { STARTER_PRESETS } from './presets';

export type ExportFormat = 'function' | 'vanilla' | 'autowire' | 'agent' | 'json';

export interface ExportFormatOption {
  id: ExportFormat;
  label: string;
  hint: string;
}

export const EXPORT_FORMATS: readonly ExportFormatOption[] = [
  { id: 'function', label: 'Function', hint: 'A compact playTock(ctx, when) function.' },
  { id: 'vanilla', label: 'Vanilla helper', hint: 'One shared AudioContext with unlock and optional throttle.' },
  { id: 'autowire', label: 'Auto-wire', hint: 'Bind [data-tock] controls with one call and clean up later.' },
  { id: 'agent', label: 'Agent prompt', hint: 'A ready-to-paste brief with the code and wiring rules for your coding agent.' },
  { id: 'json', label: 'JSON', hint: 'The clamped patch object for backup or your own runtime.' },
];

function num(value: number): string {
  if (!Number.isFinite(value)) {
    return '0';
  }
  const rounded = Math.round(value * 100000) / 100000;
  return Object.is(rounded, -0) ? '0' : String(rounded);
}

function renderSchedule(p: TockPatch, indent: string, masterGainExpr: string): string[] {
  const lengthSeconds = p.lengthMs / 1000;
  const bufferMs = Math.max(p.lengthMs, 20);
  const noiseAmp = 0.5 * p.noise.level;
  const noiseFloor = Math.max(noiseAmp * 0.0001, 1e-7);
  const noiseSeconds = Math.min(p.noise.decayMs, p.lengthMs) / 1000;
  const freq = p.pitch.freq;
  const targetFreq = Math.min(20000, Math.max(20, freq * 2 ** (p.pitch.dropSemitones / 12)));
  const pitchSeconds = Math.min(p.pitch.timeMs, p.lengthMs) / 1000;
  const oscAmp = 0.5 * p.osc.level;
  const attackMs = Math.min(p.amp.attackMs, p.lengthMs);
  const releaseStartMs = Math.max(attackMs, p.lengthMs - p.amp.releaseMs);
  const decayEndMs = Math.max(attackMs, Math.min(attackMs + p.amp.decayMs, releaseStartMs));
  const attackSeconds = attackMs / 1000;

  const lines: string[] = [
    `${indent}const stop = when + ${num(lengthSeconds)} + 0.02, nb = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * ${num(bufferMs)} / 1000), ctx.sampleRate), nd = nb.getChannelData(0);`,
    `${indent}let s = ${num(p.seed)} >>> 0;`,
    `${indent}for (let i = 0; i < nd.length; i++) { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), s | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); nd[i] = (((t ^ (t >>> 14)) >>> 0) / 4294967296) * 2 - 1; }`,
    `${indent}const noise = ctx.createBufferSource(); noise.buffer = nb;`,
    `${indent}const ng = ctx.createGain(); ng.gain.setValueAtTime(${num(noiseAmp)}, when); ng.gain.exponentialRampToValueAtTime(${num(noiseFloor)}, when + ${num(noiseSeconds)});`,
    `${indent}const osc = ctx.createOscillator(); osc.type = '${p.osc.wave}'; osc.frequency.setValueAtTime(${num(freq)}, when); osc.frequency.exponentialRampToValueAtTime(${num(targetFreq)}, when + ${num(pitchSeconds)});`,
    `${indent}const og = ctx.createGain(); og.gain.setValueAtTime(${num(oscAmp)}, when);`,
    `${indent}const f = ctx.createBiquadFilter(); f.type = '${p.filter.type}'; f.frequency.setValueAtTime(${num(p.filter.cutoff)}, when); f.Q.setValueAtTime(${num(p.filter.q)}, when);`,
    `${indent}const amp = ctx.createGain(); amp.gain.setValueAtTime(0.0001, when); amp.gain.linearRampToValueAtTime(1, when + ${num(attackSeconds)});`,
  ];

  if (decayEndMs > attackMs) {
    lines.push(`${indent}amp.gain.exponentialRampToValueAtTime(0.0001, when + ${num(decayEndMs / 1000)});`);
  } else {
    lines.push(`${indent}amp.gain.setValueAtTime(0.0001, when + ${num(attackSeconds)});`);
  }
  if (releaseStartMs > decayEndMs) {
    lines.push(`${indent}amp.gain.setValueAtTime(0.0001, when + ${num(releaseStartMs / 1000)});`);
  }
  lines.push(
    `${indent}amp.gain.linearRampToValueAtTime(0, when + ${num(lengthSeconds)});`,
    `${indent}const master = ctx.createGain(); master.gain.setValueAtTime(${masterGainExpr}, when);`,
    `${indent}noise.connect(ng).connect(f); osc.connect(og).connect(f); f.connect(amp).connect(master).connect(ctx.destination);`,
    `${indent}noise.start(when); osc.start(when); noise.stop(stop); osc.stop(stop);`,
  );

  return lines;
}

export function generateTsSnippet(patch: TockPatch): string {
  const p = clampPatch(patch);
  const lines = [
    'export function playTock(ctx: AudioContext, when = ctx.currentTime) {',
    ...renderSchedule(p, '  ', num(p.gain)),
    '}',
  ];
  return lines.join('\n');
}

const SHARED_PREAMBLE: readonly string[] = [
  'let shared: AudioContext | null = null, last = -1e9;',
  'export async function unlockTock(): Promise<AudioContext> {',
  '  if (!shared) {',
  '    const w = window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };',
  '    const Ctor = w.AudioContext ?? w.webkitAudioContext;',
  "    if (!Ctor) throw new Error('Web Audio is not available.');",
  '    shared = new Ctor();',
  '  }',
  "  if (shared.state !== 'running') await shared.resume();",
  '  return shared;',
  '}',
];

function renderPlayNow(p: TockPatch): string[] {
  return [
    'export async function playTockNow(volume = 1, throttleMs = 0): Promise<void> {',
    '  try {',
    '    const now = performance.now();',
    '    if (throttleMs > 0 && now - last < throttleMs) return;',
    '    last = now;',
    '    const ctx = await unlockTock();',
    '    const when = ctx.currentTime;',
    '    const v = Math.min(1, Math.max(0, Number.isFinite(volume) ? volume : 1));',
    `    const masterGain = ${num(p.gain)} * v;`,
    ...renderSchedule(p, '    ', 'masterGain'),
    '  } catch { /* Audio unavailable or blocked; never reject. */ }',
    '}',
  ];
}

export function generateVanillaHelper(patch: TockPatch): string {
  const p = clampPatch(patch);
  return [...SHARED_PREAMBLE, ...renderPlayNow(p)].join('\n');
}

export function generateAutoWireHelper(patch: TockPatch): string {
  const p = clampPatch(patch);
  const lines = [
    ...SHARED_PREAMBLE,
    ...renderPlayNow(p),
    "export function bindTock(root: ParentNode & EventTarget = document, selector = '[data-tock]'): () => void {",
    '  const find = (event: Event): Element | null => {',
    '    const target = event.target;',
    '    return target instanceof Element ? target.closest(selector) : null;',
    '  };',
    '  const onDown = (event: Event): void => {',
    '    if (find(event)) void unlockTock().catch(() => {});',
    '  };',
    '  const onClick = (event: Event): void => {',
    '    const click = event as MouseEvent;',
    '    if (click.defaultPrevented || click.button !== 0 || click.metaKey || click.ctrlKey || click.shiftKey || click.altKey) return;',
    '    const el = find(event);',
    "    if (!el || (el instanceof HTMLButtonElement && el.disabled) || el.getAttribute('aria-disabled') === 'true') return;",
    '    void playTockNow(1, 40);',
    '  };',
    "  root.addEventListener('pointerdown', onDown, true);",
    "  root.addEventListener('click', onClick);",
    '  let active = true;',
    '  return () => {',
    '    if (!active) return;',
    '    active = false;',
    "    root.removeEventListener('pointerdown', onDown, true);",
    "    root.removeEventListener('click', onClick);",
    '  };',
    '}',
  ];
  return lines.join('\n');
}

export function generateAgentPrompt(patch: TockPatch): string {
  const p = clampPatch(patch);
  const normalizedName = p.name.toLowerCase();
  const starter = STARTER_PRESETS.find(
    (preset) =>
      preset.label.toLowerCase() === normalizedName || preset.patch.name.toLowerCase() === normalizedName,
  );
  const useFor = starter ? starter.useWhen : 'Use for a short interface cue that supports the action on screen.';
  const category = starter ? starter.category : 'custom';

  return [
    `Task: add the "${p.name}" sound to this project using the TypeScript code below.`,
    '',
    `Sound: ${p.name} (${Math.round(p.lengthMs)} ms)`,
    `Category: ${category}`,
    `Use it for: ${useFor}`,
    '',
    'Wiring:',
    "Save the helper in a module such as `./tock.ts`, then call `bindTock` once on page load. Matching elements with `data-tock` prewarm on pointerdown and play on click. Keep the returned cleanup function and call it when the page or component unmounts.",
    '',
    '```ts',
    generateAutoWireHelper(p),
    '```',
    '',
    'Usage:',
    '```html',
    '<button type="button" data-tock>Save</button>',
    '```',
    '```ts',
    "import { bindTock } from './tock';",
    'const unbind = bindTock();',
    '// Call unbind() when the page or component unmounts.',
    '```',
    'In React, bind in an effect and return the cleanup:',
    '```ts',
    'useEffect(() => bindTock(), []);',
    '```',
    '',
    'Guardrails:',
    '- Attach the sound to one meaningful event, not every click on the page.',
    '- Never play sounds on hover, typing, scrolling, or for every streamed token.',
    '- The sound must supplement visible text or an icon and never replace it.',
    '- Start audio only after a user gesture.',
    '- Respect an existing mute or volume preference.',
    '- Keep the throttle for rapid clicks.',
    '- Do not add a framework or runtime dependency.',
    '',
    'Verify:',
    '- Check the page and browser console for errors after wiring.',
    '- Confirm there is a clear way for the user to mute sounds.',
  ].join('\n');
}

export function generatePatchJson(patch: TockPatch): string {
  return JSON.stringify(clampPatch(patch), null, 2);
}

export function generateExportText(patch: TockPatch, format: ExportFormat = 'function'): string {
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
    default:
      return generateTsSnippet(patch);
  }
}
