import {
  pickTrackColor,
  type AudioClip,
  type SequentialSegment,
  type Track,
} from './types';

export const MIN_CLIP_DURATION = 0.05; // 50ms minimum clip slice

let idCounter = 0;

export function generateClipId(prefix = 'clip'): string {
  idCounter += 1;
  return `${prefix}_${Date.now().toString(36)}_${idCounter}`;
}

export function generateTrackId(prefix = 'track'): string {
  idCounter += 1;
  return `${prefix}_${Date.now().toString(36)}_${idCounter}`;
}

/** Resolve the audio buffer & peak key for a clip, falling back to its current trackId */
export function getClipSourceId(clip: Pick<AudioClip, 'trackId' | 'sourceId'>): string {
  return clip.sourceId || clip.trackId;
}

/** Create a brand-new blank track ready to receive clips moved from other tracks */
export function createEmptyTrack(
  tracks: readonly Track[],
  nameOverride?: string,
): Track {
  const existingNames = new Set(tracks.map((t) => t.name.trim().toLowerCase()));
  let name = nameOverride?.trim() || '';
  if (!name) {
    let idx = 1;
    while (existingNames.has(`empty track ${idx}`)) {
      idx += 1;
    }
    name = `Empty Track ${idx}`;
  }
  return {
    id: generateTrackId('empty_t'),
    name,
    color: pickTrackColor(tracks.length),
    muted: false,
    volume: 1,
    bassDb: 0,
    trebleDb: 0,
    pitchSemitones: 0,
    sourceDuration: 0,
    sampleRate: 44100,
    channels: 2,
  };
}

/** Remove file extension to form a clean track name in the timeline */
export function stripAudioExtension(fileName: string): string {
  const cleaned = fileName.trim().replace(/\.(mp3|wav|ogg|m4a|flac|aac|webm|opus|aiff?)$/i, '');
  return cleaned || 'Untitled Audio';
}

/** Compute total timeline length across all clips */
export function calculateTotalDuration(clips: readonly AudioClip[]): number {
  let maxEnd = 0;
  for (const clip of clips) {
    const end = clip.startTime + clip.duration;
    if (end > maxEnd) maxEnd = end;
  }
  return maxEnd;
}

