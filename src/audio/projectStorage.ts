import { generateTabId } from './tabEngine';
import {
  calculateTotalDuration,
  encodeWav16Bit,
  generateClipId,
  generateTrackId,
  getClipSourceId,
} from './timelineEngine';
import type { AudioClip, Track, WorkspaceTab } from './types';

export interface AudioBufferLike {
  sampleRate: number;
  numberOfChannels: number;
  length: number;
  getChannelData: (channel: number) => Float32Array;
}

export interface SerializedAudioBuffer {
  sampleRate: number;
  numberOfChannels: number;
  length: number;
  channels: Float32Array[];
}

export type StoredTabState = Omit<WorkspaceTab, 'historyPast' | 'historyFuture'>;

export interface WorkspaceSessionRecord {
  id: 'current';
  version: 1;
  updatedAt: number;
  activeTabId: string;
  tabs: StoredTabState[];
}

export interface RecentProjectRecord {
  id: string;
  title: string;
  updatedAt: number;
  trackCount: number;
  clipCount: number;
  totalDuration: number;
  tab: StoredTabState;
}

export interface PortableDharmiProject {
  format: 'dharmi-edits-project';
  version: 1;
  title: string;
  savedAt: number;
  tab: StoredTabState;
  wavFiles: Record<string, string>; // trackId -> base64 WAV
}

const DB_NAME = 'dharmi-edits-db';
const DB_VERSION = 1;
const STORE_SESSION = 'session';
const STORE_BUFFERS = 'buffers';
const STORE_RECENTS = 'recentProjects';
const MAX_RECENT_PROJECTS = 25;

let projectUid = 0;

export function generateProjectId(): string {
  projectUid += 1;
  return `proj_${Date.now().toString(36)}_${projectUid}`;
}

export function stripTabHistory(tab: WorkspaceTab): StoredTabState {
  const { historyPast: _past, historyFuture: _future, ...rest } = tab;
  return {
    ...rest,
    tracks: rest.tracks.map((t) => ({ ...t })),
    clips: rest.clips.map((c) => ({ ...c })),
    selectionRange: rest.selectionRange ? { ...rest.selectionRange } : null,
  };
}

export function restoreTabFromStored(stored: StoredTabState): WorkspaceTab {
  return {
    ...stored,
    tracks: stored.tracks.map((t) => ({ ...t })),
    clips: stored.clips.map((c) => ({ ...c })),
    selectionRange: stored.selectionRange ? { ...stored.selectionRange } : null,
    historyPast: [],
    historyFuture: [],
  };
}

export function isLegacyDemoTrackId(id: string | null | undefined): boolean {
  return typeof id === 'string' && id.startsWith('demo_t_');
}

export function isLegacyDemoClipId(id: string | null | undefined): boolean {
  return typeof id === 'string' && id.startsWith('demo_c_');
}

/**
 * Remove legacy auto-seeded 12 demo tracks/clips from previously persisted workspace tabs
 * while keeping user-imported audio tracks and empty tracks intact.
 */
export function stripLegacyDemoTracksFromTabs(tabs: readonly StoredTabState[]): StoredTabState[] {
  return tabs.map((tab) => {
    const tracks = tab.tracks.filter((t) => !isLegacyDemoTrackId(t.id));
    const remainingTrackIds = new Set(tracks.map((t) => t.id));
    const clips = tab.clips.filter((c) => {
      if (isLegacyDemoClipId(c.id)) return false;
      if (isLegacyDemoTrackId(c.trackId)) return false;
      if (isLegacyDemoTrackId(getClipSourceId(c))) return false;
      return remainingTrackIds.has(c.trackId);
    });
    const remainingClipIds = new Set(clips.map((c) => c.id));
    return {
      ...tab,
      tracks,
      clips,
      selectedTrackId:
        tab.selectedTrackId && remainingTrackIds.has(tab.selectedTrackId) ? tab.selectedTrackId : null,
      selectedClipId:
        tab.selectedClipId && remainingClipIds.has(tab.selectedClipId) ? tab.selectedClipId : null,
      playhead: tracks.length === 0 ? 0 : tab.playhead,
      selectionRange: tracks.length === 0 ? null : tab.selectionRange,
    };
  });
}

export function collectReferencedTrackIds(
  tabs: readonly Pick<StoredTabState, 'tracks' | 'clips'>[],
): Set<string> {
  const ids = new Set<string>();
  for (const tab of tabs) {
    for (const track of tab.tracks) {
      ids.add(track.id);
    }
    for (const clip of tab.clips ?? []) {
      ids.add(getClipSourceId(clip));
    }
  }
  return ids;
}

