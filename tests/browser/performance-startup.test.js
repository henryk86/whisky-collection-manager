import test from 'node:test';
import assert from 'node:assert/strict';
import {session, domOnly, browserEngine} from './support.js';
import {observePayloads, resourcePath, versionedTransfers, startCpuMeasurement, observeBuildTransfers} from './performance-metrics.js';
import {requestJson} from '../helpers/server.js';

const detailBytes = {js: 520000, templates: 56000, api: 12000};
const sharedBytes = {locales: 414500, css: 347000, models: 0};

test('browser: direct detail renders before storage and without full collection or unrelated features', async t => {
  await session(async ({page, base, open}) => {
    const result = await requestJson(base, '/api/bottlings', 'POST', {name: 'Direct detail', firstBottle: {inventoryNumber: '000109'}});
    assert.equal(result.status, 201);
    const requests = observeRequests(page);
    const payloads = observePayloads(page);
    const cpu = await startCpuMeasurement(page, browserEngine);
    const endpoint = `**/api/bottlings/${result.data.bottling.id}/storage`;
    let release;
    const hold = new Promise(resolve => {release = resolve;});
    /** Delays storage independently of the primary resource. */
    const intercept = async route => {
      await hold;
      await route.fulfill({status: 200, contentType: 'application/json', headers: {'Access-Control-Allow-Origin': '*'}, body: JSON.stringify({[result.data.bottle.id]: null})});
    };
    try {
      await page.route(endpoint, intercept);
      await open({query: `?bottling=${result.data.bottling.id}`});
      await page.locator('.bottle-entry').waitFor();
      assert.equal(requests.includes('/api/collection'), false);
      assert.equal(requests.includes('/api/warehouse'), false);
      assert.deepEqual(requests.filter(path => path.startsWith('/api/') && !['/api/auth/session', '/api/version'].includes(path)).sort(), [`/api/bottlings/${result.data.bottling.id}`, `/api/bottlings/${result.data.bottling.id}/storage`]);
      assert.ok(!requests.some(path => /\/js\/views\/(warehouse|analytics|map|settings)\.js$/.test(path)));
      assert.ok(!requests.some(path => path.endsWith('/features/photo-editor/controller.js')));
      assert.ok(!requests.some(path => /\/js\/(?:ui\/photo-(?:viewer|zoom)|features\/file-preview)\.js$/.test(path)), 'preview controllers must not load before an open action');
      assertNoInsuranceResources(requests);
      assertNoActionOnlyResources(requests);
      assertBudget(requests, 85, 22, message => t.diagnostic(message));
      await page.getByText('Lagerdaten werden geladen.').waitFor();
      release();
      await page.getByText('Nicht zugeordnet', {exact: true}).waitFor();
      await assertPayloadBudget(payloads, detailBytes, cpu, t);
      await page.locator('[data-act="edit-bottling"]').click();
      await page.locator('#bottling-form').waitFor();
      assert.equal(requests.filter(path => path === '/js/features/forms/media-selection.js').length, 1, 'Editor media selection loads on demand');
      assert.equal(requests.includes('/api/collection'), true);
      assert.equal(requests.includes('/api/warehouse'), false);
    } finally {release();}
  });
});

// Count actual cold-load requests, not static import statements. Build IDs
// must not hide module/template paths from regression checks.
function observeRequests(page) {
  const requests = [];
  page.on('request', request => requests.push(resourcePath(request.url())));
  return requests;
}

function assertNoInsuranceResources(requests) {
  assert.ok(!requests.some(path => ['/js/views/insurance-export-controls.js', '/shared/insurance-inventory.js', '/templates/analytics/insurance.html'].includes(path)), 'Insurance report resources must not load on unrelated routes');
}

// These implementations belong to user actions, not the initial page render.
function assertNoActionOnlyResources(requests, collection = false) {
  assert.ok(!requests.some(path => /\/js\/events\/(?:backup|analytics|import|warehouse|tasting|photo-editor)-actions\.js$/.test(path)), 'Action-only modules must not be fetched before an action');
  assert.ok(!requests.includes('/js/features/forms/media-selection.js'), 'Editor media selection must not load before opening an editor');
  assert.ok(!requests.includes('/js/features/auth/controller.js'), 'Account UI must not load for an unrestricted anonymous session');
  assert.ok(!requests.includes('/templates/auth/controller.html'), 'Account templates must not load before account interaction');
  if (!collection) assert.ok(!requests.includes('/js/ui/collection-picker.js'), 'Collection picker must not be fetched on unrelated routes');
}

