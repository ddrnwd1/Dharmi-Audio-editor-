import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Palette } from 'lucide-react';
import { APP_THEMES, getThemeDefinition, type AppThemeId } from '../audio/themes';

interface ThemeSwitcherProps {
  themeId: AppThemeId;
  onChangeTheme: (themeId: AppThemeId) => void;
}

export const ThemeSwitcher: React.FC<ThemeSwitcherProps> = ({ themeId, onChangeTheme }) => {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const activeTheme = getThemeDefinition(themeId);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
      }
    };
    window.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        type="button"
        data-testid="theme-selector-button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Change color theme (current: ${activeTheme.name})`}
        title={`Theme: ${activeTheme.name}`}
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-1.5 p-1.5 sm:px-2.5 sm:py-1.5 text-xs font-medium rounded-md border border-line bg-panel-alt text-ink-secondary hover:text-ink hover:bg-surface transition-colors whitespace-nowrap shrink-0"
      >
        <Palette className="w-3.5 h-3.5 text-accent shrink-0" />
        <span className="hidden md:inline">{activeTheme.name}</span>
        <span className="hidden sm:inline md:hidden">Theme</span>
        <ChevronDown
          className={`hidden sm:block w-3 h-3 text-ink-muted transition-transform duration-150 ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {open && (
        <div
          data-testid="theme-selector-menu"
          role="menu"
          aria-label="Application themes"
          className="absolute right-0 top-full mt-1.5 z-50 w-64 rounded-lg bg-panel border border-line-strong shadow-2xl p-1.5 space-y-0.5"
        >
          <p className="px-2.5 py-1.5 text-[11px] font-medium text-ink-muted border-b border-line mb-1">
            Studio Theme
          </p>
          {APP_THEMES.map((theme) => {
            const selected = theme.id === themeId;
            return (
              <button
                key={theme.id}
                type="button"
                role="menuitemradio"
                aria-checked={selected}
                data-testid={`theme-option-${theme.id}`}
                onClick={() => {
                  onChangeTheme(theme.id);
                  setOpen(false);
                }}
                className={`w-full flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-md text-left transition-colors ${
                  selected
                    ? 'bg-accent-soft text-ink'
                    : 'text-ink-secondary hover:text-ink hover:bg-surface'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className="flex items-center shrink-0 rounded overflow-hidden border border-line-strong w-7 h-5"
                    aria-hidden="true"
                  >
                    <span className="flex-1 h-full" style={{ backgroundColor: theme.swatches[0] }} />
                    <span className="flex-1 h-full" style={{ backgroundColor: theme.swatches[1] }} />
                    <span className="w-2 h-full" style={{ backgroundColor: theme.swatches[2] }} />
                  </span>
                  <div className="min-w-0">
                    <span className="block text-xs font-semibold text-ink truncate">
                      {theme.name}
                    </span>
                    <span className="block text-[10px] text-ink-muted truncate">
                      {theme.description}
                    </span>
                  </div>
                </div>
                {selected && <Check className="w-3.5 h-3.5 text-accent shrink-0" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
