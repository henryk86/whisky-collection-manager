import test, {before, after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {chromium, firefox, webkit} from 'playwright-core';
import {startTestServer, requestJson} from '../helpers/server.js';
import {installHttpBridge} from './http-bridge.js';
import {quiesceRoutePage} from './route-lifecycle.js';
// Some managed environments block all top-level browser URLs. The explicit DOM
// mode renders real modules/CSS via intercepted requests; History is stubbed
// there.
// Normal local/CI runs use real navigation. Neither mode tests optical
// recognition.
export const domOnly = process.env.WHISKY_BROWSER_DOM_ONLY === 'true';
export const browserEngine = process.env.WHISKY_BROWSER_ENGINE || 'chromium';
let browser;
let softwareWebGL = false;

// Only suites that require actual WebGL rendering opt into the headless
// Chromium software backend. Other browser tests keep their normal launch.
export function enableSoftwareWebGL() {
  softwareWebGL = true;
}
let failedSessionCapture = 0;
before(async () => {
  assert.ok(['chromium', 'firefox', 'webkit'].includes(browserEngine), `Unsupported browser engine: ${browserEngine}`);
  assert.ok(!domOnly || browserEngine === 'chromium', 'DOM-only mode supports Chromium only');
  browser = await ({chromium, firefox, webkit})[browserEngine].launch({
    executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined,
    headless: true,
    args: browserEngine === 'chromium' ? [
      ...(process.env.CI || domOnly ? ['--no-sandbox'] : []),
      ...(softwareWebGL ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : []),
    ] : [],
  });
  fs.mkdirSync('test-artifacts', {recursive: true, });
});
after(async () => {
  await browser?.close();
});
/**
 * Controls app for support.
 *
 * @param {*} page Page used by this operation.
 * @param {*} base Base used by this operation.
 * @param {!Object=} options Optional configuration for the operation.
 */
async function openApp(page, base, options = {}) {
  if (!domOnly) {
    await page.goto(`${base}/${options.query || ''}`);
    await waitForInitialContent(page, options);
    return;
  }
  await page.goto(`about:blank${options.query || ''}`);
  await page.evaluate(() => {
    window.__historyCalls = [];
    for (const method of ['pushState', 'replaceState']) {
      history[method] = (...args) => window.__historyCalls.push({
        method, url: args[2],
      });
    }
  });
  const html = await (await fetch(base)).text();
  await page.setContent(html.replace('<head>', `<head><base href="${base}/">`));
  await waitForInitialContent(page, options);
}

/**
 * Waits for the initial route, not merely the shell shown during loading.
 * Images and independently loaded detail storage may still be pending.
 * @param {*} page Playwright page.
 * @param {{waitForSetup?: boolean}=} options Explicitly expect the first-run notice.
 */
async function waitForInitialContent(page, options = {}) {
  if (options.waitForSetup) {
    await page.locator('[data-act="auth-setup-continue"]').waitFor({state: 'visible'});
    return;
  }
  await page.locator('#app:has(> .site-header) > main:not(:has(> .ds-loading-state))').waitFor({state: 'visible'});
}

/**
 * Creates an isolated browser session for a functional scenario.
 *
 * @param {Function} callback Callback invoked by this operation.
 * @param {*=} activeBrowser Active browser used by this operation.
 * @param {!Object=} serverOptions Options forwarded to the isolated test server.
 */
export async function session(callback, activeBrowser = browser, serverOptions = {}) {
  const server = await startTestServer(serverOptions);
  const peers = [];
  let context;
  let page;
  let bridge;
  const errors = [];
  const failures = [];
  try {
    context = await activeBrowser.newContext({
      viewport: {
        width: 1366, height: 900,
      },
    });
    page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    if (domOnly) bridge = await installHttpBridge(context, server.base);
    await callback({
      ...server, page,
      // A completely separate context shares only the isolated server, never
      // browser storage, cookies, state, or an HTTP bridge.
      peer: async (viewport = {width: 390, height: 844}) => {
        const peerContext = await activeBrowser.newContext({viewport});
        const peer = {context: peerContext, page: null, bridge: null};
        peers.push(peer);
        peer.page = await peerContext.newPage();
        peer.page.on('pageerror', error => errors.push(`Peer: ${error.message}`));
        if (domOnly) peer.bridge = await installHttpBridge(peerContext, server.base);
        return {page: peer.page, open: (options = {}) => openApp(peer.page, server.base, options)};
      },
      /**
       * Opens the requested document without registering duplicate routes.
       * @param {*} options Options controlling the operation.
       * @return {!Promise<*>} Promise for the asynchronous operation.
       */
      open: async (options = {}) => {
        if (!bridge && options.localeOverrides) bridge = await installHttpBridge(context, server.base);
        bridge?.setLocaleOverrides(options.localeOverrides);
        await openApp(page, server.base, options);
      },
    });
    assert.deepEqual(errors, [], 'Unexpected browser errors');
  }
  catch (error) {
    failures.push(error);
    // Screenshot is diagnostic only; never replace the original assertion.
    // Generated exclusively from synthetic per-test fixtures, not user data.
    const filename = `test-artifacts/browser-failure-${process.pid}-${++failedSessionCapture}.png`;
    try {
      await page?.screenshot({
        path: filename, fullPage: true, animations: 'disabled',
      });
    }
    catch { /* A crashed or closed page must not conceal the original error. */}
  }
  finally {
    // Finish each cleanup step even if an earlier one fails. Report both the
    // scenario and infrastructure errors rather than masking either one.
    async function cleanup(action) {
      try {await action();} catch (error) {failures.push(error);}
    }
    if (bridge) await cleanup(() => quiesceRoutePage(page, bridge));
    await cleanup(() => context?.close());
    if (bridge) {
      await cleanup(() => bridge.drain());
      await cleanup(() => bridge.assertHealthy());
    }
    for (const peer of peers) {
      if (peer.bridge) await cleanup(() => quiesceRoutePage(peer.page, peer.bridge));
      await cleanup(() => peer.context.close());
      if (peer.bridge) {
        await cleanup(() => peer.bridge.drain());
        await cleanup(() => peer.bridge.assertHealthy());
      }
    }
    await cleanup(() => server.stop());
  }
  if (failures.length === 1) throw failures[0];
  if (failures.length) throw new AggregateError(failures, 'Browser scenario and cleanup failures');
}

/**
 * Selects an explicit theme preference using the shared three-state header button.
 * @param {*} page Browser page.
 * @param {'light'|'dark'|'system'} mode Desired theme preference.
 */
export async function setThemeMode(page, mode) {
  const button = page.locator('header [data-act="toggle-theme"]');
  for (let i = 0; i < 3 && await button.getAttribute('data-theme-mode') !== mode; i++) {
    await button.click();
  }
  assert.equal(await button.getAttribute('data-theme-mode'), mode);
  if (mode !== 'system') assert.equal(await page.locator('html').getAttribute('data-theme'), mode);
}

/**
 * Controls settings from menu for support.
 *
 * @param {*} page Page used by this operation.
 */
export async function openSettingsFromMenu(page) {
  await page.locator('header [data-act="toggle-menu"]').click();
  await page.locator('#site-drawer [data-act="goto-settings-menu"]').click();
  await page.getByRole('heading', {name: 'Einstellungen & Datensicherung'}).waitFor();
}
// Settings have mutually exclusive panels. Tests must explicitly open
// the required panel instead of interacting with controls hidden in another
// one.
// Use the same desktop navigation/mobile selector as a real user.

/**
 * Controls settings section for support.
 *
 * @param {*} page Page used by this operation.
 * @param {string} id Identifier used to select the relevant record.
 */
export async function openSettingsSection(page, id) {
  const desktop = page.locator(`.settings-page .section-nav-desktop [data-settings-section="${id}"]`);
  if (await desktop.isVisible()) await desktop.click();
  else await page.locator('.settings-page [data-section-switch="settings"]').selectOption(id);
  await page.locator(`[data-settings-panel="${id}"]`).waitFor({state: 'visible'});
}

/**
 * Initializes a test collection and its warehouse fixtures.
 *
 * @param {*} base Base used by this operation.
 * @param {string=} number Number used by this operation.
 * @return {!Promise<*>} Promise fulfilled when the operation completes.
 */
export async function seed(base, number = '000123') {
  const result = await requestJson(base, '/api/bottlings', 'POST', {
    name: 'Browser Test Blend',
    whiskyType: 'blended_malt',
    abv: 46,
    volumeMl: 700,
    firstBottle: {
      inventoryNumber: number, status: 'closed',
    },
  });
  assert.equal(result.status, 201);
  return result.data;
}

/**
 * Installs a deterministic barcode decoder for browser tests.
 *
 * @param {*} page Page used by this operation.
 */
export async function mockDecoder(page) {
  await page.evaluate(() => {
    Object.defineProperty(window, 'isSecureContext', {
      configurable: true, value: true,
    });
    if (!navigator.mediaDevices?.getUserMedia) {
      Object.defineProperty(navigator, 'mediaDevices', {
        configurable: true, value: {
          /**
           * Retrieves user media from the available state.
           */
          getUserMedia() {
          },
        },
      });
    }
    window.Html5QrcodeSupportedFormats = {
      QR_CODE: 0, CODE_128: 1,
    };
    window.__stopped = 0;
    window.Html5Qrcode = class {
      /**
       * Performs the start lifecycle action.
       *
       * @param {*} camera Value used by this operation.
       * @param {*} options Options controlling the operation.
       * @param {*} decoded Value used by this operation.
       * @return {!Promise<*>} Promise for the asynchronous operation.
       */
      async start(camera, options, decoded) {
        window.__decoded = decoded;
      }

      /**
       * Performs the stop lifecycle action.
       * @return {!Promise<*>} Promise for the asynchronous operation.
       */
      async stop() {
        window.__stopped++;
      }

      /**
       * Updates the clear state for its caller.
       */
      clear() {
      }
    };
  });
}

export {chromium};
