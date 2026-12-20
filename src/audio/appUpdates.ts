import { isNativeCapacitorAndroid } from './androidBundle';

declare const __APP_VERSION__: string | undefined;
declare const __BUNDLED_MANIFEST__: Partial<AdminUpdateManifest> | undefined;

export const CURRENT_APP_VERSION: string =
  typeof __APP_VERSION__ !== 'undefined' && __APP_VERSION__ ? __APP_VERSION__ : '2.1.1';

export const DEFAULT_ADMIN_ORIGIN =
  'https://ais-pre-spmtbs2q7xrc7wfgoa6bsq-723763973874.asia-east1.run.app';

export interface AdminUpdateManifest {
  version: string;
  publishedBy: string;
  releasedAt: string;
  title: string;
  notes: string[];
  htmlFile: string;
  installerFile: string;
  sha256?: string;
}

export type UpdateCheckStatus =
  | 'idle'
  | 'checking'
  | 'up-to-date'
  | 'update-available'
  | 'offline'
  | 'error';

export type UpdateFlowPhase =
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'searching'
  | 'update-found'
  | 'flashing'
  | 'flashed'
  | 'no-update'
  | 'offline'
  | 'error';

export interface UpdateFlashProgress {
  percent: number;
  stage: string;
}

export function mapResultToFlowPhase(result: UpdateCheckResult): UpdateFlowPhase {
  switch (result.status) {
    case 'update-available':
      return 'update-found';
    case 'up-to-date':
      return 'no-update';
    case 'offline':
      return 'offline';
    case 'error':
      return 'error';
  }
}

export interface UpdateCheckResult {
  status: Exclude<UpdateCheckStatus, 'idle' | 'checking'>;
  currentVersion: string;
  latestVersion: string;
  publishedBy: string;
  releasedAt: string;
  releaseTitle: string;
  releaseNotes: string[];
  hasNewVersion: boolean;
  hasWaitingServiceWorker: boolean;
  isDesktopOfflineApp: boolean;
  supportsDirectFlash: boolean;
  connectedToInternet: boolean;
  manifestSourceUrl: string;
  adminPortalUrl: string;
  htmlDownloadUrl: string;
  installerDownloadUrl: string;
  expectedSha256?: string;
  checkedAt: string;
  errorMessage?: string;
}

export function getBundledManifest(currentVersion: string = CURRENT_APP_VERSION): AdminUpdateManifest {
  const raw = typeof __BUNDLED_MANIFEST__ !== 'undefined' ? __BUNDLED_MANIFEST__ : undefined;
  const parsed = parseAdminUpdateManifest(
    raw ?? {
      version: currentVersion,
      publishedBy: 'Dharmi Audio Editor Admin',
      releasedAt: '',
      title: `Dharmi Audio Editor v${currentVersion}`,
      notes: [],
      htmlFile: 'Dharmi-Audio-Editor.html',
      installerFile: 'Dharmi-Audio-Editor-Setup.exe',
    },
  );
  return (
    parsed ?? {
      version: currentVersion,
      publishedBy: 'Dharmi Audio Editor Admin',
      releasedAt: '',
      title: `Dharmi Audio Editor v${currentVersion}`,
      notes: [],
      htmlFile: 'Dharmi-Audio-Editor.html',
      installerFile: 'Dharmi-Audio-Editor-Setup.exe',
    }
  );
}

/**
 * Strips leading "v" and compares numeric semver segments (e.g. "1.2.10" > "1.2.2").
 * Returns 1 if a > b, -1 if a < b, 0 if equal.
 */
export function compareSemver(a: string, b: string): number {
  const parse = (raw: string): number[] => {
    const cleaned = raw.trim().replace(/^v/i, '').split(/[-+]/)[0] ?? '';
    if (!cleaned) return [0];
    return cleaned.split('.').map((part) => {
      const n = Number.parseInt(part, 10);
      return Number.isFinite(n) && n >= 0 ? n : 0;
    });
  };

  const partsA = parse(a);
  const partsB = parse(b);
  const maxLen = Math.max(partsA.length, partsB.length);

  for (let i = 0; i < maxLen; i++) {
    const valA = partsA[i] ?? 0;
    const valB = partsB[i] ?? 0;
    if (valA > valB) return 1;
    if (valA < valB) return -1;
  }
  return 0;
}

