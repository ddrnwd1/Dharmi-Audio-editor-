import React, { useState } from 'react';
import { Plus, X } from 'lucide-react';
import type { WorkspaceTab } from '../audio/types';

interface TabBarProps {
  tabs: readonly WorkspaceTab[];
  activeTabId: string;
  onSelectTab: (tabId: string) => void;
  onNewTab: () => void;
  onCloseTab: (tabId: string) => void;
  onRenameTab: (tabId: string, newTitle: string) => void;
}

export const TabBar: React.FC<TabBarProps> = ({
  tabs,
  activeTabId,
  onSelectTab,
  onNewTab,
  onCloseTab,
  onRenameTab,
}) => {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState('');

  const commitRename = () => {
    if (editingId && draft.trim()) {
      onRenameTab(editingId, draft.trim());
    }
    setEditingId(null);
  };

  return (
    <div
      data-testid="workspace-tab-bar"
      role="tablist"
      aria-label="Audio project tabs"
      className="flex items-stretch h-9 px-2 sm:px-4 bg-canvas-alt border-b border-line overflow-x-auto shrink-0 select-none"
    >
      <div className="flex items-stretch min-w-0">
        {tabs.map((tab) => {
          const isActive = tab.id === activeTabId;
          const isEditing = editingId === tab.id;
          return (
            <div
              key={tab.id}
              role="tab"
              aria-selected={isActive}
              data-testid="workspace-tab"
              data-tab-title={tab.title}
              onClick={() => onSelectTab(tab.id)}
              onDoubleClick={() => {
                setEditingId(tab.id);
                setDraft(tab.title);
              }}
              title={`${tab.title} — ${tab.tracks.length} tracks (double-click to rename)`}
              className={`group relative flex items-center gap-2 px-3 min-w-[116px] max-w-[200px] border-r border-line-subtle text-xs cursor-pointer transition-colors ${
                isActive
                  ? 'bg-panel text-ink border-t-2 border-t-accent'
                  : 'bg-canvas-alt text-ink-muted hover:text-ink hover:bg-panel-alt border-t-2 border-t-transparent'
              }`}
            >
              {isEditing ? (
                <input
                  type="text"
                  value={draft}
                  autoFocus
                  aria-label={`Rename tab ${tab.title}`}
                  onChange={(e) => setDraft(e.target.value)}
                  onBlur={commitRename}
                  onClick={(e) => e.stopPropagation()}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') commitRename();
                    if (e.key === 'Escape') setEditingId(null);
                  }}
                  className="w-full px-1 py-0.5 text-xs bg-canvas border border-accent rounded text-ink"
                />
              ) : (
                <>
                  <span className="truncate font-medium">{tab.title}</span>
                  <span className="text-[10px] font-mono tabular-nums text-ink-subtle shrink-0">
                    {tab.tracks.length}
                  </span>
                </>
              )}

              {tabs.length > 1 && !isEditing && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onCloseTab(tab.id);
                  }}
                  aria-label={`Close ${tab.title}`}
                  className="p-0.5 rounded text-ink-subtle hover:text-ink hover:bg-surface-hover opacity-70 group-hover:opacity-100 transition-opacity shrink-0"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          );
        })}
      </div>

      <button
        type="button"
        data-testid="new-tab-button"
        onClick={onNewTab}
        title="Open a new editing tab (Alt+T)"
        aria-label="New Tab"
        className="flex items-center gap-1 px-2.5 text-xs font-medium text-accent hover:text-accent-hover hover:bg-panel transition-colors whitespace-nowrap shrink-0"
      >
        <Plus className="w-3.5 h-3.5" />
        <span>New Tab</span>
      </button>
    </div>
  );
};
