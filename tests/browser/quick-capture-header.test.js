import test from 'node:test';
import assert from 'node:assert/strict';
import {session} from './support.js';
import {requestJson as api} from '../helpers/server.js';

const widths = [320, 390, 768, 960, 961, 1024, 1280, 1440];
const desktop = '.capture-header-desktop';
const mobile = '.capture-header-mobile';
const button = '.capture-header-button';

async function capture(base, suffix, method = 'GET', body, token) {
  const response = await fetch(`${base}/api/quick-capture${suffix}`, {
    method, headers: {...(body ? {'Content-Type': 'application/json'} : {}), ...(token ? {'X-WCM-Capture': token} : {})},
    ...(body ? {body: JSON.stringify(body)} : {}),
  });
  assert.ok(response.ok, `${method} ${suffix}: ${response.status}`);
  return response.json();
}

// Restore a real server-issued credential through the production browser store.
// This also works in the DOM-only HTTP bridge, where localStorage is unavailable.
async function restoreConnection(page, connection) {
  await page.evaluate(async value => {
    const url = new URL('js/features/quick-capture-client.js', document.querySelector('script[type="module"][src]').src);
    const {saveCaptureConnection} = await import(url.href);
    saveCaptureConnection({}, value);
    window.dispatchEvent(new Event('storage'));
  }, connection);
}

async function availability(page, expected) {
  await page.waitForFunction(value => document.querySelector('.capture-header-indicator')?.dataset.availability === value, expected);
}

async function theme(page, value) {
  if (await page.locator('html').getAttribute('data-theme') !== value) await page.locator('[data-act="toggle-theme"]').click();
  await page.mouse.move(10, 200);
  await page.evaluate(() => {document.activeElement?.blur();});
}

async function geometry(page, width, originalHeight) {
  const visible = width > 960 ? desktop : mobile;
  const hidden = width > 960 ? mobile : desktop;
  assert.equal(await page.locator(hidden).isVisible(), false);
  const rect = await page.locator(`${visible} ${button}`).boundingBox();
  const header = await page.locator('.site-header').boundingBox();
  assert.ok(rect && rect.height >= 44 && rect.x >= 0 && rect.x + rect.width <= width + 1, `header button at ${width}px`);
  assert.ok(Math.abs(header.height - originalHeight - (width > 960 ? 0 : 44)) <= 1, `header height at ${width}px`);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `horizontal overflow at ${width}px`);
  assert.equal(await page.locator(`${visible} .capture-header-pending`).isVisible(), true);
}

test('browser: global quick-capture header tracks both devices across routes and themes without changing the app bar', async () => {
  await session(async ({page, peer, open, base}) => {
    const producer = await capture(base, '/start', 'POST', {});
    const bottles = [];
    for (let i = 1; i <= 3; i++) {
      const created = await api(base, '/api/bottlings', 'POST', {name: `Header fixture ${i}`, firstBottle: {inventoryNumber: `000${i}`}});
      assert.equal(created.status, 201);
      const item = {bottlingId: created.data.bottling.id, bottleId: created.data.bottle.id};
      bottles.push(item);
      await capture(base, '/items', 'POST', item, producer.token);
    }
    let statusRequests = 0;
    page.on('request', request => {if (request.url().endsWith('/api/quick-capture/status')) statusRequests++;});
    await open();
    await page.locator('.collection-heading').waitFor();
    assert.equal(await page.locator(button).count(), 0);
    assert.equal(statusRequests, 0);
    const heights = new Map();
    for (const width of widths) {
      await page.setViewportSize({width, height: 900});
      heights.set(width, (await page.locator('.site-header').boundingBox()).height);
    }
    await restoreConnection(page, {role: 'producer', ...producer});
    await availability(page, 'waiting');
    assert.match(await page.locator(`${desktop} ${button}`).getAttribute('aria-label'), /Warte auf Kopplung/);
    const phone = await peer();
    await phone.open();
    const receiver = await capture(base, '/join', 'POST', {code: producer.code, name: 'iPhone', type: 'iphone', browser: 'Safari'});
    await restoreConnection(phone.page, {role: 'receiver', ...receiver});
    await availability(page, 'online');
    await availability(phone.page, 'online');
    assert.equal(await page.locator(`${desktop} .capture-header-name`).innerText(), 'iPhone');
    assert.equal(await phone.page.locator(`${mobile} .capture-header-name`).innerText(), 'Laptop');
    assert.equal(await page.locator(`${desktop} .capture-header-pending`).innerText(), '3 offen');
    assert.equal(await phone.page.locator(`${mobile} .capture-header-pending`).innerText(), '3 offen');
    for (const width of widths) {
      await page.setViewportSize({width, height: 900});
      for (const mode of ['dark', 'light']) {
        await theme(page, mode);
        await geometry(page, width, heights.get(width));
      }
    }
    const name = 'Langer Gerätename ' + 'W'.repeat(60);
    await capture(base, '/receiver', 'PATCH', {name, type: 'iphone', browser: 'Safari'}, receiver.token);
    await page.waitForFunction(value => document.querySelector('.capture-header-name')?.textContent === value, name);
    for (const width of [320, 961, 1280]) {
      await page.setViewportSize({width, height: 900});
      await geometry(page, width, heights.get(width));
    }
    // A temporary connection failure must not display a green indicator or lose the queue.
    const statusPath = '**/api/quick-capture/status';
    await page.route(statusPath, route => route.fulfill({status: 503, contentType: 'application/json', headers: {'Access-Control-Allow-Origin': '*'}, body: '{}'}));
    await availability(page, 'offline');
    assert.equal(await page.locator(`${desktop} .capture-header-pending`).innerText(), '3 offen');
    await page.unroute(statusPath);
    await availability(page, 'online');
    // Both forms of the button open the existing route, not a second capture editor.
    await page.locator(`${desktop} ${button}`).click();
    await page.locator('.quick-capture-page').waitFor();
    await phone.page.locator(`${mobile} ${button}`).click();
    await phone.page.locator('.quick-capture-active').waitFor();
    await capture(base, '/complete', 'POST', {bottleId: bottles[0].bottleId}, receiver.token);
    await page.waitForFunction(() => document.querySelector('.capture-header-pending')?.textContent === '2 offen');
    await phone.page.waitForFunction(() => document.querySelector('.capture-header-pending')?.textContent === '2 offen');
    await page.locator('.brand').click();
    await page.locator('.collection-heading').waitFor();
    await phone.page.locator('.brand').click();
    await phone.page.locator('.collection-heading').waitFor();
    await capture(base, '/receiver', 'DELETE', undefined, receiver.token);
    await availability(page, 'waiting');
    await phone.page.locator(button).first().waitFor({state: 'detached'});
    await capture(base, '', 'DELETE', undefined, producer.token);
    await page.locator(button).first().waitFor({state: 'detached'});
    assert.ok(Math.abs((await page.locator('.site-header').boundingBox()).height - heights.get(1280)) <= 1);
  });
});