export function parseAdminUpdateManifest(raw: unknown): AdminUpdateManifest | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.version !== 'string' || !obj.version.trim()) return null;

  const cleanVersion = obj.version.trim().replace(/^v/i, '');
  if (!/^\d+(\.\d+){0,3}([-+].+)?$/.test(cleanVersion)) return null;

  const notes = Array.isArray(obj.notes)
    ? obj.notes.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    : [];

  const rawSha =
    typeof obj.sha256 === 'string' && /^[a-f0-9]{64}$/i.test(obj.sha256.trim())
      ? obj.sha256.trim().toLowerCase()
      : undefined;

  return {
    version: cleanVersion,
    publishedBy:
      typeof obj.publishedBy === 'string' && obj.publishedBy.trim()
        ? obj.publishedBy.trim()
        : 'Admin',
    releasedAt:
      typeof obj.releasedAt === 'string' && obj.releasedAt.trim() ? obj.releasedAt.trim() : '',
    title:
      typeof obj.title === 'string' && obj.title.trim()
        ? obj.title.trim()
        : `Dharmi Audio Editor v${cleanVersion}`,
    notes,
    htmlFile:
      typeof obj.htmlFile === 'string' && obj.htmlFile.trim()
        ? obj.htmlFile.trim()
        : 'Dharmi-Audio-Editor.html',
    installerFile:
      typeof obj.installerFile === 'string' && obj.installerFile.trim()
        ? obj.installerFile.trim()
        : 'Dharmi-Audio-Editor-Setup.exe',
    ...(rawSha ? { sha256: rawSha } : {}),
  };
}

export function resolveManifestBaseUrl(params: {
  protocol: string;
  supportsDirectFlash?: boolean;
  isNativeApp?: boolean;
}): string {
  if (params.protocol === 'file:' || params.supportsDirectFlash || params.isNativeApp) {
    return `${DEFAULT_ADMIN_ORIGIN}/version.json`;
  }
  return '/version.json';
}

