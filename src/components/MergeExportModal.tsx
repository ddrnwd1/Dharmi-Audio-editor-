import React, { useMemo, useState } from 'react';
import { Download, FileAudio, Files, FolderPlus, Layers, ListEnd, Merge, X } from 'lucide-react';
import {
  buildSequentialPlan,
  calculateTotalDuration,
  estimateMp3Bytes,
  estimateWavBytes,
  formatBytes,
  formatDurationShort,
} from '../audio/timelineEngine';
import type {
  AudioClip,
  ExportFormat,
  ExportOptions,
  ExportScope,
  MergeMode,
  Mp3Bitrate,
  Track,
} from '../audio/types';
import { MP3_BITRATES } from '../audio/types';

interface MergeExportModalProps {
  open: boolean;
  tracks: Track[];
  clips: AudioClip[];
  initialMode: MergeMode;
  busy: boolean;
  progress?: { percent: number; stage: string } | null;
  error: string | null;
  onClose: () => void;
  onExport: (options: ExportOptions) => Promise<void>;
  onBounceToTrack: (options: ExportOptions) => Promise<void>;
  onBounceToNewTab: (options: ExportOptions) => Promise<void>;
}

const BITRATE_LABELS: Record<Mp3Bitrate, string> = {
  128: 'Standard',
  192: 'High',
  256: 'Studio',
  320: 'Max',
};