function assertBudget(requests, maxModules, maxTemplates, report = () => {}) {
  const modules = requests.filter(path => /\.(?:m?js)$/.test(path));
  const templates = requests.filter(path => path.startsWith('/templates/'));
  report(`JS ${modules.length}/${maxModules}; templates ${templates.length}/${maxTemplates}`);
  assert.ok(modules.length <= maxModules, `JavaScript requests: ${modules.length}/${maxModules}\n${modules.join('\n')}`);
  assert.ok(templates.length <= maxTemplates, `Template requests: ${templates.length}/${maxTemplates}\n${templates.join('\n')}`);
}

async function assertPayloadBudget(payloads, limits, cpu, t) {
  const totals = await payloads();
  for (const [group, max] of Object.entries({...sharedBytes, ...limits})) {
    assert.ok(totals[group] <= max, `${group} decoded bytes: ${totals[group]}/${max}`);
  }
  assert.ok(totals.js > 0 && totals.templates > 0 && totals.locales > 0 && totals.css > 0 && totals.api > 0, 'Missing response body measurements');
  t.diagnostic(JSON.stringify({payloads: totals, cpu: await cpu()}));
  return totals;
}

const routes = [
  {query: '', selector: '.collection-heading', expected: ['/api/collection'], modules: 87, templates: 24, bytes: {js: 591000, templates: 74000, api: 80000}},
  {query: '?view=help', selector: '.help-page', expected: [], modules: 75, templates: 24, bytes: {js: 465000, templates: 48000, api: 8000}},
  {query: '?view=settings', selector: '.settings-page', expected: ['/api/collection/settings'], modules: 87, templates: 27, bytes: {js: 593000, templates: 78000, api: 80000}},
  {query: '?view=map', selector: '.map-layout', expected: ['/api/collection/map'], modules: 85, templates: 24, bytes: {js: 560000, templates: 61000, api: 80000}},
  {query: '?view=analysis', selector: '.analytics-page', expected: ['/api/collection'], modules: 86, templates: 24, bytes: {js: 559000, templates: 55000, api: 80000}},
  {query: '?view=tastings', selector: '.tasting-home-page', expected: ['/api/collection'], modules: 93, templates: 28, bytes: {js: 690000, templates: 92000, api: 80000}},
  {query: '?view=warehouse', selector: '.warehouse-page', expected: ['/api/warehouse'], modules: 115, templates: 32, bytes: {js: 810000, templates: 108000, api: 8000}},
];
for (const entry of routes) {
  test(`browser: startup resource budget ${entry.query || 'collection'}`, async t => {
    await session(async ({page, open}) => {
      await page.setViewportSize({width: 390, height: 844});
      const requests = observeRequests(page);
      const payloads = observePayloads(page);
      const cpu = await startCpuMeasurement(page, browserEngine);
      await open({query: entry.query});
      await page.locator(entry.selector).waitFor();
      assert.deepEqual(requests.filter(path => path.startsWith('/locales/help/')),
        entry.query === '?view=help' ? ['/locales/help/de.json'] : [], 'Only help loads its active catalog');
      const data = requests.filter(path => path.startsWith('/api/') && !['/api/auth/session', '/api/version'].includes(path));
      assert.deepEqual(data.sort(), [...entry.expected].sort());
      if (!['?view=settings', '?view=analysis'].includes(entry.query)) assertNoInsuranceResources(requests);
      assertNoActionOnlyResources(requests, !entry.query);
      if (!entry.query) assert.ok(!requests.includes('/js/views/collection-flavor-controller.js'), 'Taste-profile editor loads only after opening its filter tab');
      assertBudget(requests, entry.modules, entry.templates, message => t.diagnostic(message));
      await assertPayloadBudget(payloads, entry.bytes, cpu, t);
      if (!domOnly) {
        const transfers = await versionedTransfers(page);
        const max = Object.entries({...sharedBytes, ...entry.bytes}).filter(([group]) => group !== 'api').reduce((sum, [, bytes]) => sum + bytes, 150000);
        assert.ok(transfers.transfer > 0 && transfers.transfer <= max, `Cold static transfer: ${transfers.transfer}/${max}`);
        t.diagnostic(`Cold static transfer: ${transfers.transfer} bytes`);
      }
      assert.ok(!requests.some(path => path.endsWith('/features/photo-editor/controller.js')));
      assert.ok(!requests.some(path => /\/js\/(?:ui\/photo-(?:viewer|zoom)|features\/file-preview)\.js$/.test(path)), 'preview controllers must not load before an open action');
      assert.ok(!requests.some(path => path.endsWith('/features/scanner/controller.js')));
    });
  });
}

