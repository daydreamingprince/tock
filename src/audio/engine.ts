import { clampPatch, type TockPatch } from './patch';
import { computePeakDb, trimSamples } from './analyze';

export interface RenderResult {
  wav: ArrayBuffer;
  samples: Float32Array;
  sampleRate: number;
  durationMs: number;
  peakDb: number;
}

const FLOOR = 0.0001;
const STOP_SAFETY_SECONDS = 0.02;
const MAX_VOICES = 6;

type AudioContextCtor = new (options?: AudioContextOptions) => AudioContext;
type WebkitWindow = Window & typeof globalThis & { webkitAudioContext?: AudioContextCtor };
type OfflineCtor = new (channels: number, length: number, sampleRate: number) => OfflineAudioContext;

interface VoiceHandle {
  osc: OscillatorNode;
  noise: AudioBufferSourceNode;
  nodes: AudioNode[];
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function createNoiseBuffer(ctx: BaseAudioContext, patch: TockPatch): AudioBuffer {
  const bufferLength = Math.max(1, Math.ceil(ctx.sampleRate * (Math.max(patch.lengthMs, 20) / 1000)));
  const buffer = ctx.createBuffer(1, bufferLength, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  const rng = mulberry32(patch.seed);
  for (let i = 0; i < bufferLength; i += 1) {
    data[i] = rng() * 2 - 1;
  }
  return buffer;
}

function buildGraph(ctx: BaseAudioContext, patch: TockPatch, destination: AudioNode, t0: number): VoiceHandle {
  const lengthSeconds = patch.lengthMs / 1000;
  const stopAt = t0 + lengthSeconds + STOP_SAFETY_SECONDS;

  const noise = ctx.createBufferSource();
  noise.buffer = createNoiseBuffer(ctx, patch);

  const noiseGain = ctx.createGain();
  const noiseAmp = 0.5 * patch.noise.level;
  const noiseDecaySeconds = Math.min(patch.noise.decayMs, patch.lengthMs) / 1000;
  noiseGain.gain.setValueAtTime(noiseAmp, t0);
  noiseGain.gain.exponentialRampToValueAtTime(Math.max(FLOOR * noiseAmp, 1e-7), t0 + noiseDecaySeconds);

  const osc = ctx.createOscillator();
  osc.type = patch.osc.wave;
  const freq = patch.pitch.freq;
  osc.frequency.setValueAtTime(freq, t0);
  const targetFreq = Math.min(20000, Math.max(20, freq * 2 ** (patch.pitch.dropSemitones / 12)));
  osc.frequency.exponentialRampToValueAtTime(targetFreq, t0 + Math.min(patch.pitch.timeMs, patch.lengthMs) / 1000);

  const oscGain = ctx.createGain();
  oscGain.gain.setValueAtTime(0.5 * patch.osc.level, t0);

  const filter = ctx.createBiquadFilter();
  filter.type = patch.filter.type;
  filter.frequency.setValueAtTime(patch.filter.cutoff, t0);
  filter.Q.setValueAtTime(patch.filter.q, t0);

  const amp = ctx.createGain();
  const attackMs = Math.min(patch.amp.attackMs, patch.lengthMs);
  const releaseStartMs = Math.max(attackMs, patch.lengthMs - patch.amp.releaseMs);
  const decayEndMs = Math.max(attackMs, Math.min(attackMs + patch.amp.decayMs, releaseStartMs));
  amp.gain.setValueAtTime(FLOOR, t0);
  amp.gain.linearRampToValueAtTime(1, t0 + attackMs / 1000);
  if (decayEndMs > attackMs) {
    amp.gain.exponentialRampToValueAtTime(FLOOR, t0 + decayEndMs / 1000);
  } else {
    amp.gain.setValueAtTime(FLOOR, t0 + attackMs / 1000);
  }
  if (releaseStartMs > decayEndMs) {
    amp.gain.setValueAtTime(FLOOR, t0 + releaseStartMs / 1000);
  }
  amp.gain.linearRampToValueAtTime(0, t0 + lengthSeconds);

  const master = ctx.createGain();
  master.gain.setValueAtTime(patch.gain, t0);

  noise.connect(noiseGain);
  noiseGain.connect(filter);
  osc.connect(oscGain);
  oscGain.connect(filter);
  filter.connect(amp);
  amp.connect(master);
  master.connect(destination);

  noise.start(t0);
  osc.start(t0);
  noise.stop(stopAt);
  osc.stop(stopAt);

  return { osc, noise, nodes: [noise, noiseGain, osc, oscGain, filter, amp, master] };
}

export function encodeWav(samples: Float32Array, sampleRate: number): ArrayBuffer {
  const bytesPerSample = 2;
  const dataLength = samples.length * bytesPerSample;
  const buffer = new ArrayBuffer(44 + dataLength);
  const view = new DataView(buffer);
  const writeAscii = (offset: number, text: string): void => {
    for (let i = 0; i < text.length; i += 1) {
      view.setUint8(offset + i, text.charCodeAt(i));
    }
  };

  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataLength, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * bytesPerSample, true);
  view.setUint16(32, bytesPerSample, true);
  view.setUint16(34, 16, true);
  writeAscii(36, 'data');
  view.setUint32(40, dataLength, true);

  for (let i = 0; i < samples.length; i += 1) {
    const clamped = Math.min(1, Math.max(-1, samples[i] ?? 0));
    const value = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
    view.setInt16(44 + i * bytesPerSample, Math.round(value), true);
  }

  return buffer;
}

export async function renderPatch(patch: TockPatch, sampleRate = 44100): Promise<RenderResult> {
  const normalized = clampPatch(patch);
  const rate = Number.isFinite(sampleRate) && sampleRate > 0 ? sampleRate : 44100;
  if (typeof OfflineAudioContext === 'undefined') {
    throw new Error('Offline audio rendering is not available in this browser.');
  }
  const Offline = OfflineAudioContext as unknown as OfflineCtor;
  const frameCount = Math.ceil(rate * (Math.max(normalized.lengthMs, 20) / 1000 + STOP_SAFETY_SECONDS));
  const ctx = new Offline(1, frameCount, rate);
  buildGraph(ctx, normalized, ctx.destination, 0);
  const rendered = await ctx.startRendering();
  const raw = rendered.getChannelData(0);
  const samples = trimSamples(new Float32Array(raw), rate);
  const peakDb = computePeakDb(samples);
  const wav = encodeWav(samples, rate);
  const durationMs = (samples.length / rate) * 1000;
  return { wav, samples, sampleRate: rate, durationMs, peakDb };
}

function needsResume(ctx: AudioContext): boolean {
  const state = ctx.state as string;
  return state === 'suspended' || state === 'interrupted';
}

export class TockEngine {
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private previewGain: GainNode | null = null;
  private monitorVolume = 1;
  private monitorMuted = false;
  private voices: VoiceHandle[] = [];

