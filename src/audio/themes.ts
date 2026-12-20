export type AppThemeId = 'studio-dark' | 'daylight' | 'midnight' | 'forest';

export interface AppThemeDefinition {
  id: AppThemeId;
  name: string;
  description: string;
  isDark: boolean;
  swatches: readonly [string, string, string];
  canvas: string;
  panel: string;
  accent: string;
  waveBar: string;
  waveBarMuted: string;
  waveHairline: string;
  mutedClipBg: string;
  mutedClipBorder: string;
  mutedClipHeaderBg: string;
  mutedClipHeaderInk: string;
  clipHeaderInk: string;
}

export const THEME_STORAGE_KEY = 'dharmi-edits:theme';
export const DEFAULT_THEME_ID: AppThemeId = 'studio-dark';

export const APP_THEMES: readonly AppThemeDefinition[] = [
  {
    id: 'studio-dark',
    name: 'Studio Dark',
    description: 'Warm charcoal mastering console with amber controls',
    isDark: true,
    swatches: ['#141518', '#1B1D22', '#E59528'],
    canvas: '#141518',
    panel: '#1B1D22',
    accent: '#E59528',
    waveBar: 'rgba(244, 246, 250, 0.84)',
    waveBarMuted: 'rgba(180, 186, 198, 0.34)',
    waveHairline: 'rgba(255, 255, 255, 0.14)',
    mutedClipBg: '#252830',
    mutedClipBorder: '#363A45',
    mutedClipHeaderBg: '#2E323C',
    mutedClipHeaderInk: '#B5BBC7',
    clipHeaderInk: '#121316',
  },
  {
    id: 'daylight',
    name: 'Daylight',
    description: 'Crisp studio light canvas for bright workspaces',
    isDark: false,
    swatches: ['#F4F6F9', '#FFFFFF', '#B45309'],
    canvas: '#F4F6F9',
    panel: '#FFFFFF',
    accent: '#B45309',
    waveBar: 'rgba(17, 24, 39, 0.80)',
    waveBarMuted: 'rgba(100, 116, 139, 0.42)',
    waveHairline: 'rgba(15, 23, 42, 0.14)',
    mutedClipBg: '#E4E8F0',
    mutedClipBorder: '#C5CDD9',
    mutedClipHeaderBg: '#D4DBE6',
    mutedClipHeaderInk: '#475569',
    clipHeaderInk: '#111827',
  },
  {
    id: 'midnight',
    name: 'Midnight Blue',
    description: 'Deep navy slate workspace with crisp sky highlights',
    isDark: true,
    swatches: ['#0B111B', '#111A2B', '#38BDF8'],
    canvas: '#0B111B',
    panel: '#111A2B',
    accent: '#38BDF8',
    waveBar: 'rgba(235, 241, 250, 0.84)',
    waveBarMuted: 'rgba(140, 160, 190, 0.34)',
    waveHairline: 'rgba(235, 241, 250, 0.14)',
    mutedClipBg: '#19253C',
    mutedClipBorder: '#2C3E5E',
    mutedClipHeaderBg: '#21304C',
    mutedClipHeaderInk: '#9CB0CE',
    clipHeaderInk: '#09111C',
  },
  {
    id: 'forest',
    name: 'Emerald Studio',
    description: 'Deep pine console with balanced mint accents',
    isDark: true,
    swatches: ['#0E1512', '#141E1A', '#34D399'],
    canvas: '#0E1512',
    panel: '#141E1A',
    accent: '#34D399',
    waveBar: 'rgba(235, 243, 238, 0.84)',
    waveBarMuted: 'rgba(140, 163, 150, 0.34)',
    waveHairline: 'rgba(235, 243, 238, 0.14)',
    mutedClipBg: '#1C2B25',
    mutedClipBorder: '#2E443B',
    mutedClipHeaderBg: '#23362E',
    mutedClipHeaderInk: '#9DB5A7',
    clipHeaderInk: '#071710',
  },
];

export function resolveThemeId(value: string | null | undefined): AppThemeId {
  if (value === 'studio-dark' || value === 'daylight' || value === 'midnight' || value === 'forest') {
    return value;
  }
  return DEFAULT_THEME_ID;
}

export function getThemeDefinition(themeId: AppThemeId): AppThemeDefinition {
  return APP_THEMES.find((t) => t.id === themeId) ?? APP_THEMES[0];
}

export function readStoredThemeId(): AppThemeId {
  try {
    if (typeof window === 'undefined') return DEFAULT_THEME_ID;
    return resolveThemeId(window.localStorage.getItem(THEME_STORAGE_KEY));
  } catch {
    return DEFAULT_THEME_ID;
  }
}

export function applyThemeToDocument(themeId: AppThemeId): AppThemeDefinition {
  const theme = getThemeDefinition(themeId);
  if (typeof document !== 'undefined') {
    const root = document.documentElement;
    root.dataset.theme = theme.id;
    root.classList.toggle('dark', theme.isDark);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', theme.canvas);
    }
  }
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme.id);
    }
  } catch {
    // Storage may be unavailable in restricted frames
  }
  return theme;
}
