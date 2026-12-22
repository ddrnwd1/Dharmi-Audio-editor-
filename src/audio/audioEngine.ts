import { Mp3Encoder } from '@breezystack/lamejs';
import {
  buildSequentialPlan,
  calculateTotalDuration,
  computePeaksFromSamples,
  encodeWav16Bit,
  floatToInt16Array,
  generateClipId,
  generateTrackId,
  getClipSourceId,
  resolveClipAudioSettings,
} from './timelineEngine';
import type { AudioClip, ExportFormat, ExportOptions, Mp3Bitrate, Track } from './types';
import { pickTrackColor } from './types';

let sharedAudioContext: AudioContext | null = null;

export function getAudioContext(autoResume = true): AudioContext {
  if (!sharedAudioContext) {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    sharedAudioContext = new AudioCtx();
  }
  if (autoResume && sharedAudioContext.state === 'suspended') {
    void sharedAudioContext.resume();
  }
  return sharedAudioContext;
}

/** Decode a user-uploaded audio file into an AudioBuffer */
export async function decodeAudioFile(file: File): Promise<AudioBuffer> {
  const arrayBuffer = await file.arrayBuffer();
  const ctx = getAudioContext();
  return await ctx.decodeAudioData(arrayBuffer.slice(0));
}

/** Extract merged mono waveform peaks from an AudioBuffer for fast canvas rendering */
export function buildBufferPeaks(buffer: AudioBuffer, buckets = 1600): Float32Array {
  const len = buffer.length;
  const ch0 = buffer.getChannelData(0);
  if (buffer.numberOfChannels === 1) {
    return computePeaksFromSamples(ch0, buckets);
  }
  const ch1 = buffer.getChannelData(1);
  const mixed = new Float32Array(len);
  const step = len > 400000 ? 2 : 1;
  if (step === 1) {
    for (let i = 0; i < len; i++) {
      mixed[i] = (ch0[i] + ch1[i]) * 0.5;
    }
    return computePeaksFromSamples(mixed, buckets);
  }
  const compact = new Float32Array(Math.ceil(len / step));
  for (let i = 0, k = 0; i < len; i += step, k++) {
    compact[k] = (ch0[i] + ch1[i]) * 0.5;
  }
  return computePeaksFromSamples(compact, buckets);
}

/** Normalize an array of channel Float32Arrays in place if peak deviates */
function normalizeChannels(channels: Float32Array[], targetPeak = 0.92): void {
  let maxPeak = 0;
  for (const ch of channels) {
    for (let i = 0; i < ch.length; i++) {
      const abs = Math.abs(ch[i]);
      if (abs > maxPeak) maxPeak = abs;
    }
  }
  if (maxPeak > 0.0001 && (maxPeak > targetPeak || maxPeak < 0.7)) {
    const gain = targetPeak / maxPeak;
    for (const ch of channels) {
      for (let i = 0; i < ch.length; i++) {
        ch[i] *= gain;
      }
    }
  }
}

const yieldToUi = (): Promise<void> =>
  new Promise((resolve) => window.setTimeout(resolve, 0));

/** Encode normalized Float32Array channels into a real MP3 Blob with live progress updates */
export async function encodeChannelsToMp3BlobAsync(
  channels: readonly Float32Array[],
  sampleRate: number,
  kbps: Mp3Bitrate,
  onProgress?: (percent: number) => void,
): Promise<Blob> {
  const numChannels = channels.length >= 2 ? 2 : 1;
  const encoder = new Mp3Encoder(numChannels, sampleRate, kbps);
  const left = floatToInt16Array(channels[0]);
  const right = numChannels === 2 ? floatToInt16Array(channels[1]) : undefined;
  const blockSize = 1152;
  const mp3Parts: Uint8Array[] = [];
  const totalLen = Math.max(1, left.length);
  const yieldEveryBlocks = 72;
  let blockCount = 0;

  for (let i = 0; i < left.length; i += blockSize) {
    const leftChunk = left.subarray(i, i + blockSize);
    const encoded = right
      ? encoder.encodeBuffer(leftChunk, right.subarray(i, i + blockSize))
      : encoder.encodeBuffer(leftChunk);
    if (encoded.length > 0) {
      mp3Parts.push(new Uint8Array(encoded));
    }
    blockCount += 1;
    if (blockCount % yieldEveryBlocks === 0) {
      onProgress?.(Math.min(98, Math.round(((i + leftChunk.length) / totalLen) * 100)));
      await yieldToUi();
    }
  }

  const flushed = encoder.flush();
  if (flushed.length > 0) {
    mp3Parts.push(new Uint8Array(flushed));
  }
  onProgress?.(100);

  return new Blob(mp3Parts.map((p) => p.buffer as ArrayBuffer), { type: 'audio/mpeg' });
}

