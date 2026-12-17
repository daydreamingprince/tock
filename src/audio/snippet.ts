import { clampPatch, type TockPatch } from './patch';

function num(value: number): string {
  if (!Number.isFinite(value)) {
    return '0';
  }
  const rounded = Math.round(value * 100000) / 100000;
  return Object.is(rounded, -0) ? '0' : String(rounded);
}

export function generateTsSnippet(patch: TockPatch): string {
  const p = clampPatch(patch);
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
    'export function playTock(ctx: AudioContext, when = ctx.currentTime) {',
    `  const stop = when + ${num(lengthSeconds)} + 0.02, nb = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * ${num(bufferMs)} / 1000), ctx.sampleRate), nd = nb.getChannelData(0);`,
    `  let s = ${num(p.seed)} >>> 0;`,
    '  for (let i = 0; i < nd.length; i++) { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), s | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); nd[i] = (((t ^ (t >>> 14)) >>> 0) / 4294967296) * 2 - 1; }',
    '  const noise = ctx.createBufferSource(); noise.buffer = nb;',
    `  const ng = ctx.createGain(); ng.gain.setValueAtTime(${num(noiseAmp)}, when); ng.gain.exponentialRampToValueAtTime(${num(noiseFloor)}, when + ${num(noiseSeconds)});`,
    `  const osc = ctx.createOscillator(); osc.type = '${p.osc.wave}'; osc.frequency.setValueAtTime(${num(freq)}, when); osc.frequency.exponentialRampToValueAtTime(${num(targetFreq)}, when + ${num(pitchSeconds)});`,
    `  const og = ctx.createGain(); og.gain.setValueAtTime(${num(oscAmp)}, when);`,
    `  const f = ctx.createBiquadFilter(); f.type = '${p.filter.type}'; f.frequency.setValueAtTime(${num(p.filter.cutoff)}, when); f.Q.setValueAtTime(${num(p.filter.q)}, when);`,
    `  const amp = ctx.createGain(); amp.gain.setValueAtTime(0.0001, when); amp.gain.linearRampToValueAtTime(1, when + ${num(attackSeconds)});`,
  ];

  if (decayEndMs > attackMs) {
    lines.push(`  amp.gain.exponentialRampToValueAtTime(0.0001, when + ${num(decayEndMs / 1000)});`);
  } else {
    lines.push(`  amp.gain.setValueAtTime(0.0001, when + ${num(attackSeconds)});`);
  }
  if (releaseStartMs > decayEndMs) {
    lines.push(`  amp.gain.setValueAtTime(0.0001, when + ${num(releaseStartMs / 1000)});`);
  }
  lines.push(
    `  amp.gain.linearRampToValueAtTime(0, when + ${num(lengthSeconds)});`,
    `  const master = ctx.createGain(); master.gain.setValueAtTime(${num(p.gain)}, when);`,
    '  noise.connect(ng).connect(f); osc.connect(og).connect(f); f.connect(amp).connect(master).connect(ctx.destination);',
    '  noise.start(when); osc.start(when); noise.stop(stop); osc.stop(stop);',
    '}',
  );

  return lines.join('\n');
}
