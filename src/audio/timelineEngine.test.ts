import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_ZOOM_PPS,
  MIN_ZOOM_PPS,
  buildSequentialPlan,
  calculateTotalDuration,
  clampAudioSpeed,
  clampTrackLaneHeight,
  clampTrackRailWidth,
  computeClipDropTrackIndex,
  computeCursorAnchoredZoom,
  computeExportProgressPercent,
  computeFitZoomPps,
  computeHorizontalScrollbarMetrics,
  computePeaksFromSamples,
  computeTimelinePointerTime,
  computeTrackDragOffsetPx,
  computeTrackDragTargetIndex,
  createEmptyTrack,
  encodeWav16Bit,
  estimateMp3Bytes,
  estimateWavBytes,
  floatToInt16Array,
  formatAudioSpeed,
  formatClipFxSummary,
  formatDurationShort,
  formatRulerTick,
  formatTimecode,
  formatTrackFxSummary,
  getClipSourceId,
  hasClipFxOverrides,
  moveClip,
  moveTrackToIndex,
  removeRangeFromClips,
  reorderTracks,
  resetClipFxWithSpeed,
  resolveClipAudioSettings,
  sanitizeExportBaseName,
  scrollbarDragToScrollLeft,
  scrollbarTrackClickToScrollLeft,
  splitAllClipsAtTime,
  splitClipAtTime,
  stripAudioExtension,
  trimClipEdge,
  updateClipSpeed,
  updateTrackSpeed,
} from './timelineEngine';
import {
  closeTabInList,
  createWorkspaceTab,
  nextTabTitle,
  renameTabInList,
} from './tabEngine';
import {
  audioBufferToSerialized,
  cloneTabWithFreshIds,
  collectReferencedTrackIds,
  parsePortableProjectJson,
  restoreTabFromStored,
  serializePortableProject,
  stripLegacyDemoTracksFromTabs,
  stripTabHistory,
  upsertRecentProjectRecord,
  type AudioBufferLike,
  type RecentProjectRecord,
} from './projectStorage';
import type { AudioClip, Track } from './types';

function makeTrack(id: string, name: string, overrides: Partial<Track> = {}): Track {
  return {
    id,
    name,
    color: '#D98B2B',
    muted: false,
    volume: 1,
    bassDb: 0,
    trebleDb: 0,
    pitchSemitones: 0,
    sourceDuration: 10,
    sampleRate: 44100,
    channels: 2,
    ...overrides,
  };
}

function makeClip(id: string, trackId: string, label: string, startTime: number, duration: number, sourceStart = 0): AudioClip {
  return {
    id,
    trackId,
    label,
    startTime,
    sourceStart,
    duration,
    sourceDuration: sourceStart + duration + 2,
  };
}

test('splitClipAtTime divides a clip cleanly and preserves visible part labels', () => {
  const clips = [makeClip('c1', 't1', 'Intro Voice', 0, 10, 0)];
  const { clips: next, rightClipId } = splitClipAtTime(clips, 'c1', 4.25, 'Intro Voice', 'c2');

  assert.equal(rightClipId, 'c2');
  assert.equal(next.length, 2);
  assert.equal(next[0].startTime, 0);
  assert.equal(next[0].duration, 4.25);
  assert.equal(next[0].label, 'Intro Voice (1)');
  assert.equal(next[1].id, 'c2');
  assert.equal(next[1].startTime, 4.25);
  assert.equal(next[1].sourceStart, 4.25);
  assert.equal(next[1].duration, 5.75);
  assert.equal(next[1].label, 'Intro Voice (2)');
});

test('splitClipAtTime refuses cuts closer than 50ms to edges', () => {
  const clips = [makeClip('c1', 't1', 'Kick', 2, 5)];
  assert.equal(splitClipAtTime(clips, 'c1', 2.02).rightClipId, null);
  assert.equal(splitClipAtTime(clips, 'c1', 6.98).rightClipId, null);
});

test('splitAllClipsAtTime cuts all unmuted tracks intersecting the playhead (12+ tracks)', () => {
  const tracks: Track[] = [];
  const clips: AudioClip[] = [];
  for (let i = 1; i <= 14; i++) {
    const id = `t${i}`;
    tracks.push(makeTrack(id, `Track ${i}`, { muted: i === 5 }));
    clips.push(makeClip(`c${i}`, id, `Track ${i}`, 0, 12));
  }
  const { clips: next, splitCount } = splitAllClipsAtTime(clips, tracks, 6, true);
  assert.equal(splitCount, 13);
  assert.equal(next.length, 27);
  const mutedClips = next.filter((c) => c.trackId === 't5');
  assert.equal(mutedClips.length, 1);
});