/** Encode rendered channel data into either WAV or MP3 Blob with progress callback */
export async function encodeChannelsToBlob(
  channels: Float32Array[],
  sampleRate: number,
  format: ExportFormat,
  mp3Bitrate: Mp3Bitrate,
  normalize: boolean,
  onProgress?: (percent: number, stage: string) => void,
): Promise<Blob> {
  if (normalize) {
    normalizeChannels(channels, 0.92);
  } else {
    for (const ch of channels) {
      for (let i = 0; i < ch.length; i++) {
        if (ch[i] > 1) ch[i] = 1;
        else if (ch[i] < -1) ch[i] = -1;
      }
    }
  }

  if (format === 'mp3') {
    onProgress?.(45, `Encoding MP3 (${mp3Bitrate} kbps)…`);
    await yieldToUi();
    const blob = await encodeChannelsToMp3BlobAsync(channels, sampleRate, mp3Bitrate, (encPct) => {
      onProgress?.(Math.min(99, Math.round(45 + encPct * 0.54)), `Encoding MP3 (${mp3Bitrate} kbps)…`);
    });
    onProgress?.(100, 'MP3 ready');
    return blob;
  }

  onProgress?.(65, 'Building 16-bit WAV file…');
  await yieldToUi();
  const wavBytes = encodeWav16Bit(channels, sampleRate);
  onProgress?.(100, 'WAV ready');
  return new Blob([wavBytes.buffer as ArrayBuffer], { type: 'audio/wav' });
}

/** Connect Bass (lowshelf), Treble (highshelf), and Gain nodes for a track */
function connectTrackFxChain(
  ctx: BaseAudioContext,
  src: AudioBufferSourceNode,
  bassDb: number,
  trebleDb: number,
  destination: AudioNode,
): GainNode {
  const bass = ctx.createBiquadFilter();
  bass.type = 'lowshelf';
  bass.frequency.value = 120;
  bass.gain.value = Math.max(-12, Math.min(12, bassDb || 0));

  const treble = ctx.createBiquadFilter();
  treble.type = 'highshelf';
  treble.frequency.value = 3500;
  treble.gain.value = Math.max(-12, Math.min(12, trebleDb || 0));

  const gainNode = ctx.createGain();
  src.connect(bass);
  bass.connect(treble);
  treble.connect(gainNode);
  gainNode.connect(destination);
  return gainNode;
}

