import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FolderOpen,
  Gauge,
  Magnet,
  Maximize2,
  Minus,
  MonitorDown,
  MousePointer2,
  Pause,
  Play,
  Plus,
  Redo2,
  RefreshCw,
  Rows3,
  Save,
  Scissors,
  SkipBack,
  SlidersHorizontal,
  Trash2,
  Undo2,
  Upload,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  TimelinePlayer,
  buildBufferPeaks,
  decodeAudioFile,
  getAudioContext,
  renderMergedBuffer,
  renderSingleTrackBlob,
} from './audio/audioEngine';
import {
  type RecentProjectRecord,
  base64ToUint8Array,
  cloneTabWithFreshIds,
  deleteRecentProject,
  isLegacyDemoTrackId,
  listRecentProjects,
  loadRecentProjectWithBuffers,
  loadWorkspaceSession,
  parsePortableProjectJson,
  pruneUnusedAudioBuffers,
  restoreTabFromStored,
  saveRecentProject,
  saveWorkspaceSession,
  serializePortableProject,
  serializedToAudioBuffer,
  stripLegacyDemoTracksFromTabs,
} from './audio/projectStorage';
import {
  ABSOLUTE_MIN_ZOOM_PPS,
  AUDIO_SPEED_PRESETS,
  DEFAULT_TRACK_LANE_HEIGHT,
  MAX_TRACK_LANE_HEIGHT,
  MAX_ZOOM_PPS,
  MIN_TRACK_LANE_HEIGHT,
  calculateTotalDuration,
  clampAudioSpeed,
  clampTrackLaneHeight,
  computeExportProgressPercent,
  computeFitZoomPps,
  createEmptyTrack,
  formatAudioSpeed,
  formatTimecode,
  generateClipId,
  generateTrackId,
  getClipSourceId,
  moveClip,
  moveTrackToIndex,
  relabelTrackClips,
  removeRangeFromClips,
  reorderTracks,
  resetClipFxWithSpeed,
  sanitizeExportBaseName,
  splitAllClipsAtTime,
  splitClipAtTime,
  stripAudioExtension,
  trimClipEdge,
  updateClipSpeed,
  updateTrackSpeed,
} from './audio/timelineEngine';
import {
  closeTabInList,
  createWorkspaceTab,
  nextTabTitle,
  renameTabInList,
} from './audio/tabEngine';
import {
  applyThemeToDocument,
  readStoredThemeId,
  type AppThemeId,
} from './audio/themes';
import type {
  AudioClip,
  ExportOptions,
  HistorySnapshot,
  MergeMode,
  SelectionRange,
  TimelineTool,
  Track,
  WorkspaceTab,
} from './audio/types';
import { pickTrackColor } from './audio/types';
import brandLogoMark from './assets/brand-logo-mark.png';
import {
  CURRENT_APP_VERSION,
  type UpdateCheckResult,
  type UpdateFlashProgress,
  type UpdateFlowPhase,
  checkForAdminUpdate,
  checkInternetConnectivity,
  detectLocalWindowsUpdater,
  evaluateUpdateStatus,
  flashDirectUpdate,
  mapResultToFlowPhase,
} from './audio/appUpdates';
import { exportBlobToDevice } from './audio/exportFile';
import {
  VoiceRecorderSession,
  formatRecordingError,
  nextVoiceTrackName,
} from './audio/voiceRecorder';
import { AppUpdateModal } from './components/AppUpdateModal';
import { AudioContextMenu, type TrackFxPatch } from './components/AudioContextMenu';
import { DesktopExeModal } from './components/DesktopExeModal';
import { MergeExportModal } from './components/MergeExportModal';
import { RecentProjectsModal } from './components/RecentProjectsModal';
import { StartupSplash } from './components/StartupSplash';
import { TabBar } from './components/TabBar';
import { ThemeSwitcher } from './components/ThemeSwitcher';
import { Timeline } from './components/Timeline';
import { VoiceRecorderBar } from './components/VoiceRecorderBar';
import { usePWAInstall } from './hooks/usePWAInstall';

const MAX_HISTORY = 40;
const INITIAL_TAB_ID = 'tab_initial';

