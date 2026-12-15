import test from 'node:test';
import assert from 'node:assert/strict';
import {getThemePreference, effectiveTheme, nextTheme}
  from '../../public/js/theme/preference.js';
test('theme defaults to system preference', () => {
  assert.equal(getThemePreference({
    /**
     * Retrieves item from the available state.
     * @return {?*} Result or null when no value is available.
     */
    getItem() {
      return null;
    },
  }), 'system');
  assert.equal(getThemePreference({getItem: () => 'system'}), 'system');
  assert.equal(effectiveTheme('system', true), 'dark');
  assert.equal(effectiveTheme('system', false), 'light');
});
test('light and dark override system preference', () => {
  assert.equal(effectiveTheme('dark', false), 'dark');
  assert.equal(effectiveTheme('light', true), 'light');
});
test('theme preference cycles through light, dark and system and ignores invalid stored data', () => {
  assert.equal(nextTheme('light'), 'dark');
  assert.equal(nextTheme('dark'), 'system');
  assert.equal(nextTheme('system'), 'light');
  assert.equal(getThemePreference({
    /**
     * Retrieves item from the available state.
     * @return {string} Unsupported stored theme value used to exercise fallback handling.
     */
    getItem() {
      return 'unexpected';
    },
  }), 'system');
  assert.equal(getThemePreference({
    /**
     * Retrieves item from the available state.
     */
    getItem() {
      throw Error('blocked');
    },
  }), 'system');
});
