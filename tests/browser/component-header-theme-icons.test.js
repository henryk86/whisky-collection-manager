import {domElements, domEqual, domContains, assertDom} from './component-dom.js';
import {captureContent} from '../helpers/capture-rendering.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {themeMoonIcon, themeSunIcon, themeSystemIcon} from '../../public/js/ui/action-icons.js';
import {createThemeController} from '../../public/js/theme/controller.js';
import {createShell} from '../../public/js/ui/shell.js';

test(
  'theme toggle uses shared, device-independent SVGs rather than platform-specific characters',
  async () => {
    for (const icon of [themeMoonIcon, themeSunIcon, themeSystemIcon]) {
      await assertDom(icon, "svg.theme-icon");
      assert.ok((await domElements(icon, '[viewBox="0 0 24 24"]')).length > 0);
      assert.ok((await domElements(icon, '[stroke="currentColor"]')).length > 0);
      assert.ok((await domElements(icon, '[aria-hidden="true"]')).length > 0);
      assert.equal((await domElements(icon, 'svg')).length, 1);
    }
    await assertDom(themeSystemIcon, 'svg[data-theme-icon="system"] > circle[cx="12"][cy="12"][r="9"]');
    await assertDom(themeSystemIcon, 'svg[data-theme-icon="system"] > path[fill="currentColor"][stroke="none"][d="M12 3 A9 9 0 0 0 12 21 Z"]');
    assert.equal((await domElements(themeSystemIcon, 'rect')).length, 0);
    assert.equal(await domEqual(themeMoonIcon, themeSunIcon), false);
    assert.equal(await domEqual(themeMoonIcon, themeSystemIcon), false);
    assert.equal(await domEqual(themeSunIcon, themeSystemIcon), false);
    const root = {renderedContent: ''};
    createShell({
      mountContent: captureContent,
      root,
      state: {version: '0.8.5', modal: null},
      /**
       * Updates theme in the current state.
       */
      applyTheme() {},
      /**
       * Renders modal in the current view.
       */
      renderModal() {},
    })('');
    await assertDom(root.renderedContent, '[data-act="toggle-theme"]');
    assert.ok(await domContains(root.renderedContent, themeSystemIcon));
  }
);

test(
  'theme controller cycles stored modes, updates accessible labels and follows system only in auto mode',
  async () => {
    const original = {
      window: globalThis.window,
      document: globalThis.document,
    };
    const saved = new Map([['whisky-theme', 'light']]);
    const attributes = {};
    const button = {
      renderedContent: '',
      title: '',
      /**
       * Updates attribute in the current state.
       *
       * @param {*} key Key used to select or group values.
       * @param {*} value Value to process.
       */
      setAttribute: (key, value) => {attributes[key] = value;},
    };
    const root = {dataset: {}, style: {}};
    let mediaChange;
    const media = {
      matches: false,
      /**
       * Captures the listener for a simulated system theme change.
       * @param {string} event Media query event.
       * @param {Function} listener Registered callback.
       */
      addEventListener(event, listener) {
        assert.equal(event, 'change');
        mediaChange = listener;
      },
    };
    try {
      globalThis.window = {
        /**
         * Derives the match media result from the supplied values.
         * @return {!Object} Result computed from the supplied inputs.
         */
        matchMedia: () => media,
      };
      globalThis.window.localStorage = {
        /**
         * Retrieves item from the available state.
         *
         * @param {string} key Key used to select or group values.
         * @return {?string} Stored fixture preference, or null when absent.
         */
        getItem: key => saved.get(key) ?? null,
        /**
         * Updates item in the current state.
         *
         * @param {string} key Key used to select or group values.
         * @param {string} value Value to process.
         * @return {!Map<*, *>} Result computed from the supplied inputs.
         */
        setItem: (key, value) => saved.set(key, value),
      };
      globalThis.document = {
        documentElement: root,
        /**
         * Derives the query selector result from the supplied values.
         * @return {!Object} Result computed from the supplied inputs.
         */
        querySelector: () =>
          button,
      };
      const theme = createThemeController(captureContent);
      /**
       * Checks both the effective document theme and the selected control state.
       * @param {string} mode Expected stored preference.
       * @param {string} active Expected effective theme.
       * @param {*} icon Expected shared SVG.
       * @param {string} title Expected accessible label.
       */
      async function expectMode(mode, active, icon, title) {
        assert.equal(attributes['data-theme-mode'], mode);
        assert.equal(root.dataset.theme, active);
        assert.equal(root.style.colorScheme, active);
        assert.ok(await domEqual(button.renderedContent, icon));
        assert.equal(button.title, title);
        assert.equal(attributes['aria-label'], title);
        assert.equal(attributes['aria-pressed'], undefined);
        assert.equal(saved.get('whisky-theme'), mode);
      }
      await expectMode('light', 'light', themeSunIcon, 'Farbschema: Light Mode. Nächster Modus: Dark Mode.');
      media.matches = true;
      mediaChange();
      await expectMode('light', 'light', themeSunIcon, 'Farbschema: Light Mode. Nächster Modus: Dark Mode.');
      theme.toggleTheme();
      await expectMode('dark', 'dark', themeMoonIcon, 'Farbschema: Dark Mode. Nächster Modus: Auto (System).');
      media.matches = false;
      mediaChange();
      await expectMode('dark', 'dark', themeMoonIcon, 'Farbschema: Dark Mode. Nächster Modus: Auto (System).');
      theme.toggleTheme();
      await expectMode('system', 'light', themeSystemIcon, 'Farbschema: Auto (System). Nächster Modus: Light Mode.');
      media.matches = true;
      mediaChange();
      await expectMode('system', 'dark', themeSystemIcon, 'Farbschema: Auto (System). Nächster Modus: Light Mode.');
      const restored = createThemeController(captureContent);
      await expectMode('system', 'dark', themeSystemIcon, 'Farbschema: Auto (System). Nächster Modus: Light Mode.');
      restored.toggleTheme();
      await expectMode('light', 'light', themeSunIcon, 'Farbschema: Light Mode. Nächster Modus: Dark Mode.');
    } finally {
      for (const [key, value] of Object.entries(original)) {
        if (value === undefined) delete globalThis[key]; else globalThis[key] = value;
      }
    }
  }
);