test('removeRangeFromClips punches out the middle and closes gap when ripple is true', () => {
  const tracks = [makeTrack('t1', 'Vocal')];
  const clips = [makeClip('c1', 't1', 'Vocal', 0, 10)];

  const rippled = removeRangeFromClips(clips, tracks, 3, 6, true);
  assert.equal(rippled.length, 2);
  assert.equal(rippled[0].duration, 3);
  assert.equal(rippled[1].startTime, 3);
  assert.equal(rippled[1].sourceStart, 6);
  assert.equal(rippled[1].duration, 4);
  assert.equal(calculateTotalDuration(rippled), 7);

  const gapped = removeRangeFromClips(clips, tracks, 3, 6, false);
  assert.equal(gapped.length, 2);
  assert.equal(gapped[1].startTime, 6);
  assert.equal(calculateTotalDuration(gapped), 10);
});

test('removeRangeFromClips handles left trim, right trim, and full deletion', () => {
  const tracks = [makeTrack('t1', 'Pad')];
  const clips = [makeClip('c1', 't1', 'Pad', 2, 8)];

  const rightTrim = removeRangeFromClips(clips, tracks, 7, 12, false);
  assert.equal(rightTrim.length, 1);
  assert.equal(rightTrim[0].duration, 5);

  const leftTrim = removeRangeFromClips(clips, tracks, 0, 4, true);
  assert.equal(leftTrim.length, 1);
  assert.equal(leftTrim[0].startTime, 0);
  assert.equal(leftTrim[0].sourceStart, 2);
  assert.equal(leftTrim[0].duration, 6);

  const deleted = removeRangeFromClips(clips, tracks, 1, 12, true);
  assert.equal(deleted.length, 0);
});

test('moveClip snaps to nearby clip edge and never goes below zero', () => {
  const clips = [makeClip('c1', 't1', 'One', 5, 4)];
  const clamped = moveClip(clips, 'c1', -3);
  assert.equal(clamped[0].startTime, 0);

  const snapped = moveClip(clips, 'c1', 8.08, [8.0], 0.2);
  assert.equal(snapped[0].startTime, 8.0);
});

test('trimClipEdge clamps left and right trim to valid source bounds', () => {
  const clips: AudioClip[] = [
    {
      id: 'c1',
      trackId: 't1',
      label: 'Clip',
      startTime: 4,
      sourceStart: 2,
      duration: 5,
      sourceDuration: 10,
    },
  ];
  const leftTrimmed = trimClipEdge(clips, 'c1', 'left', 6);
  assert.equal(leftTrimmed[0].startTime, 6);
  assert.equal(leftTrimmed[0].sourceStart, 4);
  assert.equal(leftTrimmed[0].duration, 3);

  const leftOver = trimClipEdge(clips, 'c1', 'left', 0);
  assert.equal(leftOver[0].startTime, 2);
  assert.equal(leftOver[0].sourceStart, 0);

  const rightOver = trimClipEdge(clips, 'c1', 'right', 30);
  assert.equal(rightOver[0].duration, 8);
});

test('reorderTracks and moveTrackToIndex reposition tracks accurately without mutating source array', () => {
  const tracks = [makeTrack('a', 'A'), makeTrack('b', 'B'), makeTrack('c', 'C'), makeTrack('d', 'D')];
  const movedUp = reorderTracks(tracks, 'c', 'up');
  assert.deepEqual(movedUp.map((t) => t.id), ['a', 'c', 'b', 'd']);
  const movedDown = reorderTracks(tracks, 'a', 'down');
  assert.deepEqual(movedDown.map((t) => t.id), ['b', 'a', 'c', 'd']);
  const draggedToTop = moveTrackToIndex(tracks, 'd', 0);
  assert.deepEqual(draggedToTop.map((t) => t.id), ['d', 'a', 'b', 'c']);
  const draggedToEnd = moveTrackToIndex(tracks, 'a', 99);
  assert.deepEqual(draggedToEnd.map((t) => t.id), ['b', 'c', 'd', 'a']);
  assert.deepEqual(tracks.map((t) => t.id), ['a', 'b', 'c', 'd']);
});

test('buildSequentialPlan merges 12 tracks end-to-end with gap and crossfade', () => {
  const tracks: Track[] = [];
  const clips: AudioClip[] = [];
  for (let i = 1; i <= 12; i++) {
    tracks.push(makeTrack(`t${i}`, `Stem ${i}`, { muted: false }));
    clips.push(makeClip(`c${i}`, `t${i}`, `Stem ${i}`, 0, 2));
  }

  const plain = buildSequentialPlan(tracks, clips, 0, 0);
  assert.equal(plain.segments.length, 12);
  assert.equal(plain.totalDuration, 24);
  assert.equal(plain.segments[11].outputEnd, 24);

  const withGap = buildSequentialPlan(tracks, clips, 0.5, 0);
  assert.equal(withGap.totalDuration, 24 + 11 * 0.5);

  const withFade = buildSequentialPlan(tracks, clips, 0, 0.5);
  assert.equal(withFade.totalDuration, 24 - 11 * 0.5);
  assert.equal(withFade.segments[0].fadeOutSec, 0.5);
  assert.equal(withFade.segments[1].fadeInSec, 0.5);
});