test('browser: one capture poll per visible tab switches projection, aborts timed-out reads and resumes', async () => {
  await session(async ({page, peer, open, base}) => {
    const producer = await capture(base, '/start', 'POST', {});
    const receiver = await capture(base, '/join', 'POST', {code: producer.code, name: 'Phone', type: 'iphone'}, undefined);
    await open();
    const phone = await peer();
    await phone.open();
    await restoreConnection(phone.page, {role: 'receiver', ...receiver});
    // Observe the actual application's fetch calls, including a deliberately hung transport.
    // The hung request only rejects if the application aborts its own signal.
    await page.evaluate(() => {
      const original = window.fetch.bind(window);
      const polls = window.__capturePolls = {compact: 0, full: 0, hang: null, blocked: 0, aborted: 0};
      window.fetch = (url, options) => {
        const path = new URL(url, document.baseURI).pathname;
        const kind = path === '/api/quick-capture/status' ? 'compact' : path === '/api/quick-capture' ? 'full' : null;
        if (kind && (options?.method || 'GET') === 'GET') {
          polls[kind]++;
          if (polls.hang === kind) {
            polls.hang = null;
            polls.blocked++;
            return new Promise((_resolve, reject) => {
              options.signal?.addEventListener('abort', () => {
                polls.aborted++;
                reject(new DOMException('Aborted', 'AbortError'));
              }, {once: true});
            });
          }
        }
        return original(url, options);
      };
    });
    await restoreConnection(page, {role: 'producer', ...producer});
    await availability(page, 'online');
    await page.waitForFunction(() => window.__capturePolls.compact >= 2);
    assert.equal(await page.evaluate(() => window.__capturePolls.full), 0);

    // Compact status timeout marks the indicator offline, then the next poll recovers.
    await page.evaluate(() => {window.__capturePolls.hang = 'compact';});
    await page.waitForFunction(() => window.__capturePolls.blocked === 1);
    await page.waitForFunction(() => window.__capturePolls.aborted === 1, null, {timeout: 7500});
    await availability(page, 'offline');
    await availability(page, 'online');

    // Route change cancels an outstanding compact request instead of creating parallel polling loops.
    await page.evaluate(() => {window.__capturePolls.hang = 'compact';});
    await page.waitForFunction(() => window.__capturePolls.blocked === 2);
    await page.locator(`${desktop} ${button}`).click();
    await page.locator('.quick-capture-device-status').waitFor();
    await page.waitForFunction(() => window.__capturePolls.aborted === 2);
    const compactCount = await page.evaluate(() => window.__capturePolls.compact);
    const fullCount = await page.evaluate(() => window.__capturePolls.full);
    await page.waitForFunction(count => window.__capturePolls.full >= count + 2, fullCount);
    assert.equal(await page.evaluate(() => window.__capturePolls.compact), compactCount, 'editor and header must share full queue reads');
    await availability(page, 'online');

    // A stalled full queue read also has a deadline, and both consumers show the failure.
    await page.evaluate(() => {window.__capturePolls.hang = 'full';});
    await page.waitForFunction(() => window.__capturePolls.blocked === 3);
    await page.waitForFunction(() => window.__capturePolls.aborted === 3, null, {timeout: 7500});
    await availability(page, 'offline');
    assert.equal(await page.locator('.quick-capture-device-status').getAttribute('data-availability'), 'offline');
    await availability(page, 'online');
    assert.equal(await page.locator('.quick-capture-device-status').getAttribute('data-availability'), 'online');
    await page.locator('.brand').click();
    await page.locator('.collection-heading').waitFor();
    const afterFull = await page.evaluate(() => window.__capturePolls.full);
    const afterCompact = await page.evaluate(() => window.__capturePolls.compact);
    await page.waitForFunction(count => window.__capturePolls.compact >= count + 2, afterCompact);
    assert.equal(await page.evaluate(() => window.__capturePolls.full), afterFull, 'full queue polling must stop after route departure');
  });
});
