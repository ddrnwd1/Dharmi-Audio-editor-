import test from 'node:test';
import assert from 'node:assert/strict';
import {
  APP_THEMES,
  DEFAULT_THEME_ID,
  getThemeDefinition,
  resolveThemeId,
} from './themes';

test('APP_THEMES includes Studio Dark, Daylight, Midnight Blue, and Emerald Studio with distinct palettes', () => {
  assert.equal(APP_THEMES.length, 4);
  const ids = APP_THEMES.map((t) => t.id);
  assert.deepEqual(ids, ['studio-dark', 'daylight', 'midnight', 'forest']);

  const daylight = getThemeDefinition('daylight');
  assert.equal(daylight.isDark, false);
  assert.notEqual(daylight.waveBar, getThemeDefinition('studio-dark').waveBar);

  for (const theme of APP_THEMES) {
    assert.ok(theme.name.length > 0);
    assert.equal(theme.swatches.length, 3);
    assert.ok(theme.canvas.startsWith('#'));
    assert.ok(theme.accent.startsWith('#'));
  }
});

test('resolveThemeId validates known theme IDs and falls back safely to Studio Dark', () => {
  assert.equal(resolveThemeId('daylight'), 'daylight');
  assert.equal(resolveThemeId('midnight'), 'midnight');
  assert.equal(resolveThemeId('forest'), 'forest');
  assert.equal(resolveThemeId('studio-dark'), 'studio-dark');
  assert.equal(resolveThemeId('unknown-theme'), DEFAULT_THEME_ID);
  assert.equal(resolveThemeId(null), DEFAULT_THEME_ID);
  assert.equal(resolveThemeId(undefined), DEFAULT_THEME_ID);
});