test('encodeWav16Bit emits valid RIFF/WAVE PCM header and clamped samples', () => {
  const left = [0, 0.5, -0.5, 2.0, -2.0];
  const right = [0, -0.25, 0.25, 1.0, -1.0];
  const bytes = encodeWav16Bit([left, right], 44100);
  assert.equal(bytes.byteLength, 44 + 5 * 2 * 2);

  const view = new DataView(bytes.buffer);
  const ascii = (offset: number, len: number) =>
    String.fromCharCode(...bytes.slice(offset, offset + len));

  assert.equal(ascii(0, 4), 'RIFF');
  assert.equal(ascii(8, 4), 'WAVE');
  assert.equal(ascii(12, 4), 'fmt ');
  assert.equal(view.getUint16(20, true), 1); // PCM
  assert.equal(view.getUint16(22, true), 2); // Stereo
  assert.equal(view.getUint32(24, true), 44100);
  assert.equal(view.getUint16(34, true), 16); // 16-bit
  assert.equal(ascii(36, 4), 'data');
  assert.equal(view.getUint32(40, true), 20);
  // Clamped +2.0 -> 32767, -2.0 -> -32768
  assert.equal(view.getInt16(44 + 3 * 4, true), 32767);
  assert.equal(view.getInt16(44 + 4 * 4, true), -32768);
});

test('formatting and peak downsampling helpers produce expected outputs', () => {
  assert.equal(formatTimecode(65.43), '01:05.43');
  assert.equal(formatDurationShort(4.25), '4.25s');
  assert.equal(formatDurationShort(75), '1:15');
  assert.equal(formatRulerTick(120), '02:00');
  assert.equal(stripAudioExtension('01_Vocal_Take.mp3'), '01_Vocal_Take');
  assert.equal(estimateWavBytes(1, 44100, 2), 44 + 44100 * 4);

  const peaks = computePeaksFromSamples([0, 0.2, -0.8, 0.1, 0.5, -0.9], 3);
  assert.equal(peaks.length, 3);
  assert.ok(Math.abs(peaks[0] - 0.2) < 1e-5);
  assert.ok(Math.abs(peaks[1] - 0.8) < 1e-5);
  assert.ok(Math.abs(peaks[2] - 0.9) < 1e-5);
});

test('computeCursorAnchoredZoom zooms in/out while pinning the timestamp under cursor', () => {
  const startPps = 50;
  const cursorOffset = 200; // 4.0s under cursor when scrollLeft=0
  const scrollLeft = 100; // 6.0s under cursor: (100+200)/50 = 6.0
  const anchorBefore = (scrollLeft + cursorOffset) / startPps;

  const zoomedIn = computeCursorAnchoredZoom(startPps, -120, cursorOffset, scrollLeft);
  assert.ok(zoomedIn.pixelsPerSecond > startPps);
  const anchorAfterIn = (zoomedIn.scrollLeft + cursorOffset) / zoomedIn.pixelsPerSecond;
  assert.ok(Math.abs(anchorAfterIn - anchorBefore) < 0.01);

  const zoomedOut = computeCursorAnchoredZoom(startPps, 120, cursorOffset, scrollLeft);
  assert.ok(zoomedOut.pixelsPerSecond < startPps);
  const anchorAfterOut = (zoomedOut.scrollLeft + cursorOffset) / zoomedOut.pixelsPerSecond;
  assert.ok(Math.abs(anchorAfterOut - anchorBefore) < 0.01);

  assert.equal(computeCursorAnchoredZoom(MIN_ZOOM_PPS, 500, 0, 0).pixelsPerSecond, MIN_ZOOM_PPS);
  assert.equal(computeCursorAnchoredZoom(MAX_ZOOM_PPS, -500, 0, 0).pixelsPerSecond, MAX_ZOOM_PPS);

  // Long 30-minute (1800s) track fits inside one 1140px screen when zoomed out to fitPps
  const fit30Min = computeFitZoomPps(1800, 1140, 56);
  assert.ok(fit30Min < 1 && fit30Min > 0.5);
  assert.ok(1800 * fit30Min + 24 <= 1140);
  assert.equal(formatRulerTick(3665), '1:01:05');

  const zoomedOutToScreen = computeCursorAnchoredZoom(10, 500, 200, 0, fit30Min);
  assert.ok(zoomedOutToScreen.pixelsPerSecond >= fit30Min);
});