export function audioBufferToSerialized(buf: AudioBufferLike): SerializedAudioBuffer {
  const channels: Float32Array[] = [];
  for (let ch = 0; ch < buf.numberOfChannels; ch++) {
    channels.push(new Float32Array(buf.getChannelData(ch)));
  }
  return {
    sampleRate: buf.sampleRate,
    numberOfChannels: buf.numberOfChannels,
    length: buf.length,
    channels,
  };
}

export function serializedToAudioBuffer(
  data: SerializedAudioBuffer,
  createCtx?: () => { createBuffer: (channels: number, length: number, sampleRate: number) => AudioBuffer },
): AudioBuffer {
  const numCh = Math.max(1, data.numberOfChannels || data.channels.length || 1);
  const length = Math.max(1, data.length || data.channels[0]?.length || 1);
  const rate = data.sampleRate || 44100;
  const buf =
    typeof AudioBuffer !== 'undefined'
      ? new AudioBuffer({ length, numberOfChannels: numCh, sampleRate: rate })
      : createCtx!().createBuffer(numCh, length, rate);
  for (let ch = 0; ch < numCh; ch++) {
    const src = data.channels[ch] ?? data.channels[0];
    if (src) {
      buf.copyToChannel(new Float32Array(src), ch);
    }
  }
  return buf;
}

/**
 * Clone a stored tab with fresh tab/track/clip IDs so opening a recent project
 * never collides with track IDs already open in other tabs.
 */
export function cloneTabWithFreshIds(
  source: StoredTabState,
  options?: { titleOverride?: string; savedProjectId?: string; tabIdOverride?: string },
): { tab: WorkspaceTab; trackIdMap: Map<string, string> } {
  const trackIdMap = new Map<string, string>();
  const clipIdMap = new Map<string, string>();

  const newTracks: Track[] = source.tracks.map((t) => {
    const nextId = generateTrackId('t');
    trackIdMap.set(t.id, nextId);
    return { ...t, id: nextId };
  });

  const newClips: AudioClip[] = source.clips.map((c) => {
    const nextId = generateClipId('c');
    clipIdMap.set(c.id, nextId);
    const oldSourceId = c.sourceId;
    if (oldSourceId && !trackIdMap.has(oldSourceId)) {
      trackIdMap.set(oldSourceId, generateTrackId('src'));
    }
    return {
      ...c,
      id: nextId,
      trackId: trackIdMap.get(c.trackId) ?? c.trackId,
      sourceId: oldSourceId ? (trackIdMap.get(oldSourceId) ?? oldSourceId) : undefined,
    };
  });

  const nextTab: WorkspaceTab = {
    ...source,
    id: options?.tabIdOverride ?? generateTabId(),
    title: options?.titleOverride?.trim() || source.title,
    savedProjectId: options?.savedProjectId ?? source.savedProjectId,
    tracks: newTracks,
    clips: newClips,
    selectedTrackId: source.selectedTrackId ? trackIdMap.get(source.selectedTrackId) ?? null : null,
    selectedClipId: source.selectedClipId ? clipIdMap.get(source.selectedClipId) ?? null : null,
    selectionRange: source.selectionRange ? { ...source.selectionRange } : null,
    historyPast: [],
    historyFuture: [],
  };

  return { tab: nextTab, trackIdMap };
}

export function upsertRecentProjectRecord(
  list: readonly RecentProjectRecord[],
  record: RecentProjectRecord,
  maxItems = MAX_RECENT_PROJECTS,
): RecentProjectRecord[] {
  const filtered = list.filter((item) => item.id !== record.id);
  const next = [record, ...filtered].sort((a, b) => b.updatedAt - a.updatedAt);
  return next.slice(0, maxItems);
}

export function uint8ArrayToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function serializePortableProject(
  tab: WorkspaceTab,
  buffersMap: Map<string, AudioBufferLike>,
  titleOverride?: string,
): PortableDharmiProject {
  const cleanTitle = titleOverride?.trim() || tab.title;
  const wavFiles: Record<string, string> = {};
  for (const bufferId of collectReferencedTrackIds([tab])) {
    const buf = buffersMap.get(bufferId);
    if (!buf) continue;
    const channels: Float32Array[] = [];
    for (let ch = 0; ch < buf.numberOfChannels; ch++) {
      channels.push(buf.getChannelData(ch));
    }
    const wavBytes = encodeWav16Bit(channels, buf.sampleRate);
    wavFiles[bufferId] = uint8ArrayToBase64(wavBytes);
  }
  return {
    format: 'dharmi-edits-project',
    version: 1,
    title: cleanTitle,
    savedAt: Date.now(),
    tab: { ...stripTabHistory(tab), title: cleanTitle },
    wavFiles,
  };
}