export function resolveAssetUrlFromManifest(
  manifestUrl: string,
  fileOrUrl: string,
  fallbackBaseOrigin: string = DEFAULT_ADMIN_ORIGIN,
): string {
  const trimmed = fileOrUrl.trim();
  if (/^(javascript|data|vbscript|blob):/i.test(trimmed)) {
    return `${fallbackBaseOrigin}/Dharmi-Audio-Editor.html`;
  }
  if (/^https:\/\//i.test(trimmed)) return trimmed;
  if (/^http:\/\//i.test(trimmed)) {
    return `${fallbackBaseOrigin}/Dharmi-Audio-Editor.html`;
  }
  const cleanFile = trimmed.replace(/^\/+/, '');
  if (manifestUrl.startsWith('/')) {
    return `/${cleanFile}`;
  }
  try {
    return new URL(cleanFile, manifestUrl).toString();
  } catch {
    return `${fallbackBaseOrigin}/${cleanFile}`;
  }
}

export function resolveJsonpScriptUrl(manifestUrl: string): string {
  return resolveAssetUrlFromManifest(manifestUrl, 'version.js');
}

export function resolveInstallerDownloadUrl(
  protocol: string,
  installerFile = 'Dharmi-Audio-Editor-Setup.exe',
  manifestUrl?: string,
): string {
  if (manifestUrl) {
    return resolveAssetUrlFromManifest(manifestUrl, installerFile);
  }
  const safeFile = installerFile.replace(/^\/+/, '');
  if (protocol === 'file:') {
    return `${DEFAULT_ADMIN_ORIGIN}/${safeFile}`;
  }
  return `/${safeFile}`;
}

export function formatFriendlyUpdateFallbackMessage(params: {
  isDesktopOfflineApp: boolean;
  supportsDirectFlash: boolean;
  connectedToInternet: boolean;
  httpStatus?: number;
  authRequired?: boolean;
}): string {
  if (!params.connectedToInternet) {
    return 'No internet connection detected. Connect this PC to the internet and click Check Again to fetch Admin updates.';
  }
  if (params.authRequired) {
    return 'Connected to the internet, but the Admin portal requires sign-in or publishing before the offline app can download updates directly.';
  }
  if (params.httpStatus === 404) {
    return 'Connected to the internet, but no published update package is available yet on the release server (HTTP 404).';
  }
  if (params.httpStatus) {
    return `Connected to the internet, and the update server returned HTTP ${params.httpStatus}. Please try again shortly.`;
  }
  if (params.isDesktopOfflineApp && !params.supportsDirectFlash) {
    return 'Install the updated Dharmi-Audio-Editor-Setup.exe once to enable direct internet flash updates from inside the desktop app.';
  }
  return 'Could not complete the update check right now. Offline audio editing continues normally.';
}

export function evaluateUpdateStatus(params: {
  currentVersion: string;
  manifest: AdminUpdateManifest | null;
  bundledManifest?: AdminUpdateManifest;
  hasWaitingServiceWorker?: boolean;
  isDesktopOfflineApp?: boolean;
  supportsDirectFlash?: boolean;
  connectedToInternet?: boolean;
  httpStatus?: number;
  authRequired?: boolean;
  manifestSourceUrl?: string;
  protocol?: string;
  checkedAt?: string;
}): UpdateCheckResult {
  const checkedAt = params.checkedAt ?? new Date().toISOString();
  const supportsDirectFlash = Boolean(params.supportsDirectFlash);
  const protocol = params.protocol ?? (params.isDesktopOfflineApp ? 'file:' : 'https:');
  const isDesktopOfflineApp = Boolean(params.isDesktopOfflineApp || supportsDirectFlash);
  const hasWaitingServiceWorker = Boolean(params.hasWaitingServiceWorker);
  const connectedToInternet = params.connectedToInternet !== false;
  const bundled = params.bundledManifest ?? getBundledManifest(params.currentVersion);
  const manifestSourceUrl =
    params.manifestSourceUrl ?? resolveManifestBaseUrl({ protocol, supportsDirectFlash });

  const adminPortalUrl = manifestSourceUrl.startsWith('http')
    ? new URL(manifestSourceUrl).origin
    : DEFAULT_ADMIN_ORIGIN;

  if (params.manifest) {
    const semverNewer = compareSemver(params.manifest.version, params.currentVersion) > 0;
    const hasNewVersion = semverNewer || hasWaitingServiceWorker;

    return {
      status: hasNewVersion ? 'update-available' : 'up-to-date',
      currentVersion: params.currentVersion,
      latestVersion: params.manifest.version,
      publishedBy: params.manifest.publishedBy,
      releasedAt: params.manifest.releasedAt,
      releaseTitle: params.manifest.title,
      releaseNotes: params.manifest.notes,
      hasNewVersion,
      hasWaitingServiceWorker,
      isDesktopOfflineApp,
      supportsDirectFlash,
      connectedToInternet: true,
      manifestSourceUrl,
      adminPortalUrl,
      htmlDownloadUrl: resolveAssetUrlFromManifest(manifestSourceUrl, params.manifest.htmlFile),
      installerDownloadUrl: resolveAssetUrlFromManifest(
        manifestSourceUrl,
        params.manifest.installerFile,
      ),
      ...(params.manifest.sha256 ? { expectedSha256: params.manifest.sha256 } : {}),
      checkedAt,
    };
  }

  if (hasWaitingServiceWorker) {
    return {
      status: 'update-available',
      currentVersion: params.currentVersion,
      latestVersion: params.currentVersion,
      publishedBy: 'Admin',
      releasedAt: '',
      releaseTitle: 'New app build ready',
      releaseNotes: ['An updated build was downloaded from the server and is ready to flash.'],
      hasNewVersion: true,
      hasWaitingServiceWorker: true,
      isDesktopOfflineApp,
      supportsDirectFlash,
      connectedToInternet,
      manifestSourceUrl,
      adminPortalUrl,
      htmlDownloadUrl: resolveAssetUrlFromManifest(manifestSourceUrl, bundled.htmlFile),
      installerDownloadUrl: resolveAssetUrlFromManifest(manifestSourceUrl, bundled.installerFile),
      checkedAt,
    };
  }

  return {
    status: !connectedToInternet ? 'offline' : 'error',
    currentVersion: params.currentVersion,
    latestVersion: params.currentVersion,
    publishedBy: bundled.publishedBy,
    releasedAt: bundled.releasedAt,
    releaseTitle: bundled.title,
    releaseNotes: bundled.notes,
    hasNewVersion: false,
    hasWaitingServiceWorker: false,
    isDesktopOfflineApp,
    supportsDirectFlash,
    connectedToInternet,
    manifestSourceUrl,
    adminPortalUrl,
    htmlDownloadUrl: resolveAssetUrlFromManifest(manifestSourceUrl, bundled.htmlFile),
    installerDownloadUrl: resolveAssetUrlFromManifest(manifestSourceUrl, bundled.installerFile),
    checkedAt,
    errorMessage: formatFriendlyUpdateFallbackMessage({
      isDesktopOfflineApp,
      supportsDirectFlash,
      connectedToInternet,
      httpStatus: params.httpStatus,
      authRequired: params.authRequired,
    }),
  };
}

export async function detectLocalWindowsUpdater(): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  if (window.location.hostname !== '127.0.0.1') return false;
  try {
    const res = await fetch('/api/local/ping', { cache: 'no-store' });
    if (!res.ok) return false;
    const data = (await res.json()) as { ok?: boolean; supportsDirectFlash?: boolean };
    return Boolean(data.ok && data.supportsDirectFlash);
  } catch {
    return false;
  }
}