test('MP3 encoding helpers, FX summary, and filename sanitization work accurately', () => {
  assert.equal(estimateMp3Bytes(10, 128), 160000);
  assert.equal(estimateMp3Bytes(10, 320), 400000);

  const pcm = floatToInt16Array([0, 0.5, -0.5, 1.8, -1.8]);
  assert.equal(pcm[0], 0);
  assert.equal(pcm[1], 16384);
  assert.equal(pcm[2], -16384);
  assert.equal(pcm[3], 32767);
  assert.equal(pcm[4], -32768);

  assert.equal(
    formatTrackFxSummary({ volume: 1, bassDb: 0, trebleDb: 0, pitchSemitones: 0 }),
    null,
  );
  assert.equal(
    formatTrackFxSummary({ volume: 1.4, bassDb: 5, trebleDb: -2, pitchSemitones: 3 }),
    '140% · Bass +5dB · Treb -2dB · +3st',
  );

  assert.equal(sanitizeExportBaseName('01:Vocal/Mix?.mp3'), '01_Vocal_Mix_');
  assert.equal(sanitizeExportBaseName('   .wav', 'fallback'), 'fallback');
});

test('multi-tab engine creates, names, renames, and closes tabs safely', () => {
  const tab1 = createWorkspaceTab('Project 1', {
    id: 'tab1',
    tracks: [makeTrack('t1', 'Intro')],
  });
  const tab2Title = nextTabTitle([tab1]);
  assert.equal(tab2Title, 'Project 2');

  const tab2 = createWorkspaceTab(tab2Title, {
    id: 'tab2',
    tracks: [makeTrack('t2', 'Beat'), makeTrack('t3', 'Bass')],
  });
  const renamed = renameTabInList([tab1, tab2], 'tab2', '  Remix Cut  ');
  assert.equal(renamed[1].title, 'Remix Cut');

  // Cannot close last remaining tab
  const singleClose = closeTabInList([tab1], 'tab1', 'tab1');
  assert.equal(singleClose.tabs.length, 1);

  // Closing active tab selects neighbor and reports removed track IDs for buffer cleanup
  const closed = closeTabInList(renamed, 'tab2', 'tab2');
  assert.equal(closed.tabs.length, 1);
  assert.equal(closed.activeTabId, 'tab1');
  assert.deepEqual(closed.removedTrackIds, ['t2', 't3']);
});

test('project storage strips history, clones IDs cleanly, sorts recents, and round-trips .dharmi JSON', () => {
  const track = makeTrack('t_orig', 'Lead Vocal', { volume: 1.3, bassDb: 4 });
  const clip = makeClip('c_orig', 't_orig', 'Lead Vocal', 1.5, 4);
  const tab = createWorkspaceTab('Episode 1', {
    id: 'tab_ep1',
    tracks: [track],
    clips: [clip],
    selectedTrackId: 't_orig',
    selectedClipId: 'c_orig',
    playhead: 2.25,
    pixelsPerSecond: 80,
    historyPast: [{ tracks: [], clips: [], selectedClipId: null, selectedTrackId: null, selectionRange: null }],
  });

  const stripped = stripTabHistory(tab);
  assert.equal('historyPast' in stripped, false);
  const restored = restoreTabFromStored(stripped);
  assert.equal(restored.title, 'Episode 1');
  assert.equal(restored.playhead, 2.25);
  assert.equal(restored.tracks[0].bassDb, 4);
  assert.deepEqual(restored.historyPast, []);

  // Clone with fresh IDs avoids collisions with open tabs
  const cloned = cloneTabWithFreshIds(stripped, { savedProjectId: 'proj_1' });
  assert.notEqual(cloned.tab.id, tab.id);
  assert.notEqual(cloned.tab.tracks[0].id, 't_orig');
  assert.equal(cloned.tab.clips[0].trackId, cloned.tab.tracks[0].id);
  assert.equal(cloned.tab.selectedTrackId, cloned.tab.tracks[0].id);
  assert.equal(cloned.tab.selectedClipId, cloned.tab.clips[0].id);
  assert.equal(cloned.trackIdMap.get('t_orig'), cloned.tab.tracks[0].id);

  // Recent list upserts newest first and deduplicates by id
  const r1: RecentProjectRecord = {
    id: 'p1',
    title: 'First',
    updatedAt: 100,
    trackCount: 1,
    clipCount: 1,
    totalDuration: 5,
    tab: stripped,
  };
  const r2: RecentProjectRecord = { ...r1, id: 'p2', title: 'Second', updatedAt: 200 };
  const r1Updated: RecentProjectRecord = { ...r1, title: 'First Edited', updatedAt: 300 };
  const merged = upsertRecentProjectRecord([r1, r2], r1Updated, 10);
  assert.deepEqual(merged.map((m) => m.id), ['p1', 'p2']);
  assert.equal(merged[0].title, 'First Edited');

  // Portable .dharmi project serialization round-trip
  const fakeBuffer: AudioBufferLike = {
    sampleRate: 44100,
    numberOfChannels: 1,
    length: 4,
    getChannelData: () => new Float32Array([0, 0.25, -0.25, 0.5]),
  };
  const serializedBuf = audioBufferToSerialized(fakeBuffer);
  assert.equal(serializedBuf.channels[0].length, 4);

  const bufMap = new Map<string, AudioBufferLike>([['t_orig', fakeBuffer]]);
  const portable = serializePortableProject(tab, bufMap, 'Episode Backup');
  const parsed = parsePortableProjectJson(JSON.stringify(portable));
  assert.equal(parsed.format, 'dharmi-edits-project');
  assert.equal(parsed.title, 'Episode Backup');
  assert.ok(parsed.wavFiles['t_orig'].length > 0);
});

