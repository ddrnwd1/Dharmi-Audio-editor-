import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronLeft,
  ChevronRight,
  GripVertical,
  Mic,
  Pencil,
  Plus,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  DEFAULT_TRACK_LANE_HEIGHT,
  DEFAULT_TRACK_RAIL_WIDTH,
  MIN_TRACK_LANE_HEIGHT,
  calculateTotalDuration,
  clampAudioSpeed,
  clampTrackLaneHeight,
  clampTrackRailWidth,
  computeClipDropTrackIndex,
  computeCursorAnchoredZoom,
  computeHorizontalScrollbarMetrics,
  computeTimelinePointerTime,
  computeTrackDragOffsetPx,
  computeTrackDragTargetIndex,
  formatClipFxSummary,
  formatDurationShort,
  formatRulerTick,
  formatTimecode,
  formatTrackFxSummary,
  getClipSourceId,
  getRulerTickStep,
  scrollbarDragToScrollLeft,
  scrollbarTrackClickToScrollLeft,
} from '../audio/timelineEngine';
import type { AppThemeId } from '../audio/themes';
import type { AudioClip, MergeMode, SelectionRange, TimelineTool, Track } from '../audio/types';
import { WaveformClip } from './WaveformClip';

interface TimelineProps {
  themeId: AppThemeId;
  tracks: Track[];
  clips: AudioClip[];
  peaks: Map<string, Float32Array>;
  playhead: number;
  pixelsPerSecond: number;
  minZoomPps: number;
  activeTool: TimelineTool;
  selectedClipId: string | null;
  selectedTrackId: string | null;
  selectionRange: SelectionRange | null;
  mergeMode: MergeMode;
  snapEnabled: boolean;
  onSeek: (time: number) => void;
  onZoomChange: (nextPps: number) => void;
  onLaneWidthChange?: (laneWidth: number) => void;
  laneHeight?: number;
  onLaneHeightChange?: (height: number) => void;
  onSplitClipAtTime: (clipId: string, splitTime: number) => void;
  onSelectClip: (clipId: string | null) => void;
  onSelectTrack: (trackId: string | null) => void;
  onSelectionRangeChange: (range: SelectionRange | null) => void;
  onMoveClip: (clipId: string, newStartTime: number, commit: boolean, targetTrackId?: string) => void;
  onTrimClip: (clipId: string, edge: 'left' | 'right', newTime: number, commit: boolean) => void;
  onBeginDragHistory: () => void;
  onToggleMute: (trackId: string) => void;
  onRenameTrack: (trackId: string, newName: string) => void;
  onReorderTrack: (trackId: string, direction: 'up' | 'down') => void;
  onMoveTrackToIndex: (trackId: string, targetIndex: number) => void;
  onDeleteTrack: (trackId: string) => void;
  onAddEmptyTrack: () => void;
  onAddFilesClick: () => void;
  onRecordVoiceClick: () => void;
  isRecording?: boolean;
  onContextMenuClip: (e: React.MouseEvent, clip: AudioClip, splitTime: number) => void;
  onContextMenuTrack: (e: React.MouseEvent, track: Track) => void;
  onScrollContainerReady?: (el: HTMLDivElement | null) => void;
}

const RULER_HEIGHT = 32;
const RAIL_WIDTH_STORAGE_KEY = 'dharmi_edits_track_rail_width';