  async ensureContext(): Promise<AudioContext> {
    if (this.ctx) {
      const state = this.ctx.state as string;
      if (state === 'closed') {
        for (const voice of this.voices) {
          this.releaseVoice(voice);
        }
        this.voices = [];
        this.ctx = null;
        this.analyser = null;
        this.previewGain = null;
      } else {
        if (needsResume(this.ctx)) {
          try {
            await this.ctx.resume();
          } catch {
            // Scheduling still works while suspended; a later gesture can resume it.
          }
        }
        return this.ctx;
      }
    }
    if (typeof window === 'undefined') {
      throw new Error('Web Audio is not available in this environment.');
    }
    const win = window as WebkitWindow;
    const Ctor: AudioContextCtor | undefined =
      typeof win.AudioContext === 'function' ? win.AudioContext : win.webkitAudioContext;
    if (!Ctor) {
      throw new Error('Web Audio is not available in this browser. Try a current Chrome, Firefox, or Safari.');
    }
    const ctx = new Ctor();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 2048;
    const previewGain = ctx.createGain();
    previewGain.gain.value = this.monitorMuted ? 0 : this.monitorVolume;
    analyser.connect(previewGain);
    previewGain.connect(ctx.destination);
    this.ctx = ctx;
    this.analyser = analyser;
    this.previewGain = previewGain;
    if (needsResume(ctx)) {
      try {
        await ctx.resume();
      } catch {
        // A later explicit gesture can resume the context.
      }
    }
    return ctx;
  }