test('horizontal scrollbar metrics, thumb drag, and track click compute exact left-to-right scroll offsets', () => {
  // Fitted to one screen -> full-width thumb, cannot scroll
  const fitted = computeHorizontalScrollbarMetrics(0, 1000, 1000, 900);
  assert.equal(fitted.canScroll, false);
  assert.equal(fitted.maxScroll, 0);
  assert.equal(fitted.thumbWidth, 900);
  assert.equal(fitted.thumbLeft, 0);

  // Zoomed in 4x -> proportional thumb and travel
  const zoomed = computeHorizontalScrollbarMetrics(1500, 1000, 4000, 1000, 36);
  assert.equal(zoomed.canScroll, true);
  assert.equal(zoomed.maxScroll, 3000);
  assert.equal(zoomed.thumbWidth, 250);
  assert.equal(zoomed.thumbLeft, 375);

  // Dragging thumb right +150px moves scrollLeft proportionally (+600 -> 2100) and clamps
  assert.equal(scrollbarDragToScrollLeft(1500, 150, 3000, 1000, 250), 2100);
  assert.equal(scrollbarDragToScrollLeft(1500, 9999, 3000, 1000, 250), 3000);
  assert.equal(scrollbarDragToScrollLeft(200, -9999, 3000, 1000, 250), 0);

  // Clicking center of track centers thumb -> midpoint scrollLeft
  assert.equal(scrollbarTrackClickToScrollLeft(500, 3000, 1000, 250), 1500);
  assert.equal(scrollbarTrackClickToScrollLeft(0, 3000, 1000, 250), 0);
  assert.equal(scrollbarTrackClickToScrollLeft(1000, 3000, 1000, 250), 3000);

  // Clicking timeline ruler/lane when horizontally scrolled must not double-count scrollLeft
  // Suppose lane rail is 280px wide, scrollLeft = 600px -> getBoundingClientRect().left = 280 - 600 = -320.
  // unscrolledLeft = -320 + 600 = 280. Clicking at clientX = 380 at 100 px/s must land on (380 - 280 + 600) / 100 = 7.0s.
  const rectLeftWhenScrolled = -320;
  const scrollLeft = 600;
  const unscrolledLeft = rectLeftWhenScrolled + scrollLeft;
  assert.equal(computeTimelinePointerTime(380, unscrolledLeft, scrollLeft, 100), 7);
  assert.equal(computeTimelinePointerTime(280, unscrolledLeft, 0, 100), 0);

  // Track boundary clamping
  assert.equal(clampTrackRailWidth(60), 110);
  assert.equal(clampTrackRailWidth(500), 380);
  assert.equal(clampTrackRailWidth(205.6), 206);
  assert.equal(clampTrackRailWidth(Number.NaN), 280);

  assert.equal(clampTrackLaneHeight(18), 36);
  assert.equal(clampTrackLaneHeight(180), 110);
  assert.equal(clampTrackLaneHeight(44.2), 44);
  assert.equal(clampTrackLaneHeight(Number.NaN), 56);
});

