import type { Track } from './types';

export interface VoiceRecordingMeterState {
  elapsedSec: number;
  level: number;
  bars: number[];
}

/** Generate sequential non-colliding track names such as "Voice Recording 1" */
export function nextVoiceTrackName(tracks: readonly Pick<Track, 'name'>[]): string {
  const existing = new Set(tracks.map((t) => t.name.trim().toLowerCase()));
  let idx = 1;
  while (existing.has(`voice recording ${idx}`)) {
    idx += 1;
  }
  return `Voice Recording ${idx}`;
}

/** Concatenate captured Float32 PCM chunks into one contiguous Float32Array */
export function mergeFloat32Chunks(chunks: readonly Float32Array[]): Float32Array {
  let totalLength = 0;
  for (const chunk of chunks) {
    totalLength += chunk.length;
  }
  const merged = new Float32Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.length;
  }
  return merged;
}

/** Compute normalized 0..1 live input level from raw PCM samples */
export function computeInputLevel(samples: ArrayLike<number>): number {
  const len = samples.length;
  if (len === 0) return 0;
  let sumSq = 0;
  let peak = 0;
  for (let i = 0; i < len; i++) {
    const v = Math.abs(samples[i] ?? 0);
    if (v > peak) peak = v;
    sumSq += v * v;
  }
  const rms = Math.sqrt(sumSq / len);
  // Boost gentle speech RMS while preserving headroom before 1.0
  const scaled = Math.max(rms * 3.2, peak * 0.85);
  return Math.max(0, Math.min(1, scaled));
}

/** Convert microphone acquisition errors into clear plain-language guidance */
export function formatRecordingError(err: unknown): string {
  if (err && typeof err === 'object' && 'name' in err) {
    const name = String((err as { name: unknown }).name);
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
      return 'Microphone permission was denied. Allow microphone access in your browser or system settings and try again.';
    }
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
      return 'No microphone was detected. Connect a microphone or headset and try again.';
    }
    if (name === 'NotReadableError' || name === 'TrackStartError') {
      return 'Your microphone is currently busy in another app. Close other recording apps and try again.';
    }
    if (name === 'NotSupportedError' || name === 'SecurityError') {
      return 'Voice recording requires a secure browser context (HTTPS or localhost) or the desktop app.';
    }
  }
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return 'Could not start microphone recording.';
}

/** Build a Web Audio AudioBuffer from captured mono Float32 samples */
export function createAudioBufferFromMonoSamples(
  samples: Float32Array,
  sampleRate: number,
  ctx?: Pick<AudioContext, 'createBuffer'>,
): AudioBuffer {
  const safeRate = Math.max(8000, Math.round(sampleRate || 44100));
  const safeSamples = samples.length > 0 ? samples : new Float32Array(Math.round(safeRate * 0.1));
  if (typeof AudioBuffer !== 'undefined' && !ctx) {
    const buf = new AudioBuffer({
      length: safeSamples.length,
      numberOfChannels: 1,
      sampleRate: safeRate,
    });
    buf.copyToChannel(new Float32Array(safeSamples), 0);
    return buf;
  }
  const targetCtx = ctx ?? new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
  const buf = targetCtx.createBuffer(1, safeSamples.length, safeRate);
  buf.getChannelData(0).set(safeSamples);
  return buf;
}

const MAX_METER_BARS = 56;

/** Real-time Web Audio microphone recorder producing sample-accurate PCM AudioBuffers */
export class VoiceRecorderSession {
  private stream: MediaStream | null = null;
  private audioCtx: AudioContext | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private analyserNode: AnalyserNode | null = null;
  private processorNode: ScriptProcessorNode | null = null;
  private muteGainNode: GainNode | null = null;
  private chunks: Float32Array[] = [];
  private capturedSamples = 0;
  private paused = false;
  private bars: number[] = [];
  private rafId: number | null = null;
  private onMeterUpdate: ((state: VoiceRecordingMeterState) => void) | null = null;

  async start(onMeterUpdate: (state: VoiceRecordingMeterState) => void): Promise<void> {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      throw new Error('Microphone recording is not supported in this browser.');
    }

    this.onMeterUpdate = onMeterUpdate;
    this.chunks = [];
    this.capturedSamples = 0;
    this.paused = false;
    this.bars = [];

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
    } catch (err) {
      if (err && typeof err === 'object' && 'name' in err && String((err as { name: unknown }).name) === 'OverconstrainedError') {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      } else {
        throw err;
      }
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }

    const source = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;

    const processor = ctx.createScriptProcessor(4096, 1, 1);
    const muteGain = ctx.createGain();
    muteGain.gain.value = 0;

    processor.onaudioprocess = (event) => {
      if (this.paused) return;
      const input = event.inputBuffer.getChannelData(0);
      const copy = new Float32Array(input.length);
      copy.set(input);
      this.chunks.push(copy);
      this.capturedSamples += copy.length;
    };

    source.connect(analyser);
    analyser.connect(processor);
    processor.connect(muteGain);
    muteGain.connect(ctx.destination);

    this.stream = stream;
    this.audioCtx = ctx;
    this.sourceNode = source;
    this.analyserNode = analyser;
    this.processorNode = processor;
    this.muteGainNode = muteGain;

    const tempSamples = new Float32Array(analyser.fftSize);
    let lastBarPush = 0;

    const tick = (now: number) => {
      if (!this.audioCtx || !this.analyserNode) return;
      this.analyserNode.getFloatTimeDomainData(tempSamples);
      const level = this.paused ? 0 : computeInputLevel(tempSamples);
      if (!this.paused && now - lastBarPush >= 85) {
        lastBarPush = now;
        this.bars = [...this.bars.slice(-(MAX_METER_BARS - 1)), Math.max(0.06, level)];
      }
      const elapsedSec = this.capturedSamples / Math.max(1, this.audioCtx.sampleRate);
      this.onMeterUpdate?.({
        elapsedSec,
        level,
        bars: this.bars,
      });
      this.rafId = window.requestAnimationFrame(tick);
    };

    this.rafId = window.requestAnimationFrame(tick);
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
  }

  async stop(): Promise<{ buffer: AudioBuffer; duration: number }> {
    const sampleRate = this.audioCtx?.sampleRate || 44100;
    const merged = mergeFloat32Chunks(this.chunks);
    this.cleanup();

    if (merged.length < Math.round(sampleRate * 0.06)) {
      throw new Error('Recording was too short to save.');
    }

    const buffer = createAudioBufferFromMonoSamples(merged, sampleRate);
    return {
      buffer,
      duration: buffer.duration,
    };
  }

  cancel(): void {
    this.chunks = [];
    this.capturedSamples = 0;
    this.cleanup();
  }

  private cleanup(): void {
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.processorNode) {
      this.processorNode.onaudioprocess = null;
      try {
        this.processorNode.disconnect();
      } catch {
        // ignore
      }
      this.processorNode = null;
    }
    if (this.analyserNode) {
      try {
        this.analyserNode.disconnect();
      } catch {
        // ignore
      }
      this.analyserNode = null;
    }
    if (this.sourceNode) {
      try {
        this.sourceNode.disconnect();
      } catch {
        // ignore
      }
      this.sourceNode = null;
    }
    if (this.muteGainNode) {
      try {
        this.muteGainNode.disconnect();
      } catch {
        // ignore
      }
      this.muteGainNode = null;
    }
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        track.stop();
      }
      this.stream = null;
    }
    if (this.audioCtx) {
      void this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
    this.onMeterUpdate = null;
  }
}
