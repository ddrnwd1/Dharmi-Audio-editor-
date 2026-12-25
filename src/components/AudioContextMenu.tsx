import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowUpDown, RotateCcw, Scissors, Trash2, Volume2, VolumeX, X } from 'lucide-react';
import {
  AUDIO_SPEED_PRESETS,
  MAX_AUDIO_SPEED,
  MIN_AUDIO_SPEED,
  clampAudioSpeed,
  formatAudioSpeed,
  formatTimecode,
  hasClipFxOverrides,
  resolveClipAudioSettings,
} from '../audio/timelineEngine';
import type { AudioClip, Track } from '../audio/types';

export interface TrackFxPatch {
  volume?: number;
  bassDb?: number;
  trebleDb?: number;
  pitchSemitones?: number;
  speed?: number;
}

interface AudioContextMenuProps {
  x: number;
  y: number;
  track: Track;
  tracks: Track[];
  clip: AudioClip | null;
  splitTime: number;
  onClose: () => void;
  onBeginFxHistory?: () => void;
  onCommitFxHistory?: () => void;
  onChangeTrackFx: (trackId: string, patch: TrackFxPatch) => void;
  onChangeClipFx: (clipId: string, patch: TrackFxPatch) => void;
  onResetTrackFx: (trackId: string) => void;
  onResetClipFx: (clipId: string) => void;
  onSplitAt: (clipId: string, splitTime: number) => void;
  onMoveClipToTrack: (clipId: string, targetTrackId: string) => void;
  onToggleTrackMute: (trackId: string) => void;
  onToggleClipMute: (clipId: string) => void;
  onDeleteClip: (clipId: string) => void;
}

const MENU_WIDTH = 296;
const MENU_HEIGHT_FALLBACK = 490;
const VIEWPORT_MARGIN = 10;