export const Timeline: React.FC<TimelineProps> = ({
  themeId,
  tracks,
  clips,
  peaks,
  playhead,
  pixelsPerSecond,
  minZoomPps,
  activeTool,
  selectedClipId,
  selectedTrackId,
  selectionRange,
  mergeMode,
  snapEnabled,
  onSeek,
  onZoomChange,
  onLaneWidthChange,
  laneHeight = DEFAULT_TRACK_LANE_HEIGHT,
  onLaneHeightChange,
  onSplitClipAtTime,
  onSelectClip,
  onSelectTrack,
  onSelectionRangeChange,
  onMoveClip,
  onTrimClip,
  onBeginDragHistory,
  onToggleMute,
  onRenameTrack,
  onReorderTrack,
  onMoveTrackToIndex,
  onDeleteTrack,
  onAddEmptyTrack,
  onAddFilesClick,
  onRecordVoiceClick,
  isRecording = false,
  onContextMenuClip,
  onContextMenuTrack,
  onScrollContainerReady,
}) => {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const railRef = useRef<HTMLElement | null>(null);
  const rulerRef = useRef<HTMLDivElement | null>(null);
  const trackListRef = useRef<HTMLDivElement | null>(null);
  const lanesRef = useRef<HTMLDivElement | null>(null);
  const hScrollBarRef = useRef<HTMLDivElement | null>(null);
  const hScrollTrackRef = useRef<HTMLDivElement | null>(null);
  const pendingScrollLeftRef = useRef<number | null>(null);
  const ppsRef = useRef(pixelsPerSecond);
  ppsRef.current = pixelsPerSecond;
  const minZoomRef = useRef(minZoomPps);
  minZoomRef.current = minZoomPps;
  const tracksRef = useRef(tracks);
  tracksRef.current = tracks;
  const [railWidth, setRailWidth] = useState<number>(() => {
    try {
      const saved = window.localStorage.getItem(RAIL_WIDTH_STORAGE_KEY);
      if (saved) return clampTrackRailWidth(Number(saved));
    } catch {
      // ignore storage access issues
    }
    return typeof window !== 'undefined' && window.innerWidth < 640 ? 164 : DEFAULT_TRACK_RAIL_WIDTH;
  });
  const [isResizingRail, setIsResizingRail] = useState(false);
  const [isResizingRow, setIsResizingRow] = useState(false);
  const [laneViewportWidth, setLaneViewportWidth] = useState(960);
  const [hTrackWidth, setHTrackWidth] = useState(640);
  const [scrollLeft, setScrollLeft] = useState(0);
  const [isPanning, setIsPanning] = useState(false);
  const [isThumbDragging, setIsThumbDragging] = useState(false);

  const [editingTrackId, setEditingTrackId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');
  const [hoverTime, setHoverTime] = useState<number | null>(null);
  const [movingClipId, setMovingClipId] = useState<string | null>(null);
  const [clipDragTargetTrackId, setClipDragTargetTrackId] = useState<string | null>(null);
  const [dragTrackState, setDragTrackState] = useState<{
    trackId: string;
    fromIndex: number;
    targetIndex: number;
    deltaY: number;
  } | null>(null);
  const [settledTrackId, setSettledTrackId] = useState<string | null>(null);
  const settleTimerRef = useRef<number | null>(null);

  useEffect(() => {
    try {
      window.localStorage.setItem(RAIL_WIDTH_STORAGE_KEY, String(railWidth));
    } catch {
      // ignore storage write errors
    }
  }, [railWidth]);

  useEffect(() => {
    onScrollContainerReady?.(scrollRef.current);
  }, [onScrollContainerReady, tracks.length]);

  // Keep lane viewport width and bottom scrollbar track width synced
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const measure = () => {
      const currentRailW = railRef.current?.offsetWidth ?? railWidth;
      const nextLaneW = Math.max(200, el.clientWidth - currentRailW);
      setLaneViewportWidth(nextLaneW);
      onLaneWidthChange?.(nextLaneW);
      if (hScrollTrackRef.current) {
        setHTrackWidth(Math.max(40, hScrollTrackRef.current.clientWidth));
      }
      setScrollLeft(el.scrollLeft);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    if (hScrollTrackRef.current) {
      ro.observe(hScrollTrackRef.current);
    }
    return () => ro.disconnect();
  }, [onLaneWidthChange, tracks.length, railWidth]);

  // Apply anchored horizontal scroll immediately after zoom changes
  useEffect(() => {
    if (scrollRef.current) {
      if (pendingScrollLeftRef.current !== null) {
        scrollRef.current.scrollLeft = pendingScrollLeftRef.current;
        pendingScrollLeftRef.current = null;
      }
      setScrollLeft(scrollRef.current.scrollLeft);
    }
  }, [pixelsPerSecond]);

  // Native non-passive wheel listener: Alt+Scroll = zoom; Shift+Scroll / Ruler wheel / trackpad deltaX = left-to-right scroll
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const handleWheel = (e: WheelEvent) => {
      if (e.altKey) {
        e.preventDefault();
        e.stopPropagation();
        const scrollRect = el.getBoundingClientRect();
        const railWidth = railRef.current?.offsetWidth ?? 280;
        const cursorOffsetPx = Math.max(0, e.clientX - scrollRect.left - railWidth);
        const { pixelsPerSecond: nextPps, scrollLeft: nextScrollLeft } = computeCursorAnchoredZoom(
          ppsRef.current,
          e.deltaY,
          cursorOffsetPx,
          el.scrollLeft,
          minZoomRef.current,
        );
        if (nextPps !== ppsRef.current) {
          pendingScrollLeftRef.current = nextScrollLeft;
          onZoomChange(nextPps);
        }
        return;
      }

      const canScrollHoriz = el.scrollWidth > el.clientWidth + 1;
      if (!canScrollHoriz) return;

      const onRuler = rulerRef.current ? rulerRef.current.contains(e.target as Node) : false;
      const noVerticalOverflow = el.scrollHeight <= el.clientHeight + 1;
      const hasHorizDelta = Math.abs(e.deltaX) > Math.abs(e.deltaY) && Math.abs(e.deltaX) > 0;

      if (e.shiftKey || onRuler || hasHorizDelta || (noVerticalOverflow && e.deltaY !== 0)) {
        const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
        if (delta !== 0) {
          e.preventDefault();
          el.scrollLeft += delta;
          setScrollLeft(el.scrollLeft);
        }
      }
    };
    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleWheel);
  }, [onZoomChange, tracks.length]);

  // Native non-passive wheel listener on the bottom horizontal scrollbar bar
  useEffect(() => {
    const barEl = hScrollBarRef.current;
    const scroller = scrollRef.current;
    if (!barEl || !scroller) return;
    const handleBarWheel = (e: WheelEvent) => {
      const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      if (delta === 0) return;
      e.preventDefault();
      const maxS = Math.max(0, scroller.scrollWidth - scroller.clientWidth);
      scroller.scrollLeft = Math.max(0, Math.min(maxS, scroller.scrollLeft + delta));
      setScrollLeft(scroller.scrollLeft);
    };
    barEl.addEventListener('wheel', handleBarWheel, { passive: false });
    return () => barEl.removeEventListener('wheel', handleBarWheel);
  }, [tracks.length]);

  // Clear moving clip indicator and settle timers on unmount
  useEffect(() => {
    return () => {
      setMovingClipId(null);
      setClipDragTargetTrackId(null);
      if (settleTimerRef.current) window.clearTimeout(settleTimerRef.current);
    };
  }, []);

  const flashSettledTrack = useCallback((trackId: string) => {
    setSettledTrackId(trackId);
    if (settleTimerRef.current) window.clearTimeout(settleTimerRef.current);
    settleTimerRef.current = window.setTimeout(() => {
      setSettledTrackId(null);
    }, 360);
  }, []);

  // Active drag state stored in ref to keep pointer moves silky smooth
  const dragRef = useRef<
    | null
    | {
        kind: 'playhead';
        rectLeft: number;
        scrollLeft: number;
      }
    | {
        kind: 'range';
        anchorTime: number;
        rectLeft: number;
        scrollLeft: number;
      }
    | {
        kind: 'clipPending';
        clipId: string;
        originClientX: number;
        originClientY: number;
        originStartTime: number;
        originTrackId: string;
        clickTime: number;
        dragThresholdPx: number;
      }
    | {
        kind: 'move';
        clipId: string;
        originClientX: number;
        originStartTime: number;
        originTrackId: string;
        targetTrackId: string;
        lastTime: number;
      }
    | {
        kind: 'trim';
        clipId: string;
        edge: 'left' | 'right';
        originClientX: number;
        originEdgeTime: number;
        lastTime: number;
      }
    | {
        kind: 'trackReorder';
        trackId: string;
        fromIndex: number;
        targetIndex: number;
        originClientY: number;
        deltaY: number;
      }
    | {
        kind: 'pan';
        originClientX: number;
        originScrollLeft: number;
      }
    | {
        kind: 'hscrollThumb';
        originClientX: number;
        originScrollLeft: number;
        maxScroll: number;
        trackWidth: number;
        thumbWidth: number;
      }
    | {
        kind: 'resizeRail';
        originClientX: number;
        originWidth: number;
      }
    | {
        kind: 'resizeLaneHeight';
        originClientY: number;
        originHeight: number;
      }
  >(null);

  const totalDuration = useMemo(() => calculateTotalDuration(clips), [clips]);
  // Fit cleanly within one screen when zoomed out, only extending horizontally when zoomed past 1 screen
  const timelineWidth = Math.max(laneViewportWidth, Math.ceil(totalDuration * pixelsPerSecond + 24));
  const timelineDuration = Math.max(1, timelineWidth / Math.max(0.01, pixelsPerSecond));
  const hScrollMetrics = useMemo(
    () => computeHorizontalScrollbarMetrics(scrollLeft, laneViewportWidth, timelineWidth, hTrackWidth),
    [scrollLeft, laneViewportWidth, timelineWidth, hTrackWidth],
  );

  const tickStep = useMemo(() => getRulerTickStep(pixelsPerSecond), [pixelsPerSecond]);

  const majorTicks = useMemo(() => {
    const arr: number[] = [];
    for (let t = 0; t <= timelineDuration; t += tickStep.major) {
      arr.push(t);
    }
    return arr;
  }, [timelineDuration, tickStep.major]);

  const minorTicks = useMemo(() => {
    const arr: number[] = [];
    for (let t = 0; t <= timelineDuration; t += tickStep.minor) {
      if (Math.abs(t % tickStep.major) > 0.001) {
        arr.push(t);
      }
    }
    return arr;
  }, [timelineDuration, tickStep]);

  const clipsByTrack = useMemo(() => {
    const map = new Map<string, AudioClip[]>();
    for (const clip of clips) {
      const list = map.get(clip.trackId) ?? [];
      list.push(clip);
      map.set(clip.trackId, list);
    }
    return map;
  }, [clips]);

  // Sequence order indicator for unmuted tracks when Join End-to-End mode is active
  const sequenceNumberByTrack = useMemo(() => {
    const map = new Map<string, number>();
    let n = 1;
    for (const t of tracks) {
      if (!t.muted) {
        map.set(t.id, n++);
      }
    }
    return map;
  }, [tracks]);

  const clientXToTime = useCallback(
    (clientX: number, unscrolledLeft: number, currentScrollLeft: number) =>
      computeTimelinePointerTime(clientX, unscrolledLeft, currentScrollLeft, pixelsPerSecond),
    [pixelsPerSecond],
  );

  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      const d = dragRef.current;
      if (!d) return;
      const scroller = scrollRef.current;
      if (d.kind === 'playhead' && scroller) {
        const nextTime = clientXToTime(e.clientX, d.rectLeft, scroller.scrollLeft);
        onSeek(nextTime);
      } else if (d.kind === 'range' && scroller) {
        const cur = clientXToTime(e.clientX, d.rectLeft, scroller.scrollLeft);
        const start = Math.min(d.anchorTime, cur);
        const end = Math.max(d.anchorTime, cur);
        if (end - start >= 0.05) {
          onSelectionRangeChange({ startTime: start, endTime: end });
        } else {
          onSelectionRangeChange(null);
        }
      } else if (d.kind === 'clipPending') {
        if (Math.hypot(e.clientX - d.originClientX, e.clientY - d.originClientY) >= d.dragThresholdPx) {
          onBeginDragHistory();
          const deltaSec = (e.clientX - d.originClientX) / pixelsPerSecond;
          const desired = Math.max(0, d.originStartTime + deltaSec);
          const lanesTop = lanesRef.current?.getBoundingClientRect().top ?? 0;
          const currentTracks = tracksRef.current;
          const originIdx = Math.max(0, currentTracks.findIndex((t) => t.id === d.originTrackId));
          const targetIdx = lanesRef.current
            ? computeClipDropTrackIndex(e.clientY, lanesTop, laneHeight, currentTracks.length)
            : originIdx;
          const targetTrackId = currentTracks[targetIdx]?.id ?? d.originTrackId;
          dragRef.current = {
            kind: 'move',
            clipId: d.clipId,
            originClientX: d.originClientX,
            originStartTime: d.originStartTime,
            originTrackId: d.originTrackId,
            targetTrackId,
            lastTime: desired,
          };
          setMovingClipId(d.clipId);
          setClipDragTargetTrackId(targetTrackId !== d.originTrackId ? targetTrackId : null);
          onMoveClip(d.clipId, desired, false, targetTrackId);
        }
      } else if (d.kind === 'move') {
        const deltaSec = (e.clientX - d.originClientX) / pixelsPerSecond;
        const desired = Math.max(0, d.originStartTime + deltaSec);
        const lanesTop = lanesRef.current?.getBoundingClientRect().top ?? 0;
        const currentTracks = tracksRef.current;
        const originIdx = Math.max(0, currentTracks.findIndex((t) => t.id === d.originTrackId));
        const targetIdx = lanesRef.current
          ? computeClipDropTrackIndex(e.clientY, lanesTop, laneHeight, currentTracks.length)
          : originIdx;
        const targetTrackId = currentTracks[targetIdx]?.id ?? d.originTrackId;
        d.lastTime = desired;
        d.targetTrackId = targetTrackId;
        setClipDragTargetTrackId(targetTrackId !== d.originTrackId ? targetTrackId : null);
        onMoveClip(d.clipId, desired, false, targetTrackId);
      } else if (d.kind === 'trim') {
        const deltaSec = (e.clientX - d.originClientX) / pixelsPerSecond;
        const desired = Math.max(0, d.originEdgeTime + deltaSec);
        d.lastTime = desired;
        onTrimClip(d.clipId, d.edge, desired, false);
      } else if (d.kind === 'trackReorder') {
        const rawDeltaY = e.clientY - d.originClientY;
        const nextTarget = computeTrackDragTargetIndex(
          d.fromIndex,
          rawDeltaY,
          laneHeight,
          tracks.length,
        );
        d.deltaY = rawDeltaY;
        d.targetIndex = nextTarget;
        setDragTrackState({
          trackId: d.trackId,
          fromIndex: d.fromIndex,
          targetIndex: nextTarget,
          deltaY: rawDeltaY,
        });
      } else if (d.kind === 'pan' && scroller) {
        const next = Math.max(0, d.originScrollLeft - (e.clientX - d.originClientX));
        scroller.scrollLeft = next;
        setScrollLeft(scroller.scrollLeft);
      } else if (d.kind === 'hscrollThumb' && scroller) {
        const next = scrollbarDragToScrollLeft(
          d.originScrollLeft,
          e.clientX - d.originClientX,
          d.maxScroll,
          d.trackWidth,
          d.thumbWidth,
        );
        scroller.scrollLeft = next;
        setScrollLeft(scroller.scrollLeft);
      } else if (d.kind === 'resizeRail') {
        const nextW = clampTrackRailWidth(d.originWidth + (e.clientX - d.originClientX));
        setRailWidth(nextW);
      } else if (d.kind === 'resizeLaneHeight') {
        const nextH = clampTrackLaneHeight(d.originHeight + (e.clientY - d.originClientY));
        onLaneHeightChange?.(nextH);
      }
    };

    const handlePointerUp = () => {
      const d = dragRef.current;
      if (!d) return;
      if (d.kind === 'clipPending') {
        onSeek(d.clickTime);
        onSelectClip(d.clipId);
      } else if (d.kind === 'move') {
        onMoveClip(d.clipId, d.lastTime, true, d.targetTrackId);
        if (d.targetTrackId && d.targetTrackId !== d.originTrackId) {
          flashSettledTrack(d.targetTrackId);
        }
        setMovingClipId(null);
        setClipDragTargetTrackId(null);
      } else if (d.kind === 'trim') {
        onTrimClip(d.clipId, d.edge, d.lastTime, true);
      } else if (d.kind === 'trackReorder') {
        if (d.targetIndex !== d.fromIndex) {
          onMoveTrackToIndex(d.trackId, d.targetIndex);
          flashSettledTrack(d.trackId);
        }
        setDragTrackState(null);
      } else if (d.kind === 'pan') {
        setIsPanning(false);
      } else if (d.kind === 'hscrollThumb') {
        setIsThumbDragging(false);
      } else if (d.kind === 'resizeRail') {
        setIsResizingRail(false);
      } else if (d.kind === 'resizeLaneHeight') {
        setIsResizingRow(false);
      }
      dragRef.current = null;
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };
  }, [
    clientXToTime,
    flashSettledTrack,
    laneHeight,
    onBeginDragHistory,
    onLaneHeightChange,
    onMoveClip,
    onMoveTrackToIndex,
    onSeek,
    onSelectClip,
    onSelectionRangeChange,
    onTrimClip,
    pixelsPerSecond,
    snapEnabled,
    tracks.length,
  ]);

  const startRename = (track: Track) => {
    setEditingTrackId(track.id);
    setDraftName(track.name);
  };

  const commitRename = () => {
    if (editingTrackId) {
      const trimmed = draftName.trim();
      if (trimmed) {
        onRenameTrack(editingTrackId, trimmed);
      }
    }
    setEditingTrackId(null);
  };

  const scrollByDelta = useCallback((deltaPx: number) => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    const maxS = Math.max(0, scroller.scrollWidth - scroller.clientWidth);
    const next = Math.max(0, Math.min(maxS, scroller.scrollLeft + deltaPx));
    scroller.scrollLeft = next;
    setScrollLeft(scroller.scrollLeft);
  }, []);

  if (tracks.length === 0) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-8 bg-canvas text-center">
        <div className="max-w-xl border border-dashed border-line-strong rounded-xl px-6 sm:px-8 py-12 bg-panel-alt">
          <Upload className="w-8 h-8 text-accent mx-auto mb-4" strokeWidth={1.6} />
          <h2 className="text-lg font-semibold text-ink mb-2">
            Drop 10+ audio tracks to start editing
          </h2>
          <p className="text-sm text-ink-muted leading-relaxed mb-6">
            Import MP3, WAV, OGG, M4A, or FLAC files. Every track name stays clearly visible directly inside the timeline for fast cutting and merging.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={onAddFilesClick}
              className="px-4 py-2 text-sm font-semibold rounded-md bg-accent text-accent-ink hover:bg-accent-hover transition-colors whitespace-nowrap"
            >
              Add Audio Files
            </button>
            <button
              type="button"
              data-testid="empty-state-record-voice"
              disabled={isRecording}
              onClick={onRecordVoiceClick}
              className="flex items-center gap-1.5 px-4 py-2 text-sm font-medium rounded-md border border-line-strong text-ink hover:bg-surface disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              <Mic className="w-4 h-4 text-danger-ink" />
              <span>{isRecording ? 'Recording…' : 'Record Voice'}</span>
            </button>
            <button
              type="button"
              data-testid="empty-state-add-empty-track"
              onClick={onAddEmptyTrack}
              className="px-4 py-2 text-sm font-medium rounded-md border border-line-strong text-ink hover:bg-surface transition-colors whitespace-nowrap"
            >
              Add Empty Track
            </button>
          </div>
        </div>
      </div>
    );
  }

  const visibleStartTime = Math.max(0, scrollLeft / Math.max(0.01, pixelsPerSecond));
  const visibleEndTime = Math.min(
    timelineDuration,
    (scrollLeft + laneViewportWidth) / Math.max(0.01, pixelsPerSecond),
  );

  const compactRows = laneHeight < 48;
  const compactRail = railWidth < 185;

  return (
    <div
      className="flex-1 flex flex-col min-h-0"
      style={{ '--track-rail-width': `${railWidth}px` } as React.CSSProperties}
    >
      <div
        ref={scrollRef}
        data-testid="timeline-scroll"
        onScroll={(e) => setScrollLeft(e.currentTarget.scrollLeft)}
        onMouseDown={(e) => {
          if (e.button === 1) e.preventDefault();
        }}
        onPointerDown={(e) => {
          if (e.button === 1 && scrollRef.current) {
            e.preventDefault();
            dragRef.current = {
              kind: 'pan',
              originClientX: e.clientX,
              originScrollLeft: scrollRef.current.scrollLeft,
            };
            setIsPanning(true);
          }
        }}
        className={`relative flex-1 min-h-0 overflow-x-hidden overflow-y-auto bg-canvas ${
          isPanning ? 'cursor-grabbing select-none' : isResizingRail ? 'cursor-col-resize select-none' : isResizingRow ? 'cursor-row-resize select-none' : ''
        }`}
      >
        <div className="relative flex min-h-full w-max min-w-full">
        {/* Sticky Left Track Header Rail */}
        <aside
          ref={railRef}
          aria-label="Audio tracks"
          style={{ width: `${railWidth}px` }}
          className="sticky left-0 z-30 shrink-0 bg-panel border-r border-line"
        >
          {/* Draggable Vertical Boundary Line to decrease/increase Track Header Width */}
          <div
            data-testid="track-rail-resizer"
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize track boundary line width"
            title="Drag left/right to decrease or expand track panel width (double-click to reset)"
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              e.preventDefault();
              e.stopPropagation();
              dragRef.current = {
                kind: 'resizeRail',
                originClientX: e.clientX,
                originWidth: railWidth,
              };
              setIsResizingRail(true);
            }}
            onDoubleClick={(e) => {
              e.stopPropagation();
              setRailWidth(window.innerWidth < 640 ? 164 : DEFAULT_TRACK_RAIL_WIDTH);
            }}
            className="absolute top-0 bottom-0 -right-[3px] w-[7px] z-50 cursor-col-resize group/rail flex justify-center touch-none"
          >
            <div
              className={`w-[2px] h-full transition-colors ${
                isResizingRail ? 'bg-accent' : 'bg-transparent group-hover/rail:bg-accent/80'
              }`}
            />
          </div>

          {/* Sticky Top-Left Corner Header */}
          <div
            style={{ height: `${RULER_HEIGHT}px` }}
            className="sticky top-0 z-40 flex items-center justify-between gap-1.5 px-2.5 bg-panel-header border-b border-line"
          >
            <span
              data-testid="track-count-label"
              className="text-xs font-semibold text-ink-secondary tabular-nums whitespace-nowrap truncate"
            >
              {tracks.length} {tracks.length === 1 ? 'track' : 'tracks'}
            </span>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                data-testid="record-voice-rail-button"
                onClick={onRecordVoiceClick}
                aria-label={isRecording ? 'Stop voice recording' : 'Record voice track'}
                title={isRecording ? 'Stop recording and add track' : 'Record voice from microphone'}
                className={`flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[11px] font-medium border transition-colors whitespace-nowrap shrink-0 ${
                  isRecording
                    ? 'bg-danger-surface border-danger-border text-danger-ink'
                    : 'text-ink-secondary hover:text-ink hover:bg-surface-hover border-line'
                }`}
              >
                <Mic className="w-3 h-3 text-danger-ink" />
                {!compactRail && <span>{isRecording ? 'Stop' : 'Rec'}</span>}
              </button>
              <button
                type="button"
                data-testid="add-empty-track-button"
                onClick={onAddEmptyTrack}
                aria-label="Add empty track"
                title="Add a new empty track"
                className="flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[11px] font-medium text-ink-secondary hover:text-ink hover:bg-surface-hover border border-line transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="w-3 h-3 text-accent" />
                <span>Empty</span>
              </button>
              <button
                type="button"
                data-testid="add-audio-track-button"
                onClick={onAddFilesClick}
                aria-label="Add audio tracks"
                title="Import audio files as new tracks"
                className="flex items-center gap-1 text-xs font-medium text-accent hover:text-accent-hover transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                {!compactRail && <span className="hidden sm:inline">Add</span>}
              </button>
            </div>
          </div>

          {/* Track rows */}
          <div ref={trackListRef} className="relative divide-y divide-line-subtle">
            {dragTrackState && (
              <div
                data-testid="track-drop-indicator"
                style={{
                  top: `${dragTrackState.targetIndex * laneHeight}px`,
                  height: `${laneHeight}px`,
                }}
                className="pointer-events-none absolute left-0 right-0 z-0 bg-accent/10 border-y border-dashed border-accent/70 transition-[top] duration-200 ease-out"
              />
            )}
            {tracks.map((track, idx) => {
              const isSelected = selectedTrackId === track.id;
              const isClipDropTarget = clipDragTargetTrackId === track.id;
              const isEditing = editingTrackId === track.id;
              const seqNum = sequenceNumberByTrack.get(track.id);
              const trackClips = clipsByTrack.get(track.id) ?? [];
              const isDraggingThis = dragTrackState?.trackId === track.id;
              const isJustSettled = settledTrackId === track.id;
              const dragOffsetPx = dragTrackState
                ? computeTrackDragOffsetPx(
                    idx,
                    dragTrackState.fromIndex,
                    dragTrackState.targetIndex,
                    dragTrackState.deltaY,
                    laneHeight,
                    tracks.length,
                  )
                : 0;
              return (
                <div
                  key={track.id}
                  data-testid="track-header-row"
                  data-track-name={track.name}
                  data-dragging={isDraggingThis ? 'true' : 'false'}
                  style={{
                    height: `${laneHeight}px`,
                    transform: dragTrackState
                      ? `translateY(${dragOffsetPx}px)${isDraggingThis ? ' scale(1.015)' : ''}`
                      : undefined,
                    zIndex: isDraggingThis ? 45 : dragTrackState ? 15 : undefined,
                    boxShadow: isDraggingThis
                      ? '0 12px 26px rgba(0, 0, 0, 0.35), inset 0 0 0 1px var(--th-accent)'
                      : undefined,
                    transition: isDraggingThis
                      ? 'box-shadow 140ms ease, background-color 140ms ease'
                      : dragTrackState
                        ? 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1), background-color 140ms ease'
                        : 'background-color 220ms ease',
                  }}
                  onClick={() => onSelectTrack(track.id)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    onSelectTrack(track.id);
                    onContextMenuTrack(e, track);
                  }}
                  title="Right-click for Audio FX, drag grip to reorder, or drag bottom line to resize track height"
                  className={`group relative flex items-center gap-1.5 px-2 cursor-pointer ${
                    isDraggingThis
                      ? 'bg-surface-hover rounded-sm'
                      : isClipDropTarget
                        ? 'bg-accent-soft ring-1 ring-inset ring-accent/70'
                        : isJustSettled
                          ? 'bg-accent-soft ring-1 ring-inset ring-accent/60'
                          : isSelected
                            ? 'bg-surface-selected'
                            : 'hover:bg-panel-header'
                  }`}
                >
                  {/* Mouse drag handle for vertical track position */}
                  {railWidth >= 125 && (
                    <button
                      type="button"
                      data-testid="track-drag-handle"
                      aria-label={`Drag to move ${track.name} track position`}
                      title="Drag up/down to reorder track position"
                      onClick={(e) => e.stopPropagation()}
                      onPointerDown={(e) => {
                        if (e.button !== 0 || tracks.length <= 1) return;
                        e.preventDefault();
                        e.stopPropagation();
                        onSelectTrack(track.id);
                        dragRef.current = {
                          kind: 'trackReorder',
                          trackId: track.id,
                          fromIndex: idx,
                          targetIndex: idx,
                          originClientY: e.clientY,
                          deltaY: 0,
                        };
                        setDragTrackState({
                          trackId: track.id,
                          fromIndex: idx,
                          targetIndex: idx,
                          deltaY: 0,
                        });
                      }}
                      className={`inline-flex p-0.5 rounded transition-colors shrink-0 touch-none ${
                        isDraggingThis
                          ? 'text-accent cursor-grabbing'
                          : 'text-ink-subtle hover:text-ink hover:bg-surface-hover cursor-grab active:cursor-grabbing'
                      }`}
                    >
                      <GripVertical className="w-3.5 h-3.5" />
                    </button>
                  )}

                  {/* Color dot + Track / merge index */}
                  <div className="flex flex-col items-center justify-center w-5 shrink-0">
                    <span
                      className="text-[11px] font-mono tabular-nums text-ink-muted leading-none"
                      title={
                        mergeMode === 'sequential'
                          ? seqNum
                            ? `Merge order #${seqNum}`
                            : 'Excluded (muted)'
                          : `Track ${idx + 1}`
                      }
                    >
                      {mergeMode === 'sequential' ? (seqNum ? `#${seqNum}` : '—') : String(idx + 1).padStart(2, '0')}
                    </span>
                    <span
                      className="w-3 h-1 rounded-full mt-1"
                      style={{ backgroundColor: track.muted ? 'var(--th-line-strong)' : track.color }}
                      aria-hidden="true"
                    />
                  </div>

                  {/* Track Name (inline editable) */}
                  <div className="flex-1 min-w-0">
                    {isEditing ? (
                      <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="text"
                          value={draftName}
                          autoFocus
                          aria-label={`Rename track ${track.name}`}
                          onChange={(e) => setDraftName(e.target.value)}
                          onBlur={commitRename}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') commitRename();
                            if (e.key === 'Escape') setEditingTrackId(null);
                          }}
                          className="w-full px-1.5 py-0.5 text-xs bg-canvas border border-accent rounded text-ink"
                        />
                        <button
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            commitRename();
                          }}
                          aria-label="Save track name"
                          className="p-0.5 text-accent"
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <div className="flex flex-col min-w-0">
                        <div className="flex items-center gap-1 min-w-0">
                          <span
                            className={`text-xs font-medium truncate ${
                              track.muted ? 'text-ink-subtle line-through' : 'text-ink'
                            }`}
                            onDoubleClick={(e) => {
                              e.stopPropagation();
                              startRename(track);
                            }}
                            title={`${track.name} (double-click to rename)`}
                          >
                            {track.name}
                          </span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              startRename(track);
                            }}
                            aria-label={`Rename ${track.name}`}
                            className="hidden sm:group-hover:inline-flex focus:inline-flex p-0.5 text-ink-muted hover:text-ink shrink-0"
                          >
                            <Pencil className="w-3 h-3" />
                          </button>
                        </div>
                        {!compactRows && (
                          <span
                            data-testid="track-meta"
                            className="text-[10px] font-mono tabular-nums text-ink-subtle leading-tight truncate"
                          >
                            {track.sourceDuration <= 0 && trackClips.length === 0
                              ? 'Empty'
                              : trackClips.length > 0 && track.sourceDuration <= 0
                                ? `${trackClips.length} ${trackClips.length === 1 ? 'clip' : 'clips'}`
                                : formatDurationShort(track.sourceDuration)}
                            {track.muted ? ' · Muted' : ''}
                            {(() => {
                              const fx = formatTrackFxSummary(track);
                              return fx ? ` · ${fx}` : '';
                            })()}
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Compact controls: Reorder, Mute, Delete */}
                  <div
                    className="flex items-center gap-0.5 shrink-0"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {!compactRows && !compactRail && (
                      <div className="hidden sm:flex flex-col">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => {
                            onReorderTrack(track.id, 'up');
                            flashSettledTrack(track.id);
                          }}
                          aria-label={`Move ${track.name} up`}
                          className="p-0.5 text-ink-subtle hover:text-ink disabled:opacity-25 disabled:cursor-not-allowed"
                        >
                          <ArrowUp className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === tracks.length - 1}
                          onClick={() => {
                            onReorderTrack(track.id, 'down');
                            flashSettledTrack(track.id);
                          }}
                          aria-label={`Move ${track.name} down`}
                          className="p-0.5 text-ink-subtle hover:text-ink disabled:opacity-25 disabled:cursor-not-allowed"
                        >
                          <ArrowDown className="w-3 h-3" />
                        </button>
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => onToggleMute(track.id)}
                      aria-label={track.muted ? `Unmute ${track.name}` : `Mute ${track.name}`}
                      aria-pressed={track.muted}
                      className={`${compactRows || compactRail ? 'p-1' : 'p-1.5'} rounded transition-colors ${
                        track.muted
                          ? 'bg-danger-surface text-danger-ink'
                          : 'text-ink-muted hover:text-ink hover:bg-surface-hover'
                      }`}
                    >
                      {track.muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                    </button>
                    {!compactRail && (
                      <button
                        type="button"
                        onClick={() => onDeleteTrack(track.id)}
                        aria-label={`Remove ${track.name}`}
                        className={`${compactRows ? 'p-1' : 'p-1.5'} rounded text-ink-subtle hover:text-danger hover:bg-surface-hover transition-colors`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  {/* Draggable Horizontal Track Boundary Line (resize row height) */}
                  <div
                    data-testid="track-row-resizer"
                    title={`Drag up/down to resize track height (${laneHeight}px, double-click to reset)`}
                    onClick={(e) => e.stopPropagation()}
                    onPointerDown={(e) => {
                      if (e.button !== 0) return;
                      e.preventDefault();
                      e.stopPropagation();
                      dragRef.current = {
                        kind: 'resizeLaneHeight',
                        originClientY: e.clientY,
                        originHeight: laneHeight,
                      };
                      setIsResizingRow(true);
                    }}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      onLaneHeightChange?.(DEFAULT_TRACK_LANE_HEIGHT);
                    }}
                    className="absolute left-0 right-0 -bottom-[2px] h-[5px] z-30 cursor-row-resize hover:bg-accent/80 transition-colors touch-none"
                  />
                </div>
              );
            })}
          </div>
        </aside>

        {/* Right Scrollable Timeline Area */}
        <div
          className="relative flex-1 min-w-0 overflow-x-clip"
          style={{ width: `${timelineWidth}px` }}
          onPointerMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const x = e.clientX - rect.left;
            setHoverTime(Math.max(0, x / pixelsPerSecond));
          }}
          onPointerLeave={() => {
            setHoverTime(null);
          }}
        >
          {/* Sticky Timecode Ruler */}
          <div
            ref={rulerRef}
            data-testid="timeline-ruler"
            style={{ height: `${RULER_HEIGHT}px`, width: `${timelineWidth}px` }}
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              const scroller = scrollRef.current;
              if (!scroller) return;
              const unscrolledLeft = e.currentTarget.getBoundingClientRect().left + scroller.scrollLeft;
              const clickedTime = clientXToTime(e.clientX, unscrolledLeft, scroller.scrollLeft);
              if (e.shiftKey) {
                dragRef.current = {
                  kind: 'range',
                  anchorTime: clickedTime,
                  rectLeft: unscrolledLeft,
                  scrollLeft: scroller.scrollLeft,
                };
                onSelectionRangeChange(null);
              } else {
                onSeek(clickedTime);
                dragRef.current = {
                  kind: 'playhead',
                  rectLeft: unscrolledLeft,
                  scrollLeft: scroller.scrollLeft,
                };
              }
            }}
            className="sticky top-0 z-20 bg-panel-header border-b border-line cursor-ew-resize select-none"
            title="Click or drag to move playhead. Shift-drag to select a range to cut."
          >
            <div className="absolute inset-0 overflow-hidden pointer-events-none">
              {minorTicks.map((t) => (
                <div
                  key={`min-${t}`}
                  style={{ left: `${t * pixelsPerSecond}px` }}
                  className="absolute bottom-0 h-1.5 w-px bg-line"
                />
              ))}
              {majorTicks.map((t) => (
                <div
                  key={`maj-${t}`}
                  style={{ left: `${t * pixelsPerSecond}px` }}
                  className="absolute top-0 bottom-0"
                >
                  <div className="absolute bottom-0 h-3 w-px bg-line-strong" />
                  <span className="absolute top-1 left-1.5 text-[10px] font-mono tabular-nums text-ink-muted whitespace-nowrap">
                    {formatRulerTick(t)}
                  </span>
                </div>
              ))}
            </div>

            {/* Range highlight strip on ruler */}
            {selectionRange && (
              <div
                style={{
                  left: `${selectionRange.startTime * pixelsPerSecond}px`,
                  width: `${Math.max(2, (selectionRange.endTime - selectionRange.startTime) * pixelsPerSecond)}px`,
                }}
                className="absolute top-0 bottom-0 bg-danger/30 border-x border-danger"
              />
            )}
          </div>

          {/* Track Lanes Container */}
          <div
            ref={lanesRef}
            data-testid="timeline-lanes"
            className={`relative ${activeTool === 'split' ? 'cursor-crosshair' : 'cursor-pointer'}`}
            style={{ width: `${timelineWidth}px` }}
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              // Clicking or dragging empty space in a lane scrubs playhead (or Shift-drags range)
              if (e.target === e.currentTarget || (e.target as HTMLElement).dataset.laneBg) {
                const scroller = scrollRef.current;
                if (!scroller) return;
                const unscrolledLeft = e.currentTarget.getBoundingClientRect().left + scroller.scrollLeft;
                const time = clientXToTime(e.clientX, unscrolledLeft, scroller.scrollLeft);
                if (e.shiftKey) {
                  dragRef.current = {
                    kind: 'range',
                    anchorTime: time,
                    rectLeft: unscrolledLeft,
                    scrollLeft: scroller.scrollLeft,
                  };
                  onSelectionRangeChange(null);
                } else {
                  onSeek(time);
                  dragRef.current = {
                    kind: 'playhead',
                    rectLeft: unscrolledLeft,
                    scrollLeft: scroller.scrollLeft,
                  };
                  if (activeTool !== 'split') {
                    onSelectClip(null);
                  }
                }
              }
            }}
          >
            {/* Subtle vertical grid lines behind clips */}
            <div className="absolute inset-0 pointer-events-none" aria-hidden="true">
              {majorTicks.map((t) => (
                <div
                  key={`grid-${t}`}
                  style={{ left: `${t * pixelsPerSecond}px` }}
                  className="absolute top-0 bottom-0 w-px bg-grid-line"
                />
              ))}
            </div>

            {/* Each track lane */}
            <div className="relative divide-y divide-line-subtle">
              {dragTrackState && (
                <div
                  style={{
                    top: `${dragTrackState.targetIndex * laneHeight}px`,
                    height: `${laneHeight}px`,
                    width: `${timelineWidth}px`,
                  }}
                  className="pointer-events-none absolute left-0 z-0 bg-accent/8 border-y border-dashed border-accent/60 transition-[top] duration-200 ease-out"
                />
              )}
              {tracks.map((track, idx) => {
                const trackClips = clipsByTrack.get(track.id) ?? [];
                const isSelected = selectedTrackId === track.id;
                const isClipDropTarget = clipDragTargetTrackId === track.id;
                const isDraggingLane = dragTrackState?.trackId === track.id;
                const isJustSettled = settledTrackId === track.id;
                const laneDragOffsetPx = dragTrackState
                  ? computeTrackDragOffsetPx(
                      idx,
                      dragTrackState.fromIndex,
                      dragTrackState.targetIndex,
                      dragTrackState.deltaY,
                      laneHeight,
                      tracks.length,
                    )
                  : 0;
                return (
                  <div
                    key={track.id}
                    data-testid="track-lane-row"
                    data-track-name={track.name}
                    data-drop-target={isClipDropTarget ? 'true' : 'false'}
                    data-lane-bg="true"
                    style={{
                      height: `${laneHeight}px`,
                      width: `${timelineWidth}px`,
                      transform: dragTrackState ? `translateY(${laneDragOffsetPx}px)` : undefined,
                      zIndex: isDraggingLane ? 35 : dragTrackState ? 10 : undefined,
                      boxShadow: isDraggingLane
                        ? '0 10px 24px rgba(0, 0, 0, 0.28), inset 0 0 0 1px var(--th-accent)'
                        : undefined,
                      transition: isDraggingLane
                        ? 'box-shadow 140ms ease, background-color 140ms ease'
                        : dragTrackState
                          ? 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1), background-color 140ms ease'
                          : 'background-color 220ms ease',
                    }}
                    onClick={() => onSelectTrack(track.id)}
                    className={`relative ${
                      isDraggingLane
                        ? 'bg-surface-hover'
                        : isClipDropTarget
                          ? 'bg-accent-soft ring-2 ring-inset ring-accent/75'
                          : isJustSettled
                            ? 'bg-accent-soft'
                            : isSelected
                              ? 'bg-surface-selected'
                              : idx % 2 === 0
                                ? 'bg-canvas-alt'
                                : 'bg-canvas'
                    }`}
                  >
                    {/* Quiet lane label watermark on empty space so track identity stays obvious even after deleting/moving clips */}
                    {trackClips.length === 0 && (
                      <div className="absolute inset-y-0 left-3 flex items-center pointer-events-none">
                        <span className="text-[11px] text-ink-subtle truncate">
                          {track.name} — empty track (drag any clip here)
                        </span>
                      </div>
                    )}

                    {trackClips.map((clip) => (
                      <WaveformClip
                        key={clip.id}
                        clip={clip}
                        color={track.color}
                        muted={track.muted || Boolean(clip.muted)}
                        speed={clampAudioSpeed(clip.speed ?? track.speed)}
                        fxSummary={formatClipFxSummary(clip, track)}
                        selected={selectedClipId === clip.id}
                        isMoving={movingClipId === clip.id}
                        movingTrackName={
                          movingClipId === clip.id && clipDragTargetTrackId === track.id
                            ? track.name
                            : undefined
                        }
                        tool={activeTool}
                        pixelsPerSecond={pixelsPerSecond}
                        peaks={peaks.get(getClipSourceId(clip))}
                        laneHeight={laneHeight}
                        themeId={themeId}
                        onSelect={(id) => {
                          onSelectClip(id);
                          onSelectTrack(track.id);
                        }}
                        onSplitClick={(targetClip, clientX) => {
                          const rect = lanesRef.current?.getBoundingClientRect();
                          if (!rect) return;
                          const splitTime = Math.max(0, (clientX - rect.left) / pixelsPerSecond);
                          onSplitClipAtTime(targetClip.id, splitTime);
                        }}
                        onClipPointerDown={(e, c) => {
                          const rect = lanesRef.current?.getBoundingClientRect();
                          const clickTime = rect
                            ? Math.max(0, (e.clientX - rect.left) / pixelsPerSecond)
                            : c.startTime;
                          const isHeader = Boolean((e.target as HTMLElement).closest('[data-clip-header]'));
                          dragRef.current = {
                            kind: 'clipPending',
                            clipId: c.id,
                            originClientX: e.clientX,
                            originClientY: e.clientY,
                            originStartTime: c.startTime,
                            originTrackId: c.trackId,
                            clickTime,
                            dragThresholdPx: isHeader ? 4 : 12,
                          };
                        }}
                        onTrimStart={(e, c, edge) => {
                          onBeginDragHistory();
                          dragRef.current = {
                            kind: 'trim',
                            clipId: c.id,
                            edge,
                            originClientX: e.clientX,
                            originEdgeTime: edge === 'left' ? c.startTime : c.startTime + c.duration,
                            lastTime: edge === 'left' ? c.startTime : c.startTime + c.duration,
                          };
                        }}
                        onContextMenu={(e, targetClip) => {
                          const rect = lanesRef.current?.getBoundingClientRect();
                          const splitTime = rect
                            ? Math.max(0, (e.clientX - rect.left) / pixelsPerSecond)
                            : targetClip.startTime + targetClip.duration / 2;
                          onSelectClip(targetClip.id);
                          onSelectTrack(track.id);
                          onContextMenuClip(e, targetClip, splitTime);
                        }}
                      />
                    ))}
                  </div>
                );
              })}
            </div>

            {/* Cut Range Highlight Overlay across lanes */}
            {selectionRange && (
              <div
                style={{
                  left: `${selectionRange.startTime * pixelsPerSecond}px`,
                  width: `${Math.max(2, (selectionRange.endTime - selectionRange.startTime) * pixelsPerSecond)}px`,
                }}
                className="pointer-events-none absolute top-0 bottom-0 z-20 bg-danger/15 border-x border-danger/80"
              />
            )}

            {/* Live Mouse Cursor Position Guide across all audio tracks */}
            {hoverTime !== null && !movingClipId && (
              <div
                data-testid={activeTool === 'split' ? 'razor-guide' : 'cursor-guide'}
                style={{ transform: `translateX(${hoverTime * pixelsPerSecond}px)` }}
                className={`pointer-events-none absolute top-[-32px] bottom-0 left-0 z-40 border-l ${
                  activeTool === 'split'
                    ? 'border-dashed border-accent-hover'
                    : 'border-ink-muted/45'
                }`}
              >
                <span
                  className={`absolute top-1 px-1 py-0.5 rounded text-[10px] font-mono font-semibold tabular-nums leading-none whitespace-nowrap ${
                    hoverTime * pixelsPerSecond > timelineWidth - 76 ? 'right-1' : 'left-1'
                  } ${
                    activeTool === 'split'
                      ? 'bg-accent text-accent-ink'
                      : 'bg-surface text-ink border border-line-strong'
                  }`}
                >
                  {formatTimecode(hoverTime)}
                </span>
              </div>
            )}

            {/* Global Playhead Needle */}
            <div
              data-testid="timeline-playhead"
              style={{ transform: `translateX(${playhead * pixelsPerSecond}px)` }}
              className="pointer-events-none absolute top-[-32px] bottom-0 left-0 z-30 w-px bg-accent"
            >
              <div className="absolute top-0 -left-[6px] w-0 h-0 border-l-[6px] border-l-transparent border-r-[6px] border-r-transparent border-t-[9px] border-t-accent" />
            </div>
          </div>
        </div>
      </div>
    </div>

      {/* Dedicated Bottom Horizontal Scrollbar for Left-to-Right Timeline Navigation */}
      <div
        ref={hScrollBarRef}
        data-testid="timeline-hscroll-bar"
        className="flex items-center h-7 bg-panel-alt border-t border-line shrink-0 select-none"
      >
        <div
          style={{ width: `${railWidth}px` }}
          className="shrink-0 h-full px-2.5 flex items-center justify-between border-r border-line text-[10px] font-mono tabular-nums text-ink-muted"
        >
          <span className="truncate">
            {hScrollMetrics.canScroll
              ? `${formatRulerTick(Math.floor(visibleStartTime))} – ${formatRulerTick(Math.ceil(visibleEndTime))}`
              : 'Full Timeline'}
          </span>
          {!compactRail && laneHeight !== DEFAULT_TRACK_LANE_HEIGHT && (
            <span className="text-[9px] text-ink-subtle shrink-0">
              {Math.max(MIN_TRACK_LANE_HEIGHT, laneHeight)}px
            </span>
          )}
        </div>

        <div className="flex-1 min-w-0 h-full px-2 flex items-center gap-1.5">
          <button
            type="button"
            data-testid="hscroll-left"
            aria-label="Scroll timeline left"
            title="Scroll left"
            disabled={!hScrollMetrics.canScroll || scrollLeft <= 0.5}
            onClick={() => scrollByDelta(-Math.max(100, laneViewportWidth * 0.35))}
            className="p-0.5 rounded text-ink-muted hover:text-ink hover:bg-surface-hover disabled:opacity-35 disabled:pointer-events-none transition-colors"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>

          <div
            ref={hScrollTrackRef}
            data-testid="hscroll-track"
            role="scrollbar"
            aria-orientation="horizontal"
            aria-label="Timeline horizontal scrollbar"
            aria-valuemin={0}
            aria-valuemax={Math.round(hScrollMetrics.maxScroll)}
            aria-valuenow={Math.round(scrollLeft)}
            onPointerDown={(e) => {
              if (e.button !== 0 || !hScrollMetrics.canScroll || !scrollRef.current) return;
              const rect = e.currentTarget.getBoundingClientRect();
              const clickX = e.clientX - rect.left;
              const next = scrollbarTrackClickToScrollLeft(
                clickX,
                hScrollMetrics.maxScroll,
                rect.width,
                hScrollMetrics.thumbWidth,
              );
              scrollRef.current.scrollLeft = next;
              setScrollLeft(scrollRef.current.scrollLeft);
              dragRef.current = {
                kind: 'hscrollThumb',
                originClientX: e.clientX,
                originScrollLeft: scrollRef.current.scrollLeft,
                maxScroll: hScrollMetrics.maxScroll,
                trackWidth: rect.width,
                thumbWidth: hScrollMetrics.thumbWidth,
              };
              setIsThumbDragging(true);
            }}
            className="relative flex-1 h-4 rounded bg-recessed border border-line cursor-pointer overflow-hidden"
          >
            <div
              data-testid="hscroll-thumb"
              onPointerDown={(e) => {
                if (e.button !== 0 || !hScrollMetrics.canScroll || !scrollRef.current) return;
                e.stopPropagation();
                dragRef.current = {
                  kind: 'hscrollThumb',
                  originClientX: e.clientX,
                  originScrollLeft: scrollRef.current.scrollLeft,
                  maxScroll: hScrollMetrics.maxScroll,
                  trackWidth: hTrackWidth,
                  thumbWidth: hScrollMetrics.thumbWidth,
                };
                setIsThumbDragging(true);
              }}
              style={{
                left: `${hScrollMetrics.thumbLeft}px`,
                width: `${hScrollMetrics.thumbWidth}px`,
              }}
              title={
                hScrollMetrics.canScroll
                  ? 'Drag left or right to scroll timeline'
                  : 'Entire timeline fits on one screen'
              }
              className={`absolute top-0.5 bottom-0.5 rounded-sm flex items-center justify-center gap-0.5 transition-colors ${
                !hScrollMetrics.canScroll
                  ? 'bg-surface cursor-default'
                  : isThumbDragging
                    ? 'bg-accent cursor-grabbing'
                    : 'bg-line-strong hover:bg-ink-subtle cursor-grab'
              }`}
            >
              {hScrollMetrics.canScroll && hScrollMetrics.thumbWidth >= 32 && (
                <>
                  <span className={`w-px h-2 rounded-full ${isThumbDragging ? 'bg-accent-ink/60' : 'bg-ink/40'}`} />
                  <span className={`w-px h-2 rounded-full ${isThumbDragging ? 'bg-accent-ink/60' : 'bg-ink/40'}`} />
                  <span className={`w-px h-2 rounded-full ${isThumbDragging ? 'bg-accent-ink/60' : 'bg-ink/40'}`} />
                </>
              )}
            </div>
          </div>

          <button
            type="button"
            data-testid="hscroll-right"
            aria-label="Scroll timeline right"
            title="Scroll right"
            disabled={!hScrollMetrics.canScroll || scrollLeft >= hScrollMetrics.maxScroll - 0.5}
            onClick={() => scrollByDelta(Math.max(100, laneViewportWidth * 0.35))}
            className="p-0.5 rounded text-ink-muted hover:text-ink hover:bg-surface-hover disabled:opacity-35 disabled:pointer-events-none transition-colors"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};