/** Render the current multi-track timeline into an OfflineAudioContext AudioBuffer + encoded Blob */
export async function renderMergedBuffer(
  tracks: readonly Track[],
  clips: readonly AudioClip[],
  buffers: ReadonlyMap<string, AudioBuffer>,
  options: Pick<
    ExportOptions,
    'mode' | 'format' | 'mp3Bitrate' | 'sampleRate' | 'channels' | 'normalize' | 'gapSec' | 'crossfadeSec'
  >,
  onProgress?: (percent: number, stage: string) => void,
): Promise<{ buffer: AudioBuffer; blob: Blob; duration: number }> {
  const { mode, format, mp3Bitrate, sampleRate, channels, normalize, gapSec, crossfadeSec } = options;

  const trackMap = new Map(tracks.map((t) => [t.id, t]));
  onProgress?.(5, 'Preparing timeline tracks…');
  await yieldToUi();

  if (mode === 'sequential') {
    const plan = buildSequentialPlan(tracks, clips, gapSec, crossfadeSec);
    if (plan.totalDuration <= 0) {
      throw new Error('No unmuted audio clips to merge.');
    }

    const totalFrames = Math.max(1, Math.ceil(plan.totalDuration * sampleRate));
    const offline = new OfflineAudioContext(channels, totalFrames, sampleRate);

    for (const seg of plan.segments) {
      const audioBuf = buffers.get(seg.sourceId || seg.trackId);
      if (!audioBuf) continue;
      const src = offline.createBufferSource();
      src.buffer = audioBuf;
      src.detune.value = (seg.pitchSemitones || 0) * 100;

      const gainNode = connectTrackFxChain(offline, src, seg.bassDb, seg.trebleDb, offline.destination);
      const baseVol = Math.max(0, seg.volume);
      gainNode.gain.setValueAtTime(seg.fadeInSec > 0 ? 0.0001 : baseVol, seg.outputStart);
      if (seg.fadeInSec > 0) {
        gainNode.gain.linearRampToValueAtTime(baseVol, seg.outputStart + seg.fadeInSec);
      }
      if (seg.fadeOutSec > 0) {
        const fadeStart = Math.max(seg.outputStart + seg.fadeInSec, seg.outputEnd - seg.fadeOutSec);
        gainNode.gain.setValueAtTime(baseVol, fadeStart);
        gainNode.gain.linearRampToValueAtTime(0.0001, seg.outputEnd);
      }

      const safeSourceStart = Math.max(0, Math.min(seg.sourceStart, audioBuf.duration - 0.01));
      const safeDuration = Math.min(seg.duration, Math.max(0.01, audioBuf.duration - safeSourceStart));
      src.start(seg.outputStart, safeSourceStart, safeDuration);
    }

    onProgress?.(18, 'Rendering joined audio…');
    const rendered = await offline.startRendering();
    onProgress?.(40, 'Finalizing audio samples…');
    const channelData: Float32Array[] = [];
    for (let ch = 0; ch < rendered.numberOfChannels; ch++) {
      channelData.push(rendered.getChannelData(ch).slice());
    }
    const blob = await encodeChannelsToBlob(
      channelData,
      sampleRate,
      format,
      mp3Bitrate,
      normalize,
      onProgress,
    );
    return { buffer: rendered, blob, duration: rendered.duration };
  }

  // Layered timeline mix mode
  const activeClips = clips.filter((c) => {
    const t = trackMap.get(c.trackId);
    if (!t || !buffers.has(getClipSourceId(c))) return false;
    return !resolveClipAudioSettings(c, t).muted;
  });
  const duration = calculateTotalDuration(activeClips);
  if (duration <= 0) {
    throw new Error('No unmuted audio clips to merge.');
  }

  const totalFrames = Math.max(1, Math.ceil(duration * sampleRate));
  const offline = new OfflineAudioContext(channels, totalFrames, sampleRate);

  for (const clip of activeClips) {
    const track = trackMap.get(clip.trackId);
    const audioBuf = buffers.get(getClipSourceId(clip));
    if (!track || !audioBuf) continue;
    const fx = resolveClipAudioSettings(clip, track);

    const src = offline.createBufferSource();
    src.buffer = audioBuf;
    src.detune.value = fx.pitchSemitones * 100;

    const gainNode = connectTrackFxChain(
      offline,
      src,
      fx.bassDb,
      fx.trebleDb,
      offline.destination,
    );
    const vol = Math.max(0, fx.volume);
    const fade = Math.min(0.004, clip.duration * 0.25);
    gainNode.gain.setValueAtTime(0.0001, clip.startTime);
    gainNode.gain.linearRampToValueAtTime(vol, clip.startTime + fade);
    gainNode.gain.setValueAtTime(vol, Math.max(clip.startTime + fade, clip.startTime + clip.duration - fade));
    gainNode.gain.linearRampToValueAtTime(0.0001, clip.startTime + clip.duration);

    const safeSourceStart = Math.max(0, Math.min(clip.sourceStart, audioBuf.duration - 0.01));
    const safeDuration = Math.min(clip.duration, Math.max(0.01, audioBuf.duration - safeSourceStart));
    src.start(clip.startTime, safeSourceStart, safeDuration);
  }

  onProgress?.(18, 'Mixing audio layers…');
  const rendered = await offline.startRendering();
  onProgress?.(40, 'Finalizing audio samples…');
  const channelData: Float32Array[] = [];
  for (let ch = 0; ch < rendered.numberOfChannels; ch++) {
    channelData.push(rendered.getChannelData(ch).slice());
  }
  const blob = await encodeChannelsToBlob(
    channelData,
    sampleRate,
    format,
    mp3Bitrate,
    normalize,
    onProgress,
  );
  return { buffer: rendered, blob, duration: rendered.duration };
}

