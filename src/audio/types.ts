export type MergeMode = 'mix' | 'sequential';
export type TimelineTool = 'select' | 'split';
export type ExportFormat = 'wav' | 'mp3';
export type Mp3Bitrate = 128 | 192 | 256 | 320;
export type ExportScope = 'merged' | 'individual';

export const MP3_BITRATES: readonly Mp3Bitrate[] = [128, 192, 256, 320];

export interface Track {
  id: string;
  name: string;
  color: string;
  muted: boolean;
  volume: number; // 0..2.0 (0%..200%)
  bassDb: number; // -12..+12 dB (120Hz lowshelf)
  trebleDb: number; // -12..+12 dB (3500Hz highshelf)
  pitchSemitones: number; // -12..+12 semitones (detune cents = st * 100)
  speed?: number; // 0.25..3.0 playback speed multiplier (defaults to 1.0)
  sourceDuration: number;
  sampleRate: number;
  channels: number;
}

export interface AudioClip {
  id: string;
  trackId: string;
  /** Original buffer/peaks key so clips moved across tracks keep their source waveform & audio */
  sourceId?: string;
  /** Optional custom clip label; falls back to track name + part suffix if split */
  label: string;
  /** Position on the global timeline in seconds */
  startTime: number;
  /** Offset into the source audio buffer in seconds */
  sourceStart: number;
  /** Duration of this clip slice in seconds */
  duration: number;
  /** Total duration of the underlying source audio buffer in seconds */
  sourceDuration: number;
  /** Optional per-clip mute and audio FX overrides (keeps sibling clips on same track untouched) */
  muted?: boolean;
  volume?: number;
  bassDb?: number;
  trebleDb?: number;
  pitchSemitones?: number;
  speed?: number;
}

export interface SelectionRange {
  startTime: number;
  endTime: number;
}

export interface HistorySnapshot {
  tracks: Track[];
  clips: AudioClip[];
  selectedClipId: string | null;
  selectedTrackId: string | null;
  selectionRange: SelectionRange | null;
}

export interface SequentialSegment {
  clipId: string;
  trackId: string;
  sourceId?: string;
  trackName: string;
  sourceStart: number;
  duration: number;
  outputStart: number;
  outputEnd: number;
  fadeInSec: number;
  fadeOutSec: number;
  volume: number;
  bassDb: number;
  trebleDb: number;
  pitchSemitones: number;
  speed: number;
}

export interface ExportOptions {
  mode: MergeMode;
  format: ExportFormat;
  mp3Bitrate: Mp3Bitrate;
  scope: ExportScope;
  fileName: string;
  sampleRate: 44100 | 48000;
  channels: 1 | 2;
  normalize: boolean;
  gapSec: number;
  crossfadeSec: number;
}

export interface WorkspaceTab {
  id: string;
  title: string;
  savedProjectId?: string;
  tracks: Track[];
  clips: AudioClip[];
  selectedClipId: string | null;
  selectedTrackId: string | null;
  selectionRange: SelectionRange | null;
  playhead: number;
  pixelsPerSecond: number;
  activeTool: TimelineTool;
  mergeMode: MergeMode;
  snapEnabled: boolean;
  rippleCut: boolean;
  historyPast: HistorySnapshot[];
  historyFuture: HistorySnapshot[];
}

/** Curated broadcast-console track colors with comfortable saturation on dark charcoal */
export const TRACK_COLORS: readonly string[] = [
  '#D98B2B', // Amber
  '#4A998E', // Teal
  '#5A82BF', // Steel Blue
  '#B86B84', // Dusty Rose
  '#7A9A5B', // Sage Olive
  '#9A79B8', // Slate Violet
  '#C4744F', // Copper
  '#4F8EA8', // Cyan Slate
  '#A88F4A', // Ochre
  '#6E8FA0', // Mist Blue
  '#B36B6B', // Terracotta Red
  '#6A9A78', // Pine Green
  '#8C7B6B', // Warm Taupe
  '#7279B8', // Indigo Slate
];

export function pickTrackColor(index: number): string {
  return TRACK_COLORS[Math.abs(index) % TRACK_COLORS.length];
}
