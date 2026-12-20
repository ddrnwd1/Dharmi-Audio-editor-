import React, { useEffect, useRef, useState } from 'react';
import {
  Clock,
  Download,
  FolderOpen,
  PlusSquare,
  Save,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { RecentProjectRecord } from '../audio/projectStorage';
import { formatDurationShort } from '../audio/timelineEngine';

interface RecentProjectsModalProps {
  open: boolean;
  activeTabTitle: string;
  activeTabHasSavedId: boolean;
  hasTracksInActiveTab: boolean;
  recentProjects: readonly RecentProjectRecord[];
  busy: boolean;
  onClose: () => void;
  onSaveProject: (title: string, asNew: boolean) => void;
  onOpenRecent: (projectId: string, inNewTab: boolean) => void;
  onDeleteRecent: (projectId: string) => void;
  onExportProjectFile: (title: string) => void;
  onImportProjectFile: (file: File) => void;
}

function formatSavedDate(timestamp: number): string {
  const date = new Date(timestamp);
  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  const timeStr = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  if (sameDay) return `Today, ${timeStr}`;
  return `${date.toLocaleDateString([], { month: 'short', day: 'numeric' })}, ${timeStr}`;
}

export const RecentProjectsModal: React.FC<RecentProjectsModalProps> = ({
  open,
  activeTabTitle,
  activeTabHasSavedId,
  hasTracksInActiveTab,
  recentProjects,
  busy,
  onClose,
  onSaveProject,
  onOpenRecent,
  onDeleteRecent,
  onExportProjectFile,
  onImportProjectFile,
}) => {
  const [projectName, setProjectName] = useState(activeTabTitle);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setProjectName(activeTabTitle);
    }
  }, [open, activeTabTitle]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70"
      role="dialog"
      aria-modal="true"
      aria-labelledby="recent-projects-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl rounded-xl bg-panel border border-line-strong shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept=".dharmi,.json,application/json"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) {
              onImportProjectFile(file);
            }
            e.target.value = '';
          }}
        />

        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-line">
          <div>
            <h2 id="recent-projects-title" className="text-base font-semibold text-ink">
              Saved &amp; Recent Projects
            </h2>
            <p className="text-xs text-ink-muted mt-0.5">
              Active edits auto-save locally and reopen where you left off even after restarting your PC.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close recent projects dialog"
            className="p-1.5 rounded-md text-ink-muted hover:text-ink hover:bg-surface-hover transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5 max-h-[75vh] overflow-y-auto">
          {/* Save Current Work Section */}
          <section className="rounded-lg border border-line bg-canvas p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-secondary">
                Save Current Tab
              </h3>
              <button
                type="button"
                disabled={busy}
                onClick={() => fileInputRef.current?.click()}
                className="flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border border-line-strong text-ink-secondary hover:text-ink hover:bg-surface-hover disabled:opacity-40 transition-colors whitespace-nowrap"
              >
                <Upload className="w-3.5 h-3.5" />
                Open .dharmi File
              </button>
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={projectName}
                onChange={(e) => setProjectName(e.target.value)}
                aria-label="Project name"
                placeholder="Enter project name"
                className="flex-1 min-w-0 px-3 py-2 text-sm rounded-md bg-panel border border-line-strong text-ink focus:outline-none focus:border-accent"
              />
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={busy || !hasTracksInActiveTab}
                  onClick={() => onSaveProject(projectName, false)}
                  className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md bg-accent text-accent-ink hover:bg-accent-hover disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
                >
                  <Save className="w-3.5 h-3.5" />
                  {activeTabHasSavedId ? 'Update Saved' : 'Save to Recent'}
                </button>
                {activeTabHasSavedId && (
                  <button
                    type="button"
                    disabled={busy || !hasTracksInActiveTab}
                    onClick={() => onSaveProject(projectName, true)}
                    className="px-3 py-2 text-xs font-medium rounded-md border border-line-strong text-ink hover:bg-surface-hover disabled:opacity-40 transition-colors whitespace-nowrap"
                  >
                    Save as New
                  </button>
                )}
                <button
                  type="button"
                  disabled={busy || !hasTracksInActiveTab}
                  onClick={() => onExportProjectFile(projectName)}
                  title="Download a portable .dharmi backup file"
                  aria-label="Export .dharmi project file"
                  className="p-2 rounded-md border border-line-strong text-ink-secondary hover:text-ink hover:bg-surface-hover disabled:opacity-40 transition-colors"
                >
                  <Download className="w-4 h-4" />
                </button>
              </div>
            </div>
          </section>

          {/* Recent Projects List */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-secondary">
                Recent Projects ({recentProjects.length})
              </h3>
            </div>

            {recentProjects.length === 0 ? (
              <div className="rounded-lg border border-dashed border-line bg-canvas px-4 py-8 text-center">
                <Clock className="w-6 h-6 text-ink-subtle mx-auto mb-2" />
                <p className="text-sm text-ink-secondary">No saved projects yet</p>
                <p className="text-xs text-ink-muted mt-1">
                  Click Save above (or Ctrl+S) to keep named checkpoints here anytime.
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-line-subtle rounded-lg border border-line bg-canvas overflow-hidden">
                {recentProjects.map((proj) => (
                  <li
                    key={proj.id}
                    data-testid="recent-project-item"
                    data-project-title={proj.title}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 hover:bg-panel-alt transition-colors"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-ink truncate">
                        {proj.title}
                      </p>
                      <p className="text-[11px] font-mono tabular-nums text-ink-muted mt-0.5">
                        {proj.trackCount} {proj.trackCount === 1 ? 'track' : 'tracks'} · {formatDurationShort(proj.totalDuration)} · {formatSavedDate(proj.updatedAt)}
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onOpenRecent(proj.id, false)}
                        aria-label={`Open ${proj.title}`}
                        className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md bg-surface text-ink hover:bg-surface-hover disabled:opacity-40 transition-colors whitespace-nowrap"
                      >
                        <FolderOpen className="w-3.5 h-3.5 text-accent" />
                        Open
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onOpenRecent(proj.id, true)}
                        aria-label={`Open ${proj.title} in new tab`}
                        title="Open in a new tab"
                        className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border border-line-strong text-ink-secondary hover:text-ink hover:bg-surface-hover disabled:opacity-40 transition-colors whitespace-nowrap"
                      >
                        <PlusSquare className="w-3.5 h-3.5" />
                        New Tab
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onDeleteRecent(proj.id)}
                        aria-label={`Delete ${proj.title} from recent`}
                        title="Remove from recent"
                        className="p-1.5 rounded-md text-ink-muted hover:text-danger hover:bg-surface-hover disabled:opacity-40 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <div className="flex justify-end px-5 py-3 bg-panel-alt border-t border-line">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 text-xs font-semibold rounded-md border border-line-strong text-ink hover:bg-surface-hover transition-colors"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
