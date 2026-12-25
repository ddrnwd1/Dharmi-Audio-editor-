import React, { useEffect, useRef } from 'react';
import { getThemeDefinition, type AppThemeId } from '../audio/themes';
import { clampAudioSpeed, formatDurationShort, formatTimecode } from '../audio/timelineEngine';
import type { AudioClip, TimelineTool } from '../audio/types';

interface WaveformClipProps {
  clip: AudioClip;
  color: string;
  muted: boolean;
  speed?: number;
  fxSummary?: string | null;
  selected: boolean;
  isMoving?: boolean;
  movingTrackName?: string;
  tool: TimelineTool;
  pixelsPerSecond: number;
  peaks: Float32Array | undefined;
  laneHeight: number;
  themeId: AppThemeId;
  onSelect: (clipId: string) => void;
  onSplitClick: (clip: AudioClip, clientX: number) => void;
  onClipPointerDown: (e: React.PointerEvent, clip: AudioClip) => void;
  onTrimStart: (e: React.PointerEvent, clip: AudioClip, edge: 'left' | 'right') => void;
  onContextMenu?: (e: React.MouseEvent, clip: AudioClip) => void;
}

export const WaveformClip: React.FC<WaveformClipProps> = ({
  clip,
  color,
  muted,
  speed = 1,
  fxSummary = null,
  selected,
  isMoving = false,
  movingTrackName,
  tool,
  pixelsPerSecond,
  peaks,
  laneHeight,
  themeId,
  onSelect,
  onSplitClick,
  onClipPointerDown,
  onTrimStart,
  onContextMenu,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const theme = getThemeDefinition(themeId);
  const safeSpeed = clampAudioSpeed(speed);
  const left = clip.startTime * pixelsPerSecond;
  const width = Math.max(4, clip.duration * pixelsPerSecond);
  const headerHeight = laneHeight < 48 ? 16 : 20;
  const clipHeight = Math.max(26, laneHeight - (laneHeight < 48 ? 6 : 8));
  const waveHeight = Math.max(8, clipHeight - headerHeight - 2);
  const isSplitMode = tool === 'split';

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const maxBacking = 4096;
    const drawWidth = Math.max(1, Math.min(Math.round(width), maxBacking));
    const drawHeight = Math.max(1, Math.round(waveHeight));

    canvas.width = Math.round(drawWidth * dpr);
    canvas.height = Math.round(drawHeight * dpr);
    canvas.style.width = `${Math.max(1, Math.round(width))}px`;
    canvas.style.height = `${drawHeight}px`;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, drawWidth, drawHeight);

    const midY = drawHeight / 2;
    // Center hairline
    ctx.fillStyle = theme.waveHairline;
    ctx.fillRect(0, midY - 0.5, drawWidth, 1);

    if (!peaks || peaks.length === 0 || clip.sourceDuration <= 0) {
      return;
    }

    const startRatio = Math.max(0, Math.min(1, clip.sourceStart / clip.sourceDuration));
    const endRatio = Math.max(
      startRatio,
      Math.min(1, (clip.sourceStart + clip.duration * safeSpeed) / clip.sourceDuration),
    );
    const barGap = 2;
    const barWidth = 1.5;
    const step = barGap + barWidth;
    const numBars = Math.max(1, Math.floor(drawWidth / step));

    ctx.fillStyle = muted ? theme.waveBarMuted : theme.waveBar;

    for (let i = 0; i < numBars; i++) {
      const t0 = startRatio + (i / numBars) * (endRatio - startRatio);
      const t1 = startRatio + ((i + 1) / numBars) * (endRatio - startRatio);
      const p0 = Math.floor(t0 * peaks.length);
      const p1 = Math.min(peaks.length, Math.max(p0 + 1, Math.ceil(t1 * peaks.length)));
      let amp = 0;
      for (let j = p0; j < p1; j++) {
        if (peaks[j] > amp) amp = peaks[j];
      }
      const h = Math.max(2, amp * (drawHeight * 0.86));
      const x = i * step;
      ctx.fillRect(x, midY - h / 2, barWidth, h);
    }
  }, [
    peaks,
    width,
    waveHeight,
    clip.sourceStart,
    clip.duration,
    clip.sourceDuration,
    safeSpeed,
    muted,
    theme.waveBar,
    theme.waveBarMuted,
    theme.waveHairline,
  ]);

  return (
    <div
      data-testid="timeline-clip"
      data-clip-id={clip.id}
      data-clip-label={clip.label}
      title={
        isSplitMode
          ? `Click to split ${clip.label} here`
          : `${clip.label} (${formatDurationShort(clip.duration)}) — Click to set cursor, drag to move`
      }
      style={{
        left: `${left}px`,
        width: `${width}px`,
        height: `${clipHeight}px`,
        top: laneHeight < 48 ? '3px' : '4px',
        backgroundColor: muted ? theme.mutedClipBg : theme.isDark ? `${color}2E` : `${color}26`,
        borderColor: selected ? theme.accent : muted ? theme.mutedClipBorder : `${color}AA`,
        boxShadow: selected ? `0 0 0 1px ${theme.accent}` : undefined,
      }}
      className={`group absolute flex flex-col rounded-md border overflow-hidden select-none transition-shadow duration-150 ${
        isSplitMode ? 'cursor-crosshair hover:border-accent-hover' : isMoving ? 'cursor-grabbing' : 'cursor-pointer'
      } ${selected ? 'z-20' : 'hover:brightness-105 z-10'}`}
      onMouseDown={(e) => {
        if (e.button === 0) {
          // Prevent browser from scrolling timeline horizontally to the clip's off-screen left edge on focus
          e.preventDefault();
          e.currentTarget.focus({ preventScroll: true });
        }
      }}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        if (isSplitMode) {
          e.stopPropagation();
          onSplitClick(clip, e.clientX);
          return;
        }
        if ((e.target as HTMLElement).dataset.trimHandle) return;
        e.stopPropagation();
        onSelect(clip.id);
        onClipPointerDown(e, clip);
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onContextMenu?.(e, clip);
      }}
      role="button"
      tabIndex={0}
      aria-label={`Audio clip ${clip.label}, starts at ${formatDurationShort(clip.startTime)}, duration ${formatDurationShort(clip.duration)}`}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelect(clip.id);
        }
      }}
    >
      {/* Persistent high-contrast clip name bar — always readable directly inside the timeline */}
      <div
        data-clip-header="true"
        style={{
          height: `${headerHeight}px`,
          backgroundColor: muted ? theme.mutedClipHeaderBg : color,
        }}
        className={`relative flex items-center justify-between gap-2 px-1.5 shrink-0 overflow-hidden ${
          isSplitMode ? 'cursor-crosshair' : 'cursor-grab active:cursor-grabbing'
        }`}
      >
        <div
          className="sticky flex items-center gap-1.5 min-w-0 max-w-full"
          style={{
            left: 'calc(var(--track-rail-width, 280px) + 4px)',
            color: muted ? theme.mutedClipHeaderInk : theme.clipHeaderInk,
          }}
        >
          <span className="text-[11px] font-semibold leading-none truncate min-w-[28px]">
            {clip.label}
          </span>
          {width > (fxSummary ? 230 : 120) && (
            <span className="text-[10px] font-mono tabular-nums opacity-75 shrink-0 leading-none">
              {formatDurationShort(clip.duration)}
            </span>
          )}
          {fxSummary && width >= 64 && (
            <span
              data-testid="clip-fx-badge"
              className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-semibold leading-none truncate max-w-[52%] shrink-0 ${
                muted
                  ? 'bg-panel/90 text-accent border border-line-strong'
                  : 'bg-black/15 text-[#121316]'
              }`}
            >
              {fxSummary}
            </span>
          )}
        </div>
      </div>

      {/* Waveform surface */}
      <div className="relative flex-1 overflow-hidden pointer-events-none">
        <canvas ref={canvasRef} className="block" />
        {isMoving && (
          <div
            data-testid="clip-moving-badge"
            className="absolute bottom-0.5 left-1.5 px-1.5 py-0.5 rounded bg-canvas/90 border border-accent/70 text-[10px] font-mono tabular-nums text-accent leading-none whitespace-nowrap"
          >
            {formatTimecode(clip.startTime)}
            {movingTrackName ? ` · ${movingTrackName}` : ''}
          </div>
        )}
      </div>

      {/* Left trim handle (hidden in split cursor mode so edge cuts stay clean) */}
      {!isSplitMode && (
        <div
          data-trim-handle="left"
          title="Drag to trim clip start"
          onPointerDown={(e) => {
            e.stopPropagation();
            onSelect(clip.id);
            onTrimStart(e, clip, 'left');
          }}
          className={`absolute left-0 top-0 bottom-0 w-2 cursor-ew-resize transition-colors ${
            selected ? 'bg-accent/70' : 'bg-transparent group-hover:bg-ink/20'
          }`}
        />
      )}

      {/* Right trim handle */}
      {!isSplitMode && (
        <div
          data-trim-handle="right"
          title="Drag to trim clip end"
          onPointerDown={(e) => {
            e.stopPropagation();
            onSelect(clip.id);
            onTrimStart(e, clip, 'right');
          }}
          className={`absolute right-0 top-0 bottom-0 w-2 cursor-ew-resize transition-colors ${
            selected ? 'bg-accent/70' : 'bg-transparent group-hover:bg-ink/20'
          }`}
        />
      )}
    </div>
  );
};