// A direct flight URL carries no phase or member information. Storage is
// required for a retained plan, but not for an ordinary tasting flight.
for (const phase of ['recorded', 'planned', 'inProgress']) {
  test(`browser: direct flight resource scope ${phase}`, async () => {
    await session(async ({page, base, open}) => {
      const created = await requestJson(base, '/api/bottlings', 'POST', {
        name: 'Flight scope whisky', firstBottle: {inventoryNumber: '000147', status: 'open'},
      });
      assert.equal(created.status, 201);
      const {bottling, bottle} = created.data;
      const hasPlan = phase !== 'recorded';
      const flight = await requestJson(base, '/api/tasting-flights', 'POST', {
        name: 'Flight scope', date: '2026-11-22',
        ...(hasPlan ? {phase: 'planned', planItems: [{bottlingId: bottling.id, bottleId: bottle.id, reason: 'manual'}]} : {}),
      });
      assert.equal(flight.status, 201);
      if (hasPlan) {
        const room = await requestJson(base, '/api/warehouse/rooms', 'POST', {name: 'Flight room', width: 4, height: 3});
        assert.equal(room.status, 201);
        const rack = await requestJson(base, `/api/warehouse/rooms/${room.data.id}/furniture`, 'POST', {
          name: 'Flight rack', type: 'regal', x: .2, y: .2, width: 1, depth: .5, rotation: 0, elevation: 0, itemHeight: 1.8,
        });
        assert.equal(rack.status, 201);
        const shelf = await requestJson(base, `/api/warehouse/furniture/${rack.data.id}/shelves`, 'POST', {name: 'Flight shelf', capacity: 5});
        assert.equal(shelf.status, 201);
        assert.equal((await requestJson(base, `/api/warehouse/bottles/${bottle.id}`, 'PUT', {shelfId: shelf.data.id})).status, 200);
        if (phase === 'inProgress') assert.equal((await requestJson(base, `/api/tasting-flights/${flight.data.id}`, 'PATCH', {phase})).status, 200);
      }
      const requests = observeRequests(page);
      await open({query: `?view=tasting-flight&flight=${flight.data.id}`});
      await page.locator('.tasting-flight-page').waitFor();
      const data = requests.filter(path => path.startsWith('/api/') && !['/api/auth/session', '/api/version'].includes(path));
      assert.deepEqual(data.sort(), hasPlan ? ['/api/collection', '/api/warehouse'] : ['/api/collection']);
      assertNoActionOnlyResources(requests);
      if (hasPlan) assert.equal(await page.locator('[data-act="flight-plan-location"]').innerText(), 'Flight room / Flight rack / Flight shelf');
    });
  });
}

// Import through the public API rather than bypassing normalization. Keep the
// selected bottling identical as the unrelated inventory grows.
for (const size of [10, 100, 600, 3000]) {
  test(`browser: direct detail resource scaling with ${size} bottles`, async t => {
    await session(async ({page, base, open}) => {
      const {data: collection} = await requestJson(base, '/api/collection');
      collection.bottlings = Array.from({length: size}, (_, index) => ({
        id: `perf-${index + 1}`, name: `Malt ${index + 1}`, distilleryIds: [], tastings: [],
        bottles: [{id: `perf-bottle-${index + 1}`, inventoryNumber: String(index + 1), status: 'closed', volumeType: 'standard'}],
        createdAt: '2026-11-06T08:00:00.000Z',
      }));
      assert.equal((await requestJson(base, '/api/test-fixtures/collection', 'POST', collection)).status, 200);
      assert.equal((await requestJson(base, '/api/collection')).data.bottlings.length, size);
      await page.setViewportSize({width: 390, height: 844});
      const requests = observeRequests(page);
      const payloads = observePayloads(page);
      const cpu = await startCpuMeasurement(page, browserEngine);
      await open({query: '?bottling=perf-1'});
      await page.locator('.bottle-entry').waitFor();
      await page.getByText('Nicht zugeordnet', {exact: true}).waitFor();
      assert.equal(await page.locator('.bottle-entry').count(), 1);
      assert.deepEqual(requests.filter(path => path.startsWith('/api/') && !['/api/auth/session', '/api/version'].includes(path)).sort(), ['/api/bottlings/perf-1', '/api/bottlings/perf-1/storage']);
      assertNoInsuranceResources(requests);
      assertNoActionOnlyResources(requests);
      assertBudget(requests, 85, 22, message => t.diagnostic(message));
      const totals = await assertPayloadBudget(payloads, detailBytes, cpu, t);
      assert.ok(totals.api <= 4000, `Detail API bytes with ${size} bottles: ${totals.api}`);
    });
  });
}

