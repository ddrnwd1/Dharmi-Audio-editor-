import React from 'react';
import { Mic, Pause, Play, Square, X } from 'lucide-react';
import { formatTimecode } from '../audio/timelineEngine';

interface VoiceRecorderBarProps {
  status: 'recording' | 'paused';
  elapsedSec: number;
  level: number;
  bars: readonly number[];
  startTime: number;
  onPauseResume: () => void;
  onStopSave: () => void;
  onCancel: () => void;
}

export const VoiceRecorderBar: React.FC<VoiceRecorderBarProps> = ({
  status,
  elapsedSec,
  level,
  bars,
  startTime,
  onPauseResume,
  onStopSave,
  onCancel,
}) => {
  const isPaused = status === 'paused';
  const levelPercent = Math.round(Math.max(0, Math.min(1, level)) * 100);

  return (
    <div
      data-testid="voice-recorder-bar"
      role="region"
      aria-label="Live voice recording controls"
      className="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-5 py-2.5 bg-panel border-b border-danger-border text-ink shrink-0"
    >
      <div className="flex items-center gap-3 min-w-0">
        <div className="flex items-center gap-2 shrink-0">
          <span
            aria-hidden="true"
            className={`w-2.5 h-2.5 rounded-full ${
              isPaused ? 'bg-ink-subtle' : 'bg-danger animate-pulse'
            }`}
          />
          <Mic className="w-4 h-4 text-danger-ink shrink-0" />
          <span className="text-xs font-semibold whitespace-nowrap">
            {isPaused ? 'Recording Paused' : 'Recording Voice'}
          </span>
        </div>

        <span
          data-testid="voice-recorder-timer"
          className="px-2 py-0.5 rounded bg-recessed border border-line font-mono tabular-nums text-xs font-semibold text-ink shrink-0"
        >
          {formatTimecode(elapsedSec)}
        </span>

        <span className="hidden md:inline text-[11px] font-mono tabular-nums text-ink-muted whitespace-nowrap">
          Start at {formatTimecode(startTime)}
        </span>

        {/* Live Audio Meter + Mini Waveform */}
        <div className="hidden sm:flex items-center gap-2 min-w-0">
          <div
            aria-label={`Microphone input level ${levelPercent}%`}
            className="w-20 h-2 rounded-full bg-recessed border border-line overflow-hidden shrink-0"
          >
            <div
              className="h-full bg-accent transition-[width] duration-75"
              style={{ width: `${Math.max(4, levelPercent)}%` }}
            />
          </div>
          <div
            aria-hidden="true"
            className="hidden lg:flex items-center gap-[2px] h-5 w-44 px-1.5 rounded bg-recessed border border-line overflow-hidden"
          >
            {bars.length === 0 ? (
              <span className="text-[10px] text-ink-subtle truncate">Listening…</span>
            ) : (
              bars.map((amp, idx) => (
                <span
                  key={idx}
                  className="w-[2px] rounded-full bg-danger-ink/85 shrink-0"
                  style={{ height: `${Math.max(15, Math.round(amp * 100))}%` }}
                />
              ))
            )}
          </div>
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          data-testid="voice-recorder-pause-resume"
          onClick={onPauseResume}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-line-strong bg-surface text-xs font-medium text-ink hover:bg-surface-hover transition-colors whitespace-nowrap"
        >
          {isPaused ? (
            <>
              <Play className="w-3.5 h-3.5 text-accent fill-current" />
              <span>Resume</span>
            </>
          ) : (
            <>
              <Pause className="w-3.5 h-3.5 text-ink-secondary" />
              <span>Pause</span>
            </>
          )}
        </button>

        <button
          type="button"
          data-testid="voice-recorder-stop-save"
          onClick={onStopSave}
          className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-accent text-accent-ink text-xs font-semibold hover:bg-accent-hover transition-colors whitespace-nowrap"
        >
          <Square className="w-3 h-3 fill-current" />
          <span>Stop & Add Track</span>
        </button>

        <button
          type="button"
          data-testid="voice-recorder-cancel"
          onClick={onCancel}
          aria-label="Discard recording"
          title="Discard voice recording"
          className="flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium text-ink-muted hover:text-danger-ink hover:bg-danger-surface transition-colors whitespace-nowrap"
        >
          <X className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Discard</span>
        </button>
      </div>
    </div>
  );
};
