import {getBrowserStorage} from '../browser-storage.js';

/**
 * Browser preference only; never persisted in the collection JSON.
 *
 * @param {*=} storage Storage adapter used to load or save preferences.
 * @return {'dark'|'light'|'system'} Stored preference or system when absent or inaccessible.
 */
export function getThemePreference(storage) {
  try {
    const source = storage === undefined ? getBrowserStorage() : storage;
    const value = source?.getItem('whisky-theme');
    return value === 'dark' || value === 'light' ? value : 'system';
  }
  catch {
    return 'system';
  }
}

/**
 * Resolves the visible theme from the stored preference and system setting.
 *
 * @param {*} preference Stored theme preference; any value other than light or dark follows the system.
 * @param {boolean=} systemDark Whether the operating system currently prefers dark mode.
 * @return {'dark'|'light'} Effective browser theme.
 */
export function effectiveTheme(preference, systemDark = false) {
  if (preference === 'light' || preference === 'dark') {
    return preference;
  }
  return systemDark ? 'dark' : 'light';
}

/**
 * Selects the next theme preference in the user's cycle.
 *
 * @param {string} preference Selected theme preference, not the effective theme.
 * @return {'dark'|'light'|'system'} Next preference in the light/dark/system cycle.
 */
export function nextTheme(preference) {
  return preference === 'light' ? 'dark' : preference === 'dark' ? 'system' : 'light';
}