/** Render a single track (all its clips with cuts, trims, volume, bass, treble, pitch) to WAV/MP3 Blob */
export async function renderSingleTrackBlob(
  track: Track,
  trackClips: readonly AudioClip[],
  buffers: ReadonlyMap<string, AudioBuffer> | AudioBuffer,
  options: Pick<ExportOptions, 'format' | 'mp3Bitrate' | 'sampleRate' | 'channels' | 'normalize'>,
  onProgress?: (percent: number, stage: string) => void,
): Promise<Blob> {
  const resolveBuf = (clip: AudioClip): AudioBuffer | undefined =>
    typeof (buffers as ReadonlyMap<string, AudioBuffer>).get === 'function'
      ? (buffers as ReadonlyMap<string, AudioBuffer>).get(getClipSourceId(clip))
      : (buffers as AudioBuffer);

  const sorted = trackClips
    .filter((c) => !resolveClipAudioSettings(c, track).muted && Boolean(resolveBuf(c)))
    .sort((a, b) => a.startTime - b.startTime);
  if (sorted.length === 0) {
    throw new Error(`Track "${track.name}" has no unmuted clips to export.`);
  }
  onProgress?.(8, `Rendering ${track.name}…`);
  const minStart = sorted[0].startTime;
  const maxEnd = Math.max(...sorted.map((c) => c.startTime + c.duration));
  const duration = Math.max(0.05, maxEnd - minStart);
  const totalFrames = Math.max(1, Math.ceil(duration * options.sampleRate));
  const offline = new OfflineAudioContext(options.channels, totalFrames, options.sampleRate);

  for (const clip of sorted) {
    const buffer = resolveBuf(clip);
    if (!buffer) continue;
    const fx = resolveClipAudioSettings(clip, track);
    const src = offline.createBufferSource();
    src.buffer = buffer;
    src.detune.value = fx.pitchSemitones * 100;
    const gainNode = connectTrackFxChain(
      offline,
      src,
      fx.bassDb,
      fx.trebleDb,
      offline.destination,
    );
    const localStart = Math.max(0, clip.startTime - minStart);
    const vol = Math.max(0, fx.volume);
    const fade = Math.min(0.004, clip.duration * 0.25);
    gainNode.gain.setValueAtTime(0.0001, localStart);
    gainNode.gain.linearRampToValueAtTime(vol, localStart + fade);
    gainNode.gain.setValueAtTime(vol, Math.max(localStart + fade, localStart + clip.duration - fade));
    gainNode.gain.linearRampToValueAtTime(0.0001, localStart + clip.duration);

    const safeSourceStart = Math.max(0, Math.min(clip.sourceStart, buffer.duration - 0.01));
    const safeDuration = Math.min(clip.duration, Math.max(0.01, buffer.duration - safeSourceStart));
    src.start(localStart, safeSourceStart, safeDuration);
  }

  onProgress?.(25, `Rendering ${track.name}…`);
  const rendered = await offline.startRendering();
  onProgress?.(40, `Encoding ${track.name}…`);
  const channelData: Float32Array[] = [];
  for (let ch = 0; ch < rendered.numberOfChannels; ch++) {
    channelData.push(rendered.getChannelData(ch).slice());
  }
  return encodeChannelsToBlob(
    channelData,
    options.sampleRate,
    options.format,
    options.mp3Bitrate,
    options.normalize,
    onProgress,
  );
}