test('per-clip FX, mute, and range cuts affect ONLY the targeted clip and leave sibling clips untouched', () => {
  const track = makeTrack('t1', 'Song', { volume: 0.85, bassDb: 0, trebleDb: 0, pitchSemitones: 0 });
  const initialClip = makeClip('c1', 't1', 'Song', 0, 10, 0);

  // Split Song into Part (1) and Part (2)
  const splitRes = splitClipAtTime([initialClip], 'c1', 4, 'Song', 'c2');
  assert.equal(splitRes.clips.length, 2);

  // Edit ONLY Part (2) with higher volume, bass boost, pitch shift, and later mute
  const editedClips = splitRes.clips.map((c) =>
    c.id === 'c2' ? { ...c, volume: 1.5, bassDb: 6, pitchSemitones: 3 } : c,
  );
  const leftClip = editedClips[0];
  const rightClip = editedClips[1];

  // Part (1) stays completely untouched at parent track defaults
  assert.equal(hasClipFxOverrides(leftClip), false);
  assert.equal(formatClipFxSummary(leftClip, track), null);
  assert.deepEqual(resolveClipAudioSettings(leftClip, track), {
    muted: false,
    volume: 0.85,
    bassDb: 0,
    trebleDb: 0,
    pitchSemitones: 0,
    speed: 1,
  });

  // Part (2) resolves its own independent FX
  assert.equal(hasClipFxOverrides(rightClip), true);
  assert.equal(formatClipFxSummary(rightClip, track), '150% · Bass +6dB · +3st');
  assert.deepEqual(resolveClipAudioSettings(rightClip, track), {
    muted: false,
    volume: 1.5,
    bassDb: 6,
    trebleDb: 0,
    pitchSemitones: 3,
    speed: 1,
  });

  // Splitting the customized Part (2) again preserves its clip-level FX on both sub-parts
  const subSplit = splitClipAtTime(editedClips, 'c2', 7, 'Song', 'c3');
  assert.equal(subSplit.clips.length, 3);
  assert.equal(subSplit.clips[1].volume, 1.5);
  assert.equal(subSplit.clips[2].bassDb, 6);
  assert.equal(subSplit.clips[0].volume, undefined);

  // buildSequentialPlan uses independent FX per clip and skips only muted clips
  const withMutedRight = editedClips.map((c) => (c.id === 'c2' ? { ...c, muted: true } : c));
  const seqMuted = buildSequentialPlan([track], withMutedRight, 0, 0);
  assert.equal(seqMuted.segments.length, 1);
  assert.equal(seqMuted.segments[0].clipId, 'c1');
  assert.equal(seqMuted.segments[0].volume, 0.85);

  const seqUnmuted = buildSequentialPlan([track], editedClips, 0, 0);
  assert.equal(seqUnmuted.segments.length, 2);
  assert.equal(seqUnmuted.segments[0].volume, 0.85);
  assert.equal(seqUnmuted.segments[0].bassDb, 0);
  assert.equal(seqUnmuted.segments[1].volume, 1.5);
  assert.equal(seqUnmuted.segments[1].bassDb, 6);
  assert.equal(seqUnmuted.segments[1].pitchSemitones, 3);

  // Scoped range cut modifies ONLY targetClipId, leaving other tracks/clips intact
  const track2 = makeTrack('t2', 'Beat');
  const multiClips = [
    makeClip('c1', 't1', 'Song (1)', 0, 4, 0),
    makeClip('c2', 't1', 'Song (2)', 4, 6, 4),
    makeClip('t2_c', 't2', 'Beat', 0, 10, 0),
  ];
  const scopedCut = removeRangeFromClips(multiClips, [track, track2], 5, 7, true, 'c2');
  const beatClip = scopedCut.find((c) => c.id === 't2_c');
  assert.equal(beatClip?.duration, 10);
  assert.equal(scopedCut.filter((c) => c.trackId === 't1').length, 3);
});

test('export progress calculation and animated track drag offsets behave accurately', () => {
  assert.equal(computeExportProgressPercent(50, 0, 1), 50);
  assert.equal(computeExportProgressPercent(-12, 0, 1), 0);
  assert.equal(computeExportProgressPercent(140, 0, 1), 100);
  assert.equal(computeExportProgressPercent(50, 1, 4), 38);
  assert.equal(computeExportProgressPercent(100, 3, 4), 100);

  // Dragging row index 2 up by 112px with laneHeight=56 targets row 0
  const laneH = 56;
  const targetUp = computeTrackDragTargetIndex(2, -110, laneH, 5);
  assert.equal(targetUp, 0);
  assert.equal(computeTrackDragOffsetPx(2, 2, targetUp, -110, laneH, 5), -110);
  // Rows 0 and 1 slide down (+56px), rows 3 and 4 stay put (0)
  assert.equal(computeTrackDragOffsetPx(0, 2, targetUp, -110, laneH, 5), 56);
  assert.equal(computeTrackDragOffsetPx(1, 2, targetUp, -110, laneH, 5), 56);
  assert.equal(computeTrackDragOffsetPx(3, 2, targetUp, -110, laneH, 5), 0);

  // Dragging row 0 down past bottom clamps to bounds
  const targetDown = computeTrackDragTargetIndex(0, 900, laneH, 4);
  assert.equal(targetDown, 3);
  assert.equal(computeTrackDragOffsetPx(0, 0, targetDown, 900, laneH, 4), 168);
  assert.equal(computeTrackDragOffsetPx(1, 0, targetDown, 900, laneH, 4), -56);
  assert.equal(computeTrackDragOffsetPx(3, 0, targetDown, 900, laneH, 4), -56);
});

