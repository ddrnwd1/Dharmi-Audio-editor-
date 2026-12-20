import React, { useEffect } from 'react';
import {
  AlertCircle,
  ArrowUpCircle,
  CheckCircle2,
  Download,
  RefreshCw,
  Search,
  ShieldCheck,
  Wifi,
  WifiOff,
  X,
  Zap,
} from 'lucide-react';
import {
  CURRENT_APP_VERSION,
  type UpdateCheckResult,
  type UpdateFlashProgress,
  type UpdateFlowPhase,
} from '../audio/appUpdates';

interface AppUpdateModalProps {
  open: boolean;
  phase: UpdateFlowPhase;
  connectedToInternet: boolean | null;
  flashProgress: UpdateFlashProgress | null;
  flashError: string | null;
  result: UpdateCheckResult | null;
  onCheckNow: () => void;
  onFlashUpdate: () => void;
  onClose: () => void;
}

function formatCheckedTime(iso?: string): string {
  if (!iso) return 'Just now';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Just now';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

type StepState = 'pending' | 'active' | 'done' | 'error';

function computeStepStates(phase: UpdateFlowPhase): {
  internet: StepState;
  search: StepState;
  flash: StepState;
} {
  switch (phase) {
    case 'idle':
    case 'connecting':
      return { internet: 'active', search: 'pending', flash: 'pending' };
    case 'connected':
      return { internet: 'done', search: 'pending', flash: 'pending' };
    case 'searching':
      return { internet: 'done', search: 'active', flash: 'pending' };
    case 'update-found':
      return { internet: 'done', search: 'done', flash: 'active' };
    case 'flashing':
      return { internet: 'done', search: 'done', flash: 'active' };
    case 'flashed':
    case 'no-update':
      return { internet: 'done', search: 'done', flash: 'done' };
    case 'offline':
      return { internet: 'error', search: 'pending', flash: 'pending' };
    case 'error':
      return { internet: 'done', search: 'error', flash: 'pending' };
  }
}

export const AppUpdateModal: React.FC<AppUpdateModalProps> = ({
  open,
  phase,
  connectedToInternet,
  flashProgress,
  flashError,
  result,
  onCheckNow,
  onFlashUpdate,
  onClose,
}) => {
  const isFlashing = phase === 'flashing' || flashProgress !== null;
  const isBusyChecking =
    phase === 'connecting' || phase === 'connected' || phase === 'searching';
  const isAutoFlashPending = phase === 'update-found' && !flashError && !isFlashing;

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isFlashing) {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, isFlashing, onClose]);

  if (!open) return null;

  const currentVersion = result?.currentVersion ?? CURRENT_APP_VERSION;
  const latestVersion = result?.latestVersion ?? currentVersion;
  const steps = computeStepStates(phase);

  const isOnlineBadge =
    connectedToInternet === true ||
    phase === 'connected' ||
    phase === 'searching' ||
    phase === 'update-found' ||
    phase === 'flashing' ||
    phase === 'flashed' ||
    phase === 'no-update' ||
    (phase === 'error' && result?.connectedToInternet);

  const isOfflineBadge = connectedToInternet === false || phase === 'offline';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70"
      role="dialog"
      aria-modal="true"
      aria-labelledby="app-update-modal-title"
      onClick={() => {
        if (!isFlashing) onClose();
      }}
    >
      <div
        className="w-full max-w-lg rounded-xl bg-panel border border-line-strong shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-line">
          <div className="flex items-center gap-2.5">
            <ArrowUpCircle className="w-4 h-4 text-accent" />
            <h2 id="app-update-modal-title" className="text-base font-semibold text-ink">
              App Version &amp; Direct Flash Update
            </h2>
          </div>
          <button
            type="button"
            disabled={isFlashing}
            onClick={onClose}
            aria-label="Close update dialog"
            className="p-1.5 rounded-md text-ink-muted hover:text-ink hover:bg-surface-hover disabled:opacity-40 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-sm text-ink-secondary max-h-[75vh] overflow-y-auto">
          {/* Animated 3-Step Pipeline Indicator */}
          <div
            data-testid="update-pipeline-steps"
            className="grid grid-cols-3 gap-2"
          >
            {[
              { key: 'internet', label: 'Internet', state: steps.internet, icon: Wifi },
              { key: 'search', label: 'Search', state: steps.search, icon: Search },
              { key: 'flash', label: phase === 'no-update' ? 'Up to Date' : 'Flash', state: steps.flash, icon: Zap },
            ].map((step) => {
              const Icon = step.icon;
              const isActive = step.state === 'active';
              const isDone = step.state === 'done';
              const isError = step.state === 'error';
              return (
                <div
                  key={step.key}
                  data-step={step.key}
                  data-state={step.state}
                  className={`flex items-center gap-2 rounded-lg border px-2.5 py-2 text-xs font-medium transition-colors ${
                    isDone
                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-400'
                      : isActive
                        ? 'border-accent/60 bg-accent-soft/50 text-ink'
                        : isError
                          ? 'border-danger-ink/40 bg-danger-soft/40 text-danger-ink'
                          : 'border-line bg-canvas text-ink-muted'
                  }`}
                >
                  {isDone ? (
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-emerald-400 dharmi-pop-in" />
                  ) : isError ? (
                    <AlertCircle className="w-3.5 h-3.5 shrink-0 text-danger-ink" />
                  ) : (
                    <Icon
                      className={`w-3.5 h-3.5 shrink-0 ${
                        isActive ? 'text-accent animate-pulse' : 'text-ink-muted'
                      }`}
                    />
                  )}
                  <span className="truncate">{step.label}</span>
                </div>
              );
            })}
          </div>

          {/* Security Check Bar */}
          <div
            data-testid="update-security-check"
            className="flex items-center justify-between gap-2 rounded-lg border border-emerald-500/25 bg-emerald-500/5 px-3 py-2 text-[11px] text-ink-secondary"
          >
            <span className="inline-flex items-center gap-1.5 font-medium text-emerald-400">
              <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
              Security Check Active
            </span>
            <span className="text-ink-muted truncate">
              HTTPS host lock · SHA-256 integrity · Local origin guard
            </span>
          </div>

          {/* Installed vs Latest Version Summary */}
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-lg border border-line bg-canvas px-3.5 py-2.5">
              <p className="text-[11px] text-ink-muted">Installed Version</p>
              <p
                data-testid="installed-app-version"
                className="text-sm font-semibold font-mono tabular-nums text-ink mt-0.5"
              >
                v{currentVersion}
              </p>
              {result?.supportsDirectFlash && (
                <span className="inline-flex items-center gap-1 text-[10px] font-medium text-emerald-400 mt-1">
                  <Zap className="w-3 h-3" />
                  Direct Flash Ready
                </span>
              )}
            </div>
            <div className="rounded-lg border border-line bg-canvas px-3.5 py-2.5">
              <p className="text-[11px] text-ink-muted">Latest Release</p>
              <p
                data-testid="latest-admin-version"
                className="text-sm font-semibold font-mono tabular-nums text-ink mt-0.5"
              >
                {phase === 'connecting' || phase === 'connected'
                  ? 'Connecting…'
                  : phase === 'searching'
                    ? 'Searching…'
                    : phase === 'offline'
                      ? 'Offline'
                      : phase === 'error'
                        ? 'Unavailable'
                        : `v${latestVersion}`}
              </p>
              <span
                data-testid="internet-status-label"
                className={`inline-flex items-center gap-1 text-[10px] font-medium mt-1 ${
                  isOnlineBadge
                    ? 'text-emerald-400'
                    : isOfflineBadge
                      ? 'text-danger-ink'
                      : 'text-ink-muted'
                }`}
              >
                {isOfflineBadge ? (
                  <WifiOff className="w-3 h-3" />
                ) : (
                  <Wifi className={`w-3 h-3 ${phase === 'connecting' ? 'animate-pulse' : ''}`} />
                )}
                {isOnlineBadge
                  ? 'Connected to internet'
                  : isOfflineBadge
                    ? 'No internet connection'
                    : 'Checking connection…'}
              </span>
            </div>
          </div>

          {/* Phase 1: Connecting to Internet */}
          {phase === 'connecting' && (
            <div
              data-testid="update-status-connecting"
              className="rounded-lg border border-accent/35 bg-canvas p-5 flex items-center gap-4"
            >
              <div className="relative flex items-center justify-center w-12 h-12 shrink-0">
                <span className="absolute inset-0 rounded-full border border-accent/60 dharmi-net-ripple" />
                <span className="absolute inset-0 rounded-full border border-accent/40 dharmi-net-ripple-delayed" />
                <div className="relative flex items-center justify-center w-10 h-10 rounded-full bg-accent-soft border border-accent/45">
                  <Wifi className="w-5 h-5 text-accent" />
                </div>
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-ink">
                  Connecting to internet…
                </p>
                <p className="text-xs text-ink-muted mt-0.5">
                  Verifying live internet access before checking for new versions.
                </p>
              </div>
            </div>
          )}

          {/* Phase 1 Complete: Connected to Internet */}
          {phase === 'connected' && (
            <div
              data-testid="update-status-connected"
              className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-5 flex items-center gap-4"
            >
              <div className="flex items-center justify-center w-11 h-11 rounded-full bg-emerald-500/15 border border-emerald-500/40 shrink-0 dharmi-pop-in">
                <CheckCircle2 className="w-6 h-6 text-emerald-400" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-ink">
                  Connected to internet
                </p>
                <p className="text-xs text-ink-muted mt-0.5">
                  Starting search for the latest Dharmi Audio Editor update…
                </p>
              </div>
            </div>
          )}

          {/* Phase 2: Searching for Update */}
          {phase === 'searching' && (
            <div
              data-testid="update-status-searching"
              className="rounded-lg border border-accent/40 bg-canvas p-5 space-y-3.5"
            >
              <div className="flex items-center gap-3.5">
                <div className="relative flex items-center justify-center w-11 h-11 shrink-0">
                  <span className="absolute inset-0 rounded-full border border-accent/55 dharmi-net-ripple" />
                  <div className="relative flex items-center justify-center w-10 h-10 rounded-full bg-accent-soft border border-accent/40">
                    <Search className="w-4 h-4 text-accent animate-pulse" />
                  </div>
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <p className="text-sm font-semibold text-ink">
                      Searching for update…
                    </p>
                    <span className="text-[11px] font-medium text-emerald-400">
                      Connected to internet
                    </span>
                  </div>
                  <p className="text-xs text-ink-muted mt-0.5">
                    Checking if a newer version is ready to flash automatically.
                  </p>
                </div>
              </div>
              <div className="relative h-1.5 w-full rounded-full bg-recessed overflow-hidden">
                <div className="absolute inset-y-0 left-0 w-1/3 rounded-full bg-accent dharmi-search-sweep" />
              </div>
            </div>
          )}

          {/* Phase 3a: Update Found (auto-flash countdown) or Flashing */}
          {(phase === 'update-found' || phase === 'flashing' || phase === 'flashed') && result && (
            <div
              data-testid="update-status-available"
              className="rounded-lg border border-accent/50 bg-accent-soft/40 p-4 space-y-3"
            >
              <div className="flex items-start gap-2.5">
                <div className="flex items-center justify-center w-9 h-9 rounded-full bg-accent/15 border border-accent/40 shrink-0 mt-0.5 dharmi-pop-in">
                  <Zap className={`w-4 h-4 text-accent ${isFlashing || isAutoFlashPending ? 'animate-pulse' : ''}`} />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-ink">
                    {isFlashing
                      ? `Flashing Update v${result.latestVersion}…`
                      : phase === 'flashed'
                        ? `Update v${result.latestVersion} Flashed!`
                        : `Update Found (v${result.latestVersion}) — Flashing Now…`}
                  </p>
                  <p className="text-xs text-ink-muted mt-0.5">
                    {result.releaseTitle}
                    {result.publishedBy ? ` · ${result.publishedBy}` : ''}
                    {result.releasedAt ? ` · ${result.releasedAt}` : ''}
                  </p>
                </div>
              </div>

              {result.releaseNotes.length > 0 && (
                <ul className="text-xs text-ink-secondary space-y-1 list-disc list-inside bg-canvas/80 border border-line rounded-md px-3 py-2.5">
                  {result.releaseNotes.map((note, idx) => (
                    <li key={idx}>{note}</li>
                  ))}
                </ul>
              )}

              {isAutoFlashPending && !(result.isDesktopOfflineApp && !result.supportsDirectFlash) && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-ink">Preparing automatic flash update…</span>
                    <span className="font-mono text-accent">v{currentVersion} → v{result.latestVersion}</span>
                  </div>
                  <div className="relative h-1.5 w-full rounded-full bg-recessed overflow-hidden">
                    <div className="h-full w-full origin-left bg-accent dharmi-progress-sweep" />
                  </div>
                </div>
              )}

              {flashProgress && (
                <div
                  data-testid="flash-update-progress"
                  className="rounded-md bg-canvas border border-line px-3 py-2.5 space-y-1.5"
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-ink">{flashProgress.stage}</span>
                    <span className="font-mono tabular-nums font-semibold text-accent">
                      {flashProgress.percent}%
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-recessed overflow-hidden">
                    <div
                      className="h-full bg-accent transition-all duration-300 ease-out"
                      style={{ width: `${Math.min(100, Math.max(0, flashProgress.percent))}%` }}
                    />
                  </div>
                </div>
              )}

              {flashError && (
                <p className="text-xs text-danger-ink bg-danger-soft/40 border border-danger-ink/30 rounded-md px-3 py-2">
                  {flashError}
                </p>
              )}

              <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                {result.isDesktopOfflineApp && !result.supportsDirectFlash ? (
                  <a
                    href={result.installerDownloadUrl}
                    download="Dharmi-Audio-Editor-Setup.exe"
                    className="flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-md bg-accent text-accent-ink hover:bg-accent-hover transition-colors"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download Updated Setup (.exe)
                  </a>
                ) : (
                  <button
                    type="button"
                    data-testid="apply-app-update-btn"
                    disabled={isFlashing}
                    onClick={onFlashUpdate}
                    className="flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-md bg-accent text-accent-ink hover:bg-accent-hover disabled:opacity-50 transition-colors cursor-pointer"
                  >
                    <Zap className={`w-3.5 h-3.5 ${isFlashing ? 'animate-pulse' : ''}`} />
                    {isFlashing ? 'Flashing Update…' : flashError ? 'Retry Flash Update' : 'Flash Now'}
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Phase 3b: No Update Found */}
          {phase === 'no-update' && result && (
            <div
              data-testid="update-status-uptodate"
              className="rounded-lg border border-emerald-500/35 bg-canvas p-4 space-y-3"
            >
              <div className="flex items-start gap-3">
                <div className="flex items-center justify-center w-9 h-9 rounded-full bg-emerald-500/15 border border-emerald-500/40 shrink-0 mt-0.5 dharmi-pop-in">
                  <CheckCircle2 className="w-5 h-5 text-emerald-400" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-ink">
                    No update found — you&apos;re up to date
                  </p>
                  <p className="text-xs text-ink-muted mt-0.5">
                    Connected to internet. Dharmi Audio Editor v{result.currentVersion} is already the latest release
                    {result.releasedAt ? ` (${result.releasedAt})` : ''}. Checked at{' '}
                    {formatCheckedTime(result.checkedAt)}.
                  </p>
                </div>
              </div>

              {result.releaseNotes.length > 0 && (
                <div className="bg-recessed border border-line rounded-md px-3 py-2.5 space-y-1">
                  <p className="text-[11px] font-medium text-ink-muted">
                    Included in v{result.latestVersion}:
                  </p>
                  <ul className="text-xs text-ink-secondary space-y-1 list-disc list-inside">
                    {result.releaseNotes.map((note, idx) => (
                      <li key={idx}>{note}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {/* Phase 3c: Offline or Server Error */}
          {(phase === 'offline' || phase === 'error') && result && (
            <div
              data-testid="update-status-offline"
              className="rounded-lg border border-line bg-canvas p-4 space-y-3"
            >
              <div className="flex items-start gap-3">
                <div className="flex items-center justify-center w-9 h-9 rounded-full bg-accent-soft border border-accent/40 shrink-0 mt-0.5 dharmi-pop-in">
                  {phase === 'offline' ? (
                    <WifiOff className="w-4 h-4 text-accent" />
                  ) : (
                    <AlertCircle className="w-4 h-4 text-accent" />
                  )}
                </div>
                <div>
                  <p className="text-sm font-semibold text-ink">
                    {phase === 'offline'
                      ? 'No internet connection'
                      : 'No published update available yet'}
                  </p>
                  <p className="text-xs text-ink-muted mt-0.5 leading-relaxed">
                    {result.errorMessage}
                  </p>
                </div>
              </div>

              {result.releaseNotes.length > 0 && (
                <div className="bg-recessed border border-line rounded-md px-3 py-2.5 space-y-1">
                  <p className="text-[11px] font-medium text-ink-muted">
                    Included in installed v{result.currentVersion}:
                  </p>
                  <ul className="text-xs text-ink-secondary space-y-1 list-disc list-inside">
                    {result.releaseNotes.map((note, idx) => (
                      <li key={idx}>{note}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between px-5 py-3 bg-panel-alt border-t border-line">
          <button
            type="button"
            data-testid="recheck-app-update-btn"
            disabled={isBusyChecking || isFlashing}
            onClick={onCheckNow}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-line-strong text-ink hover:bg-surface-hover disabled:opacity-50 transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isBusyChecking ? 'animate-spin' : ''}`} />
            {isBusyChecking ? 'Checking…' : 'Check Again'}
          </button>
          <button
            type="button"
            disabled={isFlashing}
            onClick={onClose}
            className="px-4 py-1.5 text-xs font-semibold rounded-md border border-line-strong text-ink hover:bg-surface-hover disabled:opacity-50 transition-colors cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