/** Simple deterministic pseudo-random generator for clean synthesized demo waveforms */
function createRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Helper to create an offline AudioBuffer via pure math (instant, works even if AudioContext suspended) */
function makeBuffer(sampleRate: number, durationSec: number, fill: (t: number, i: number) => number): AudioBuffer {
  const length = Math.max(1, Math.floor(sampleRate * durationSec));
  const ctx = getAudioContext(false);
  const buffer = ctx.createBuffer(2, length, sampleRate);
  const left = buffer.getChannelData(0);
  const right = buffer.getChannelData(1);
  for (let i = 0; i < length; i++) {
    const t = i / sampleRate;
    const v = Math.max(-0.98, Math.min(0.98, fill(t, i)));
    left[i] = v;
    right[i] = v * 0.96;
  }
  return buffer;
}

export interface DemoSession {
  tracks: Track[];
  clips: AudioClip[];
  buffers: Map<string, AudioBuffer>;
  peaks: Map<string, Float32Array>;
}

/**
 * Generates 12 distinct, playable multi-track demo audio clips immediately
 * so the user can test cutting, splitting, audio FX, reordering, and merging 10+ tracks right away.
 */
export function generateTwelveDemoTracks(): DemoSession {
  const sr = 22050;
  const rng = createRng(42019);

  const specs: Array<{
    name: string;
    duration: number;
    startTime: number;
    volume: number;
    gen: (t: number) => number;
  }> = [
    {
      name: '01 Intro Narration',
      duration: 6.5,
      startTime: 0,
      volume: 0.9,
      gen: (t) => {
        const syll = Math.max(0, Math.sin(t * 2 * Math.PI * 2.1)) * Math.max(0, Math.sin(t * 2 * Math.PI * 0.35 + 0.5));
        const f = 185 + Math.sin(t * 5.2) * 28;
        const env = Math.min(1, t / 0.15) * Math.min(1, (6.5 - t) / 0.3);
        return (Math.sin(2 * Math.PI * f * t) * 0.5 + Math.sin(4 * Math.PI * f * t) * 0.25) * syll * env * 0.55;
      },
    },
    {
      name: '02 Warm Synth Pad',
      duration: 18,
      startTime: 0,
      volume: 0.75,
      gen: (t) => {
        const env = Math.min(1, t / 1.2) * Math.min(1, (18 - t) / 1.5);
        const swell = 0.7 + 0.3 * Math.sin(2 * Math.PI * 0.16 * t);
        return (
          Math.sin(2 * Math.PI * 130.81 * t) * 0.32 +
          Math.sin(2 * Math.PI * 164.81 * t) * 0.24 +
          Math.sin(2 * Math.PI * 196.0 * t) * 0.24 +
          Math.sin(2 * Math.PI * 246.94 * t) * 0.15
        ) * env * swell * 0.32;
      },
    },
    {
      name: '03 Acoustic Rhythm',
      duration: 14,
      startTime: 1.5,
      volume: 0.85,
      gen: (t) => {
        const beat = (t * 2) % 1;
        const decay = Math.exp(-beat * 6.5);
        const freq = Math.floor(t / 2) % 2 === 0 ? 220 : 196;
        const env = Math.min(1, t / 0.2) * Math.min(1, (14 - t) / 0.4);
        return (Math.sin(2 * Math.PI * freq * t) + 0.45 * Math.sin(2 * Math.PI * freq * 1.5 * t)) * decay * env * 0.28;
      },
    },
    {
      name: '04 Sub Bassline',
      duration: 15.5,
      startTime: 2.0,
      volume: 0.9,
      gen: (t) => {
        const notes = [65.41, 65.41, 73.42, 82.41];
        const freq = notes[Math.floor(t / 2) % notes.length];
        const pulse = Math.exp(-((t * 2) % 1) * 3.8);
        return Math.sin(2 * Math.PI * freq * t) * (0.4 + 0.6 * pulse) * 0.38;
      },
    },
    {
      name: '05 Lead Melody',
      duration: 11.5,
      startTime: 4.5,
      volume: 0.9,
      gen: (t) => {
        const notes = [392.0, 440.0, 523.25, 493.88, 392.0, 329.63, 392.0, 440.0];
        const idx = Math.floor(t * 1.5) % notes.length;
        const local = (t * 1.5) % 1;
        const env = Math.min(1, local / 0.04) * Math.exp(-local * 2.8);
        const f = notes[idx];
        return (Math.sin(2 * Math.PI * f * t) + 0.2 * Math.sin(4 * Math.PI * f * t)) * env * 0.36;
      },
    },
    {
      name: '06 Hi-Hat Groove',
      duration: 12.0,
      startTime: 3.0,
      volume: 0.7,
      gen: (t) => {
        const sub = (t * 4) % 1;
        const env = Math.exp(-sub * 26);
        return (rng() * 2 - 1) * env * 0.28;
      },
    },
    {
      name: '07 Kick Pattern',
      duration: 13.0,
      startTime: 2.0,
      volume: 1.0,
      gen: (t) => {
        const beat = (t * 2) % 1;
        const freq = 48 + 90 * Math.exp(-beat * 28);
        const env = Math.exp(-beat * 10);
        return Math.sin(2 * Math.PI * freq * beat) * env * 0.56;
      },
    },
    {
      name: '08 Snare Backbeat',
      duration: 11.0,
      startTime: 4.0,
      volume: 0.85,
      gen: (t) => {
        const beat = (t * 2) % 2;
        if (beat < 1.0) return 0;
        const s = beat - 1.0;
        const env = Math.exp(-s * 18);
        return ((rng() * 2 - 1) * 0.7 + Math.sin(2 * Math.PI * 190 * s) * 0.3) * env * 0.42;
      },
    },
    {
      name: '09 Transition Riser',
      duration: 5.0,
      startTime: 10.5,
      volume: 0.85,
      gen: (t) => {
        const norm = t / 5.0;
        const freq = 140 + norm * norm * 620;
        const env = Math.pow(norm, 1.8) * Math.min(1, (5.0 - t) / 0.18);
        return (Math.sin(2 * Math.PI * freq * t) * 0.45 + (rng() * 2 - 1) * 0.25) * env * 0.34;
      },
    },
    {
      name: '10 Chime Accent',
      duration: 6.0,
      startTime: 7.5,
      volume: 0.85,
      gen: (t) => {
        const local = t % 2.0;
        const env = Math.exp(-local * 3.1);
        const base = local < 1 ? 659.25 : 783.99;
        return (Math.sin(2 * Math.PI * base * t) + 0.3 * Math.sin(2 * Math.PI * base * 2.0 * t)) * env * 0.32;
      },
    },
    {
      name: '11 Ambient Texture',
      duration: 16.0,
      startTime: 1.0,
      volume: 0.7,
      gen: (t) => {
        const slow = 0.5 + 0.5 * Math.sin(2 * Math.PI * 0.12 * t);
        const env = Math.min(1, t / 1.5) * Math.min(1, (16 - t) / 1.5);
        return (Math.sin(2 * Math.PI * 261.63 * t) * 0.3 + Math.sin(2 * Math.PI * 392.0 * t) * 0.2) * slow * env * 0.22;
      },
    },
    {
      name: '12 Outro Sting',
      duration: 4.5,
      startTime: 14.5,
      volume: 0.95,
      gen: (t) => {
        const env = Math.min(1, t / 0.08) * Math.exp(-t * 0.72);
        return (
          Math.sin(2 * Math.PI * 261.63 * t) * 0.35 +
          Math.sin(2 * Math.PI * 329.63 * t) * 0.3 +
          Math.sin(2 * Math.PI * 392.0 * t) * 0.25 +
          Math.sin(2 * Math.PI * 523.25 * t) * 0.2
        ) * env * 0.42;
      },
    },
  ];

  const tracks: Track[] = [];
  const clips: AudioClip[] = [];
  const buffers = new Map<string, AudioBuffer>();
  const peaks = new Map<string, Float32Array>();

  specs.forEach((spec, idx) => {
    const trackId = generateTrackId('demo_t');
    const clipId = generateClipId('demo_c');
    const buffer = makeBuffer(sr, spec.duration, (t) => spec.gen(t));

    tracks.push({
      id: trackId,
      name: spec.name,
      color: pickTrackColor(idx),
      muted: false,
      volume: spec.volume,
      bassDb: 0,
      trebleDb: 0,
      pitchSemitones: 0,
      sourceDuration: buffer.duration,
      sampleRate: buffer.sampleRate,
      channels: buffer.numberOfChannels,
    });

    clips.push({
      id: clipId,
      trackId,
      label: spec.name,
      startTime: spec.startTime,
      sourceStart: 0,
      duration: buffer.duration,
      sourceDuration: buffer.duration,
    });

    buffers.set(trackId, buffer);
    peaks.set(trackId, buildBufferPeaks(buffer, 1000));
  });

  return { tracks, clips, buffers, peaks };
}