test('createEmptyTrack, cross-track moveClip, and sourceId buffer preservation work end to end', () => {
  const track1 = makeTrack('t1', 'Intro Narration');
  const empty1 = createEmptyTrack([track1]);
  assert.equal(empty1.name, 'Empty Track 1');
  assert.equal(empty1.sourceDuration, 0);
  const empty2 = createEmptyTrack([track1, empty1]);
  assert.equal(empty2.name, 'Empty Track 2');

  // Drop index calculation clamps cleanly to track count
  assert.equal(computeClipDropTrackIndex(120, 100, 56, 3), 0);
  assert.equal(computeClipDropTrackIndex(170, 100, 56, 3), 1);
  assert.equal(computeClipDropTrackIndex(999, 100, 56, 3), 2);
  assert.equal(computeClipDropTrackIndex(10, 100, 56, 3), 0);

  // Move clip from track1 -> empty1 -> empty2 while preserving original sourceId 't1'
  const clip1 = makeClip('c1', 't1', 'Intro Narration', 1, 6, 0);
  const movedToEmpty1 = moveClip([clip1], 'c1', 2.5, [], 0, empty1.id);
  assert.equal(movedToEmpty1[0].trackId, empty1.id);
  assert.equal(movedToEmpty1[0].sourceId, 't1');
  assert.equal(getClipSourceId(movedToEmpty1[0]), 't1');
  assert.equal(movedToEmpty1[0].startTime, 2.5);

  const movedToEmpty2 = moveClip(movedToEmpty1, 'c1', 4.0, [], 0, empty2.id);
  assert.equal(movedToEmpty2[0].trackId, empty2.id);
  assert.equal(movedToEmpty2[0].sourceId, 't1');

  // Splitting a moved clip preserves its original descriptive label instead of 'Empty Track 2'
  const splitMoved = splitClipAtTime(movedToEmpty2, 'c1', 6.5, empty2.name, 'c2');
  assert.equal(splitMoved.rightClipId, 'c2');
  assert.equal(splitMoved.clips[0].label, 'Intro Narration (1)');
  assert.equal(splitMoved.clips[1].label, 'Intro Narration (2)');
  assert.equal(splitMoved.clips[1].sourceId, 't1');

  // Sequential plan uses sourceId for audio buffer lookup even if original track was removed
  const plan = buildSequentialPlan([empty2], splitMoved.clips, 0, 0);
  assert.equal(plan.segments.length, 2);
  assert.equal(plan.segments[0].trackId, empty2.id);
  assert.equal(plan.segments[0].sourceId, 't1');

  // Storage & tab cloning keep orphaned sourceId buffers alive when source track 't1' was deleted
  const tab = createWorkspaceTab('Moved Project', {
    id: 'tab_moved',
    tracks: [empty2],
    clips: splitMoved.clips,
  });
  const refs = collectReferencedTrackIds([tab]);
  assert.equal(refs.has(empty2.id), true);
  assert.equal(refs.has('t1'), true);

  const cloned = cloneTabWithFreshIds(stripTabHistory(tab));
  assert.notEqual(cloned.trackIdMap.get('t1'), undefined);
  assert.notEqual(cloned.trackIdMap.get('t1'), 't1');
  assert.equal(cloned.tab.clips[0].trackId, cloned.tab.tracks[0].id);
  assert.equal(cloned.tab.clips[0].sourceId, cloned.trackIdMap.get('t1'));

  const fakeBuffer: AudioBufferLike = {
    sampleRate: 44100,
    numberOfChannels: 1,
    length: 4,
    getChannelData: () => new Float32Array([0, 0.2, -0.2, 0.4]),
  };
  const portable = serializePortableProject(tab, new Map([['t1', fakeBuffer]]));
  assert.ok(portable.wavFiles['t1'].length > 0);

  const closed = closeTabInList(
    [createWorkspaceTab('Base', { id: 'tab_base' }), tab],
    'tab_moved',
    'tab_moved',
  );
  assert.equal(closed.removedTrackIds.includes(empty2.id), true);
  assert.equal(closed.removedTrackIds.includes('t1'), true);
});