export const MergeExportModal: React.FC<MergeExportModalProps> = ({
  open,
  tracks,
  clips,
  initialMode,
  busy,
  progress = null,
  error,
  onClose,
  onExport,
  onBounceToTrack,
  onBounceToNewTab,
}) => {
  const [mode, setMode] = useState<MergeMode>(initialMode);
  const [format, setFormat] = useState<ExportFormat>('mp3');
  const [mp3Bitrate, setMp3Bitrate] = useState<Mp3Bitrate>(192);
  const [scope, setScope] = useState<ExportScope>('merged');
  const [fileName, setFileName] = useState('merged-audio');
  const [sampleRate, setSampleRate] = useState<44100 | 48000>(44100);
  const [channels, setChannels] = useState<1 | 2>(2);
  const [normalize, setNormalize] = useState(true);
  const [gapMs, setGapMs] = useState(0);
  const [crossfadeMs, setCrossfadeMs] = useState(0);

  React.useEffect(() => {
    if (open) setMode(initialMode);
  }, [open, initialMode]);

  const unmutedTracks = useMemo(() => tracks.filter((t) => !t.muted), [tracks]);
  const unmutedTrackIds = useMemo(() => new Set(unmutedTracks.map((t) => t.id)), [unmutedTracks]);
  const activeClips = useMemo(
    () => clips.filter((c) => unmutedTrackIds.has(c.trackId) && !c.muted),
    [clips, unmutedTrackIds],
  );
  const exportableTracks = useMemo(
    () => unmutedTracks.filter((t) => activeClips.some((c) => c.trackId === t.id)),
    [unmutedTracks, activeClips],
  );

  const sequentialPlan = useMemo(
    () => buildSequentialPlan(tracks, clips, gapMs / 1000, crossfadeMs / 1000),
    [tracks, clips, gapMs, crossfadeMs],
  );

  const outputDuration = useMemo(() => {
    if (scope === 'individual') {
      let sum = 0;
      for (const t of exportableTracks) {
        const tClips = activeClips.filter((c) => c.trackId === t.id);
        if (tClips.length > 0) {
          const minStart = Math.min(...tClips.map((c) => c.startTime));
          const maxEnd = Math.max(...tClips.map((c) => c.startTime + c.duration));
          sum += Math.max(0, maxEnd - minStart);
        }
      }
      return sum;
    }
    return mode === 'mix' ? calculateTotalDuration(activeClips) : sequentialPlan.totalDuration;
  }, [scope, exportableTracks, activeClips, mode, sequentialPlan.totalDuration]);

  const estBytes =
    format === 'mp3'
      ? estimateMp3Bytes(outputDuration, mp3Bitrate)
      : estimateWavBytes(outputDuration, sampleRate, channels);

  if (!open) return null;

  const currentOptions: ExportOptions = {
    mode,
    format,
    mp3Bitrate,
    scope,
    fileName: fileName.trim() || 'merged-audio',
    sampleRate,
    channels,
    normalize,
    gapSec: gapMs / 1000,
    crossfadeSec: crossfadeMs / 1000,
  };

  const extLabel = format === 'mp3' ? '.mp3' : '.wav';
  const formatSummary = format === 'mp3' ? `MP3 ${mp3Bitrate} kbps` : 'WAV 16-bit';
  const progressPct = Math.max(0, Math.min(100, Math.round(progress?.percent ?? 0)));
  const exportCtaLabel = busy
    ? `Exporting ${progressPct}%…`
    : scope === 'individual'
      ? `Export ${exportableTracks.length} ${format.toUpperCase()} ${exportableTracks.length === 1 ? 'File' : 'Files'}`
      : `Export Merged ${format.toUpperCase()}`;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70"
      role="dialog"
      aria-modal="true"
      aria-labelledby="merge-modal-title"
      onClick={onClose}
    >
      <div
        data-testid="merge-export-modal"
        className="w-full max-w-xl max-h-[90vh] flex flex-col rounded-xl bg-panel border border-line-strong shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-line shrink-0">
          <h2 id="merge-modal-title" className="text-base font-semibold text-ink">
            Merge & Export Audio
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close merge dialog"
            className="p-1.5 rounded-md text-ink-muted hover:text-ink hover:bg-surface-hover transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-5 flex-1 min-h-0 overflow-y-auto">
          {/* Output Scope: Merged vs Separate */}
          <div>
            <p className="text-xs font-medium text-ink-muted mb-2">Output</p>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                data-testid="export-scope-merged"
                onClick={() => setScope('merged')}
                className={`flex items-start gap-2.5 p-2.5 rounded-lg border text-left transition-colors ${
                  scope === 'merged'
                    ? 'border-accent bg-accent/10 text-ink'
                    : 'border-line bg-panel-alt text-ink-muted hover:text-ink'
                }`}
              >
                <FileAudio className={`w-4 h-4 mt-0.5 shrink-0 ${scope === 'merged' ? 'text-accent' : ''}`} />
                <span className="min-w-0">
                  <span className="block text-xs font-semibold">Merged File</span>
                  <span className="block text-[11px] text-ink-muted mt-0.5">
                    Combine all active tracks into one file
                  </span>
                </span>
              </button>

              <button
                type="button"
                data-testid="export-scope-individual"
                onClick={() => setScope('individual')}
                className={`flex items-start gap-2.5 p-2.5 rounded-lg border text-left transition-colors ${
                  scope === 'individual'
                    ? 'border-accent bg-accent/10 text-ink'
                    : 'border-line bg-panel-alt text-ink-muted hover:text-ink'
                }`}
              >
                <Files className={`w-4 h-4 mt-0.5 shrink-0 ${scope === 'individual' ? 'text-accent' : ''}`} />
                <span className="min-w-0">
                  <span className="block text-xs font-semibold">Each Track Separately</span>
                  <span className="block text-[11px] text-ink-muted mt-0.5">
                    Download {exportableTracks.length} individual files with edits & FX
                  </span>
                </span>
              </button>
            </div>
          </div>

          {/* File Format & MP3 Bitrate */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs font-medium text-ink-muted">Format</p>
              <div className="flex items-center p-0.5 rounded-md bg-recessed border border-line" role="group" aria-label="Export file format">
                <button
                  type="button"
                  data-testid="export-format-mp3"
                  onClick={() => setFormat('mp3')}
                  aria-pressed={format === 'mp3'}
                  className={`px-3 py-1 text-xs font-semibold rounded transition-colors ${
                    format === 'mp3' ? 'bg-accent text-accent-ink' : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  MP3
                </button>
                <button
                  type="button"
                  data-testid="export-format-wav"
                  onClick={() => setFormat('wav')}
                  aria-pressed={format === 'wav'}
                  className={`px-3 py-1 text-xs font-semibold rounded transition-colors ${
                    format === 'wav' ? 'bg-accent text-accent-ink' : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  WAV
                </button>
              </div>
            </div>

            {format === 'mp3' && (
              <div>
                <p className="text-[11px] text-ink-muted mb-1.5">MP3 Quality / Bitrate</p>
                <div className="grid grid-cols-4 gap-2">
                  {MP3_BITRATES.map((rate) => {
                    const active = mp3Bitrate === rate;
                    return (
                      <button
                        key={rate}
                        type="button"
                        data-testid={`mp3-bitrate-${rate}`}
                        onClick={() => setMp3Bitrate(rate)}
                        aria-pressed={active}
                        className={`px-2 py-2 rounded-md border text-center transition-colors ${
                          active
                            ? 'border-accent bg-accent/12 text-ink'
                            : 'border-line bg-panel-alt text-ink-muted hover:text-ink'
                        }`}
                      >
                        <span className="block text-xs font-mono font-semibold tabular-nums">
                          {rate} kbps
                        </span>
                        <span className="block text-[10px] text-ink-subtle mt-0.5">
                          {BITRATE_LABELS[rate]}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Merge Mode (only relevant when combining into one file) */}
          {scope === 'merged' && (
            <>
              <div>
                <p className="text-xs font-medium text-ink-muted mb-2">Merge Mode</p>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setMode('mix')}
                    className={`flex items-start gap-2.5 p-2.5 rounded-lg border text-left transition-colors ${
                      mode === 'mix'
                        ? 'border-accent bg-accent/10 text-ink'
                        : 'border-line bg-panel-alt text-ink-muted hover:text-ink'
                    }`}
                  >
                    <Layers className={`w-4 h-4 mt-0.5 shrink-0 ${mode === 'mix' ? 'text-accent' : ''}`} />
                    <span className="min-w-0">
                      <span className="block text-xs font-semibold">Mix Layers</span>
                      <span className="block text-[11px] text-ink-muted mt-0.5">
                        Overlay tracks at timeline positions
                      </span>
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setMode('sequential')}
                    className={`flex items-start gap-2.5 p-2.5 rounded-lg border text-left transition-colors ${
                      mode === 'sequential'
                        ? 'border-accent bg-accent/10 text-ink'
                        : 'border-line bg-panel-alt text-ink-muted hover:text-ink'
                    }`}
                  >
                    <ListEnd className={`w-4 h-4 mt-0.5 shrink-0 ${mode === 'sequential' ? 'text-accent' : ''}`} />
                    <span className="min-w-0">
                      <span className="block text-xs font-semibold">Join End-to-End</span>
                      <span className="block text-[11px] text-ink-muted mt-0.5">
                        Stitch back-to-back in track order
                      </span>
                    </span>
                  </button>
                </div>
              </div>

              {mode === 'sequential' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                  <label className="block">
                    <span className="flex items-center justify-between text-xs text-ink-secondary mb-1.5">
                      <span>Silence Gap</span>
                      <span className="font-mono tabular-nums text-ink">{gapMs} ms</span>
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={2500}
                      step={50}
                      value={gapMs}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        setGapMs(v);
                        if (v > 0) setCrossfadeMs(0);
                      }}
                      className="studio-slider w-full"
                    />
                  </label>

                  <label className="block">
                    <span className="flex items-center justify-between text-xs text-ink-secondary mb-1.5">
                      <span>Crossfade Overlap</span>
                      <span className="font-mono tabular-nums text-ink">{crossfadeMs} ms</span>
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={1500}
                      step={50}
                      value={crossfadeMs}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        setCrossfadeMs(v);
                        if (v > 0) setGapMs(0);
                      }}
                      className="studio-slider w-full"
                    />
                  </label>

                  <div className="sm:col-span-2 rounded-lg border border-line bg-canvas px-3 py-2.5 max-h-28 overflow-y-auto">
                    <p className="text-[11px] font-medium text-ink-muted mb-1.5">
                      Join sequence ({sequentialPlan.segments.length} clips)
                    </p>
                    <ol className="space-y-1 text-xs font-mono tabular-nums text-ink-secondary">
                      {sequentialPlan.segments.map((seg, i) => (
                        <li key={seg.clipId} className="flex items-center justify-between gap-2">
                          <span className="truncate font-sans">
                            {i + 1}. {seg.trackName}
                          </span>
                          <span className="text-ink-muted shrink-0">
                            {formatDurationShort(seg.duration)}
                          </span>
                        </li>
                      ))}
                    </ol>
                  </div>
                </div>
              )}
            </>
          )}

          {/* Output file settings */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {scope === 'merged' && (
              <label className="sm:col-span-3 block">
                <span className="block text-xs text-ink-secondary mb-1">Output File Name</span>
                <div className="flex items-center">
                  <input
                    type="text"
                    value={fileName}
                    onChange={(e) => setFileName(e.target.value)}
                    className="flex-1 px-3 py-2 text-sm bg-canvas border border-line-strong rounded-l-md text-ink"
                  />
                  <span className="px-3 py-2 text-sm font-mono bg-surface border border-l-0 border-line-strong rounded-r-md text-ink-muted">
                    {extLabel}
                  </span>
                </div>
              </label>
            )}

            <label className="block">
              <span className="block text-xs text-ink-secondary mb-1">Sample Rate</span>
              <select
                value={sampleRate}
                onChange={(e) => setSampleRate(Number(e.target.value) as 44100 | 48000)}
                className="w-full px-2.5 py-2 text-sm bg-canvas border border-line-strong rounded-md text-ink"
              >
                <option value={44100}>44.1 kHz</option>
                <option value={48000}>48 kHz</option>
              </select>
            </label>

            <label className="block">
              <span className="block text-xs text-ink-secondary mb-1">Channels</span>
              <select
                value={channels}
                onChange={(e) => setChannels(Number(e.target.value) as 1 | 2)}
                className="w-full px-2.5 py-2 text-sm bg-canvas border border-line-strong rounded-md text-ink"
              >
                <option value={2}>Stereo</option>
                <option value={1}>Mono</option>
              </select>
            </label>

            <label className="flex items-end pb-2 gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={normalize}
                onChange={(e) => setNormalize(e.target.checked)}
                className="w-4 h-4 accent-accent rounded"
              />
              <span className="text-xs text-ink-secondary">Normalize level</span>
            </label>
          </div>

          {/* Numeric Summary Row */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-line text-xs text-ink-muted">
            <span className="tabular-nums">
              {exportableTracks.length} {exportableTracks.length === 1 ? 'track' : 'tracks'} · {activeClips.length} clips
            </span>
            <span data-testid="export-summary-size" className="font-mono tabular-nums text-ink">
              {formatDurationShort(outputDuration)} · ~{formatBytes(estBytes)} {formatSummary}
            </span>
          </div>

          {error && (
            <p className="text-xs text-danger-ink bg-danger-surface border border-danger-border rounded-md px-3 py-2">
              {error}
            </p>
          )}
        </div>

        {(busy || progress !== null) && (
          <div
            data-testid="export-progress-container"
            className="px-5 py-3 bg-canvas border-t border-line space-y-2 shrink-0"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progressPct}
            aria-label="Export progress"
          >
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-ink-secondary truncate">
                {progress?.stage || 'Preparing audio export…'}
              </span>
              <span
                data-testid="export-progress-percent"
                className="font-mono font-semibold tabular-nums text-accent shrink-0"
              >
                {progressPct}%
              </span>
            </div>
            <div className="h-2 w-full rounded-full bg-surface overflow-hidden">
              <div
                data-testid="export-progress-bar"
                style={{ width: `${progressPct}%` }}
                className="h-full rounded-full bg-accent transition-[width] duration-150 ease-out"
              />
            </div>
          </div>
        )}

        {/* Footer actions */}
        <div className="flex flex-wrap items-center justify-end gap-2.5 px-5 py-3.5 bg-panel-alt border-t border-line shrink-0">
          {scope === 'merged' && (
            <>
              <button
                type="button"
                disabled={busy || activeClips.length === 0}
                onClick={() => void onBounceToTrack(currentOptions)}
                className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-md border border-line-strong text-ink hover:bg-surface-hover disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
              >
                <Merge className="w-3.5 h-3.5" />
                {busy ? 'Merging…' : 'Merge into New Track'}
              </button>
              <button
                type="button"
                disabled={busy || activeClips.length === 0}
                onClick={() => void onBounceToNewTab(currentOptions)}
                className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-md border border-line-strong text-ink hover:bg-surface-hover disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
              >
                <FolderPlus className="w-3.5 h-3.5 text-accent" />
                {busy ? 'Merging…' : 'Merge into New Tab'}
              </button>
            </>
          )}
          <button
            type="button"
            disabled={busy || activeClips.length === 0}
            onClick={() => void onExport(currentOptions)}
            className="flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-md bg-accent text-accent-ink hover:bg-accent-hover disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            {exportCtaLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
