import type { WorkspaceTab } from './types';

let tabUid = 0;

export function generateTabId(): string {
  tabUid += 1;
  return `tab_${Date.now().toString(36)}_${tabUid}`;
}

export function createWorkspaceTab(
  title: string,
  overrides: Partial<WorkspaceTab> = {},
): WorkspaceTab {
  return {
    id: overrides.id ?? generateTabId(),
    title,
    tracks: [],
    clips: [],
    selectedClipId: null,
    selectedTrackId: null,
    selectionRange: null,
    playhead: 0,
    pixelsPerSecond: 56,
    activeTool: 'select',
    mergeMode: 'mix',
    snapEnabled: true,
    rippleCut: true,
    historyPast: [],
    historyFuture: [],
    ...overrides,
  };
}

export function nextTabTitle(tabs: readonly WorkspaceTab[], prefix = 'Project'): string {
  const existing = new Set(tabs.map((t) => t.title.toLowerCase()));
  let n = tabs.length + 1;
  while (existing.has(`${prefix} ${n}`.toLowerCase())) {
    n += 1;
  }
  return `${prefix} ${n}`;
}

export function renameTabInList(
  tabs: readonly WorkspaceTab[],
  tabId: string,
  newTitle: string,
): WorkspaceTab[] {
  const trimmed = newTitle.trim();
  if (!trimmed) return [...tabs];
  return tabs.map((t) => (t.id === tabId ? { ...t, title: trimmed } : t));
}

export function closeTabInList(
  tabs: readonly WorkspaceTab[],
  activeTabId: string,
  targetTabId: string,
): { tabs: WorkspaceTab[]; activeTabId: string; removedTrackIds: string[] } {
  if (tabs.length <= 1) {
    return { tabs: [...tabs], activeTabId, removedTrackIds: [] };
  }
  const idx = tabs.findIndex((t) => t.id === targetTabId);
  if (idx === -1) {
    return { tabs: [...tabs], activeTabId, removedTrackIds: [] };
  }

  const target = tabs[idx];
  const removedIdSet = new Set<string>(target.tracks.map((tr) => tr.id));
  for (const clip of target.clips) {
    if (clip.sourceId) removedIdSet.add(clip.sourceId);
  }
  const removedTrackIds = Array.from(removedIdSet);
  const nextTabs = tabs.filter((t) => t.id !== targetTabId);

  let nextActiveId = activeTabId;
  if (activeTabId === targetTabId) {
    const fallback = nextTabs[Math.min(idx, nextTabs.length - 1)];
    nextActiveId = fallback.id;
  }

  return {
    tabs: nextTabs,
    activeTabId: nextActiveId,
    removedTrackIds,
  };
}