export function parsePortableProjectJson(rawJson: string): PortableDharmiProject {
  const parsed = JSON.parse(rawJson) as Partial<PortableDharmiProject>;
  if (
    !parsed ||
    parsed.format !== 'dharmi-edits-project' ||
    !parsed.tab ||
    !Array.isArray(parsed.tab.tracks) ||
    !Array.isArray(parsed.tab.clips) ||
    !parsed.wavFiles ||
    typeof parsed.wavFiles !== 'object'
  ) {
    throw new Error('Invalid Dharmi Audio Editor project file.');
  }
  return parsed as PortableDharmiProject;
}

// =============================================================================
// Browser IndexedDB Storage Layer
// =============================================================================

let dbPromise: Promise<IDBDatabase> | null = null;
const persistedBufferKeys = new Set<string>();

function openProjectDb(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('IndexedDB is unavailable in this environment.'));
  }
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_SESSION)) {
        db.createObjectStore(STORE_SESSION, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_BUFFERS)) {
        db.createObjectStore(STORE_BUFFERS);
      }
      if (!db.objectStoreNames.contains(STORE_RECENTS)) {
        db.createObjectStore(STORE_RECENTS, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      dbPromise = null;
      reject(req.error ?? new Error('Failed to open local project database.'));
    };
  });
  return dbPromise;
}

function idbRequest<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed.'));
  });
}

function idbTransactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed.'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted.'));
  });
}

/** Persist any missing audio buffers referenced by `trackIds` into IndexedDB */
async function ensureTrackBuffersStored(
  db: IDBDatabase,
  trackIds: Iterable<string>,
  buffersMap: Map<string, AudioBufferLike>,
): Promise<void> {
  const toWrite: Array<[string, SerializedAudioBuffer]> = [];
  for (const id of trackIds) {
    if (persistedBufferKeys.has(id)) continue;
    const buf = buffersMap.get(id);
    if (!buf) continue;
    toWrite.push([id, audioBufferToSerialized(buf)]);
  }
  if (toWrite.length === 0) return;

  const tx = db.transaction(STORE_BUFFERS, 'readwrite');
  const store = tx.objectStore(STORE_BUFFERS);
  for (const [id, payload] of toWrite) {
    store.put(payload, id);
  }
  await idbTransactionDone(tx);
  for (const [id] of toWrite) {
    persistedBufferKeys.add(id);
  }
}

export async function saveWorkspaceSession(
  tabs: readonly WorkspaceTab[],
  activeTabId: string,
  buffersMap: Map<string, AudioBufferLike>,
): Promise<void> {
  try {
    const db = await openProjectDb();
    const storedTabs = tabs.map(stripTabHistory);
    const referenced = collectReferencedTrackIds(storedTabs);
    await ensureTrackBuffersStored(db, referenced, buffersMap);

    const record: WorkspaceSessionRecord = {
      id: 'current',
      version: 1,
      updatedAt: Date.now(),
      activeTabId,
      tabs: storedTabs,
    };
    const tx = db.transaction(STORE_SESSION, 'readwrite');
    tx.objectStore(STORE_SESSION).put(record);
    await idbTransactionDone(tx);
  } catch {
    // Graceful degradation if storage quota or private-mode restriction blocks IndexedDB
  }
}

export async function loadAudioBuffersByIds(
  trackIds: Iterable<string>,
): Promise<Map<string, SerializedAudioBuffer>> {
  const result = new Map<string, SerializedAudioBuffer>();
  const ids = Array.from(new Set(trackIds));
  if (ids.length === 0) return result;

  const db = await openProjectDb();
  const tx = db.transaction(STORE_BUFFERS, 'readonly');
  const store = tx.objectStore(STORE_BUFFERS);
  await Promise.all(
    ids.map(async (id) => {
      const val = (await idbRequest(store.get(id))) as SerializedAudioBuffer | undefined;
      if (val && Array.isArray(val.channels) && val.channels.length > 0) {
        result.set(id, val);
        persistedBufferKeys.add(id);
      }
    }),
  );
  return result;
}