export async function checkInternetConnectivity(supportsDirectFlash?: boolean): Promise<boolean> {
  if (supportsDirectFlash) {
    try {
      const res = await fetch('/api/local/check-internet', { cache: 'no-store' });
      if (res.ok) {
        const data = (await res.json()) as { ok?: boolean; online?: boolean };
        if (typeof data.online === 'boolean') return data.online;
      }
    } catch {
      // Fallback to navigator check if endpoint is missing on older updater process
    }
  }
  return typeof navigator !== 'undefined' ? navigator.onLine : true;
}

function pauseMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function fetchManifestViaJsonp(scriptBaseUrl: string, timeoutMs = 4000): Promise<AdminUpdateManifest | null> {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return Promise.resolve(null);
  }

  return new Promise((resolve) => {
    const win = window as unknown as {
      __dharmiVersionCallback?: (payload: unknown) => void;
    };
    const previousCb = win.__dharmiVersionCallback;
    const script = document.createElement('script');
    let settled = false;

    const cleanup = () => {
      if (win.__dharmiVersionCallback === handlePayload) {
        if (previousCb) {
          win.__dharmiVersionCallback = previousCb;
        } else {
          delete win.__dharmiVersionCallback;
        }
      }
      script.remove();
    };

    const finish = (manifest: AdminUpdateManifest | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      cleanup();
      resolve(manifest);
    };

    const handlePayload = (payload: unknown) => {
      finish(parseAdminUpdateManifest(payload));
    };

    const timer = window.setTimeout(() => finish(null), timeoutMs);
    win.__dharmiVersionCallback = handlePayload;

    const sep = scriptBaseUrl.includes('?') ? '&' : '?';
    script.src = `${scriptBaseUrl}${sep}t=${Date.now()}`;
    script.async = true;
    script.onerror = () => finish(null);
    document.head.appendChild(script);
  });
}

async function fetchManifestJsonDirect(
  url: string,
  timeoutMs = 5000,
): Promise<{ manifest: AdminUpdateManifest | null; httpStatus?: number; reachable: boolean }> {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer =
    controller && typeof window !== 'undefined'
      ? window.setTimeout(() => controller.abort(), timeoutMs)
      : null;

  try {
    const res = await fetch(url, {
      cache: 'no-store',
      headers: { Accept: 'application/json' },
      signal: controller?.signal,
    });
    if (!res.ok) {
      return { manifest: null, httpStatus: res.status, reachable: true };
    }
    const json: unknown = await res.json();
    return { manifest: parseAdminUpdateManifest(json), reachable: true };
  } catch {
    return { manifest: null, reachable: false };
  } finally {
    if (timer !== null && typeof window !== 'undefined') {
      window.clearTimeout(timer);
    }
  }
}