test('stripLegacyDemoTracksFromTabs clears legacy 12 demo tracks while preserving user tracks', () => {
  const demoTrack = makeTrack('demo_t_abc_1', '01 Intro Narration');
  const userTrack = makeTrack('t_user_1', 'My Recording');
  const emptyTrack = createEmptyTrack([userTrack]);

  const demoClip = makeClip('demo_c_abc_1', 'demo_t_abc_1', '01 Intro Narration', 0, 6.5, 0);
  const movedDemoClip = makeClip('demo_c_abc_2', emptyTrack.id, '02 Warm Synth Pad', 1, 5, 0);
  movedDemoClip.sourceId = 'demo_t_abc_2';
  const userClip = makeClip('c_user_1', 't_user_1', 'My Recording', 0, 12, 0);

  const demoOnlyTab = stripTabHistory(
    createWorkspaceTab('Project 1', {
      id: 'tab_demo',
      tracks: [demoTrack],
      clips: [demoClip],
      selectedTrackId: demoTrack.id,
      selectedClipId: demoClip.id,
      playhead: 3.5,
    }),
  );

  const mixedTab = stripTabHistory(
    createWorkspaceTab('Project 2', {
      id: 'tab_mixed',
      tracks: [demoTrack, userTrack, emptyTrack],
      clips: [demoClip, movedDemoClip, userClip],
      selectedTrackId: userTrack.id,
      selectedClipId: userClip.id,
      playhead: 2.0,
    }),
  );

  const [cleanDemoOnly, cleanMixed] = stripLegacyDemoTracksFromTabs([demoOnlyTab, mixedTab]);

  assert.equal(cleanDemoOnly.tracks.length, 0);
  assert.equal(cleanDemoOnly.clips.length, 0);
  assert.equal(cleanDemoOnly.selectedTrackId, null);
  assert.equal(cleanDemoOnly.selectedClipId, null);
  assert.equal(cleanDemoOnly.playhead, 0);

  assert.deepEqual(cleanMixed.tracks.map((t) => t.id), ['t_user_1', emptyTrack.id]);
  assert.deepEqual(cleanMixed.clips.map((c) => c.id), ['c_user_1']);
  assert.equal(cleanMixed.selectedTrackId, 't_user_1');
  assert.equal(cleanMixed.selectedClipId, 'c_user_1');
});

test('audio speed scales clip duration, split, trim, range cut, and sequential plans accurately', () => {
  assert.equal(clampAudioSpeed(0.1), 0.25);
  assert.equal(clampAudioSpeed(5), 3);
  assert.equal(clampAudioSpeed(1.5), 1.5);
  assert.equal(formatAudioSpeed(1.5), '1.50x');

  const t1 = makeTrack('t1', 'Podcast');
  const t2 = makeTrack('t2', 'Music');
  const c1 = makeClip('c1', 't1', 'Podcast', 0, 10, 0);
  const c2 = makeClip('c2', 't1', 'Podcast (2)', 12, 10, 0);
  const c3 = makeClip('c3', 't2', 'Music', 0, 8, 0);

  // Per-clip speed: setting c1 to 2.0x halves its timeline duration to 5s without touching c2
  const updatedClips = updateClipSpeed([c1, c2, c3], [t1, t2], 'c1', 2.0);
  assert.equal(updatedClips[0].speed, 2.0);
  assert.equal(updatedClips[0].duration, 5.0);
  assert.equal(updatedClips[1].duration, 10.0);
  assert.equal(hasClipFxOverrides(updatedClips[0]), true);
  assert.equal(formatClipFxSummary(updatedClips[0], t1), '2x');

  // Splitting a 2.0x clip at 2.0s timeline time advances rightClip.sourceStart by 4.0s
  const splitFast = splitClipAtTime(updatedClips, 'c1', 2.0, t1.name, 'c1_r', t1.speed ?? 1);
  assert.equal(splitFast.rightClipId, 'c1_r');
  const left = splitFast.clips.find((c) => c.id === 'c1')!;
  const right = splitFast.clips.find((c) => c.id === 'c1_r')!;
  assert.equal(left.duration, 2.0);
  assert.equal(right.sourceStart, 4.0);
  assert.equal(right.duration, 3.0);

  // Trimming right edge at 2.0x respects remaining source duration / 2.0 (makeClip has sourceDuration = 12)
  const trimmedRight = trimClipEdge([right], 'c1_r', 'right', 99, 1);
  assert.equal(trimmedRight[0].duration, 4.0); // (12 - 4) / 2.0 = 4.0s max

  // Resetting per-clip FX restores duration back to parent track speed (1.0x -> 10s)
  const reset = resetClipFxWithSpeed(updatedClips, [t1, t2], 'c1');
  assert.equal(reset[0].speed, undefined);
  assert.equal(reset[0].duration, 10.0);

  // Track-level speed scales inheriting clips on that track, leaving overridden clips untouched
  const trackSpeedRes = updateTrackSpeed([t1, t2], updatedClips, 't1', 0.5);
  assert.equal(trackSpeedRes.tracks[0].speed, 0.5);
  assert.equal(formatTrackFxSummary(trackSpeedRes.tracks[0]), '0.5x');
  assert.equal(trackSpeedRes.clips.find((c) => c.id === 'c1')?.duration, 5.0); // keeps 2.0x override
  assert.equal(trackSpeedRes.clips.find((c) => c.id === 'c2')?.duration, 20.0); // scaled to 0.5x

  // Sequential plan includes resolved speed on each segment
  const plan = buildSequentialPlan(trackSpeedRes.tracks, trackSpeedRes.clips, 0, 0);
  assert.equal(plan.segments[0].speed, 2.0);
  assert.equal(plan.segments[1].speed, 0.5);
  assert.equal(plan.segments[2].speed, 1);
});