export const AudioContextMenu: React.FC<AudioContextMenuProps> = ({
  x,
  y,
  track,
  tracks,
  clip,
  splitTime,
  onClose,
  onBeginFxHistory,
  onCommitFxHistory,
  onChangeTrackFx,
  onChangeClipFx,
  onResetTrackFx,
  onResetClipFx,
  onSplitAt,
  onMoveClipToTrack,
  onToggleTrackMute,
  onToggleClipMute,
  onDeleteClip,
}) => {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number }>({
    left: Math.min(Math.max(VIEWPORT_MARGIN, x), window.innerWidth - MENU_WIDTH - VIEWPORT_MARGIN),
    top: Math.min(Math.max(VIEWPORT_MARGIN, y), window.innerHeight - MENU_HEIGHT_FALLBACK - VIEWPORT_MARGIN),
  });

  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const maxLeft = Math.max(VIEWPORT_MARGIN, window.innerWidth - rect.width - VIEWPORT_MARGIN);
    const maxTop = Math.max(VIEWPORT_MARGIN, window.innerHeight - rect.height - VIEWPORT_MARGIN);
    setPos({
      left: Math.min(Math.max(VIEWPORT_MARGIN, x), maxLeft),
      top: Math.min(Math.max(VIEWPORT_MARGIN, y), maxTop),
    });
  }, [x, y, clip]);

  useEffect(() => {
    const handlePointerDown = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [onClose]);

  const isClipScope = clip !== null;
  const effective = clip
    ? resolveClipAudioSettings(clip, track)
    : {
        muted: track.muted,
        volume: track.volume,
        bassDb: track.bassDb ?? 0,
        trebleDb: track.trebleDb ?? 0,
        pitchSemitones: track.pitchSemitones ?? 0,
        speed: clampAudioSpeed(track.speed),
      };

  const volPercent = Math.round(effective.volume * 100);
  const bassDb = effective.bassDb;
  const trebleDb = effective.trebleDb;
  const pitchSt = effective.pitchSemitones;
  const speed = clampAudioSpeed(effective.speed);

  const hasAdjustments = clip
    ? hasClipFxOverrides(clip)
    : Math.abs(volPercent - 100) >= 1 ||
      bassDb !== 0 ||
      trebleDb !== 0 ||
      pitchSt !== 0 ||
      Math.abs(speed - 1) >= 0.01;

  const applyFxPatch = (patch: TrackFxPatch) => {
    if (clip) {
      onChangeClipFx(clip.id, patch);
    } else {
      onChangeTrackFx(track.id, patch);
    }
  };

  const handleReset = () => {
    if (clip) {
      onResetClipFx(clip.id);
    } else {
      onResetTrackFx(track.id);
    }
  };

  const handleMuteToggle = () => {
    if (clip && !track.muted) {
      onToggleClipMute(clip.id);
    } else {
      onToggleTrackMute(track.id);
    }
    onClose();
  };

  const muteButtonLabel =
    clip && !track.muted
      ? clip.muted
        ? 'Unmute Clip'
        : 'Mute Clip'
      : track.muted
        ? 'Unmute Track'
        : 'Mute Track';

  const isMuteActive = clip && !track.muted ? Boolean(clip.muted) : track.muted;

  return (
    <div
      ref={menuRef}
      data-testid="audio-context-menu"
      role="dialog"
      aria-label={`Audio editing controls for ${clip ? clip.label : track.name}`}
      style={{
        left: `${pos.left}px`,
        top: `${pos.top}px`,
        width: `${MENU_WIDTH}px`,
      }}
      className="fixed z-50 rounded-lg bg-panel border border-line-strong shadow-2xl overflow-hidden text-ink select-none"
      onContextMenu={(e) => e.preventDefault()}
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 bg-panel-header border-b border-line">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className="w-2.5 h-2.5 rounded-sm shrink-0"
            style={{ backgroundColor: effective.muted ? 'var(--th-ink-subtle)' : track.color }}
            aria-hidden="true"
          />
          <div className="min-w-0">
            <p className="text-xs font-semibold truncate leading-tight">
              {clip ? clip.label : track.name}
            </p>
            <p
              data-testid="fx-scope-label"
              className="text-[10px] text-accent truncate leading-tight mt-0.5"
            >
              {isClipScope ? `Selected clip only · ${track.name}` : 'Entire track (all clips)'}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            data-testid="fx-reset-button"
            disabled={!hasAdjustments}
            onClick={handleReset}
            title={
              clip
                ? 'Reset volume, speed, bass, treble, and pitch for this clip'
                : 'Reset volume, speed, bass, treble, and pitch for entire track'
            }
            className="flex items-center gap-1 px-1.5 py-1 rounded text-[11px] font-medium text-ink-secondary hover:text-ink hover:bg-surface-hover disabled:opacity-35 disabled:hover:bg-transparent transition-colors"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Reset</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close audio menu"
            className="p-1 rounded text-ink-muted hover:text-ink hover:bg-surface-hover transition-colors"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Audio Sliders */}
      <div className="px-3.5 py-3 space-y-3">
        <label className="block">
          <span className="flex items-center justify-between text-[11px] mb-1">
            <span className="font-medium text-ink-secondary">Volume</span>
            <span data-testid="fx-volume-value" className="font-mono tabular-nums text-accent">
              {volPercent}%
            </span>
          </span>
          <input
            type="range"
            data-testid="fx-volume-slider"
            min={0}
            max={200}
            step={1}
            value={volPercent}
            onPointerDown={() => onBeginFxHistory?.()}
            onPointerUp={() => onCommitFxHistory?.()}
            onChange={(e) => applyFxPatch({ volume: Number(e.target.value) / 100 })}
            className="studio-slider w-full"
          />
        </label>

        <label className="block">
          <span className="flex items-center justify-between text-[11px] mb-1">
            <span className="font-medium text-ink-secondary">Bass (120 Hz)</span>
            <span data-testid="fx-bass-value" className="font-mono tabular-nums text-ink">
              {bassDb > 0 ? `+${bassDb}` : bassDb} dB
            </span>
          </span>
          <input
            type="range"
            data-testid="fx-bass-slider"
            min={-12}
            max={12}
            step={1}
            value={bassDb}
            onPointerDown={() => onBeginFxHistory?.()}
            onPointerUp={() => onCommitFxHistory?.()}
            onChange={(e) => applyFxPatch({ bassDb: Number(e.target.value) })}
            className="studio-slider w-full"
          />
        </label>

        <label className="block">
          <span className="flex items-center justify-between text-[11px] mb-1">
            <span className="font-medium text-ink-secondary">Treble (3.5 kHz)</span>
            <span data-testid="fx-treble-value" className="font-mono tabular-nums text-ink">
              {trebleDb > 0 ? `+${trebleDb}` : trebleDb} dB
            </span>
          </span>
          <input
            type="range"
            data-testid="fx-treble-slider"
            min={-12}
            max={12}
            step={1}
            value={trebleDb}
            onPointerDown={() => onBeginFxHistory?.()}
            onPointerUp={() => onCommitFxHistory?.()}
            onChange={(e) => applyFxPatch({ trebleDb: Number(e.target.value) })}
            className="studio-slider w-full"
          />
        </label>

        <label className="block">
          <span className="flex items-center justify-between text-[11px] mb-1">
            <span className="font-medium text-ink-secondary">Pitch</span>
            <span data-testid="fx-pitch-value" className="font-mono tabular-nums text-ink">
              {pitchSt > 0 ? `+${pitchSt}` : pitchSt} st
            </span>
          </span>
          <input
            type="range"
            data-testid="fx-pitch-slider"
            min={-12}
            max={12}
            step={1}
            value={pitchSt}
            onPointerDown={() => onBeginFxHistory?.()}
            onPointerUp={() => onCommitFxHistory?.()}
            onChange={(e) => applyFxPatch({ pitchSemitones: Number(e.target.value) })}
            className="studio-slider w-full"
          />
        </label>

        <div>
          <label className="block">
            <span className="flex items-center justify-between text-[11px] mb-1">
              <span className="font-medium text-ink-secondary">Speed</span>
              <span data-testid="fx-speed-value" className="font-mono tabular-nums text-accent">
                {formatAudioSpeed(speed)}
              </span>
            </span>
            <input
              type="range"
              data-testid="fx-speed-slider"
              min={MIN_AUDIO_SPEED}
              max={MAX_AUDIO_SPEED}
              step={0.05}
              value={speed}
              onPointerDown={() => onBeginFxHistory?.()}
              onPointerUp={() => onCommitFxHistory?.()}
              onChange={(e) => applyFxPatch({ speed: Number(e.target.value) })}
              className="studio-slider w-full"
            />
          </label>
          <div className="flex items-center gap-1 mt-1.5" role="group" aria-label="Speed presets">
            {AUDIO_SPEED_PRESETS.map((preset) => {
              const active = Math.abs(speed - preset) < 0.01;
              return (
                <button
                  key={preset}
                  type="button"
                  data-testid={`fx-speed-preset-${preset}`}
                  onClick={() => {
                    onBeginFxHistory?.();
                    applyFxPatch({ speed: preset });
                    onCommitFxHistory?.();
                  }}
                  className={`flex-1 py-0.5 rounded text-[10px] font-mono tabular-nums border transition-colors ${
                    active
                      ? 'bg-accent text-accent-ink border-accent font-semibold'
                      : 'bg-recessed border-line text-ink-muted hover:text-ink hover:bg-surface'
                  }`}
                >
                  {preset}x
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Quick Actions */}
      <div className="border-t border-line bg-panel-alt py-1.5 px-1.5 space-y-0.5">
        {clip && (
          <button
            type="button"
            onClick={() => {
              onSplitAt(clip.id, splitTime);
              onClose();
            }}
            className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded text-xs text-ink-secondary hover:text-ink hover:bg-surface-hover transition-colors"
          >
            <span className="flex items-center gap-2">
              <Scissors className="w-3.5 h-3.5 text-accent" />
              <span>Split Clip Here</span>
            </span>
            <span className="font-mono tabular-nums text-[10px] text-ink-muted">
              {formatTimecode(splitTime)}
            </span>
          </button>
        )}

        {clip && tracks.length > 1 && (
          <div
            data-testid="move-clip-to-track-row"
            className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded text-xs text-ink-secondary"
          >
            <span className="flex items-center gap-2 shrink-0">
              <ArrowUpDown className="w-3.5 h-3.5 text-accent" />
              <span>Move to Track</span>
            </span>
            <select
              data-testid="move-clip-track-select"
              aria-label={`Move ${clip.label} to another track`}
              value={clip.trackId}
              onChange={(e) => {
                const nextTrackId = e.target.value;
                if (nextTrackId && nextTrackId !== clip.trackId) {
                  onMoveClipToTrack(clip.id, nextTrackId);
                  onClose();
                }
              }}
              className="min-w-0 max-w-[140px] px-1.5 py-1 rounded bg-canvas border border-line-strong text-[11px] text-ink focus:outline-none focus:border-accent"
            >
              {tracks.map((t, idx) => (
                <option key={t.id} value={t.id} disabled={t.id === clip.trackId}>
                  {String(idx + 1).padStart(2, '0')} · {t.name}
                  {t.id === clip.trackId ? ' (current)' : ''}
                </option>
              ))}
            </select>
          </div>
        )}

        <button
          type="button"
          data-testid="fx-mute-button"
          onClick={handleMuteToggle}
          className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded text-xs text-ink-secondary hover:text-ink hover:bg-surface-hover transition-colors"
        >
          {isMuteActive ? (
            <Volume2 className="w-3.5 h-3.5 text-accent" />
          ) : (
            <VolumeX className="w-3.5 h-3.5 text-ink-muted" />
          )}
          <span>{muteButtonLabel}</span>
        </button>

        {clip && (
          <button
            type="button"
            onClick={() => {
              onDeleteClip(clip.id);
              onClose();
            }}
            className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded text-xs text-danger-ink hover:bg-danger-surface-hover transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Delete Clip</span>
          </button>
        )}
      </div>
    </div>
  );
};
