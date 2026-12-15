import {getBrowserStorage} from '../browser-storage.js';
import {replaceContent} from '../ui/dom-renderer.js';
import {t} from '../i18n/index.js';
import {getThemePreference, effectiveTheme, nextTheme} from './preference.js';
import {themeSunIcon, themeMoonIcon, themeSystemIcon} from '../ui/action-icons.js';
/**
 * Theme is a local browser preference, not collection data.
 *
 * @param {((element: Element, content: *) => void)=} mountContent Content mount boundary.
 * @return {!Object} Theme application and switching operations.
 */
export function createThemeController(mountContent = replaceContent) {
  const themeMedia = window.matchMedia('(prefers-color-scheme: dark)');
  let themePreference = getThemePreference();
  /**
   * Applies the effective theme to the document and updates the theme-switching control.
   */
  function applyTheme() {
    const active = effectiveTheme(themePreference, themeMedia.matches);
    document.documentElement.dataset.theme = active;
    document.documentElement.style.colorScheme = active;
    const button = /** @type {HTMLButtonElement|null} */ (document.querySelector('[data-act=toggle-theme]'));
    if (button) {
      const icons = {light: themeSunIcon, dark: themeMoonIcon, system: themeSystemIcon};
      const labels = {light: t('ui.theme.light'), dark: t('ui.theme.dark'), system: t('ui.theme.auto')};
      mountContent(button, icons[themePreference]);
      button.setAttribute('data-theme-mode', themePreference);
      button.title = t('ui.theme.cycle', {current: labels[themePreference], next: labels[nextTheme(themePreference)]});
      button.setAttribute('aria-label', button.title);
    }
  }

  /**
   * Persists the next theme preference and applies it immediately.
   */
  function toggleTheme() {
    themePreference = nextTheme(themePreference);
    try {
      getBrowserStorage()?.setItem('whisky-theme', themePreference);
    }
    catch {
    }
    applyTheme();
  }
  themeMedia.addEventListener?.('change', () => {
    if (themePreference === 'system') {
      applyTheme();
    }
  });
  applyTheme();
  return {
    applyTheme, toggleTheme,
  };
}