export async function loadWorkspaceSession(): Promise<{
  session: WorkspaceSessionRecord;
  buffers: Map<string, SerializedAudioBuffer>;
} | null> {
  try {
    const db = await openProjectDb();
    const tx = db.transaction(STORE_SESSION, 'readonly');
    const record = (await idbRequest(
      tx.objectStore(STORE_SESSION).get('current'),
    )) as WorkspaceSessionRecord | undefined;

    if (!record || !Array.isArray(record.tabs) || record.tabs.length === 0) {
      return null;
    }

    const referenced = collectReferencedTrackIds(record.tabs);
    const buffers = await loadAudioBuffersByIds(referenced);
    return { session: record, buffers };
  } catch {
    return null;
  }
}

export async function listRecentProjects(): Promise<RecentProjectRecord[]> {
  try {
    const db = await openProjectDb();
    const tx = db.transaction(STORE_RECENTS, 'readonly');
    const all = (await idbRequest(
      tx.objectStore(STORE_RECENTS).getAll(),
    )) as RecentProjectRecord[];
    return (all ?? []).sort((a, b) => b.updatedAt - a.updatedAt);
  } catch {
    return [];
  }
}

export async function saveRecentProject(
  tab: WorkspaceTab,
  buffersMap: Map<string, AudioBufferLike>,
  options?: { title?: string; asNew?: boolean },
): Promise<RecentProjectRecord> {
  const db = await openProjectDb();
  const projectId = options?.asNew || !tab.savedProjectId ? generateProjectId() : tab.savedProjectId;
  const cleanTitle = options?.title?.trim() || tab.title;

  const storedTab: StoredTabState = {
    ...stripTabHistory(tab),
    title: cleanTitle,
    savedProjectId: projectId,
  };

  await ensureTrackBuffersStored(db, collectReferencedTrackIds([storedTab]), buffersMap);

  const record: RecentProjectRecord = {
    id: projectId,
    title: cleanTitle,
    updatedAt: Date.now(),
    trackCount: storedTab.tracks.length,
    clipCount: storedTab.clips.length,
    totalDuration: calculateTotalDuration(storedTab.clips),
    tab: storedTab,
  };

  const existing = await listRecentProjects();
  const nextList = upsertRecentProjectRecord(existing, record, MAX_RECENT_PROJECTS);
  const keepIds = new Set(nextList.map((r) => r.id));

  const tx = db.transaction(STORE_RECENTS, 'readwrite');
  const store = tx.objectStore(STORE_RECENTS);
  store.put(record);
  for (const old of existing) {
    if (!keepIds.has(old.id)) {
      store.delete(old.id);
    }
  }
  await idbTransactionDone(tx);
  void pruneUnusedAudioBuffers();
  return record;
}

export async function loadRecentProjectWithBuffers(projectId: string): Promise<{
  project: RecentProjectRecord;
  buffers: Map<string, SerializedAudioBuffer>;
} | null> {
  const db = await openProjectDb();
  const tx = db.transaction(STORE_RECENTS, 'readonly');
  const project = (await idbRequest(
    tx.objectStore(STORE_RECENTS).get(projectId),
  )) as RecentProjectRecord | undefined;
  if (!project) return null;
  const buffers = await loadAudioBuffersByIds(collectReferencedTrackIds([project.tab]));
  return { project, buffers };
}

export async function deleteRecentProject(projectId: string): Promise<void> {
  const db = await openProjectDb();
  const tx = db.transaction(STORE_RECENTS, 'readwrite');
  tx.objectStore(STORE_RECENTS).delete(projectId);
  await idbTransactionDone(tx);
  await pruneUnusedAudioBuffers();
}

export async function pruneUnusedAudioBuffers(): Promise<void> {
  try {
    const db = await openProjectDb();
    const keepIds = new Set<string>();

    const sessionTx = db.transaction(STORE_SESSION, 'readonly');
    const session = (await idbRequest(
      sessionTx.objectStore(STORE_SESSION).get('current'),
    )) as WorkspaceSessionRecord | undefined;
    if (session?.tabs) {
      for (const id of collectReferencedTrackIds(session.tabs)) {
        keepIds.add(id);
      }
    }

    const recents = await listRecentProjects();
    for (const proj of recents) {
      for (const id of collectReferencedTrackIds([proj.tab])) {
        keepIds.add(id);
      }
    }

    const bufTx = db.transaction(STORE_BUFFERS, 'readwrite');
    const bufStore = bufTx.objectStore(STORE_BUFFERS);
    const allKeys = (await idbRequest(bufStore.getAllKeys())) as IDBValidKey[];
    for (const key of allKeys) {
      const strKey = String(key);
      if (!keepIds.has(strKey)) {
        bufStore.delete(key);
        persistedBufferKeys.delete(strKey);
      }
    }
    await idbTransactionDone(bufTx);
  } catch {
    // Best-effort cleanup
  }
}