export default function App() {
  const [tabs, setTabs] = useState<WorkspaceTab[]>(() => [
    createWorkspaceTab('Project 1', { id: INITIAL_TAB_ID }),
  ]);
  const [activeTabId, setActiveTabId] = useState<string>(INITIAL_TAB_ID);
  const [isPlaying, setIsPlaying] = useState(false);

  const [themeId, setThemeId] = useState<AppThemeId>(() => readStoredThemeId());
  const [showStartupSplash, setShowStartupSplash] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return !new URLSearchParams(window.location.search).has('autostart');
  });
  const [mergeModalOpen, setMergeModalOpen] = useState(false);
  const [recentModalOpen, setRecentModalOpen] = useState(false);
  const [exeModalOpen, setExeModalOpen] = useState(false);
  const [updateModalOpen, setUpdateModalOpen] = useState(false);
  const [updateChecking, setUpdateChecking] = useState(false);
  const [updatePhase, setUpdatePhase] = useState<UpdateFlowPhase>('idle');
  const [updateInternetConnected, setUpdateInternetConnected] = useState<boolean | null>(null);
  const [flashProgress, setFlashProgress] = useState<UpdateFlashProgress | null>(null);
  const [flashError, setFlashError] = useState<string | null>(null);
  const [updateResult, setUpdateResult] = useState<UpdateCheckResult | null>(null);
  const updateRunSeqRef = useRef(0);
  const [isSessionHydrated, setIsSessionHydrated] = useState(false);
  const [recentProjects, setRecentProjects] = useState<RecentProjectRecord[]>([]);
  const [projectIoBusy, setProjectIoBusy] = useState(false);
  const [laneViewportWidth, setLaneViewportWidth] = useState(1100);
  const [laneHeight, setLaneHeight] = useState<number>(() => {
    try {
      const saved = window.localStorage.getItem('dharmi_edits_track_lane_height');
      if (saved) return clampTrackLaneHeight(Number(saved));
    } catch {
      // ignore storage access issues
    }
    return DEFAULT_TRACK_LANE_HEIGHT;
  });
  const [exportBusy, setExportBusy] = useState(false);
  const [exportProgress, setExportProgress] = useState<{ percent: number; stage: string } | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [recordingStatus, setRecordingStatus] = useState<'idle' | 'recording' | 'paused'>('idle');
  const [recordingStartTime, setRecordingStartTime] = useState(0);
  const [recordingMeter, setRecordingMeter] = useState<{
    elapsedSec: number;
    level: number;
    bars: number[];
  }>({ elapsedSec: 0, level: 0, bars: [] });
  const [notice, setNotice] = useState<string | null>(null);
  const { isInstallable, isInstalled, isOnline, install: installPwa } = usePWAInstall();

  useEffect(() => {
    applyThemeToDocument(themeId);
  }, [themeId]);
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    trackId: string;
    clipId: string | null;
    splitTime: number;
  } | null>(null);

  // Audio buffers and waveform peak caches live in refs so React renders stay instant
  const buffersRef = useRef<Map<string, AudioBuffer>>(new Map());
  const peaksRef = useRef<Map<string, Float32Array>>(new Map());
  const [, bumpAudioRevision] = useState(0);

  const playerRef = useRef<TimelinePlayer>(new TimelinePlayer());
  const voiceRecorderRef = useRef<VoiceRecorderSession | null>(null);
  const rafRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const timelineScrollRef = useRef<HTMLDivElement | null>(null);
  const noticeTimerRef = useRef<number | null>(null);
  const dragDepthRef = useRef(0);
  const dragSnapshotRef = useRef<HistorySnapshot | null>(null);

  const activeTab = useMemo(
    () => tabs.find((t) => t.id === activeTabId) ?? tabs[0],
    [tabs, activeTabId],
  );
  const activeTabIdRef = useRef(activeTabId);
  activeTabIdRef.current = activeTab.id;

  const {
    tracks,
    clips,
    selectedClipId,
    selectedTrackId,
    selectionRange,
    playhead,
    pixelsPerSecond,
    activeTool,
    mergeMode,
    snapEnabled,
    rippleCut,
    historyPast,
    historyFuture,
  } = activeTab;

  const updateActiveTab = useCallback((updater: (tab: WorkspaceTab) => WorkspaceTab) => {
    const targetId = activeTabIdRef.current;
    setTabs((prev) => prev.map((t) => (t.id === targetId ? updater(t) : t)));
  }, []);

  const resolveNext = <T,>(val: React.SetStateAction<T>, current: T): T =>
    typeof val === 'function' ? (val as (prev: T) => T)(current) : val;

  const setTracks = useCallback(
    (val: React.SetStateAction<Track[]>) =>
      updateActiveTab((tab) => ({ ...tab, tracks: resolveNext(val, tab.tracks) })),
    [updateActiveTab],
  );
  const setClips = useCallback(
    (val: React.SetStateAction<AudioClip[]>) =>
      updateActiveTab((tab) => ({ ...tab, clips: resolveNext(val, tab.clips) })),
    [updateActiveTab],
  );
  const setSelectedClipId = useCallback(
    (val: React.SetStateAction<string | null>) =>
      updateActiveTab((tab) => ({ ...tab, selectedClipId: resolveNext(val, tab.selectedClipId) })),
    [updateActiveTab],
  );
  const setSelectedTrackId = useCallback(
    (val: React.SetStateAction<string | null>) =>
      updateActiveTab((tab) => ({ ...tab, selectedTrackId: resolveNext(val, tab.selectedTrackId) })),
    [updateActiveTab],
  );
  const setSelectionRange = useCallback(
    (val: React.SetStateAction<SelectionRange | null>) =>
      updateActiveTab((tab) => ({ ...tab, selectionRange: resolveNext(val, tab.selectionRange) })),
    [updateActiveTab],
  );
  const setPlayhead = useCallback(
    (val: React.SetStateAction<number>) =>
      updateActiveTab((tab) => ({ ...tab, playhead: resolveNext(val, tab.playhead) })),
    [updateActiveTab],
  );
  const setPixelsPerSecond = useCallback(
    (val: React.SetStateAction<number>) =>
      updateActiveTab((tab) => ({ ...tab, pixelsPerSecond: resolveNext(val, tab.pixelsPerSecond) })),
    [updateActiveTab],
  );
  const setActiveTool = useCallback(
    (val: React.SetStateAction<TimelineTool>) =>
      updateActiveTab((tab) => ({ ...tab, activeTool: resolveNext(val, tab.activeTool) })),
    [updateActiveTab],
  );
  const setMergeMode = useCallback(
    (val: React.SetStateAction<MergeMode>) =>
      updateActiveTab((tab) => ({ ...tab, mergeMode: resolveNext(val, tab.mergeMode) })),
    [updateActiveTab],
  );
  const setSnapEnabled = useCallback(
    (val: React.SetStateAction<boolean>) =>
      updateActiveTab((tab) => ({ ...tab, snapEnabled: resolveNext(val, tab.snapEnabled) })),
    [updateActiveTab],
  );
  const setRippleCut = useCallback(
    (val: React.SetStateAction<boolean>) =>
      updateActiveTab((tab) => ({ ...tab, rippleCut: resolveNext(val, tab.rippleCut) })),
    [updateActiveTab],
  );
  const setHistoryPast = useCallback(
    (val: React.SetStateAction<HistorySnapshot[]>) =>
      updateActiveTab((tab) => ({ ...tab, historyPast: resolveNext(val, tab.historyPast) })),
    [updateActiveTab],
  );
  const setHistoryFuture = useCallback(
    (val: React.SetStateAction<HistorySnapshot[]>) =>
      updateActiveTab((tab) => ({ ...tab, historyFuture: resolveNext(val, tab.historyFuture) })),
    [updateActiveTab],
  );

  const totalDuration = useMemo(() => calculateTotalDuration(clips), [clips]);
  const fitZoomPps = useMemo(
    () => computeFitZoomPps(totalDuration, laneViewportWidth, 56),
    [totalDuration, laneViewportWidth],
  );
  const minZoomPps = useMemo(
    () => Math.max(ABSOLUTE_MIN_ZOOM_PPS, fitZoomPps),
    [fitZoomPps],
  );

  useEffect(() => {
    try {
      window.localStorage.setItem('dharmi_edits_track_lane_height', String(laneHeight));
    } catch {
      // ignore storage write errors
    }
  }, [laneHeight]);

  const showNotice = useCallback((message: string) => {
    setNotice(message);
    if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => setNotice(null), 2800);
  }, []);

  const snapshotCurrent = useCallback((): HistorySnapshot => ({
    tracks: tracks.map((t) => ({ ...t })),
    clips: clips.map((c) => ({ ...c })),
    selectedClipId,
    selectedTrackId,
    selectionRange: selectionRange ? { ...selectionRange } : null,
  }), [tracks, clips, selectedClipId, selectedTrackId, selectionRange]);

  const pushHistory = useCallback((snap?: HistorySnapshot) => {
    const entry = snap ?? snapshotCurrent();
    setHistoryPast((prev) => [...prev.slice(-(MAX_HISTORY - 1)), entry]);
    setHistoryFuture([]);
  }, [snapshotCurrent, setHistoryPast, setHistoryFuture]);

  // Restore previously stored session & audio buffers on startup (start clean when none exists)
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const [restored, recents] = await Promise.all([
        loadWorkspaceSession(),
        listRecentProjects(),
      ]);
      if (cancelled) return;
      setRecentProjects(recents);

      if (restored && restored.session.tabs.length > 0) {
        const sanitizedTabs = stripLegacyDemoTracksFromTabs(restored.session.tabs);
        const audioCtxFactory = () => getAudioContext(false);
        for (const [trackId, serializedBuf] of restored.buffers.entries()) {
          if (isLegacyDemoTrackId(trackId)) continue;
          try {
            const audioBuffer = serializedToAudioBuffer(serializedBuf, audioCtxFactory);
            buffersRef.current.set(trackId, audioBuffer);
            peaksRef.current.set(trackId, buildBufferPeaks(audioBuffer, 1400));
          } catch {
            // Skip corrupted buffer entry safely
          }
        }
        const restoredTabs = sanitizedTabs.map(restoreTabFromStored);
        const targetActive = restoredTabs.some((t) => t.id === restored.session.activeTabId)
          ? restored.session.activeTabId
          : restoredTabs[0].id;
        setTabs(restoredTabs);
        setActiveTabId(targetActive);
        bumpAudioRevision((r) => r + 1);
      }

      setIsSessionHydrated(true);
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  // Keep latest session ref for immediate flush on page hide/unload
  const latestSessionRef = useRef({ tabs, activeTabId });
  latestSessionRef.current = { tabs, activeTabId };

  // Auto-save active workspace (all tabs, tracks, edits, and audio buffers) so reopening resumes right here
  useEffect(() => {
    if (!isSessionHydrated) return;
    const timer = window.setTimeout(() => {
      void saveWorkspaceSession(tabs, activeTabId, buffersRef.current);
    }, 320);
    return () => window.clearTimeout(timer);
  }, [isSessionHydrated, tabs, activeTabId]);

  useEffect(() => {
    if (!isSessionHydrated) return;
    const flushNow = () => {
      const { tabs: curTabs, activeTabId: curActive } = latestSessionRef.current;
      void saveWorkspaceSession(curTabs, curActive, buffersRef.current);
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') flushNow();
    };
    window.addEventListener('pagehide', flushNow);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('pagehide', flushNow);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [isSessionHydrated]);

  // Cleanup audio playback and RAF on unmount
  useEffect(() => {
    const player = playerRef.current;
    return () => {
      player.stop();
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
    };
  }, []);

  // Stop playback when reaching end of timeline
  const stopPlayback = useCallback(() => {
    playerRef.current.stop();
    setIsPlaying(false);
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  const startPlayback = useCallback((fromTime?: number) => {
    const startAt = fromTime ?? (playhead >= totalDuration - 0.05 ? 0 : playhead);
    if (totalDuration <= 0) return;
    playerRef.current.play(startAt, tracks, clips, buffersRef.current);
    setIsPlaying(true);

    const tick = () => {
      const current = playerRef.current.getCurrentTime();
      if (current >= totalDuration) {
        setPlayhead(totalDuration);
        stopPlayback();
        return;
      }
      setPlayhead(current);
      rafRef.current = requestAnimationFrame(tick);
    };
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(tick);
  }, [playhead, totalDuration, tracks, clips, stopPlayback]);

  const togglePlay = useCallback(() => {
    if (isPlaying) {
      stopPlayback();
    } else {
      startPlayback();
    }
  }, [isPlaying, startPlayback, stopPlayback]);

  const handleSeek = useCallback((time: number) => {
    const clamped = Math.max(0, time);
    setPlayhead(clamped);
    if (isPlaying) {
      startPlayback(clamped);
    }
  }, [isPlaying, startPlayback]);

  const handleUndo = useCallback(() => {
    if (historyPast.length === 0) return;
    stopPlayback();
    const prev = historyPast[historyPast.length - 1];
    const current = snapshotCurrent();
    setHistoryPast((p) => p.slice(0, -1));
    setHistoryFuture((f) => [current, ...f.slice(0, MAX_HISTORY - 1)]);
    setTracks(prev.tracks);
    setClips(prev.clips);
    setSelectedClipId(prev.selectedClipId);
    setSelectedTrackId(prev.selectedTrackId);
    setSelectionRange(prev.selectionRange);
    showNotice('Undid last edit');
  }, [historyPast, snapshotCurrent, stopPlayback, showNotice]);

  const handleRedo = useCallback(() => {
    if (historyFuture.length === 0) return;
    stopPlayback();
    const next = historyFuture[0];
    const current = snapshotCurrent();
    setHistoryFuture((f) => f.slice(1));
    setHistoryPast((p) => [...p.slice(-(MAX_HISTORY - 1)), current]);
    setTracks(next.tracks);
    setClips(next.clips);
    setSelectedClipId(next.selectedClipId);
    setSelectedTrackId(next.selectedTrackId);
    setSelectionRange(next.selectionRange);
    showNotice('Redid edit');
  }, [historyFuture, snapshotCurrent, stopPlayback, showNotice]);

  const handleAddEmptyTrack = useCallback(() => {
    stopPlayback();
    pushHistory();
    const emptyTrack = createEmptyTrack(tracks);
    setTracks((prev) => [...prev, emptyTrack]);
    setSelectedTrackId(emptyTrack.id);
    showNotice(`Added empty track "${emptyTrack.name}"`);
  }, [tracks, pushHistory, stopPlayback, setTracks, setSelectedTrackId, showNotice]);

  useEffect(() => {
    return () => {
      voiceRecorderRef.current?.cancel();
      voiceRecorderRef.current = null;
    };
  }, []);

  const handleStopVoiceRecording = useCallback(async () => {
    const recorder = voiceRecorderRef.current;
    if (!recorder) return;
    voiceRecorderRef.current = null;
    setRecordingStatus('idle');
    try {
      const { buffer, duration } = await recorder.stop();
      pushHistory();
      const trackId = generateTrackId('voice_t');
      const clipId = generateClipId('voice_c');
      const trackName = nextVoiceTrackName(tracks);
      buffersRef.current.set(trackId, buffer);
      peaksRef.current.set(trackId, buildBufferPeaks(buffer, 1400));

      const newTrack: Track = {
        id: trackId,
        name: trackName,
        color: pickTrackColor(tracks.length),
        muted: false,
        volume: 1,
        bassDb: 0,
        trebleDb: 0,
        pitchSemitones: 0,
        speed: 1,
        sourceDuration: buffer.duration,
        sampleRate: buffer.sampleRate,
        channels: buffer.numberOfChannels,
      };
      const newClip: AudioClip = {
        id: clipId,
        trackId,
        label: trackName,
        startTime: Math.max(0, recordingStartTime),
        sourceStart: 0,
        duration: buffer.duration,
        sourceDuration: buffer.duration,
      };

      setTracks((prev) => [...prev, newTrack]);
      setClips((prev) => [...prev, newClip]);
      setSelectedTrackId(trackId);
      setSelectedClipId(clipId);
      bumpAudioRevision((r) => r + 1);
      showNotice(`Added "${trackName}" (${formatTimecode(duration)})`);
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Recording could not be saved.');
    } finally {
      setRecordingMeter({ elapsedSec: 0, level: 0, bars: [] });
    }
  }, [tracks, recordingStartTime, pushHistory, setTracks, setClips, setSelectedTrackId, setSelectedClipId, showNotice]);

  const handleStartVoiceRecording = useCallback(async () => {
    if (recordingStatus !== 'idle') {
      await handleStopVoiceRecording();
      return;
    }
    stopPlayback();
    const startAt = Math.max(0, playhead);
    const recorder = new VoiceRecorderSession();
    voiceRecorderRef.current = recorder;
    setRecordingStartTime(startAt);
    setRecordingMeter({ elapsedSec: 0, level: 0, bars: [] });
    try {
      await recorder.start((meter) => {
        setRecordingMeter(meter);
      });
      setRecordingStatus('recording');
      showNotice('Voice recording started');
    } catch (err) {
      recorder.cancel();
      voiceRecorderRef.current = null;
      setRecordingStatus('idle');
      setRecordingMeter({ elapsedSec: 0, level: 0, bars: [] });
      showNotice(formatRecordingError(err));
    }
  }, [recordingStatus, handleStopVoiceRecording, stopPlayback, playhead, showNotice]);

  const handlePauseResumeVoiceRecording = useCallback(() => {
    const recorder = voiceRecorderRef.current;
    if (!recorder || recordingStatus === 'idle') return;
    if (recordingStatus === 'recording') {
      recorder.setPaused(true);
      setRecordingStatus('paused');
    } else {
      recorder.setPaused(false);
      setRecordingStatus('recording');
    }
  }, [recordingStatus]);

  const handleCancelVoiceRecording = useCallback(() => {
    voiceRecorderRef.current?.cancel();
    voiceRecorderRef.current = null;
    setRecordingStatus('idle');
    setRecordingMeter({ elapsedSec: 0, level: 0, bars: [] });
    showNotice('Discarded voice recording');
  }, [showNotice]);

  // Import 1 or 20+ real audio files simultaneously
  const handleImportFiles = useCallback(async (fileList: FileList | File[]) => {
    const files = Array.from(fileList).filter(
      (f) => f.type.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|flac|aac|webm|opus|aiff?)$/i.test(f.name),
    );
    if (files.length === 0) {
      showNotice('No supported audio files found');
      return;
    }

    stopPlayback();
    setIsImporting(true);
    pushHistory();

    const addedTracks: Track[] = [];
    const addedClips: AudioClip[] = [];
    let failedCount = 0;

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      try {
        const buffer = await decodeAudioFile(file);
        const trackId = generateTrackId('t');
        const clipId = generateClipId('c');
        const name = stripAudioExtension(file.name);
        buffersRef.current.set(trackId, buffer);
        peaksRef.current.set(trackId, buildBufferPeaks(buffer, 1400));

        addedTracks.push({
          id: trackId,
          name,
          color: pickTrackColor(tracks.length + addedTracks.length),
          muted: false,
          volume: 0.85,
          bassDb: 0,
          trebleDb: 0,
          pitchSemitones: 0,
          sourceDuration: buffer.duration,
          sampleRate: buffer.sampleRate,
          channels: buffer.numberOfChannels,
        });

        addedClips.push({
          id: clipId,
          trackId,
          label: name,
          startTime: 0,
          sourceStart: 0,
          duration: buffer.duration,
          sourceDuration: buffer.duration,
        });
      } catch {
        failedCount += 1;
      }
    }

    setIsImporting(false);

    if (addedTracks.length > 0) {
      setTracks((prev) => [...prev, ...addedTracks]);
      setClips((prev) => [...prev, ...addedClips]);
      setSelectedTrackId(addedTracks[0].id);
      setSelectedClipId(addedClips[0].id);
      bumpAudioRevision((r) => r + 1);
      showNotice(
        failedCount > 0
          ? `Added ${addedTracks.length} track(s), ${failedCount} could not be decoded`
          : `Added ${addedTracks.length} audio ${addedTracks.length === 1 ? 'track' : 'tracks'}`,
      );
    } else {
      showNotice('Could not decode selected audio files');
    }
  }, [tracks.length, pushHistory, stopPlayback, showNotice]);

  // Cut / Split selected clip at playhead
  const handleSplitSelected = useCallback(() => {
    if (!selectedClipId) {
      showNotice('Select a clip to split at the playhead');
      return;
    }
    const targetClip = clips.find((c) => c.id === selectedClipId);
    if (!targetClip) return;
    const track = tracks.find((t) => t.id === targetClip.trackId);
    const res = splitClipAtTime(
      clips,
      selectedClipId,
      playhead,
      track?.name,
      undefined,
      track?.speed ?? 1,
    );
    if (!res.rightClipId) {
      showNotice('Move the playhead inside the selected clip to split it');
      return;
    }
    stopPlayback();
    pushHistory();
    setClips(res.clips);
    setSelectedClipId(res.rightClipId);
    showNotice(`Split "${track?.name ?? targetClip.label}" at ${formatTimecode(playhead)}`);
  }, [selectedClipId, clips, tracks, playhead, pushHistory, stopPlayback, showNotice]);

  // Cut / Split ALL unmuted tracks at playhead
  const handleSplitAll = useCallback(() => {
    const res = splitAllClipsAtTime(clips, tracks, playhead, true);
    if (res.splitCount === 0) {
      showNotice('No clips cross the playhead');
      return;
    }
    stopPlayback();
    pushHistory();
    setClips(res.clips);
    showNotice(`Split ${res.splitCount} ${res.splitCount === 1 ? 'clip' : 'clips'} at ${formatTimecode(playhead)}`);
  }, [clips, tracks, playhead, pushHistory, stopPlayback, showNotice]);

  // Delete a specific clip by ID (used by keyboard Delete and context menu)
  const handleDeleteClipById = useCallback((clipId: string) => {
    const clip = clips.find((c) => c.id === clipId);
    if (!clip) return;
    stopPlayback();
    pushHistory();
    const track = tracks.find((t) => t.id === clip.trackId);
    const remaining = clips.filter((c) => c.id !== clipId);
    setClips(track ? relabelTrackClips(remaining, track.id, track.name) : remaining);
    if (selectedClipId === clipId) setSelectedClipId(null);
    showNotice(`Deleted clip "${clip.label}"`);
  }, [clips, tracks, selectedClipId, pushHistory, stopPlayback, showNotice]);

  // Delete selected clip
  const handleDeleteSelectedClip = useCallback(() => {
    if (!selectedClipId) return;
    handleDeleteClipById(selectedClipId);
  }, [selectedClipId, handleDeleteClipById]);

  // Cut out a time range (In -> Out), scoped to the selected clip when it intersects the range
  const handleRemoveRange = useCallback(() => {
    if (!selectionRange || selectionRange.endTime - selectionRange.startTime < 0.05) {
      showNotice('Set In and Out points (or Shift-drag ruler) to cut a range');
      return;
    }
    stopPlayback();
    pushHistory();
    const intersectingSelectedClip = selectedClipId
      ? clips.find(
          (c) =>
            c.id === selectedClipId &&
            c.startTime + c.duration > selectionRange.startTime &&
            c.startTime < selectionRange.endTime,
        )
      : undefined;
    const next = removeRangeFromClips(
      clips,
      tracks,
      selectionRange.startTime,
      selectionRange.endTime,
      rippleCut,
      intersectingSelectedClip?.id,
    );
    setClips(next);
    setPlayhead(selectionRange.startTime);
    setSelectionRange(null);
    const scopeSuffix = intersectingSelectedClip ? ` on "${intersectingSelectedClip.label}"` : '';
    showNotice(
      rippleCut
        ? `Cut range & closed gap (${formatTimecode(selectionRange.endTime - selectionRange.startTime)})${scopeSuffix}`
        : `Cut range (${formatTimecode(selectionRange.endTime - selectionRange.startTime)})${scopeSuffix}`,
    );
  }, [selectionRange, selectedClipId, clips, tracks, rippleCut, pushHistory, stopPlayback, showNotice]);

  const handleSetIn = useCallback(() => {
    setSelectionRange((prev) => {
      const end = prev && prev.endTime > playhead ? prev.endTime : Math.max(playhead + 1, totalDuration);
      return { startTime: playhead, endTime: Math.max(playhead + 0.05, end) };
    });
  }, [playhead, totalDuration]);

  const handleSetOut = useCallback(() => {
    setSelectionRange((prev) => {
      const start = prev && prev.startTime < playhead ? prev.startTime : 0;
      return { startTime: Math.min(start, Math.max(0, playhead - 0.05)), endTime: playhead };
    });
  }, [playhead]);

  // Drag snap targets
  const snapPoints = useMemo(() => {
    const pts = new Set<number>([0, playhead]);
    for (const c of clips) {
      if (c.id !== selectedClipId) {
        pts.add(c.startTime);
        pts.add(c.startTime + c.duration);
      }
    }
    return Array.from(pts);
  }, [clips, playhead, selectedClipId]);

  const handleBeginDragHistory = useCallback(() => {
    dragSnapshotRef.current = snapshotCurrent();
  }, [snapshotCurrent]);

  const handleMoveClip = useCallback(
    (clipId: string, desiredStartTime: number, commit: boolean, targetTrackId?: string) => {
      const thresholdSec = snapEnabled ? 10 / pixelsPerSecond : 0;
      setClips((prev) => moveClip(prev, clipId, desiredStartTime, snapPoints, thresholdSec, targetTrackId));
      if (commit && targetTrackId) {
        setSelectedTrackId(targetTrackId);
      }
      if (commit && dragSnapshotRef.current) {
        pushHistory(dragSnapshotRef.current);
        dragSnapshotRef.current = null;
      }
    },
    [snapEnabled, pixelsPerSecond, snapPoints, pushHistory, setClips, setSelectedTrackId],
  );

  const handleMoveClipToTrack = useCallback(
    (clipId: string, targetTrackId: string) => {
      const clip = clips.find((c) => c.id === clipId);
      const targetTrack = tracks.find((t) => t.id === targetTrackId);
      if (!clip || !targetTrack || clip.trackId === targetTrackId) return;
      stopPlayback();
      pushHistory();
      setClips((prev) => moveClip(prev, clipId, clip.startTime, [], 0, targetTrackId));
      setSelectedTrackId(targetTrackId);
      setSelectedClipId(clipId);
      showNotice(`Moved "${clip.label}" to "${targetTrack.name}"`);
    },
    [clips, tracks, stopPlayback, pushHistory, setClips, setSelectedTrackId, setSelectedClipId, showNotice],
  );

  const handleTrimClip = useCallback((clipId: string, edge: 'left' | 'right', newTime: number, commit: boolean) => {
    setClips((prev) => {
      const target = prev.find((c) => c.id === clipId);
      const track = target ? tracks.find((t) => t.id === target.trackId) : undefined;
      return trimClipEdge(prev, clipId, edge, newTime, track?.speed ?? 1);
    });
    if (commit && dragSnapshotRef.current) {
      pushHistory(dragSnapshotRef.current);
      dragSnapshotRef.current = null;
    }
  }, [tracks, pushHistory]);

  const handleToggleMute = useCallback((trackId: string) => {
    stopPlayback();
    pushHistory();
    setTracks((prev) => prev.map((t) => (t.id === trackId ? { ...t, muted: !t.muted } : t)));
  }, [pushHistory, stopPlayback]);

  const handleRenameTrack = useCallback((trackId: string, newName: string) => {
    pushHistory();
    setTracks((prev) => prev.map((t) => (t.id === trackId ? { ...t, name: newName } : t)));
    setClips((prev) => {
      const ownIds = new Set(
        prev.filter((c) => c.trackId === trackId && getClipSourceId(c) === trackId).map((c) => c.id),
      );
      if (ownIds.size === 0) return prev;
      const ownRelabeled = relabelTrackClips(
        prev.filter((c) => ownIds.has(c.id)),
        trackId,
        newName,
      );
      const map = new Map(ownRelabeled.map((c) => [c.id, c]));
      return prev.map((c) => map.get(c.id) ?? c);
    });
  }, [pushHistory]);

  const handleReorderTrack = useCallback((trackId: string, direction: 'up' | 'down') => {
    pushHistory();
    setTracks((prev) => reorderTracks(prev, trackId, direction));
  }, [pushHistory]);

  const handleMoveTrackToIndex = useCallback((trackId: string, targetIndex: number) => {
    pushHistory();
    setTracks((prev) => moveTrackToIndex(prev, trackId, targetIndex));
  }, [pushHistory]);

  const handleDeleteTrack = useCallback((trackId: string) => {
    stopPlayback();
    pushHistory();
    const target = tracks.find((t) => t.id === trackId);
    setTracks((prev) => prev.filter((t) => t.id !== trackId));
    setClips((prev) => prev.filter((c) => c.trackId !== trackId));
    if (selectedTrackId === trackId) setSelectedTrackId(null);
    if (target) showNotice(`Removed track "${target.name}"`);
  }, [tracks, selectedTrackId, pushHistory, stopPlayback, showNotice]);

  const handleBeginFxHistory = useCallback(() => {
    dragSnapshotRef.current = snapshotCurrent();
  }, [snapshotCurrent]);

  const handleCommitFxHistory = useCallback(() => {
    if (dragSnapshotRef.current) {
      pushHistory(dragSnapshotRef.current);
      dragSnapshotRef.current = null;
    }
  }, [pushHistory]);

  // Live audio FX & speed editing for an entire track
  const handleUpdateTrackFx = useCallback((trackId: string, patch: TrackFxPatch) => {
    const { speed, ...restPatch } = patch;
    let nextTracks = tracks;
    let nextClips = clips;

    if (speed !== undefined) {
      const speedRes = updateTrackSpeed(nextTracks, nextClips, trackId, speed);
      nextTracks = speedRes.tracks;
      nextClips = speedRes.clips;
    }
    if (Object.keys(restPatch).length > 0) {
      nextTracks = nextTracks.map((t) => (t.id === trackId ? { ...t, ...restPatch } : t));
    }

    setTracks(nextTracks);
    if (speed !== undefined) {
      setClips(nextClips);
    }
    if (isPlaying) {
      const cur = playerRef.current.getCurrentTime();
      playerRef.current.play(cur, nextTracks, nextClips, buffersRef.current);
    }
  }, [tracks, clips, isPlaying, setTracks, setClips]);

  // Live audio FX & speed editing scoped ONLY to the selected/target clip
  const handleUpdateClipFx = useCallback((clipId: string, patch: TrackFxPatch) => {
    const { speed, ...restPatch } = patch;
    let nextClips = clips;
    if (speed !== undefined) {
      nextClips = updateClipSpeed(nextClips, tracks, clipId, speed);
    }
    if (Object.keys(restPatch).length > 0) {
      nextClips = nextClips.map((c) => (c.id === clipId ? { ...c, ...restPatch } : c));
    }
    setClips(nextClips);
    if (isPlaying) {
      const cur = playerRef.current.getCurrentTime();
      playerRef.current.play(cur, tracks, nextClips, buffersRef.current);
    }
  }, [clips, tracks, isPlaying, setClips]);

  const handleResetTrackFx = useCallback((trackId: string) => {
    pushHistory();
    const speedRes = updateTrackSpeed(tracks, clips, trackId, 1);
    const nextTracks = speedRes.tracks.map((t) =>
      t.id === trackId
        ? { ...t, volume: 1, bassDb: 0, trebleDb: 0, pitchSemitones: 0, speed: 1 }
        : t,
    );
    setTracks(nextTracks);
    setClips(speedRes.clips);
    if (isPlaying) {
      const cur = playerRef.current.getCurrentTime();
      playerRef.current.play(cur, nextTracks, speedRes.clips, buffersRef.current);
    }
    showNotice('Reset track volume, speed, bass, treble, and pitch');
  }, [tracks, isPlaying, clips, pushHistory, showNotice, setTracks, setClips]);

  const handleResetClipFx = useCallback((clipId: string) => {
    pushHistory();
    const nextClips = resetClipFxWithSpeed(clips, tracks, clipId);
    setClips(nextClips);
    if (isPlaying) {
      const cur = playerRef.current.getCurrentTime();
      playerRef.current.play(cur, tracks, nextClips, buffersRef.current);
    }
    showNotice('Reset selected clip volume, speed, bass, treble, and pitch');
  }, [clips, tracks, isPlaying, pushHistory, showNotice, setClips]);

  const handleToggleClipMute = useCallback((clipId: string) => {
    stopPlayback();
    pushHistory();
    setClips((prev) =>
      prev.map((c) => (c.id === clipId ? { ...c, muted: !c.muted } : c)),
    );
  }, [pushHistory, stopPlayback]);

  // Fit entire timeline inside one screen with zero horizontal scroll
  const handleFitZoom = useCallback(() => {
    setPixelsPerSecond(fitZoomPps);
    if (timelineScrollRef.current) {
      timelineScrollRef.current.scrollLeft = 0;
    }
  }, [fitZoomPps, setPixelsPerSecond]);

  // Export merged file or each track separately as MP3 (128/192/256/320 kbps) or WAV
  const handleExport = useCallback(async (options: ExportOptions) => {
    setExportBusy(true);
    setExportError(null);
    setExportProgress({ percent: 2, stage: 'Preparing export…' });
    try {
      stopPlayback();
      const ext = options.format === 'mp3' ? 'mp3' : 'wav';
      const triggerDownload = async (blob: Blob, filename: string) => {
        await exportBlobToDevice(blob, filename);
      };

      if (options.scope === 'individual') {
        const exportable = tracks.filter(
          (t) =>
            !t.muted &&
            clips.some((c) => c.trackId === t.id && !c.muted && buffersRef.current.has(getClipSourceId(c))),
        );
        if (exportable.length === 0) {
          throw new Error('No unmuted tracks with audio clips to export.');
        }
        for (let i = 0; i < exportable.length; i++) {
          const track = exportable[i];
          const tClips = clips.filter((c) => c.trackId === track.id);
          const blob = await renderSingleTrackBlob(track, tClips, buffersRef.current, options, (localPct, stage) => {
            const overall = computeExportProgressPercent(localPct, i, exportable.length);
            setExportProgress({
              percent: overall,
              stage: `Track ${i + 1}/${exportable.length}: ${stage}`,
            });
          });
          const base = sanitizeExportBaseName(track.name, `track-${i + 1}`);
          await triggerDownload(blob, `${base}.${ext}`);
          if (i < exportable.length - 1) {
            await new Promise((r) => window.setTimeout(r, 140));
          }
        }
        setExportProgress({ percent: 100, stage: 'Export complete!' });
        await new Promise((r) => window.setTimeout(r, 160));
        setMergeModalOpen(false);
        showNotice(
          options.format === 'mp3'
            ? `Exported ${exportable.length} MP3 files (${options.mp3Bitrate} kbps)`
            : `Exported ${exportable.length} WAV files`,
        );
        return;
      }

      const { blob } = await renderMergedBuffer(
        tracks,
        clips,
        buffersRef.current,
        options,
        (percent, stage) => setExportProgress({ percent, stage }),
      );
      setExportProgress({ percent: 100, stage: 'Export complete!' });
      const safeName = sanitizeExportBaseName(options.fileName, 'merged-audio');
      await triggerDownload(blob, `${safeName}.${ext}`);
      await new Promise((r) => window.setTimeout(r, 160));
      setMergeModalOpen(false);
      showNotice(
        options.format === 'mp3'
          ? `Exported ${safeName}.mp3 (${options.mp3Bitrate} kbps)`
          : `Exported ${safeName}.wav`,
      );
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Failed to render audio.');
    } finally {
      setExportBusy(false);
      setExportProgress(null);
    }
  }, [tracks, clips, stopPlayback, showNotice]);

  // Bounce merged tracks into ONE new track directly inside the timeline
  const handleBounceToTrack = useCallback(async (options: ExportOptions) => {
    setExportBusy(true);
    setExportError(null);
    setExportProgress({ percent: 4, stage: 'Preparing track merge…' });
    try {
      stopPlayback();
      const { buffer } = await renderMergedBuffer(
        tracks,
        clips,
        buffersRef.current,
        {
          ...options,
          format: 'wav',
        },
        (percent, stage) => setExportProgress({ percent, stage }),
      );
      pushHistory();
      const trackId = generateTrackId('merged');
      const clipId = generateClipId('merged_c');
      const trackName = options.fileName.trim() || 'Merged Track';
      buffersRef.current.set(trackId, buffer);
      peaksRef.current.set(trackId, buildBufferPeaks(buffer, 1400));

      const newTrack: Track = {
        id: trackId,
        name: trackName,
        color: pickTrackColor(tracks.length),
        muted: false,
        volume: 0.9,
        bassDb: 0,
        trebleDb: 0,
        pitchSemitones: 0,
        sourceDuration: buffer.duration,
        sampleRate: buffer.sampleRate,
        channels: buffer.numberOfChannels,
      };
      const newClip: AudioClip = {
        id: clipId,
        trackId,
        label: trackName,
        startTime: 0,
        sourceStart: 0,
        duration: buffer.duration,
        sourceDuration: buffer.duration,
      };

      setTracks((prev) => [...prev, newTrack]);
      setClips((prev) => [...prev, newClip]);
      setSelectedTrackId(trackId);
      setSelectedClipId(clipId);
      bumpAudioRevision((r) => r + 1);
      setExportProgress({ percent: 100, stage: 'Track merged!' });
      await new Promise((r) => window.setTimeout(r, 150));
      setMergeModalOpen(false);
      showNotice(`Merged into new track "${trackName}"`);
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Failed to merge tracks.');
    } finally {
      setExportBusy(false);
      setExportProgress(null);
    }
  }, [tracks, clips, pushHistory, stopPlayback, showNotice, setTracks, setClips, setSelectedTrackId, setSelectedClipId]);

  // Bounce merged tracks into a brand-new editing tab
  const handleBounceToNewTab = useCallback(async (options: ExportOptions) => {
    setExportBusy(true);
    setExportError(null);
    setExportProgress({ percent: 4, stage: 'Preparing new tab merge…' });
    try {
      stopPlayback();
      const { buffer } = await renderMergedBuffer(
        tracks,
        clips,
        buffersRef.current,
        {
          ...options,
          format: 'wav',
        },
        (percent, stage) => setExportProgress({ percent, stage }),
      );
      const trackId = generateTrackId('merged');
      const clipId = generateClipId('merged_c');
      const tabTitle = options.fileName.trim() || nextTabTitle(tabs, 'Merged');
      buffersRef.current.set(trackId, buffer);
      peaksRef.current.set(trackId, buildBufferPeaks(buffer, 1400));

      const newTrack: Track = {
        id: trackId,
        name: tabTitle,
        color: pickTrackColor(0),
        muted: false,
        volume: 0.9,
        bassDb: 0,
        trebleDb: 0,
        pitchSemitones: 0,
        sourceDuration: buffer.duration,
        sampleRate: buffer.sampleRate,
        channels: buffer.numberOfChannels,
      };
      const newClip: AudioClip = {
        id: clipId,
        trackId,
        label: tabTitle,
        startTime: 0,
        sourceStart: 0,
        duration: buffer.duration,
        sourceDuration: buffer.duration,
      };

      const newTab = createWorkspaceTab(tabTitle, {
        tracks: [newTrack],
        clips: [newClip],
        selectedTrackId: trackId,
        selectedClipId: clipId,
      });

      setTabs((prev) => [...prev, newTab]);
      setActiveTabId(newTab.id);
      bumpAudioRevision((r) => r + 1);
      setExportProgress({ percent: 100, stage: 'New tab ready!' });
      await new Promise((r) => window.setTimeout(r, 150));
      setMergeModalOpen(false);
      showNotice(`Merged into new tab "${tabTitle}"`);
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Failed to merge into new tab.');
    } finally {
      setExportBusy(false);
      setExportProgress(null);
    }
  }, [tracks, clips, tabs, stopPlayback, showNotice]);

  // Multi-tab workspace actions
  const handleNewTab = useCallback(() => {
    stopPlayback();
    setContextMenu(null);
    const created = createWorkspaceTab(nextTabTitle(tabs));
    setTabs((prev) => [...prev, created]);
    setActiveTabId(created.id);
    showNotice(`Opened new tab "${created.title}"`);
  }, [tabs, stopPlayback, showNotice]);

  const handleSelectTab = useCallback((tabId: string) => {
    if (tabId === activeTabId) return;
    stopPlayback();
    setContextMenu(null);
    setActiveTabId(tabId);
  }, [activeTabId, stopPlayback]);

  const handleCloseTab = useCallback((tabId: string) => {
    stopPlayback();
    setContextMenu(null);
    const res = closeTabInList(tabs, activeTabId, tabId);
    for (const id of res.removedTrackIds) {
      buffersRef.current.delete(id);
      peaksRef.current.delete(id);
    }
    setTabs(res.tabs);
    setActiveTabId(res.activeTabId);
  }, [tabs, activeTabId, stopPlayback]);

  const handleRenameTab = useCallback((tabId: string, newTitle: string) => {
    setTabs((prev) => renameTabInList(prev, tabId, newTitle));
  }, []);

  // Save active project into Recent Projects & persist live session
  const handleSaveCurrentProject = useCallback(
    async (titleOverride?: string, asNew = false) => {
      if (activeTab.tracks.length === 0) {
        showNotice('Add audio tracks before saving');
        return;
      }
      setProjectIoBusy(true);
      try {
        const saved = await saveRecentProject(activeTab, buffersRef.current, {
          title: titleOverride,
          asNew,
        });
        const nextTabs = tabs.map((t) =>
          t.id === activeTab.id
            ? { ...t, title: saved.title, savedProjectId: saved.id }
            : t,
        );
        setTabs(nextTabs);
        await saveWorkspaceSession(nextTabs, activeTab.id, buffersRef.current);
        setRecentProjects(await listRecentProjects());
        showNotice(`Saved "${saved.title}" to Recent`);
      } catch (err) {
        showNotice(err instanceof Error ? err.message : 'Could not save project');
      } finally {
        setProjectIoBusy(false);
      }
    },
    [activeTab, tabs, showNotice],
  );

  // Open a saved Recent Project into the current tab or a brand-new tab
  const handleOpenRecentProject = useCallback(
    async (projectId: string, inNewTab: boolean) => {
      setProjectIoBusy(true);
      try {
        stopPlayback();
        const loaded = await loadRecentProjectWithBuffers(projectId);
        if (!loaded) {
          showNotice('Saved project was not found');
          return;
        }
        const cloned = cloneTabWithFreshIds(loaded.project.tab, {
          savedProjectId: loaded.project.id,
        });
        const ctxFactory = () => getAudioContext(false);
        for (const [oldTrackId, newTrackId] of cloned.trackIdMap.entries()) {
          const serializedBuf = loaded.buffers.get(oldTrackId);
          if (!serializedBuf) continue;
          const audioBuf = serializedToAudioBuffer(serializedBuf, ctxFactory);
          buffersRef.current.set(newTrackId, audioBuf);
          peaksRef.current.set(newTrackId, buildBufferPeaks(audioBuf, 1400));
        }

        if (inNewTab) {
          setTabs((prev) => [...prev, cloned.tab]);
          setActiveTabId(cloned.tab.id);
        } else {
          setTabs((prev) =>
            prev.map((t) => (t.id === activeTab.id ? { ...cloned.tab, id: activeTab.id } : t)),
          );
          void pruneUnusedAudioBuffers();
        }
        bumpAudioRevision((r) => r + 1);
        setRecentModalOpen(false);
        showNotice(`Opened "${loaded.project.title}"`);
      } catch (err) {
        showNotice(err instanceof Error ? err.message : 'Failed to open saved project');
      } finally {
        setProjectIoBusy(false);
      }
    },
    [activeTab.id, stopPlayback, showNotice],
  );

  const handleDeleteRecentProject = useCallback(
    async (projectId: string) => {
      setProjectIoBusy(true);
      try {
        await deleteRecentProject(projectId);
        setTabs((prev) =>
          prev.map((t) => (t.savedProjectId === projectId ? { ...t, savedProjectId: undefined } : t)),
        );
        setRecentProjects(await listRecentProjects());
        showNotice('Removed project from Recent');
      } finally {
        setProjectIoBusy(false);
      }
    },
    [showNotice],
  );

  const handleExportProjectFile = useCallback(
    async (titleOverride?: string) => {
      if (activeTab.tracks.length === 0) {
        showNotice('Add audio tracks before exporting');
        return;
      }
      try {
        const portable = serializePortableProject(activeTab, buffersRef.current, titleOverride);
        const blob = new Blob([JSON.stringify(portable)], { type: 'application/json' });
        const safeName = sanitizeExportBaseName(portable.title, 'dharmi-project');
        await exportBlobToDevice(blob, `${safeName}.dharmi`);
        showNotice(`Saved file "${safeName}.dharmi"`);
      } catch (err) {
        showNotice(err instanceof Error ? err.message : 'Could not export project file');
      }
    },
    [activeTab, showNotice],
  );

  const handleImportProjectFile = useCallback(
    async (file: File) => {
      setProjectIoBusy(true);
      try {
        stopPlayback();
        const text = await file.text();
        const portable = parsePortableProjectJson(text);
        const ctx = getAudioContext(true);
        const cloned = cloneTabWithFreshIds(portable.tab, {
          titleOverride: portable.title,
        });
        for (const [oldTrackId, newTrackId] of cloned.trackIdMap.entries()) {
          const b64 = portable.wavFiles[oldTrackId];
          if (!b64) continue;
          const bytes = base64ToUint8Array(b64);
          const audioBuf = await ctx.decodeAudioData(bytes.buffer.slice(0) as ArrayBuffer);
          buffersRef.current.set(newTrackId, audioBuf);
          peaksRef.current.set(newTrackId, buildBufferPeaks(audioBuf, 1400));
        }

        const saved = await saveRecentProject(cloned.tab, buffersRef.current, {
          title: cloned.tab.title,
          asNew: true,
        });
        const readyTab: WorkspaceTab = { ...cloned.tab, savedProjectId: saved.id };
        setTabs((prev) => [...prev, readyTab]);
        setActiveTabId(readyTab.id);
        setRecentProjects(await listRecentProjects());
        bumpAudioRevision((r) => r + 1);
        setRecentModalOpen(false);
        showNotice(`Opened "${readyTab.title}"`);
      } catch (err) {
        showNotice(err instanceof Error ? err.message : 'Could not open project file');
      } finally {
        setProjectIoBusy(false);
      }
    },
    [stopPlayback, showNotice],
  );

  const handleInstallPwa = useCallback(async () => {
    const accepted = await installPwa();
    if (accepted) {
      showNotice('Installed Dharmi Audio Editor for offline Windows use');
    }
  }, [installPwa, showNotice]);

  const handleFlashUpdate = useCallback(async (overrideResult?: UpdateCheckResult) => {
    const target = overrideResult ?? updateResult;
    if (!target) return;
    setFlashError(null);
    setUpdatePhase('flashing');
    setFlashProgress({ percent: 8, stage: 'Starting flash update…' });
    try {
      const res = await flashDirectUpdate(target, (p) => setFlashProgress(p));
      if (res.ok) {
        setUpdatePhase('flashed');
      } else {
        setFlashProgress(null);
        setUpdatePhase('update-found');
        setFlashError(res.error || 'Could not flash update.');
      }
    } catch (err) {
      setFlashProgress(null);
      setUpdatePhase('update-found');
      setFlashError(err instanceof Error ? err.message : 'Direct flash update failed.');
    }
  }, [updateResult]);

  const handleCheckUpdates = useCallback(async () => {
    const runId = ++updateRunSeqRef.current;
    const isStale = () => updateRunSeqRef.current !== runId;
    const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

    setUpdateChecking(true);
    setFlashError(null);
    setFlashProgress(null);
    setUpdateInternetConnected(null);
    setUpdatePhase('connecting');

    try {
      const connectStart = Date.now();
      const supportsDirectFlash = await detectLocalWindowsUpdater();
      const online = await checkInternetConnectivity(supportsDirectFlash);
      const connectElapsed = Date.now() - connectStart;
      if (connectElapsed < 650) {
        await wait(650 - connectElapsed);
      }
      if (isStale()) return null;

      setUpdateInternetConnected(online);

      if (!online) {
        const protocol = typeof window !== 'undefined' ? window.location.protocol : 'https:';
        const offlineRes = evaluateUpdateStatus({
          currentVersion: CURRENT_APP_VERSION,
          manifest: null,
          isDesktopOfflineApp: protocol === 'file:' || supportsDirectFlash,
          supportsDirectFlash,
          connectedToInternet: false,
          protocol,
        });
        setUpdateResult(offlineRes);
        setUpdatePhase('offline');
        return offlineRes;
      }

      setUpdatePhase('connected');
      await wait(550);
      if (isStale()) return null;

      setUpdatePhase('searching');
      const searchStart = Date.now();
      const res = await checkForAdminUpdate(CURRENT_APP_VERSION);
      const searchElapsed = Date.now() - searchStart;
      if (searchElapsed < 850) {
        await wait(850 - searchElapsed);
      }
      if (isStale()) return null;

      setUpdateInternetConnected(res.connectedToInternet);
      setUpdateResult(res);
      const nextPhase = mapResultToFlowPhase(res);
      setUpdatePhase(nextPhase);

      // Automatically flash update when a newer version is found and supported
      const canAutoFlash =
        res.status === 'update-available' &&
        !(res.isDesktopOfflineApp && !res.supportsDirectFlash);
      if (canAutoFlash) {
        await wait(950);
        if (isStale()) return res;
        await handleFlashUpdate(res);
      }
      return res;
    } finally {
      if (!isStale()) {
        setUpdateChecking(false);
      }
    }
  }, [handleFlashUpdate]);

  const handleOpenUpdateModal = useCallback(() => {
    setUpdateModalOpen(true);
    void handleCheckUpdates();
  }, [handleCheckUpdates]);

  const handleCloseUpdateModal = useCallback(() => {
    updateRunSeqRef.current += 1;
    setUpdateChecking(false);
    setUpdateModalOpen(false);
  }, []);

  // Passive background check on web and Windows offline updater when online
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (window.location.protocol === 'file:' || !navigator.onLine) return;
    let cancelled = false;
    void checkForAdminUpdate(CURRENT_APP_VERSION).then((res) => {
      if (!cancelled) {
        setUpdateResult(res);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Global keyboard shortcuts (ignored when typing inside inputs/selects)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;

      if (e.code === 'Space') {
        e.preventDefault();
        togglePlay();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
      } else if (
        (e.metaKey || e.ctrlKey) &&
        (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))
      ) {
        e.preventDefault();
        handleRedo();
      } else if (e.key.toLowerCase() === 'c' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        setActiveTool((prev) => {
          const next = prev === 'split' ? 'select' : 'split';
          showNotice(next === 'split' ? 'Split cursor active — click any clip to cut (V/Esc to exit)' : 'Select cursor active');
          return next;
        });
      } else if (e.key.toLowerCase() === 'v' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        setActiveTool('select');
      } else if (e.key === 'Escape') {
        setActiveTool('select');
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void handleSaveCurrentProject();
      } else if (e.key.toLowerCase() === 's' && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        handleSplitSelected();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedClipId) {
          e.preventDefault();
          handleDeleteSelectedClip();
        }
      } else if (e.key === '[') {
        handleSetIn();
      } else if (e.key === ']') {
        handleSetOut();
      } else if (e.key.toLowerCase() === 'r' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        void handleStartVoiceRecording();
      } else if (e.key.toLowerCase() === 't' && e.altKey && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        handleNewTab();
      } else if (e.key === 'Home') {
        handleSeek(0);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [togglePlay, handleUndo, handleRedo, handleSplitSelected, selectedClipId, handleDeleteSelectedClip, handleSetIn, handleSetOut, handleSeek, handleNewTab, handleSaveCurrentProject, handleStartVoiceRecording, showNotice]);

  // Split a specific clip directly at the mouse cursor position
  const handleSplitClipAtTime = useCallback((clipId: string, splitTime: number) => {
    const targetClip = clips.find((c) => c.id === clipId);
    if (!targetClip) return;
    const track = tracks.find((t) => t.id === targetClip.trackId);
    const res = splitClipAtTime(
      clips,
      clipId,
      splitTime,
      track?.name,
      undefined,
      track?.speed ?? 1,
    );
    if (!res.rightClipId) {
      showNotice('Click further inside the clip to split it');
      return;
    }
    stopPlayback();
    pushHistory();
    setClips(res.clips);
    setSelectedTrackId(targetClip.trackId);
    setSelectedClipId(res.rightClipId);
    showNotice(`Split "${track?.name ?? targetClip.label}" at ${formatTimecode(splitTime)}`);
  }, [clips, tracks, pushHistory, stopPlayback, showNotice]);

  return (
    <div
      className="relative flex flex-col h-screen w-full overflow-hidden bg-canvas text-ink"
      onDragEnter={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
        dragDepthRef.current += 1;
        setIsDraggingFiles(true);
      }}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
      }}
      onDragLeave={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return;
        dragDepthRef.current -= 1;
        if (dragDepthRef.current <= 0) {
          dragDepthRef.current = 0;
          setIsDraggingFiles(false);
        }
      }}
      onDrop={(e) => {
        e.preventDefault();
        dragDepthRef.current = 0;
        setIsDraggingFiles(false);
        if (e.dataTransfer.files?.length > 0) {
          void handleImportFiles(e.dataTransfer.files);
        }
      }}
    >
      {/* Hidden multi-file audio picker */}
      <input
        ref={fileInputRef}
        type="file"
        accept="audio/*,.mp3,.wav,.ogg,.m4a,.flac,.aac,.webm,.opus"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            void handleImportFiles(e.target.files);
          }
          e.target.value = '';
        }}
      />

      {showStartupSplash && (
        <StartupSplash onComplete={() => setShowStartupSplash(false)} />
      )}

      {/* Zone 1 / 2 / 3 Top Bar */}
      <header className="flex items-center justify-between gap-1.5 sm:gap-5 h-14 px-2 sm:px-5 bg-panel border-b border-line shrink-0">
        {/* Zone 1: Top-left corner brand logo + single-line wordmark */}
        <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0 shrink-0">
          <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-[#141518] border border-[#E5A93C]/35 flex items-center justify-center p-0.5 sm:p-1 shrink-0 shadow-xs">
            <img
              src={brandLogoMark}
              alt="Dharmi Audio Editor logo"
              className="w-full h-full object-contain"
            />
          </div>
          <h1 className="text-[11px] sm:text-base font-bold tracking-tight text-ink whitespace-nowrap shrink-0">
            Dharmi Audio Editor
          </h1>
        </div>

        {/* Zone 2: Concise action links */}
        <nav className="flex items-center gap-0.5 sm:gap-1.5 min-w-0 overflow-x-auto" aria-label="Workspace actions">
            <button
              type="button"
              disabled={isImporting}
              onClick={() => fileInputRef.current?.click()}
              aria-label={isImporting ? 'Loading audio' : 'Add Audio'}
              title="Add Audio Files"
              className="flex items-center gap-1.5 p-1 sm:px-2.5 sm:py-1.5 text-xs font-medium text-ink-secondary hover:text-ink hover:bg-surface rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <Upload className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{isImporting ? 'Loading…' : 'Add Audio'}</span>
            </button>
            <button
              type="button"
              data-testid="save-project-button"
              disabled={projectIoBusy || tracks.length === 0}
              onClick={() => void handleSaveCurrentProject()}
              aria-label="Save project"
              title="Save current project to Recent (Ctrl+S)"
              className="flex items-center gap-1.5 p-1 sm:px-2.5 sm:py-1.5 text-xs font-medium text-ink-secondary hover:text-ink hover:bg-surface disabled:opacity-35 disabled:hover:bg-transparent rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <Save className="w-3.5 h-3.5 text-accent" />
              <span className="hidden sm:inline">Save</span>
            </button>
            <button
              type="button"
              data-testid="recent-projects-button"
              onClick={() => setRecentModalOpen(true)}
              aria-label="Recent projects"
              title="Open saved & recent projects or export project file"
              className="flex items-center gap-1.5 p-1 sm:px-2.5 sm:py-1.5 text-xs font-medium text-ink-secondary hover:text-ink hover:bg-surface rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <FolderOpen className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Recent</span>
              {recentProjects.length > 0 && (
                <span className="hidden md:inline text-[10px] font-mono tabular-nums text-ink-muted">
                  ({recentProjects.length})
                </span>
              )}
            </button>
            <button
              type="button"
              disabled={historyPast.length === 0}
              onClick={handleUndo}
              aria-label="Undo"
              title="Undo (Ctrl+Z)"
              className="hidden sm:flex items-center gap-1 px-2 py-1.5 text-xs font-medium text-ink-secondary hover:text-ink hover:bg-surface disabled:opacity-35 disabled:hover:bg-transparent rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <Undo2 className="w-3.5 h-3.5" />
              <span className="hidden lg:inline">Undo</span>
            </button>
            <button
              type="button"
              disabled={historyFuture.length === 0}
              onClick={handleRedo}
              aria-label="Redo"
              title="Redo (Ctrl+Y)"
              className="hidden sm:flex items-center gap-1 px-2 py-1.5 text-xs font-medium text-ink-secondary hover:text-ink hover:bg-surface disabled:opacity-35 disabled:hover:bg-transparent rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <Redo2 className="w-3.5 h-3.5" />
              <span className="hidden lg:inline">Redo</span>
            </button>
            <button
              type="button"
              data-testid="installer-apps-button"
              onClick={() => setExeModalOpen(true)}
              aria-label="Windows .exe and Android .apk offline installers"
              title="Install offline on Windows (.exe) or Android (.apk)"
              className="flex items-center gap-1.5 p-1 sm:px-2.5 sm:py-1.5 text-xs font-medium text-ink-secondary hover:text-ink hover:bg-surface rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <MonitorDown className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Exe / APK</span>
            </button>
            <button
              type="button"
              data-testid="app-update-button"
              onClick={handleOpenUpdateModal}
              aria-label={`Check for app updates (v${CURRENT_APP_VERSION})`}
              title={`App v${CURRENT_APP_VERSION} — Check for updates from Admin`}
              className="relative flex items-center gap-1.5 p-1 sm:px-2.5 sm:py-1.5 text-xs font-medium text-ink-secondary hover:text-ink hover:bg-surface rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${updateChecking ? 'animate-spin text-accent' : ''}`} />
              <span className="hidden sm:inline">Update</span>
              <span className="hidden lg:inline text-[10px] font-mono tabular-nums text-ink-muted">
                v{CURRENT_APP_VERSION}
              </span>
              {updateResult?.status === 'update-available' && (
                <span
                  data-testid="app-update-badge"
                  aria-label="Update available"
                  className="w-2 h-2 rounded-full bg-accent shrink-0"
                />
              )}
            </button>
          {isInstallable && !isInstalled && (
            <button
              type="button"
              onClick={() => void handleInstallPwa()}
              className="hidden sm:flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-accent hover:text-accent-hover hover:bg-surface rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <MonitorDown className="w-3.5 h-3.5" />
              <span>Install App</span>
            </button>
          )}
        </nav>

        {/* Zone 3: Theme selector + Primary CTA */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <ThemeSwitcher themeId={themeId} onChangeTheme={setThemeId} />
          <button
            type="button"
            disabled={tracks.length === 0}
            onClick={() => {
              setExportError(null);
              setMergeModalOpen(true);
            }}
            className="px-2.5 sm:px-4 py-1.5 sm:py-2 text-xs font-semibold rounded-md bg-accent text-accent-ink hover:bg-accent-hover disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
          >
            <span className="hidden sm:inline">Merge & Export</span>
            <span className="sm:hidden">Merge</span>
          </button>
        </div>
      </header>

      {/* Multi-Tab Project Strip */}
      <TabBar
        tabs={tabs}
        activeTabId={activeTab.id}
        onSelectTab={handleSelectTab}
        onNewTab={handleNewTab}
        onCloseTab={handleCloseTab}
        onRenameTab={handleRenameTab}
      />

      {/* Focused Transport & Cut Toolbar */}
      <div className="flex flex-wrap xl:flex-nowrap items-center justify-between gap-x-2 gap-y-2 px-3 sm:px-4 py-1.5 bg-panel-alt border-b border-line shrink-0">
        {/* Transport & Timecode */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => handleSeek(0)}
            aria-label="Rewind to start"
            className="p-1.5 rounded-md text-ink-secondary hover:text-ink hover:bg-surface-hover transition-colors"
          >
            <SkipBack className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={togglePlay}
            aria-label={isPlaying ? 'Pause playback' : 'Play timeline'}
            className="flex items-center justify-center w-8 h-8 rounded-md bg-play-bg text-play-ink hover:opacity-90 transition-opacity"
          >
            {isPlaying ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current ml-0.5" />}
          </button>
          <div
            data-testid="timecode-readout"
            className="flex items-baseline gap-1 px-2.5 py-1 rounded bg-recessed border border-line font-mono tabular-nums text-xs"
          >
            <span className="text-ink font-medium">{formatTimecode(playhead)}</span>
            <span className="text-ink-subtle">/</span>
            <span className="text-ink-muted">{formatTimecode(totalDuration)}</span>
          </div>
          <button
            type="button"
            onClick={() => setSnapEnabled((s) => !s)}
            aria-pressed={snapEnabled}
            aria-label="Toggle clip snapping"
            title="Snap clips to playhead and clip edges"
            className={`sm:hidden p-1.5 rounded-md transition-colors ml-1 ${
              snapEnabled
                ? 'bg-accent-soft text-accent'
                : 'text-ink-muted hover:text-ink hover:bg-surface'
            }`}
          >
            <Magnet className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Cut Tools */}
        <div className="flex items-center gap-1 sm:gap-1.5 overflow-x-auto max-w-full">
          {/* Cursor Tool Switch: Select (V) vs Razor/Split (C) */}
          <div className="flex items-center p-0.5 rounded-md bg-recessed border border-line shrink-0" role="group" aria-label="Timeline cursor tool">
            <button
              type="button"
              onClick={() => setActiveTool('select')}
              aria-pressed={activeTool === 'select'}
              title="Select & Move cursor (V)"
              className={`flex items-center gap-1 px-2 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                activeTool === 'select'
                  ? 'bg-surface-hover text-ink'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              <MousePointer2 className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Select</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTool('split')}
              aria-pressed={activeTool === 'split'}
              title="Split cursor tool — click any clip to cut (C)"
              className={`flex items-center gap-1 px-2 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                activeTool === 'split'
                  ? 'bg-accent text-accent-ink'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              <Scissors className="w-3.5 h-3.5" />
              <span>Cut (C)</span>
            </button>
          </div>

          <button
            type="button"
            disabled={!selectedClipId}
            onClick={handleSplitSelected}
            title="Split selected clip at playhead (S)"
            className="flex items-center gap-1.5 px-2 py-1 text-xs font-medium rounded-md border border-line-strong bg-panel-header text-ink hover:bg-surface-hover disabled:opacity-35 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
          >
            Split Clip
          </button>
          <button
            type="button"
            disabled={clips.length === 0}
            onClick={handleSplitAll}
            title="Split all unmuted clips at playhead"
            className="px-2 py-1 text-xs font-medium rounded-md border border-line-strong bg-panel-header text-ink-secondary hover:text-ink hover:bg-surface-hover disabled:opacity-35 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
          >
            Split All
          </button>

          <div className="h-4 w-px bg-line mx-0.5 hidden sm:block" aria-hidden="true" />

          <button
            type="button"
            onClick={handleSetIn}
            title="Set range start point at playhead ([)"
            className="px-1.5 py-1 text-xs font-mono rounded-md text-ink-secondary hover:text-ink hover:bg-surface transition-colors whitespace-nowrap"
          >
            In
          </button>
          <button
            type="button"
            onClick={handleSetOut}
            title="Set range end point at playhead (])"
            className="px-1.5 py-1 text-xs font-mono rounded-md text-ink-secondary hover:text-ink hover:bg-surface transition-colors whitespace-nowrap"
          >
            Out
          </button>
          <button
            type="button"
            disabled={!selectionRange}
            onClick={handleRemoveRange}
            title="Remove selected time range"
            className="px-2 py-1 text-xs font-medium rounded-md border border-danger-border bg-danger-surface text-danger-ink hover:bg-danger-surface-hover disabled:opacity-30 disabled:border-line disabled:bg-transparent disabled:text-ink-muted disabled:cursor-not-allowed transition-colors whitespace-nowrap"
          >
            Cut Range
          </button>
          {selectionRange && (
            <button
              type="button"
              onClick={() => setRippleCut((r) => !r)}
              aria-pressed={rippleCut}
              title="Close gap automatically after cutting range"
              className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap ${
                rippleCut ? 'bg-surface-hover text-ink' : 'text-ink-muted hover:text-ink'
              }`}
            >
              {rippleCut ? 'Close Gap: On' : 'Close Gap: Off'}
            </button>
          )}
          <button
            type="button"
            data-testid="selected-clip-fx-button"
            disabled={!selectedClipId}
            onClick={(e) => {
              const targetClip = clips.find((c) => c.id === selectedClipId);
              if (!targetClip) return;
              const rect = e.currentTarget.getBoundingClientRect();
              setContextMenu({
                x: rect.left,
                y: rect.bottom + 6,
                trackId: targetClip.trackId,
                clipId: targetClip.id,
                splitTime: playhead,
              });
            }}
            aria-label="Edit selected clip volume, speed, bass, treble, pitch, or mute"
            title="Edit selected clip only (Volume, Speed, Bass, Treble, Pitch, Mute)"
            className="flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-md border border-line-strong bg-panel-header text-ink-secondary hover:text-ink hover:bg-surface-hover disabled:opacity-30 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-accent" />
            <span className="hidden xl:inline">Clip FX</span>
          </button>
          {(() => {
            const targetClip = selectedClipId
              ? clips.find((c) => c.id === selectedClipId) ?? null
              : null;
            const targetTrack = targetClip
              ? tracks.find((t) => t.id === targetClip.trackId) ?? null
              : selectedTrackId
                ? tracks.find((t) => t.id === selectedTrackId) ?? null
                : null;
            const hasTarget = Boolean(targetClip || targetTrack);
            const activeSpeed = targetClip
              ? clampAudioSpeed(targetClip.speed ?? targetTrack?.speed)
              : clampAudioSpeed(targetTrack?.speed);
            const speedOptions = Array.from(
              new Set([0.25, ...AUDIO_SPEED_PRESETS, 2.5, 3, activeSpeed]),
            ).sort((a, b) => a - b);

            return (
              <div
                title={
                  targetClip
                    ? `Playback speed for "${targetClip.label}"`
                    : targetTrack
                      ? `Playback speed for track "${targetTrack.name}"`
                      : 'Select a clip or track to change speed'
                }
                className={`flex items-center gap-1 px-1.5 py-1 rounded-md border border-line-strong bg-panel-header text-xs shrink-0 ${
                  hasTarget ? 'text-ink' : 'opacity-35 pointer-events-none text-ink-muted'
                }`}
              >
                <Gauge className="w-3.5 h-3.5 text-accent shrink-0" aria-hidden="true" />
                <select
                  data-testid="toolbar-speed-select"
                  aria-label="Audio playback speed"
                  disabled={!hasTarget}
                  value={activeSpeed}
                  onChange={(e) => {
                    const nextSpeed = Number(e.target.value);
                    pushHistory();
                    if (targetClip) {
                      handleUpdateClipFx(targetClip.id, { speed: nextSpeed });
                      showNotice(`Set "${targetClip.label}" speed to ${formatAudioSpeed(nextSpeed)}`);
                    } else if (targetTrack) {
                      handleUpdateTrackFx(targetTrack.id, { speed: nextSpeed });
                      showNotice(`Set "${targetTrack.name}" speed to ${formatAudioSpeed(nextSpeed)}`);
                    }
                  }}
                  className="bg-transparent text-xs font-mono tabular-nums text-ink focus:outline-none cursor-pointer pr-0.5"
                >
                  {speedOptions.map((spd) => (
                    <option key={spd} value={spd} className="bg-panel text-ink">
                      {formatAudioSpeed(spd)}
                    </option>
                  ))}
                </select>
              </div>
            );
          })()}
          <button
            type="button"
            disabled={!selectedClipId}
            onClick={handleDeleteSelectedClip}
            aria-label="Delete selected clip"
            title="Delete selected clip (Delete)"
            className="p-1.5 rounded-md text-ink-muted hover:text-danger hover:bg-surface-hover disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Merge Mode Toggle + Snap + Zoom */}
        <div className="flex items-center gap-2 shrink-0">
          <div className="hidden lg:flex items-center p-0.5 rounded-md bg-recessed border border-line" role="group" aria-label="Merge mode">
            <button
              type="button"
              onClick={() => setMergeMode('mix')}
              aria-pressed={mergeMode === 'mix'}
              className={`px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                mergeMode === 'mix' ? 'bg-surface-hover text-ink' : 'text-ink-muted hover:text-ink'
              }`}
            >
              Mix Layers
            </button>
            <button
              type="button"
              onClick={() => setMergeMode('sequential')}
              aria-pressed={mergeMode === 'sequential'}
              className={`px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                mergeMode === 'sequential' ? 'bg-surface-hover text-ink' : 'text-ink-muted hover:text-ink'
              }`}
            >
              Join End-to-End
            </button>
          </div>

          {/* Compact Track Boundary Height Control (- / +) */}
          <div
            className="hidden md:flex items-center gap-0.5 px-1 py-0.5 rounded-md bg-recessed border border-line"
            role="group"
            aria-label="Track boundary height"
            title="Decrease or increase track height (or drag track boundary lines directly)"
          >
            <Rows3 className="w-3.5 h-3.5 text-ink-subtle mx-1" aria-hidden="true" />
            <button
              type="button"
              data-testid="track-height-decrease"
              disabled={laneHeight <= MIN_TRACK_LANE_HEIGHT}
              onClick={() => setLaneHeight((h) => clampTrackLaneHeight(h - 8))}
              aria-label="Decrease track boundary height"
              title="Decrease track height"
              className="p-1 rounded text-ink-muted hover:text-ink hover:bg-surface disabled:opacity-30 disabled:pointer-events-none transition-colors"
            >
              <Minus className="w-3 h-3" />
            </button>
            <button
              type="button"
              data-testid="track-height-increase"
              disabled={laneHeight >= MAX_TRACK_LANE_HEIGHT}
              onClick={() => setLaneHeight((h) => clampTrackLaneHeight(h + 8))}
              aria-label="Increase track boundary height"
              title="Increase track height"
              className="p-1 rounded text-ink-muted hover:text-ink hover:bg-surface disabled:opacity-30 disabled:pointer-events-none transition-colors"
            >
              <Plus className="w-3 h-3" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => setSnapEnabled((s) => !s)}
            aria-pressed={snapEnabled}
            aria-label="Toggle clip snapping"
            title="Snap clips to playhead and clip edges"
            className={`hidden sm:inline-flex p-1.5 rounded-md transition-colors ${
              snapEnabled
                ? 'bg-accent-soft text-accent'
                : 'text-ink-muted hover:text-ink hover:bg-surface'
            }`}
          >
            <Magnet className="w-3.5 h-3.5" />
          </button>

          <div className="hidden sm:flex items-center gap-1">
            <button
              type="button"
              onClick={() =>
                setPixelsPerSecond((p) => {
                  const next = p * 0.75;
                  const rounded = next < 5 ? Math.round(next * 100) / 100 : Math.round(next * 10) / 10;
                  return Math.max(minZoomPps, rounded);
                })
              }
              aria-label="Zoom out timeline"
              title="Zoom out up to one screen (Alt + Scroll Down)"
              className="p-1 text-ink-muted hover:text-ink"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <input
              type="range"
              min={minZoomPps}
              max={MAX_ZOOM_PPS}
              step="any"
              value={Math.max(minZoomPps, pixelsPerSecond)}
              onChange={(e) => setPixelsPerSecond(Math.max(minZoomPps, Number(e.target.value)))}
              aria-label="Timeline zoom level"
              title="Timeline zoom (Alt + Mouse Scroll)"
              className="studio-slider w-16"
            />
            <button
              type="button"
              onClick={() =>
                setPixelsPerSecond((p) => {
                  const next = Math.max(minZoomPps, p) * 1.28;
                  const rounded = next < 5 ? Math.round(next * 100) / 100 : Math.round(next * 10) / 10;
                  return Math.min(MAX_ZOOM_PPS, rounded);
                })
              }
              aria-label="Zoom in timeline"
              title="Zoom in (Alt + Scroll Up)"
              className="p-1 text-ink-muted hover:text-ink"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handleFitZoom}
              aria-label="Fit all tracks onto one screen"
              title="Zoom out max to fit one screen"
              className="p-1 text-ink-muted hover:text-ink"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Live Voice Recording HUD Bar */}
      {recordingStatus !== 'idle' && (
        <VoiceRecorderBar
          status={recordingStatus}
          elapsedSec={recordingMeter.elapsedSec}
          level={recordingMeter.level}
          bars={recordingMeter.bars}
          startTime={recordingStartTime}
          onPauseResume={handlePauseResumeVoiceRecording}
          onStopSave={() => void handleStopVoiceRecording()}
          onCancel={handleCancelVoiceRecording}
        />
      )}

      {/* Main Multi-Track Timeline Canvas */}
      <main className="flex-1 flex flex-col min-h-0">
        <Timeline
          themeId={themeId}
          tracks={tracks}
          clips={clips}
          peaks={peaksRef.current}
          playhead={playhead}
          pixelsPerSecond={Math.max(minZoomPps, pixelsPerSecond)}
          minZoomPps={minZoomPps}
          activeTool={activeTool}
          selectedClipId={selectedClipId}
          selectedTrackId={selectedTrackId}
          selectionRange={selectionRange}
          mergeMode={mergeMode}
          snapEnabled={snapEnabled}
          onSeek={handleSeek}
          onZoomChange={setPixelsPerSecond}
          onLaneWidthChange={setLaneViewportWidth}
          laneHeight={laneHeight}
          onLaneHeightChange={setLaneHeight}
          onSplitClipAtTime={handleSplitClipAtTime}
          onSelectClip={setSelectedClipId}
          onSelectTrack={setSelectedTrackId}
          onSelectionRangeChange={setSelectionRange}
          onMoveClip={handleMoveClip}
          onTrimClip={handleTrimClip}
          onBeginDragHistory={handleBeginDragHistory}
          onToggleMute={handleToggleMute}
          onRenameTrack={handleRenameTrack}
          onReorderTrack={handleReorderTrack}
          onMoveTrackToIndex={handleMoveTrackToIndex}
          onDeleteTrack={handleDeleteTrack}
          onAddEmptyTrack={handleAddEmptyTrack}
          onAddFilesClick={() => fileInputRef.current?.click()}
          onRecordVoiceClick={() => void handleStartVoiceRecording()}
          isRecording={recordingStatus !== 'idle'}
          onContextMenuClip={(e, clip, splitTime) => {
            setContextMenu({
              x: e.clientX,
              y: e.clientY,
              trackId: clip.trackId,
              clipId: clip.id,
              splitTime,
            });
          }}
          onContextMenuTrack={(e, track) => {
            setContextMenu({
              x: e.clientX,
              y: e.clientY,
              trackId: track.id,
              clipId: null,
              splitTime: playhead,
            });
          }}
          onScrollContainerReady={(el) => {
            timelineScrollRef.current = el;
          }}
        />
      </main>

      {/* Quiet Bottom Action Bar (real stats & shortcuts, zero telemetry clutter) */}
      <footer className="flex items-center justify-between gap-4 px-4 sm:px-5 h-8 bg-panel-alt border-t border-line text-[11px] text-ink-muted shrink-0">
        <div className="flex items-center gap-2 min-w-0 truncate tabular-nums">
          <span data-testid="footer-summary">
            {tracks.length} {tracks.length === 1 ? 'track' : 'tracks'} · {clips.length} {clips.length === 1 ? 'clip' : 'clips'}
          </span>
          {!isOnline && (
            <>
              <span aria-hidden="true">·</span>
              <span data-testid="offline-badge" className="text-accent font-medium">
                Offline Mode
              </span>
            </>
          )}
          {selectionRange && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-danger-ink">
                Range {formatTimecode(selectionRange.startTime)}–{formatTimecode(selectionRange.endTime)}
              </span>
            </>
          )}
          {tracks.length > 0 && (
            <>
              <span aria-hidden="true" className="hidden md:inline">·</span>
              <button
                type="button"
                onClick={() => {
                  stopPlayback();
                  pushHistory();
                  setTracks([]);
                  setClips([]);
                  setSelectedClipId(null);
                  setSelectedTrackId(null);
                  setSelectionRange(null);
                  setPlayhead(0);
                  showNotice('Cleared all tracks');
                }}
                className="hidden md:inline hover:text-ink transition-colors"
              >
                Clear All
              </button>
            </>
          )}
        </div>
        <div className="hidden sm:flex items-center gap-3 text-ink-subtle whitespace-nowrap shrink-0">
          <span>R: Record</span>
          <span>Ctrl+S: Save</span>
          <span>Alt+T: New Tab</span>
          <span>C: Split Cursor</span>
          <span>Right-Click: Audio FX</span>
          <span>Alt+Scroll: Zoom</span>
          <span>Shift+Scroll: Left–Right</span>
          <span>Space: Play</span>
        </div>
      </footer>

      {/* Drag & Drop File Overlay */}
      {isDraggingFiles && (
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-canvas/85 border-2 border-dashed border-accent m-3 rounded-xl">
          <div className="text-center px-6">
            <Upload className="w-10 h-10 text-accent mx-auto mb-3" />
            <p className="text-lg font-semibold text-ink">Drop audio files to add tracks</p>
            <p className="text-sm text-ink-secondary mt-1">Supports 10+ tracks at once — MP3, WAV, OGG, M4A, FLAC</p>
          </div>
        </div>
      )}

      {/* Subtle transient feedback toast */}
      {notice && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-11 right-5 z-40 px-3.5 py-2 rounded-md bg-surface border border-line-strong text-xs font-medium text-ink shadow-lg"
        >
          {notice}
        </div>
      )}

      {/* Merge & Export Dialog */}
      <MergeExportModal
        open={mergeModalOpen}
        tracks={tracks}
        clips={clips}
        initialMode={mergeMode}
        busy={exportBusy}
        progress={exportProgress}
        error={exportError}
        onClose={() => {
          if (!exportBusy) {
            setExportProgress(null);
            setMergeModalOpen(false);
          }
        }}
        onExport={handleExport}
        onBounceToTrack={handleBounceToTrack}
        onBounceToNewTab={handleBounceToNewTab}
      />

      {/* Right-Click Audio Editing Menu */}
      {contextMenu && (() => {
        const menuTrack = tracks.find((t) => t.id === contextMenu.trackId);
        if (!menuTrack) return null;
        const menuClip = contextMenu.clipId
          ? clips.find((c) => c.id === contextMenu.clipId) ?? null
          : null;
        return (
          <AudioContextMenu
            x={contextMenu.x}
            y={contextMenu.y}
            track={menuTrack}
            tracks={tracks}
            clip={menuClip}
            splitTime={contextMenu.splitTime}
            onClose={() => setContextMenu(null)}
            onBeginFxHistory={handleBeginFxHistory}
            onCommitFxHistory={handleCommitFxHistory}
            onChangeTrackFx={handleUpdateTrackFx}
            onChangeClipFx={handleUpdateClipFx}
            onResetTrackFx={handleResetTrackFx}
            onResetClipFx={handleResetClipFx}
            onSplitAt={handleSplitClipAtTime}
            onMoveClipToTrack={handleMoveClipToTrack}
            onToggleTrackMute={handleToggleMute}
            onToggleClipMute={handleToggleClipMute}
            onDeleteClip={handleDeleteClipById}
          />
        );
      })()}

      {/* Windows Desktop (.exe) Builder Modal */}
      <DesktopExeModal
        open={exeModalOpen}
        canInstallPwa={isInstallable}
        isInstalled={isInstalled}
        onInstallPwa={() => void handleInstallPwa()}
        onClose={() => setExeModalOpen(false)}
      />

      {/* App Version & Admin Updates Modal */}
      <AppUpdateModal
        open={updateModalOpen}
        phase={updatePhase}
        connectedToInternet={updateInternetConnected}
        flashProgress={flashProgress}
        flashError={flashError}
        result={updateResult}
        onCheckNow={() => void handleCheckUpdates()}
        onFlashUpdate={() => void handleFlashUpdate()}
        onClose={handleCloseUpdateModal}
      />

      {/* Saved & Recent Projects Modal */}
      <RecentProjectsModal
        open={recentModalOpen}
        activeTabTitle={activeTab.title}
        activeTabHasSavedId={Boolean(activeTab.savedProjectId)}
        hasTracksInActiveTab={tracks.length > 0}
        recentProjects={recentProjects}
        busy={projectIoBusy}
        onClose={() => setRecentModalOpen(false)}
        onSaveProject={(title, asNew) => void handleSaveCurrentProject(title, asNew)}
        onOpenRecent={(id, inNewTab) => void handleOpenRecentProject(id, inNewTab)}
        onDeleteRecent={(id) => void handleDeleteRecentProject(id)}
        onExportProjectFile={(title) => void handleExportProjectFile(title)}
        onImportProjectFile={(file) => void handleImportProjectFile(file)}
      />
    </div>
  );
}
