export const ANDROID_APP_ID = 'com.dharmi.audioeditor';
export const ANDROID_APP_NAME = 'Dharmi Audio Editor';
export const ANDROID_APK_FILENAME = 'Dharmi-Audio-Editor.apk';

/**
 * Converts a semver string like "2.1.1" into a strictly increasing Android integer versionCode:
 * major * 10000 + minor * 100 + patch (e.g. "2.1.1" -> 20101).
 */
export function semverToAndroidVersionCode(version: string): number {
  const cleaned = version.trim().replace(/^v/i, '').split(/[-+]/)[0] ?? '';
  const parts = cleaned.split('.').map((p) => {
    const n = Number.parseInt(p, 10);
    return Number.isFinite(n) && n >= 0 ? Math.min(99, n) : 0;
  });
  const major = parts[0] ?? 1;
  const minor = parts[1] ?? 0;
  const patch = parts[2] ?? 0;
  const code = major * 10000 + minor * 100 + patch;
  return code >= 1 ? code : 1;
}

export function getVersionedApkFilename(version: string): string {
  const cleaned = version.trim().replace(/^v/i, '') || '1.0.0';
  return `Dharmi-Audio-Editor-v${cleaned}.apk`;
}

export function isNativeCapacitorAndroid(): boolean {
  if (typeof window === 'undefined') return false;
  const cap = (window as unknown as {
    Capacitor?: {
      isNativePlatform?: () => boolean;
      getPlatform?: () => string;
    };
  }).Capacitor;
  if (!cap) return false;
  try {
    return Boolean(cap.isNativePlatform?.() && cap.getPlatform?.() === 'android');
  } catch {
    return false;
  }
}

export function uint8ArrayToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

export function syncGradleVersionText(
  gradleText: string,
  version: string,
): string {
  const cleanVersion = version.trim().replace(/^v/i, '') || '1.0.0';
  const versionCode = semverToAndroidVersionCode(cleanVersion);
  return gradleText
    .replace(/versionCode\s+\d+/g, `versionCode ${versionCode}`)
    .replace(/versionName\s+"[^"]*"/g, `versionName "${cleanVersion}"`);
}
