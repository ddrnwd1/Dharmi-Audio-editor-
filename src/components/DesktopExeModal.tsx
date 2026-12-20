import React, { useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Monitor,
  MonitorDown,
  PackageCheck,
  Smartphone,
  WifiOff,
  X,
} from 'lucide-react';
import { ANDROID_APP_ID } from '../audio/androidBundle';
import { WINDOWS_EXE_FILENAME } from '../audio/windowsBundle';

interface DesktopExeModalProps {
  open: boolean;
  canInstallPwa: boolean;
  isInstalled: boolean;
  onInstallPwa: () => void;
  onClose: () => void;
}

const ANDROID_BUILD_COMMANDS = 'npm install && npm run build:android && cd android && ./gradlew assembleDebug';

export const DesktopExeModal: React.FC<DesktopExeModalProps> = ({
  open,
  canInstallPwa,
  isInstalled,
  onInstallPwa,
  onClose,
}) => {
  const [platformTab, setPlatformTab] = useState<'windows' | 'android'>('windows');
  const [downloadStatus, setDownloadStatus] = useState<'idle' | 'exe' | 'html-fallback'>('idle');
  const [copiedCmd, setCopiedCmd] = useState(false);

  if (!open) return null;

  const triggerDownload = (href: string, filename: string) => {
    const a = document.createElement('a');
    a.href = href;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handleDownloadExe = async () => {
    try {
      const res = await fetch(`/${WINDOWS_EXE_FILENAME}`, { method: 'HEAD' });
      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      if (res.ok && !contentType.includes('text/html')) {
        triggerDownload(`/${WINDOWS_EXE_FILENAME}`, WINDOWS_EXE_FILENAME);
        setDownloadStatus('exe');
        setTimeout(() => setDownloadStatus('idle'), 4500);
        return;
      }
    } catch {
      // Fall back to standalone offline HTML bundle below
    }

    triggerDownload('/Dharmi-Audio-Editor.html', 'Dharmi-Audio-Editor.html');
    setDownloadStatus('html-fallback');
    setTimeout(() => setDownloadStatus('idle'), 6500);
  };

  const handleCopyCommand = async () => {
    try {
      await navigator.clipboard.writeText(ANDROID_BUILD_COMMANDS);
      setCopiedCmd(true);
      setTimeout(() => setCopiedCmd(false), 3000);
      return;
    } catch {
      // Fall back to temporary textarea selection for restricted WebViews / non-HTTPS contexts
    }

    try {
      const textarea = document.createElement('textarea');
      textarea.value = ANDROID_BUILD_COMMANDS;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(textarea);
      if (ok) {
        setCopiedCmd(true);
        setTimeout(() => setCopiedCmd(false), 3000);
      }
    } catch {
      setCopiedCmd(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70"
      role="dialog"
      aria-modal="true"
      aria-labelledby="exe-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl rounded-xl bg-panel border border-line-strong shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-line">
          <div className="flex items-center gap-2.5">
            <PackageCheck className="w-4 h-4 text-accent" />
            <h2 id="exe-modal-title" className="text-base font-semibold text-ink">
              Offline Installers — Windows (.exe) &amp; Android (.apk)
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close installer dialog"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-md text-ink-muted hover:text-ink hover:bg-surface-hover transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Platform Segmented Switch */}
        <div className="px-5 pt-4">
          <div
            role="tablist"
            aria-label="Target platform"
            className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-recessed border border-line"
          >
            <button
              type="button"
              role="tab"
              aria-selected={platformTab === 'windows'}
              data-testid="platform-tab-windows"
              onClick={() => setPlatformTab('windows')}
              className={`min-h-[42px] flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                platformTab === 'windows'
                  ? 'bg-panel text-ink border border-line-strong shadow-sm'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              <Monitor className="w-3.5 h-3.5 text-accent" />
              Windows (.exe)
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={platformTab === 'android'}
              data-testid="platform-tab-android"
              onClick={() => setPlatformTab('android')}
              className={`min-h-[42px] flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                platformTab === 'android'
                  ? 'bg-panel text-ink border border-line-strong shadow-sm'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              <Smartphone className="w-3.5 h-3.5 text-accent" />
              Android (.apk)
            </button>
          </div>
        </div>

        <div className="p-5 space-y-4 max-h-[70vh] overflow-y-auto text-sm text-ink-secondary">
          {platformTab === 'windows' ? (
            <>
              <p className="text-xs leading-relaxed text-ink-muted">
                All audio cutting, FX editing, and MP3/WAV merging run locally on your Windows PC without internet or file uploads.
              </p>

              {/* Option 1: Direct Offline Windows Installer (.exe) */}
              <section className="rounded-lg border border-accent/40 bg-canvas p-4 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                  <div className="space-y-1">
                    <h3 className="text-sm font-semibold text-ink">
                      1. Direct Windows Installer (.exe)
                    </h3>
                    <p className="text-xs text-ink-muted leading-relaxed">
                      Single standalone Windows setup wizard bundling the full offline editor, app icon, shortcuts, and uninstaller. <strong className="font-medium text-ink">No batch files, Node.js, or internet required.</strong>
                    </p>
                  </div>
                  <button
                    type="button"
                    data-testid="download-windows-exe-btn"
                    onClick={() => void handleDownloadExe()}
                    className="min-h-[42px] flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-md bg-accent text-accent-ink hover:bg-accent-hover transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download Setup (.exe)
                  </button>
                </div>

                <ol className="text-xs text-ink-secondary space-y-1 list-decimal list-inside bg-recessed border border-line rounded-md px-3 py-2.5">
                  <li>
                    Run <span className="font-mono text-ink">{WINDOWS_EXE_FILENAME}</span> on Windows 10 or Windows 11.
                  </li>
                  <li>
                    Complete the setup wizard (no admin password needed).
                  </li>
                  <li>
                    Adds Desktop, Start Menu &amp; Windows Installed Apps shortcuts and launches Dharmi Audio Editor offline.
                  </li>
                </ol>

                {downloadStatus === 'exe' && (
                  <p
                    data-testid="windows-exe-download-status"
                    className="text-xs text-emerald-500 flex items-center gap-1.5"
                  >
                    <Check className="w-3.5 h-3.5" />
                    Downloading {WINDOWS_EXE_FILENAME} — double-click to install on Windows.
                  </p>
                )}
                {downloadStatus === 'html-fallback' && (
                  <p
                    data-testid="windows-exe-download-status"
                    className="text-xs text-amber-400 flex items-start gap-1.5 leading-relaxed"
                  >
                    <Check className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>
                      The compiled <span className="font-mono">.exe</span> is built via GitHub Actions (<span className="font-mono">.github/workflows/build-windows-exe.yml</span>) or <span className="font-mono">build-windows-exe.bat</span> on Windows; downloaded standalone offline <span className="font-mono">Dharmi-Audio-Editor.html</span> instead.
                    </span>
                  </p>
                )}
              </section>

              {/* Option 2: Instant Browser Desktop App */}
              <section className="rounded-lg border border-line bg-canvas p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-semibold text-ink">
                      2. One-Click Browser Desktop Install (Edge / Chrome)
                    </h3>
                    <p className="text-xs text-ink-muted mt-0.5 leading-relaxed">
                      Caches the app locally and installs a standalone Windows desktop window directly from your browser.
                    </p>
                  </div>
                  {canInstallPwa && !isInstalled && (
                    <button
                      type="button"
                      onClick={onInstallPwa}
                      className="min-h-[42px] flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md border border-line-strong text-ink hover:bg-surface-hover whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <MonitorDown className="w-3.5 h-3.5 text-accent" />
                      Install Now
                    </button>
                  )}
                </div>
                {isInstalled ? (
                  <p className="text-xs text-emerald-500 flex items-center gap-1.5">
                    <WifiOff className="w-3.5 h-3.5" />
                    Already installed as a standalone offline desktop app.
                  </p>
                ) : !canInstallPwa ? (
                  <p className="text-xs text-ink-muted">
                    Or in Edge/Chrome on Windows: menu (<span className="text-ink">⋮</span>) → <span className="text-ink">Apps</span> / <span className="text-ink">Save and share</span> → <span className="text-ink">Install Dharmi Audio Editor</span>.
                  </p>
                ) : null}
              </section>
            </>
          ) : (
            <>
              <p className="text-xs leading-relaxed text-ink-muted">
                Run the same offline multi-track cutter, FX studio, and MP3/WAV exporter on Android phones and tablets — either as a standalone <strong className="font-medium text-ink">.apk</strong> or instant offline Chrome install.
              </p>

              {/* Option 1: Standalone Android APK (Capacitor + GitHub Actions) */}
              <section
                data-testid="android-apk-section"
                className="rounded-lg border border-accent/40 bg-canvas p-4 space-y-3"
              >
                <div className="space-y-1">
                  <h3 className="text-sm font-semibold text-ink">
                    1. Standalone Android APK (Capacitor Project Ready)
                  </h3>
                  <p className="text-xs text-ink-muted leading-relaxed">
                    Native Android project configured for <span className="font-mono text-ink">{ANDROID_APP_ID}</span> with Dharmi gold icons, dark splash, and native MP3/WAV file saving.
                  </p>
                </div>

                <ol className="text-xs text-ink-secondary space-y-1.5 list-decimal list-inside bg-recessed border border-line rounded-md px-3 py-2.5">
                  <li>
                    Push this project to GitHub — the included <span className="font-mono text-ink">.github/workflows/build-android-apk.yml</span> workflow automatically builds <span className="font-mono text-ink">Dharmi-Audio-Editor.apk</span> in GitHub Actions.
                  </li>
                  <li>
                    Or build locally with Android Studio / JDK 21 using:
                  </li>
                </ol>

                <div className="flex items-center justify-between gap-2 rounded-md bg-recessed border border-line px-3 py-2">
                  <code className="text-[11px] font-mono text-ink truncate">
                    {ANDROID_BUILD_COMMANDS}
                  </code>
                  <button
                    type="button"
                    data-testid="copy-android-cmd-btn"
                    onClick={() => void handleCopyCommand()}
                    className="min-h-[44px] flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border border-line-strong text-ink hover:bg-surface-hover whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {copiedCmd ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedCmd ? 'Copied' : 'Copy'}
                  </button>
                </div>
              </section>

              {/* Option 2: Instant Offline Android Install in Chrome */}
              <section className="rounded-lg border border-line bg-canvas p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-semibold text-ink">
                      2. Instant Offline Android App (Chrome)
                    </h3>
                    <p className="text-xs text-ink-muted mt-0.5 leading-relaxed">
                      Installs directly on Android with home-screen icon and full offline audio editing — no APK sideloading needed.
                    </p>
                  </div>
                  {canInstallPwa && !isInstalled && (
                    <button
                      type="button"
                      data-testid="install-android-pwa-btn"
                      onClick={onInstallPwa}
                      className="min-h-[42px] flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md bg-accent text-accent-ink hover:bg-accent-hover whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Smartphone className="w-3.5 h-3.5" />
                      Install App
                    </button>
                  )}
                </div>
                {isInstalled ? (
                  <p className="text-xs text-emerald-500 flex items-center gap-1.5">
                    <WifiOff className="w-3.5 h-3.5" />
                    Already installed as an offline app on this device.
                  </p>
                ) : !canInstallPwa ? (
                  <p className="text-xs text-ink-muted">
                    Open the published URL in Android Chrome → tap <span className="text-ink">⋮</span> → <span className="text-ink">Add to Home screen</span> → <span className="text-ink">Install</span>.
                  </p>
                ) : null}
              </section>
            </>
          )}
        </div>

        <div className="flex justify-end px-5 py-3 bg-panel-alt border-t border-line">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] px-4 py-1.5 text-xs font-semibold rounded-md border border-line-strong text-ink hover:bg-surface-hover transition-colors cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