test('browser: action modules load once on demand and collection pickers initialize on navigation', async () => {
  await session(async ({page, open}) => {
    const requests = observeRequests(page);
    await open({query: '?view=analysis'});
    await page.locator('.analytics-page').waitFor();
    assertNoActionOnlyResources(requests);
    const reset = page.locator('[data-act="analytics-reset"]').first();
    const status = page.locator('[data-analytics-filter="status"]');
    const actionModule = '/js/events/analytics-actions.js';
    await status.selectOption('closed');
    await page.waitForFunction(() => document.querySelector('[data-analytics-filter="status"]')?.value === 'closed');
    await reset.click();
    await page.waitForFunction(() => document.querySelector('[data-analytics-filter="status"]').value === 'all');
    assert.equal(requests.filter(path => path === actionModule).length, 1);
    await status.selectOption('open');
    await page.waitForFunction(() => document.querySelector('[data-analytics-filter="status"]')?.value === 'open');
    await reset.click();
    await page.waitForFunction(() => document.querySelector('[data-analytics-filter="status"]').value === 'all');
    assert.equal(requests.filter(path => path === actionModule).length, 1);
    await page.locator('header [data-act="toggle-menu"]').click();
    await page.locator('#site-drawer [data-act="goto-home"]').click();
    await page.locator('.collection-heading').waitFor();
    assert.equal(requests.filter(path => path === '/js/ui/collection-picker.js').length, 1);
    await page.locator('[data-act="toggle-collection-filters"]').click();
    const picker = page.locator('[data-overview-dropdown="distilleries"]');
    await picker.locator('summary').click();
    await page.waitForFunction(() => document.querySelector('[data-overview-dropdown="distilleries"] [data-collection-picker-menu]').style.getPropertyValue('--collection-picker-max-height'));
    assert.equal(await picker.getAttribute('open'), '');
    await page.locator('#search').click();
    assert.equal(await picker.getAttribute('open'), null);
  });
});

test('browser: immutable build resources are reused on warm navigation and reload', {skip: domOnly && 'Requires native HTTP cache'}, async t => {
  await session(async ({page, base, dir, open}) => {
    await page.setViewportSize({width: 390, height: 844});
    const transfers = observeBuildTransfers(dir);
    const entry = () => page.locator('script[type="module"][src]').getAttribute('src');
    await open({query: '?view=help'});
    await page.locator('.help-page').waitFor();
    const buildEntry = await entry();
    assert.match(buildEntry, /^\/build\/[0-9a-f]{64}\/public\/app\.js$/);
    const cold = transfers();
    const coldTiming = await versionedTransfers(page);
    assert.ok(coldTiming.transfer > 0 && coldTiming.transfer <= 1400000, `Cold build transfer: ${coldTiming.transfer}`);
    assert.ok(coldTiming.decoded > 0 && coldTiming.decoded <= 1400000, `Cold decoded build bytes: ${coldTiming.decoded}`);
    assert.ok(cold.bodyBytes > 0 && cold.bodyBytes <= 1400000, `Cold build response bytes: ${cold.bodyBytes}`);
    assert.ok(cold.responses.some(response => response.path === buildEntry && response.status === 200));
    assert.ok(cold.responses.some(response => response.path.includes('/templates/') && response.status === 200));
    const coldPaths = new Set(cold.responses.map(response => response.path));
    await page.goto('about:blank');
    await page.goto(`${base}/?view=help`);
    await page.locator('.help-page').waitFor();
    assert.equal(await entry(), buildEntry, 'Warm navigation must use the same immutable build');
    const warm = transfers();
    assert.ok(warm.responses.every(response => coldPaths.has(response.path)), 'Warm navigation requested unexpected build assets');
    assert.ok(warm.bodyBytes <= cold.bodyBytes * .1, `Warm build response bytes ${warm.bodyBytes}/${cold.bodyBytes}`);
    assert.ok(warm.responses.length <= cold.responses.length, 'Warm navigation requested more build assets than the cold navigation');
    await page.reload();
    await page.locator('.help-page').waitFor();
    assert.equal(await entry(), buildEntry, 'Reload must use the same immutable build');
    const reload = transfers();
    assert.ok(reload.responses.every(response => coldPaths.has(response.path)), 'Reload requested unexpected build assets');
    // Explicit reload may revalidate even immutable resources depending on
    // engine policy; record it rather than imposing a browser-specific limit.
    t.diagnostic(JSON.stringify({coldBytes: cold.bodyBytes, warmBytes: warm.bodyBytes, reloadBytes: reload.bodyBytes,
      coldRequests: cold.responses.length, warmRequests: warm.responses.length, reloadRequests: reload.responses.length}));
  });
});