/** Real-time Web Audio scheduler supporting Volume, Bass, Treble, and Pitch live playback */
export class TimelinePlayer {
  private activeNodes: AudioBufferSourceNode[] = [];
  private isPlaying = false;
  private startContextTime = 0;
  private startTimelineOffset = 0;

  stop(): void {
    for (const node of this.activeNodes) {
      try {
        node.stop();
        node.disconnect();
      } catch {
        // Ignore already-stopped nodes
      }
    }
    this.activeNodes = [];
    this.isPlaying = false;
  }

  play(
    fromTime: number,
    tracks: readonly Track[],
    clips: readonly AudioClip[],
    buffers: ReadonlyMap<string, AudioBuffer>,
  ): void {
    this.stop();
    const ctx = getAudioContext();
    const now = ctx.currentTime + 0.02;
    this.startContextTime = now;
    this.startTimelineOffset = Math.max(0, fromTime);
    this.isPlaying = true;

    const trackMap = new Map(tracks.map((t) => [t.id, t]));

    for (const clip of clips) {
      const track = trackMap.get(clip.trackId);
      const buffer = buffers.get(getClipSourceId(clip));
      if (!track || !buffer) continue;
      const fx = resolveClipAudioSettings(clip, track);
      if (fx.muted) continue;

      const clipEnd = clip.startTime + clip.duration;
      if (clipEnd <= fromTime) continue;

      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.detune.value = fx.pitchSemitones * 100;

      const gain = connectTrackFxChain(
        ctx,
        src,
        fx.bassDb,
        fx.trebleDb,
        ctx.destination,
      );
      gain.gain.value = Math.max(0, fx.volume);

      const when = clip.startTime > fromTime ? now + (clip.startTime - fromTime) : now;
      const offsetIntoClip = Math.max(0, fromTime - clip.startTime);
      const sourceOffset = Math.max(0, Math.min(clip.sourceStart + offsetIntoClip, buffer.duration - 0.01));
      const playDuration = Math.min(
        clip.duration - offsetIntoClip,
        Math.max(0.01, buffer.duration - sourceOffset),
      );

      if (playDuration > 0.01) {
        src.start(when, sourceOffset, playDuration);
        this.activeNodes.push(src);
      }
    }
  }

  getCurrentTime(): number {
    if (!this.isPlaying || !sharedAudioContext) return this.startTimelineOffset;
    return Math.max(0, this.startTimelineOffset + (sharedAudioContext.currentTime - this.startContextTime));
  }
}