/** Format seconds into MM:SS.cc (hundredths) with fixed width for tabular numerals */
export function formatTimecode(seconds: number): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const totalHundredths = Math.round(safe * 100);
  const hundredths = totalHundredths % 100;
  const totalSeconds = Math.floor(totalHundredths / 100);
  const secs = totalSeconds % 60;
  const mins = Math.floor(totalSeconds / 60);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(mins)}:${pad(secs)}.${pad(hundredths)}`;
}

/** Format short duration label for clip headers and ruler ticks */
export function formatDurationShort(seconds: number): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  if (safe < 60) {
    return `${safe.toFixed(safe >= 10 ? 1 : 2)}s`;
  }
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

/** Format ruler tick label as MM:SS or H:MM:SS for long timelines */
export function formatRulerTick(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/** Format byte size for WAV export estimate */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

/** Estimate 16-bit PCM WAV output file size in bytes */
export function estimateWavBytes(durationSec: number, sampleRate: number, channels: number): number {
  const frames = Math.max(0, Math.ceil(durationSec * sampleRate));
  return 44 + frames * channels * 2;
}

/** Refresh part suffixes on clips that belong to the same track after splits/deletes */
export function relabelTrackClips(
  clips: readonly AudioClip[],
  trackId: string,
  trackName: string,
): AudioClip[] {
  const trackClips = clips
    .filter((c) => c.trackId === trackId)
    .sort((a, b) => a.startTime - b.startTime);

  if (trackClips.length <= 1) {
    return clips.map((c) => (c.trackId === trackId ? { ...c, label: trackName } : c));
  }

  const labelById = new Map<string, string>();
  trackClips.forEach((c, idx) => {
    labelById.set(c.id, `${trackName} (${idx + 1})`);
  });

  return clips.map((c) => {
    const updated = labelById.get(c.id);
    return updated ? { ...c, label: updated } : c;
  });
}

/**
 * Split a single clip at a given global timeline timestamp.
 * Returns updated clip list and ID of the right-hand clip (or null if split wasn't possible).
 */
export function splitClipAtTime(
  clips: readonly AudioClip[],
  clipId: string,
  splitTime: number,
  trackName?: string,
  rightIdOverride?: string,
  trackSpeed = 1,
): { clips: AudioClip[]; rightClipId: string | null } {
  const target = clips.find((c) => c.id === clipId);
  if (!target) return { clips: [...clips], rightClipId: null };

  const localSplit = splitTime - target.startTime;
  if (
    localSplit < MIN_CLIP_DURATION ||
    target.duration - localSplit < MIN_CLIP_DURATION
  ) {
    return { clips: [...clips], rightClipId: null };
  }

  const effectiveSpeed = clampAudioSpeed(target.speed ?? trackSpeed);
  const rightId = rightIdOverride ?? generateClipId('clip');
  const leftClip: AudioClip = {
    ...target,
    duration: localSplit,
  };
  const rightClip: AudioClip = {
    ...target,
    id: rightId,
    startTime: target.startTime + localSplit,
    sourceStart: Math.min(target.sourceDuration, target.sourceStart + localSplit * effectiveSpeed),
    duration: target.duration - localSplit,
  };

  let nextClips: AudioClip[] = [];
  for (const c of clips) {
    if (c.id === clipId) {
      nextClips.push(leftClip, rightClip);
    } else {
      nextClips.push(c);
    }
  }

  const isMovedForeignClip = Boolean(target.sourceId && target.sourceId !== target.trackId);
  const baseName = isMovedForeignClip
    ? target.label.replace(/\s*\(\d+\)$/, '')
    : trackName ?? target.label.replace(/\s*\(\d+\)$/, '');

  if (isMovedForeignClip) {
    const targetSourceId = getClipSourceId(target);
    const sameSourceClips = nextClips
      .filter((c) => c.trackId === target.trackId && getClipSourceId(c) === targetSourceId)
      .sort((a, b) => a.startTime - b.startTime);
    const labelById = new Map<string, string>();
    sameSourceClips.forEach((c, idx) => {
      labelById.set(c.id, sameSourceClips.length <= 1 ? baseName : `${baseName} (${idx + 1})`);
    });
    nextClips = nextClips.map((c) => {
      const updated = labelById.get(c.id);
      return updated ? { ...c, label: updated } : c;
    });
  } else {
    nextClips = relabelTrackClips(nextClips, target.trackId, baseName);
  }

  return { clips: nextClips, rightClipId: rightId };
}

/**
 * Split all eligible clips intersecting the playhead across unmuted tracks.
 */
export function splitAllClipsAtTime(
  clips: readonly AudioClip[],
  tracks: readonly Track[],
  splitTime: number,
  onlyUnmuted = true,
): { clips: AudioClip[]; splitCount: number } {
  const trackMap = new Map(tracks.map((t) => [t.id, t]));
  const eligibleIds = clips
    .filter((c) => {
      const track = trackMap.get(c.trackId);
      if (!track) return false;
      if (onlyUnmuted && track.muted) return false;
      const local = splitTime - c.startTime;
      return local >= MIN_CLIP_DURATION && c.duration - local >= MIN_CLIP_DURATION;
    })
    .map((c) => c.id);

  let nextClips = [...clips];
  let splitCount = 0;

  for (const id of eligibleIds) {
    const clip = nextClips.find((c) => c.id === id);
    if (!clip) continue;
    const track = trackMap.get(clip.trackId);
    const res = splitClipAtTime(nextClips, id, splitTime, track?.name, undefined, track?.speed ?? 1);
    if (res.rightClipId) {
      nextClips = res.clips;
      splitCount += 1;
    }
  }

  return { clips: nextClips, splitCount };
}

/**
 * Remove a time range [rawStart, rawEnd] from clips (optionally scoped to one clip).
 * When `ripple` is true, audio after the cut shifts left to close the gap cleanly.
 */
export function removeRangeFromClips(
  clips: readonly AudioClip[],
  tracks: readonly Track[],
  rawStart: number,
  rawEnd: number,
  ripple: boolean,
  targetClipId?: string | null,
): AudioClip[] {
  const rangeStart = Math.max(0, Math.min(rawStart, rawEnd));
  const rangeEnd = Math.max(0, Math.max(rawStart, rawEnd));
  const cutLen = rangeEnd - rangeStart;
  if (cutLen < MIN_CLIP_DURATION) return [...clips];

  const trackMap = new Map(tracks.map((t) => [t.id, t]));
  const touchedTracks = new Set<string>();
  const result: AudioClip[] = [];

  for (const clip of clips) {
    const shouldEdit = !targetClipId || clip.id === targetClipId;
    if (!shouldEdit) {
      result.push(clip);
      continue;
    }

    const clipStart = clip.startTime;
    const clipEnd = clip.startTime + clip.duration;

    // Completely before cut
    if (clipEnd <= rangeStart) {
      result.push(clip);
      continue;
    }

    // Completely after cut
    if (clipStart >= rangeEnd) {
      result.push(
        ripple
          ? { ...clip, startTime: Math.max(0, clipStart - cutLen) }
          : clip,
      );
      continue;
    }

    touchedTracks.add(clip.trackId);

    // Completely inside cut -> removed
    if (clipStart >= rangeStart && clipEnd <= rangeEnd) {
      continue;
    }

    // Cut punches out middle -> split into left and right pieces
    const clipSpeed = clampAudioSpeed(clip.speed ?? trackMap.get(clip.trackId)?.speed ?? 1);
    if (clipStart < rangeStart && clipEnd > rangeEnd) {
      const leftDur = rangeStart - clipStart;
      const rightDur = clipEnd - rangeEnd;
      const rightSourceStart = Math.min(
        clip.sourceDuration,
        clip.sourceStart + (rangeEnd - clipStart) * clipSpeed,
      );
      if (leftDur >= MIN_CLIP_DURATION) {
        result.push({ ...clip, duration: leftDur });
      }
      if (rightDur >= MIN_CLIP_DURATION) {
        result.push({
          ...clip,
          id: generateClipId('clip'),
          startTime: ripple ? rangeStart : rangeEnd,
          sourceStart: rightSourceStart,
          duration: rightDur,
        });
      }
      continue;
    }

    // Cut trims the right end of the clip
    if (clipStart < rangeStart && clipEnd <= rangeEnd) {
      const newDur = rangeStart - clipStart;
      if (newDur >= MIN_CLIP_DURATION) {
        result.push({ ...clip, duration: newDur });
      }
      continue;
    }

    // Cut trims the left start of the clip
    if (clipStart >= rangeStart && clipEnd > rangeEnd) {
      const trimOffset = rangeEnd - clipStart;
      const newDur = clip.duration - trimOffset;
      if (newDur >= MIN_CLIP_DURATION) {
        result.push({
          ...clip,
          startTime: ripple ? rangeStart : rangeEnd,
          sourceStart: Math.min(clip.sourceDuration, clip.sourceStart + trimOffset * clipSpeed),
          duration: newDur,
        });
      }
    }
  }

  let finalClips = result;
  for (const trackId of touchedTracks) {
    const track = trackMap.get(trackId);
    if (track) {
      finalClips = relabelTrackClips(finalClips, trackId, track.name);
    }
  }

  return finalClips;
}

/** Find snap target closest to `time` within `thresholdSec` */
export function snapTime(
  time: number,
  snapPoints: readonly number[],
  thresholdSec: number,
): number {
  const safeTime = Math.max(0, time);
  let best = safeTime;
  let bestDist = thresholdSec;
  for (const pt of snapPoints) {
    const dist = Math.abs(safeTime - pt);
    if (dist < bestDist) {
      bestDist = dist;
      best = pt;
    }
  }
  return Math.max(0, best);
}

/** Compute clamped vertical track index under pointer during cross-track clip dragging */
export function computeClipDropTrackIndex(
  clientY: number,
  lanesTop: number,
  laneHeight: number,
  totalTracks: number,
): number {
  if (totalTracks <= 1) return 0;
  const safeH = Math.max(1, laneHeight);
  const index = Math.floor((clientY - lanesTop) / safeH);
  return Math.max(0, Math.min(totalTracks - 1, index));
}

/** Move a clip horizontally and/or to another track on the timeline with clamping >= 0 and optional snapping */
export function moveClip(
  clips: readonly AudioClip[],
  clipId: string,
  desiredStartTime: number,
  snapPoints: readonly number[] = [],
  snapThresholdSec = 0,
  targetTrackId?: string,
): AudioClip[] {
  const target = clips.find((c) => c.id === clipId);
  if (!target) return [...clips];

  let nextStart = Math.max(0, desiredStartTime);
  if (snapThresholdSec > 0 && snapPoints.length > 0) {
    const snappedStart = snapTime(nextStart, snapPoints, snapThresholdSec);
    const desiredEnd = nextStart + target.duration;
    const snappedEnd = snapTime(desiredEnd, snapPoints, snapThresholdSec);
    const startMatched = snappedStart !== nextStart;
    const endMatched = snappedEnd !== desiredEnd;
    const distStart = startMatched ? Math.abs(snappedStart - nextStart) : Infinity;
    const distEnd = endMatched ? Math.abs(snappedEnd - desiredEnd) : Infinity;
    if (distStart <= distEnd && startMatched) {
      nextStart = snappedStart;
    } else if (endMatched) {
      nextStart = Math.max(0, snappedEnd - target.duration);
    }
  }

  return clips.map((c) => {
    if (c.id !== clipId) return c;
    const nextTrackId = targetTrackId ?? c.trackId;
    const movedAcrossTrack = nextTrackId !== c.trackId;
    return {
      ...c,
      startTime: nextStart,
      trackId: nextTrackId,
      sourceId: movedAcrossTrack ? (c.sourceId ?? c.trackId) : c.sourceId,
    };
  });
}

/** Trim the left or right edge of a clip non-destructively within its source bounds */
export function trimClipEdge(
  clips: readonly AudioClip[],
  clipId: string,
  edge: 'left' | 'right',
  newTimelineTime: number,
  trackSpeed = 1,
): AudioClip[] {
  return clips.map((c) => {
    if (c.id !== clipId) return c;
    const speed = clampAudioSpeed(c.speed ?? trackSpeed);

    if (edge === 'left') {
      const clipEnd = c.startTime + c.duration;
      const minStart = Math.max(0, c.startTime - c.sourceStart / speed);
      const maxStart = clipEnd - MIN_CLIP_DURATION;
      const clampedStart = Math.min(Math.max(newTimelineTime, minStart), maxStart);
      const delta = clampedStart - c.startTime;
      return {
        ...c,
        startTime: clampedStart,
        sourceStart: Math.max(0, Math.min(c.sourceDuration, c.sourceStart + delta * speed)),
        duration: clipEnd - clampedStart,
      };
    }

    const availableSource = Math.max(0, c.sourceDuration - c.sourceStart);
    const maxDuration = Math.max(MIN_CLIP_DURATION, availableSource / speed);
    const desiredDuration = newTimelineTime - c.startTime;
    const clampedDuration = Math.min(Math.max(desiredDuration, MIN_CLIP_DURATION), maxDuration);
    return {
      ...c,
      duration: clampedDuration,
    };
  });
}

/** Reorder a track one slot up or down in the track list */
export function reorderTracks(
  tracks: readonly Track[],
  trackId: string,
  direction: 'up' | 'down',
): Track[] {
  const index = tracks.findIndex((t) => t.id === trackId);
  if (index === -1) return [...tracks];
  const targetIndex = direction === 'up' ? index - 1 : index + 1;
  if (targetIndex < 0 || targetIndex >= tracks.length) return [...tracks];

  const copy = [...tracks];
  const [moved] = copy.splice(index, 1);
  copy.splice(targetIndex, 0, moved);
  return copy;
}

/** Move a track directly to a specific vertical track index (clamped to bounds) */
export function moveTrackToIndex(
  tracks: readonly Track[],
  trackId: string,
  targetIndex: number,
): Track[] {
  const fromIndex = tracks.findIndex((t) => t.id === trackId);
  if (fromIndex === -1 || tracks.length <= 1) return [...tracks];
  const clampedTarget = Math.max(0, Math.min(tracks.length - 1, Math.round(targetIndex)));
  if (clampedTarget === fromIndex) return [...tracks];

  const copy = [...tracks];
  const [moved] = copy.splice(fromIndex, 1);
  copy.splice(clampedTarget, 0, moved);
  return copy;
}

/**
 * Compute sequential end-to-end merge plan honoring track order, clip order within each track,
 * optional silence gap, and optional crossfade overlap.
 */
export function buildSequentialPlan(
  tracks: readonly Track[],
  clips: readonly AudioClip[],
  gapSec = 0,
  crossfadeSec = 0,
): { segments: SequentialSegment[]; totalDuration: number } {
  const safeGap = Math.max(0, gapSec);
  const safeCrossfade = Math.max(0, crossfadeSec);

  const orderedClips: Array<{ track: Track; clip: AudioClip; fx: ResolvedClipAudioSettings }> = [];
  for (const track of tracks) {
    if (track.muted) continue;
    const trackClips = clips
      .filter((c) => c.trackId === track.id && c.duration >= MIN_CLIP_DURATION)
      .sort((a, b) => a.startTime - b.startTime);
    for (const clip of trackClips) {
      const fx = resolveClipAudioSettings(clip, track);
      if (fx.muted) continue;
      orderedClips.push({ track, clip, fx });
    }
  }

  const segments: SequentialSegment[] = [];
  let cursor = 0;

  orderedClips.forEach(({ track, clip, fx }, idx) => {
    let overlap = 0;
    if (idx > 0) {
      const prev = segments[idx - 1];
      if (safeCrossfade > 0 && safeGap === 0) {
        overlap = Math.min(safeCrossfade, prev.duration * 0.45, clip.duration * 0.45);
        cursor = Math.max(0, cursor - overlap);
        prev.fadeOutSec = Math.max(prev.fadeOutSec, overlap);
      } else {
        cursor += safeGap;
      }
    }

    const seg: SequentialSegment = {
      clipId: clip.id,
      trackId: track.id,
      sourceId: getClipSourceId(clip),
      trackName: clip.label || track.name,
      sourceStart: clip.sourceStart,
      duration: clip.duration,
      outputStart: cursor,
      outputEnd: cursor + clip.duration,
      fadeInSec: overlap,
      fadeOutSec: 0,
      volume: fx.volume,
      bassDb: fx.bassDb,
      trebleDb: fx.trebleDb,
      pitchSemitones: fx.pitchSemitones,
      speed: fx.speed,
    };
    segments.push(seg);
    cursor = seg.outputEnd;
  });

  return {
    segments,
    totalDuration: segments.length > 0 ? segments[segments.length - 1].outputEnd : 0,
  };
}

/** Downsample normalized float audio samples [-1..1] into absolute peak buckets [0..1] */
export function computePeaksFromSamples(
  samples: ArrayLike<number>,
  numBuckets: number,
): Float32Array {
  const buckets = Math.max(1, Math.floor(numBuckets));
  const out = new Float32Array(buckets);
  const len = samples.length;
  if (len === 0) return out;

  const blockSize = len / buckets;
  for (let i = 0; i < buckets; i++) {
    const start = Math.floor(i * blockSize);
    const end = Math.min(len, Math.max(start + 1, Math.floor((i + 1) * blockSize)));
    let peak = 0;
    const step = end - start > 512 ? Math.floor((end - start) / 256) : 1;
    for (let j = start; j < end; j += step) {
      const abs = Math.abs(samples[j]);
      if (abs > peak) peak = abs;
    }
    out[i] = Math.min(1, peak);
  }
  return out;
}

/**
 * Pure RIFF 16-bit PCM WAV encoder. Works identically in Node tests and the browser.
 */
export function encodeWav16Bit(
  channels: readonly ArrayLike<number>[],
  sampleRate: number,
): Uint8Array {
  const numChannels = Math.max(1, channels.length);
  const numFrames = channels[0]?.length ?? 0;
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const dataByteLength = numFrames * blockAlign;
  const buffer = new ArrayBuffer(44 + dataByteLength);
  const view = new DataView(buffer);

  const writeAscii = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  // RIFF chunk descriptor
  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataByteLength, true);
  writeAscii(8, 'WAVE');

  // fmt sub-chunk
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // AudioFormat 1 = PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true); // ByteRate
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true); // BitsPerSample

  // data sub-chunk
  writeAscii(36, 'data');
  view.setUint32(40, dataByteLength, true);

  let offset = 44;
  for (let i = 0; i < numFrames; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const sample = channels[ch][i] ?? 0;
      const clamped = Math.max(-1, Math.min(1, sample));
      const int16 = clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
      view.setInt16(offset, int16, true);
      offset += 2;
    }
  }

  return new Uint8Array(buffer);
}

/** Generate clean ruler tick intervals (seconds) for any horizontal zoom level */
export function getRulerTickStep(pixelsPerSecond: number): { major: number; minor: number } {
  const candidates: Array<{ major: number; minor: number }> = [
    { major: 1, minor: 0.25 },
    { major: 2, minor: 0.5 },
    { major: 5, minor: 1 },
    { major: 10, minor: 2 },
    { major: 15, minor: 5 },
    { major: 30, minor: 10 },
    { major: 60, minor: 15 },
    { major: 120, minor: 30 },
    { major: 300, minor: 60 },
    { major: 600, minor: 120 },
    { major: 900, minor: 300 },
    { major: 1800, minor: 300 },
    { major: 3600, minor: 900 },
  ];
  for (const c of candidates) {
    if (c.major * pixelsPerSecond >= 72) return c;
  }
  return candidates[candidates.length - 1];
}

export const MIN_ZOOM_PPS = 12;
export const ABSOLUTE_MIN_ZOOM_PPS = 0.01;
export const MAX_ZOOM_PPS = 300;

/**
 * Compute the exact pixelsPerSecond so the entire timeline fits inside one screen
 * of `laneViewportWidth` pixels with a small right breathing margin.
 */
export function computeFitZoomPps(
  totalDuration: number,
  laneViewportWidth: number,
  maxPps = 200,
): number {
  const usableWidth = Math.max(120, laneViewportWidth - 24);
  const dur = Math.max(1, totalDuration);
  const raw = usableWidth / dur;
  const rounded = raw < 5 ? Math.floor(raw * 100) / 100 : Math.floor(raw * 10) / 10;
  return Math.max(ABSOLUTE_MIN_ZOOM_PPS, Math.min(maxPps, rounded));
}

/**
 * Compute new timeline zoom level and scrollLeft so the exact timestamp under the
 * mouse cursor stays visually pinned when zooming with Alt+mouse wheel.
 */
export function computeCursorAnchoredZoom(
  currentPps: number,
  deltaY: number,
  cursorOffsetPx: number,
  scrollLeft: number,
  minPps = MIN_ZOOM_PPS,
  maxPps = MAX_ZOOM_PPS,
): { pixelsPerSecond: number; scrollLeft: number } {
  const safeMin = Math.max(ABSOLUTE_MIN_ZOOM_PPS, minPps);
  const safeCurrent = Math.max(safeMin, Math.min(maxPps, currentPps));
  if (deltaY === 0 || !Number.isFinite(deltaY)) {
    return { pixelsPerSecond: safeCurrent, scrollLeft: Math.max(0, scrollLeft) };
  }
  // Smooth multiplicative zoom per wheel notch; deltaY < 0 zooms in, > 0 zooms out
  const magnitude = Math.min(Math.abs(deltaY) / 100, 2);
  const scaleStep = Math.pow(1.18, Math.max(0.45, magnitude));
  const desiredPps = deltaY < 0 ? safeCurrent * scaleStep : safeCurrent / scaleStep;
  const rounded = desiredPps < 5 ? Math.round(desiredPps * 100) / 100 : Math.round(desiredPps * 10) / 10;
  const nextPps = Math.max(safeMin, Math.min(maxPps, rounded));

  const safeOffset = Math.max(0, cursorOffsetPx);
  const anchorTime = (Math.max(0, scrollLeft) + safeOffset) / safeCurrent;
  const nextScrollLeft = Math.max(0, anchorTime * nextPps - safeOffset);

  return {
    pixelsPerSecond: nextPps,
    scrollLeft: nextScrollLeft,
  };
}

export interface HorizontalScrollbarMetrics {
  maxScroll: number;
  thumbWidth: number;
  thumbLeft: number;
  canScroll: boolean;
}

/**
 * Compute proportional thumb width and offset for the bottom horizontal timeline scrollbar.
 */
export function computeHorizontalScrollbarMetrics(
  scrollLeft: number,
  laneViewportWidth: number,
  timelineWidth: number,
  trackWidth: number,
  minThumbPx = 36,
): HorizontalScrollbarMetrics {
  const safeTrack = Math.max(40, trackWidth);
  const safeViewport = Math.max(1, laneViewportWidth);
  const safeTimeline = Math.max(safeViewport, timelineWidth);
  const maxScroll = Math.max(0, safeTimeline - safeViewport);
  if (maxScroll <= 0.5) {
    return {
      maxScroll: 0,
      thumbWidth: safeTrack,
      thumbLeft: 0,
      canScroll: false,
    };
  }
  const clampedScroll = Math.max(0, Math.min(maxScroll, scrollLeft));
  const rawThumb = (safeViewport / safeTimeline) * safeTrack;
  const thumbWidth = Math.min(safeTrack, Math.max(minThumbPx, rawThumb));
  const availableTravel = Math.max(0, safeTrack - thumbWidth);
  const thumbLeft = availableTravel > 0 ? (clampedScroll / maxScroll) * availableTravel : 0;
  return {
    maxScroll,
    thumbWidth,
    thumbLeft,
    canScroll: true,
  };
}

/**
 * Convert a horizontal pointer drag distance (px) on the bottom scrollbar thumb into clamped scrollLeft.
 */
export function scrollbarDragToScrollLeft(
  originScrollLeft: number,
  deltaPx: number,
  maxScroll: number,
  trackWidth: number,
  thumbWidth: number,
): number {
  if (maxScroll <= 0) return 0;
  const availableTravel = Math.max(1, trackWidth - thumbWidth);
  const scrollDelta = (deltaPx / availableTravel) * maxScroll;
  return Math.max(0, Math.min(maxScroll, originScrollLeft + scrollDelta));
}

/**
 * Convert a click X position inside the bottom scrollbar track into a centered clamped scrollLeft.
 */
export function scrollbarTrackClickToScrollLeft(
  clickXInTrack: number,
  maxScroll: number,
  trackWidth: number,
  thumbWidth: number,
): number {
  if (maxScroll <= 0) return 0;
  const availableTravel = Math.max(1, trackWidth - thumbWidth);
  const desiredThumbLeft = Math.max(0, Math.min(availableTravel, clickXInTrack - thumbWidth / 2));
  return Math.max(0, Math.min(maxScroll, (desiredThumbLeft / availableTravel) * maxScroll));
}

/**
 * Convert pointer clientX, the unscrolled timeline container left coordinate
 * (`rect.left + scrollLeft`), current scrollLeft, and zoom scale into timeline seconds.
 */
export function computeTimelinePointerTime(
  clientX: number,
  unscrolledLeft: number,
  scrollLeft: number,
  pixelsPerSecond: number,
): number {
  const safePps = Math.max(0.01, pixelsPerSecond);
  const x = clientX - unscrolledLeft + Math.max(0, scrollLeft);
  return Math.max(0, x / safePps);
}

export const MIN_TRACK_RAIL_WIDTH = 110;
export const MAX_TRACK_RAIL_WIDTH = 380;
export const DEFAULT_TRACK_RAIL_WIDTH = 280;

export const MIN_TRACK_LANE_HEIGHT = 36;
export const MAX_TRACK_LANE_HEIGHT = 110;
export const DEFAULT_TRACK_LANE_HEIGHT = 56;

export function clampTrackRailWidth(width: number): number {
  if (!Number.isFinite(width)) return DEFAULT_TRACK_RAIL_WIDTH;
  return Math.round(Math.max(MIN_TRACK_RAIL_WIDTH, Math.min(MAX_TRACK_RAIL_WIDTH, width)));
}

export function clampTrackLaneHeight(height: number): number {
  if (!Number.isFinite(height)) return DEFAULT_TRACK_LANE_HEIGHT;
  return Math.round(Math.max(MIN_TRACK_LANE_HEIGHT, Math.min(MAX_TRACK_LANE_HEIGHT, height)));
}

/** Estimate MP3 output byte size for a given duration and constant bitrate (kbps) */
export function estimateMp3Bytes(durationSec: number, kbps: number): number {
  const safeDur = Math.max(0, Number.isFinite(durationSec) ? durationSec : 0);
  const safeKbps = Math.max(32, Number.isFinite(kbps) ? kbps : 192);
  return Math.ceil(safeDur * ((safeKbps * 1000) / 8));
}

/** Convert normalized float samples [-1..1] to clamped Int16Array for MP3 encoding */
export function floatToInt16Array(samples: ArrayLike<number>): Int16Array {
  const out = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i] ?? 0));
    out[i] = s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff);
  }
  return out;
}

export const MIN_AUDIO_SPEED = 0.25;
export const MAX_AUDIO_SPEED = 3.0;
export const AUDIO_SPEED_PRESETS = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;

export function clampAudioSpeed(speed: number | undefined): number {
  if (typeof speed !== 'number' || !Number.isFinite(speed)) return 1;
  const clamped = Math.max(MIN_AUDIO_SPEED, Math.min(MAX_AUDIO_SPEED, speed));
  return Math.round(clamped * 100) / 100;
}

export function formatAudioSpeed(speed: number | undefined): string {
  const safe = clampAudioSpeed(speed);
  return `${safe.toFixed(2)}x`;
}

export interface ResolvedClipAudioSettings {
  muted: boolean;
  volume: number;
  bassDb: number;
  trebleDb: number;
  pitchSemitones: number;
  speed: number;
}

/** Resolve effective audio settings for a single clip (clip overrides take precedence over track defaults) */
export function resolveClipAudioSettings(
  clip: Pick<AudioClip, 'muted' | 'volume' | 'bassDb' | 'trebleDb' | 'pitchSemitones' | 'speed'>,
  track: Pick<Track, 'muted' | 'volume' | 'bassDb' | 'trebleDb' | 'pitchSemitones' | 'speed'>,
): ResolvedClipAudioSettings {
  return {
    muted: Boolean(track.muted || clip.muted),
    volume: clip.volume ?? track.volume,
    bassDb: clip.bassDb ?? track.bassDb ?? 0,
    trebleDb: clip.trebleDb ?? track.trebleDb ?? 0,
    pitchSemitones: clip.pitchSemitones ?? track.pitchSemitones ?? 0,
    speed: clampAudioSpeed(clip.speed ?? track.speed),
  };
}

/** Whether a clip has explicit per-clip FX overrides independent of its parent track */
export function hasClipFxOverrides(
  clip: Pick<AudioClip, 'volume' | 'bassDb' | 'trebleDb' | 'pitchSemitones' | 'speed'>,
): boolean {
  return (
    clip.volume !== undefined ||
    clip.bassDb !== undefined ||
    clip.trebleDb !== undefined ||
    clip.pitchSemitones !== undefined ||
    clip.speed !== undefined
  );
}

/** Scale a clip's timeline duration cleanly when its effective playback speed changes */
export function scaleClipDurationForSpeed(
  clip: AudioClip,
  oldSpeed: number,
  nextSpeed: number,
): number {
  const safeOld = clampAudioSpeed(oldSpeed);
  const safeNext = clampAudioSpeed(nextSpeed);
  const availableSource = Math.max(MIN_CLIP_DURATION, clip.sourceDuration - clip.sourceStart);
  const currentSourceSpan = Math.min(availableSource, clip.duration * safeOld);
  const maxTimelineDur = Math.max(MIN_CLIP_DURATION, availableSource / safeNext);
  return Math.min(maxTimelineDur, Math.max(MIN_CLIP_DURATION, currentSourceSpan / safeNext));
}

/** Update playback speed on a single clip without touching sibling clips */
export function updateClipSpeed(
  clips: readonly AudioClip[],
  tracks: readonly Track[],
  clipId: string,
  desiredSpeed: number,
): AudioClip[] {
  const nextSpeed = clampAudioSpeed(desiredSpeed);
  const trackMap = new Map(tracks.map((t) => [t.id, t]));
  return clips.map((clip) => {
    if (clip.id !== clipId) return clip;
    const parentTrack = trackMap.get(clip.trackId);
    const oldSpeed = clampAudioSpeed(clip.speed ?? parentTrack?.speed);
    return {
      ...clip,
      speed: nextSpeed,
      duration: scaleClipDurationForSpeed(clip, oldSpeed, nextSpeed),
    };
  });
}

/** Update playback speed on an entire track and proportionally resize inheriting clips */
export function updateTrackSpeed(
  tracks: readonly Track[],
  clips: readonly AudioClip[],
  trackId: string,
  desiredSpeed: number,
): { tracks: Track[]; clips: AudioClip[] } {
  const nextSpeed = clampAudioSpeed(desiredSpeed);
  const targetTrack = tracks.find((t) => t.id === trackId);
  if (!targetTrack) {
    return { tracks: [...tracks], clips: [...clips] };
  }
  const oldTrackSpeed = clampAudioSpeed(targetTrack.speed);
  const nextTracks = tracks.map((t) =>
    t.id === trackId ? { ...t, speed: nextSpeed } : t,
  );
  const nextClips = clips.map((clip) => {
    if (clip.trackId !== trackId || clip.speed !== undefined) return clip;
    return {
      ...clip,
      duration: scaleClipDurationForSpeed(clip, oldTrackSpeed, nextSpeed),
    };
  });
  return { tracks: nextTracks, clips: nextClips };
}

/** Clear per-clip FX overrides (including speed) and restore duration to parent track's speed */
export function resetClipFxWithSpeed(
  clips: readonly AudioClip[],
  tracks: readonly Track[],
  clipId: string,
): AudioClip[] {
  const trackMap = new Map(tracks.map((t) => [t.id, t]));
  return clips.map((clip) => {
    if (clip.id !== clipId) return clip;
    const parentTrack = trackMap.get(clip.trackId);
    const trackSpeed = clampAudioSpeed(parentTrack?.speed);
    const oldSpeed = clampAudioSpeed(clip.speed ?? trackSpeed);
    const nextDuration =
      clip.speed !== undefined ? scaleClipDurationForSpeed(clip, oldSpeed, trackSpeed) : clip.duration;
    const { volume: _v, bassDb: _b, trebleDb: _t, pitchSemitones: _p, speed: _s, ...rest } = clip;
    return {
      ...rest,
      duration: nextDuration,
    };
  });
}

/** Format concise non-default audio adjustment summary for track header */
export function formatTrackFxSummary(
  track: Pick<Track, 'volume' | 'bassDb' | 'trebleDb' | 'pitchSemitones' | 'speed'>,
): string | null {
  const parts: string[] = [];
  const volPct = Math.round(track.volume * 100);
  if (Math.abs(volPct - 100) >= 1) {
    parts.push(`${volPct}%`);
  }
  const speed = clampAudioSpeed(track.speed);
  if (Math.abs(speed - 1) >= 0.01) {
    parts.push(`${Number(speed.toFixed(2))}x`);
  }
  if (track.bassDb) {
    parts.push(`Bass ${track.bassDb > 0 ? '+' : ''}${track.bassDb}dB`);
  }
  if (track.trebleDb) {
    parts.push(`Treb ${track.trebleDb > 0 ? '+' : ''}${track.trebleDb}dB`);
  }
  if (track.pitchSemitones) {
    parts.push(`${track.pitchSemitones > 0 ? '+' : ''}${track.pitchSemitones}st`);
  }
  return parts.length > 0 ? parts.join(' · ') : null;
}

/** Format concise per-clip FX/mute badge text only when this clip has its own edits */
export function formatClipFxSummary(
  clip: Pick<AudioClip, 'muted' | 'volume' | 'bassDb' | 'trebleDb' | 'pitchSemitones' | 'speed'>,
  track: Pick<Track, 'muted' | 'volume' | 'bassDb' | 'trebleDb' | 'pitchSemitones' | 'speed'>,
): string | null {
  const parts: string[] = [];
  if (clip.muted) {
    parts.push('Muted');
  }
  if (clip.volume !== undefined) {
    const clipPct = Math.round(clip.volume * 100);
    const trackPct = Math.round(track.volume * 100);
    if (clipPct !== trackPct) {
      parts.push(`${clipPct}%`);
    }
  }
  if (clip.speed !== undefined) {
    const clipSpeed = clampAudioSpeed(clip.speed);
    const trackSpeed = clampAudioSpeed(track.speed);
    if (Math.abs(clipSpeed - trackSpeed) >= 0.01) {
      parts.push(`${Number(clipSpeed.toFixed(2))}x`);
    }
  }
  if (clip.bassDb !== undefined && clip.bassDb !== (track.bassDb ?? 0)) {
    parts.push(`Bass ${clip.bassDb > 0 ? '+' : ''}${clip.bassDb}dB`);
  }
  if (clip.trebleDb !== undefined && clip.trebleDb !== (track.trebleDb ?? 0)) {
    parts.push(`Treb ${clip.trebleDb > 0 ? '+' : ''}${clip.trebleDb}dB`);
  }
  if (clip.pitchSemitones !== undefined && clip.pitchSemitones !== (track.pitchSemitones ?? 0)) {
    parts.push(`${clip.pitchSemitones > 0 ? '+' : ''}${clip.pitchSemitones}st`);
  }
  return parts.length > 0 ? parts.join(' · ') : null;
}

/** Build a safe downloadable filename stripping reserved Windows/POSIX characters */
export function sanitizeExportBaseName(name: string, fallback = 'merged-audio'): string {
  const cleaned = name
    .trim()
    .replace(/\.(mp3|wav)$/i, '')
    .replace(/[<>:"/\\|?*]+/g, '_')
    .trim();
  return cleaned || fallback;
}

/** Map a single item's 0..100 progress onto an overall 0..100 export percentage */
export function computeExportProgressPercent(
  localPercent: number,
  itemIndex = 0,
  totalItems = 1,
): number {
  const safeTotal = Math.max(1, Math.floor(totalItems));
  const safeIndex = Math.max(0, Math.min(safeTotal - 1, Math.floor(itemIndex)));
  const clampedLocal = Math.max(0, Math.min(100, Number.isFinite(localPercent) ? localPercent : 0));
  const overall = ((safeIndex + clampedLocal / 100) / safeTotal) * 100;
  return Math.max(0, Math.min(100, Math.round(overall)));
}

/** Compute clamped vertical drop slot index during animated track drag-and-drop */
export function computeTrackDragTargetIndex(
  fromIndex: number,
  rawDeltaY: number,
  laneHeight: number,
  totalTracks: number,
): number {
  if (totalTracks <= 1) return 0;
  const safeH = Math.max(1, laneHeight);
  const movedSlots = Math.round(rawDeltaY / safeH);
  return Math.max(0, Math.min(totalTracks - 1, fromIndex + movedSlots));
}

/** Compute smooth per-row translateY (px) so dragged row follows pointer and sibling rows glide out of the way */
export function computeTrackDragOffsetPx(
  rowIndex: number,
  fromIndex: number,
  targetIndex: number,
  rawDeltaY: number,
  laneHeight: number,
  totalTracks: number,
): number {
  if (totalTracks <= 1) return 0;
  const safeH = Math.max(1, laneHeight);
  if (rowIndex === fromIndex) {
    const minOffset = -fromIndex * safeH;
    const maxOffset = (totalTracks - 1 - fromIndex) * safeH;
    return Math.max(minOffset, Math.min(maxOffset, rawDeltaY));
  }
  if (fromIndex < targetIndex && rowIndex > fromIndex && rowIndex <= targetIndex) {
    return -safeH;
  }
  if (fromIndex > targetIndex && rowIndex >= targetIndex && rowIndex < fromIndex) {
    return safeH;
  }
  return 0;
}