export async function checkForAdminUpdate(
  currentVersion: string = CURRENT_APP_VERSION,
): Promise<UpdateCheckResult> {
  const protocol = typeof window !== 'undefined' ? window.location.protocol : 'https:';
  const isFileOrigin = protocol === 'file:';
  const isNativeAndroid = isNativeCapacitorAndroid();
  const supportsDirectFlash = await detectLocalWindowsUpdater();
  const isDesktopOfflineApp = isFileOrigin || supportsDirectFlash;
  const manifestSourceUrl = resolveManifestBaseUrl({
    protocol,
    supportsDirectFlash,
    isNativeApp: isNativeAndroid,
  });

  let hasWaitingServiceWorker = false;
  if (!isDesktopOfflineApp && !isNativeAndroid && typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg) {
        await reg.update().catch(() => undefined);
        hasWaitingServiceWorker = Boolean(reg.waiting);
      }
    } catch {
      // Service worker check is optional
    }
  }

  // 1. Windows Offline Software via local loopback internet updater (no CORS block, real internet check)
  if (supportsDirectFlash) {
    try {
      const proxyRes = await fetch(
        `/api/local/check-update?url=${encodeURIComponent(manifestSourceUrl)}`,
        { cache: 'no-store' },
      );
      const data = (await proxyRes.json()) as {
        ok?: boolean;
        online?: boolean;
        statusCode?: number;
        authRequired?: boolean;
        manifest?: unknown;
      };
      const parsed = data.ok ? parseAdminUpdateManifest(data.manifest) : null;
      return evaluateUpdateStatus({
        currentVersion,
        manifest: parsed,
        hasWaitingServiceWorker,
        isDesktopOfflineApp: true,
        supportsDirectFlash: true,
        connectedToInternet: Boolean(data.online),
        httpStatus: data.statusCode,
        authRequired: Boolean(data.authRequired),
        manifestSourceUrl,
        protocol,
      });
    } catch {
      return evaluateUpdateStatus({
        currentVersion,
        manifest: null,
        hasWaitingServiceWorker,
        isDesktopOfflineApp: true,
        supportsDirectFlash: true,
        connectedToInternet: false,
        manifestSourceUrl,
        protocol,
      });
    }
  }

  // 2. Standard browser / file:// check
  const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
  if (!isOnline) {
    return evaluateUpdateStatus({
      currentVersion,
      manifest: null,
      hasWaitingServiceWorker,
      isDesktopOfflineApp,
      supportsDirectFlash: false,
      connectedToInternet: false,
      manifestSourceUrl,
      protocol,
    });
  }

  const sep = manifestSourceUrl.includes('?') ? '&' : '?';
  const fetchUrl = `${manifestSourceUrl}${sep}t=${Date.now()}`;
  const direct = await fetchManifestJsonDirect(fetchUrl);

  if (direct.manifest) {
    return evaluateUpdateStatus({
      currentVersion,
      manifest: direct.manifest,
      hasWaitingServiceWorker,
      isDesktopOfflineApp,
      supportsDirectFlash: false,
      connectedToInternet: true,
      manifestSourceUrl,
      protocol,
    });
  }

  if (isFileOrigin) {
    const jsonpManifest = await fetchManifestViaJsonp(resolveJsonpScriptUrl(manifestSourceUrl));
    if (jsonpManifest) {
      return evaluateUpdateStatus({
        currentVersion,
        manifest: jsonpManifest,
        hasWaitingServiceWorker,
        isDesktopOfflineApp,
        supportsDirectFlash: false,
        connectedToInternet: true,
        manifestSourceUrl,
        protocol,
      });
    }
  }

  return evaluateUpdateStatus({
    currentVersion,
    manifest: null,
    hasWaitingServiceWorker,
    isDesktopOfflineApp,
    supportsDirectFlash: false,
    connectedToInternet: direct.reachable,
    httpStatus: direct.httpStatus,
    manifestSourceUrl,
    protocol,
  });
}

export async function flashDirectUpdate(
  result: UpdateCheckResult,
  onProgress?: (progress: UpdateFlashProgress) => void,
): Promise<{ ok: boolean; error?: string }> {
  if (result.supportsDirectFlash) {
    onProgress?.({ percent: 15, stage: 'Connecting to update server…' });
    await pauseMs(220);
    onProgress?.({ percent: 45, stage: `Downloading v${result.latestVersion} offline package…` });
    await pauseMs(120);

    try {
      const res = await fetch('/api/local/flash-update', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          htmlUrl: result.htmlDownloadUrl,
          expectedVersion: result.latestVersion,
          ...(result.expectedSha256 ? { expectedSha256: result.expectedSha256 } : {}),
        }),
      });
      const payload = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !payload.ok) {
        return {
          ok: false,
          error: payload.error || 'Could not flash update to local offline installation.',
        };
      }

      onProgress?.({ percent: 82, stage: 'Security check passed · Flashing software…' });
      await pauseMs(320);
      onProgress?.({ percent: 100, stage: `Update v${result.latestVersion} flashed! Restarting…` });
      await pauseMs(420);

      if (typeof window !== 'undefined') {
        const url = new URL(window.location.href);
        url.searchParams.set('flashed', String(Date.now()));
        window.location.replace(url.toString());
      }
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Direct flash update failed.',
      };
    }
  }

  // Web / PWA direct flash update
  onProgress?.({ percent: 25, stage: 'Preparing new version…' });
  await pauseMs(200);
  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg?.waiting) {
        reg.waiting.postMessage({ type: 'SKIP_WAITING' });
      }
      await reg?.update().catch(() => undefined);
    } catch {
      // ignore SW issues
    }
  }
  onProgress?.({ percent: 75, stage: `Flashing v${result.latestVersion}…` });
  await pauseMs(280);
  onProgress?.({ percent: 100, stage: `Reloading v${result.latestVersion}…` });
  await pauseMs(260);

  if (typeof window !== 'undefined') {
    const url = new URL(window.location.href);
    url.searchParams.set('updated', String(Date.now()));
    window.location.replace(url.toString());
  }
  return { ok: true };
}