  prime(): void {
    try {
      if (this.ctx) {
        if (needsResume(this.ctx)) {
          void this.ctx.resume().catch(() => undefined);
        }
        return;
      }
      if (typeof window === 'undefined') {
        return;
      }
      void this.ensureContext().catch(() => undefined);
    } catch {
      // Prewarm is best effort and must never throw.
    }
  }

  setMonitor(volume: number, muted: boolean): void {
    const parsed = typeof volume === 'number' && Number.isFinite(volume) ? volume : 1;
    this.monitorVolume = Math.min(1, Math.max(0, parsed));
    this.monitorMuted = Boolean(muted);
    if (!this.previewGain || !this.ctx) {
      return;
    }
    const target = this.monitorMuted ? 0 : this.monitorVolume;
    try {
      const param = this.previewGain.gain;
      const now = this.ctx.currentTime;
      param.cancelScheduledValues(now);
      param.setValueAtTime(target, now);
      param.value = target;
    } catch {
      // Gain updates are best effort; the next context creation applies stored settings.
    }
  }

  getAnalyser(): AnalyserNode | null {
    return this.analyser;
  }

  async play(patch: TockPatch): Promise<void> {
    const normalized = clampPatch(patch);
    let ctx: AudioContext;
    try {
      ctx = await this.ensureContext();
    } catch (error) {
      if (error instanceof Error) {
        throw error;
      }
      throw new Error('Web Audio is not available in this browser.');
    }
    if (!this.analyser) {
      throw new Error('Web Audio output is not ready. Try again.');
    }
    try {
      if (this.voices.length >= MAX_VOICES) {
        const oldest = this.voices.shift();
        if (oldest) {
          this.releaseVoice(oldest);
        }
      }
      const voice = buildGraph(ctx, normalized, this.analyser, ctx.currentTime);
      this.voices.push(voice);
      voice.osc.onended = () => {
        this.removeVoice(voice);
      };
    } catch (error) {
      const detail = error instanceof Error ? error.message : 'unknown audio error';
      throw new Error(`Could not play this patch: ${detail}`);
    }
  }

  private removeVoice(voice: VoiceHandle): void {
    const index = this.voices.indexOf(voice);
    if (index >= 0) {
      this.voices.splice(index, 1);
    }
    this.disconnectVoice(voice);
  }

  private releaseVoice(voice: VoiceHandle): void {
    try {
      voice.osc.stop();
    } catch {
      // The voice may already have ended.
    }
    try {
      voice.noise.stop();
    } catch {
      // The voice may already have ended.
    }
    this.disconnectVoice(voice);
  }

  private disconnectVoice(voice: VoiceHandle): void {
    for (const node of voice.nodes) {
      try {
        node.disconnect();
      } catch {
        // Already disconnected.
      }
    }
  }

  dispose(): void {
    for (const voice of this.voices) {
      this.releaseVoice(voice);
    }
    this.voices = [];
    if (this.analyser) {
      try {
        this.analyser.disconnect();
      } catch {
        // Already disconnected.
      }
    }
    if (this.previewGain) {
      try {
        this.previewGain.disconnect();
      } catch {
        // Already disconnected.
      }
    }
    const ctx = this.ctx;
    this.ctx = null;
    this.analyser = null;
    this.previewGain = null;
    if (ctx) {
      void ctx.close().catch(() => undefined);
    }
  }
}
