import test from 'node:test';
import assert from 'node:assert/strict';
import {session, domOnly} from './support.js';
import {requestJson} from '../helpers/server.js';

test('browser: direct detail renders before storage and without full collection or unrelated features', async t => {
  await session(async ({page, base, open}) => {
    const result = await requestJson(base, '/api/bottlings', 'POST', {name: 'Direct detail', firstBottle: {inventoryNumber: '000109'}});
    assert.equal(result.status, 201);
    const requests = observeRequests(page);
    const endpoint = `**/api/bottlings/${result.data.bottling.id}/storage`;
    let release;
    const hold = new Promise(resolve => {release = resolve;});
    /** Delays storage independently of the primary resource. */
    const intercept = async route => {
      await hold;
      await route.fulfill({status: 200, contentType: 'application/json', headers: {'Access-Control-Allow-Origin': '*'}, body: JSON.stringify({[result.data.bottle.id]: null})});
    };
    try {
      // DOM-only mode installs a catch-all route inside open(). Intercept the
      // storage response afterwards only in a normal navigated browser.
      if (domOnly) {
        await open({query: `?bottling=${result.data.bottling.id}`});
      } else {
        await page.route(endpoint, intercept);
        await open({query: `?bottling=${result.data.bottling.id}`});
      }
      await page.locator('.bottle-entry').waitFor();
      assert.equal(requests.includes('/api/collection'), false);
      assert.equal(requests.includes('/api/warehouse'), false);
      assert.deepEqual(requests.filter(path => path.startsWith('/api/') && !['/api/auth/session', '/api/version'].includes(path)).sort(), [`/api/bottlings/${result.data.bottling.id}`, `/api/bottlings/${result.data.bottling.id}/storage`]);
      assert.ok(!requests.some(path => /\/js\/views\/(warehouse|analytics|map|settings)\.js$/.test(path)));
      assert.ok(!requests.some(path => path.endsWith('/features/photo-editor/controller.js')));
      assertBudget(requests, 85, 22, message => t.diagnostic(message));
      if (!domOnly) await page.getByText('Lagerdaten werden geladen.').waitFor();
      release();
      await page.getByText('Nicht zugeordnet', {exact: true}).waitFor();
      await page.locator('[data-act="edit-bottling"]').click();
      await page.locator('#bottling-form').waitFor();
      assert.equal(requests.includes('/api/collection'), true);
      assert.equal(requests.includes('/api/warehouse'), false);
    } finally {release();}
  });
});

// Count actual cold-load requests, not static import statements. Build IDs
// must not hide module/template paths from regression checks.
function observeRequests(page) {
  const requests = [];
  page.on('request', request => requests.push(new URL(request.url()).pathname.replace(/^\/build\/[0-9a-f]{64}\/public\//, '/')));
  return requests;
}

function assertBudget(requests, maxModules, maxTemplates, report = () => {}) {
  const modules = requests.filter(path => /\.(?:m?js)$/.test(path));
  const templates = requests.filter(path => path.startsWith('/templates/'));
  report(`JS ${modules.length}/${maxModules}; templates ${templates.length}/${maxTemplates}`);
  assert.ok(modules.length <= maxModules, `JavaScript requests: ${modules.length}/${maxModules}\n${modules.join('\n')}`);
  assert.ok(templates.length <= maxTemplates, `Template requests: ${templates.length}/${maxTemplates}\n${templates.join('\n')}`);
}

const routes = [
  {query: '', selector: '.collection-heading', expected: ['/api/collection'], modules: 85, templates: 24},
  {query: '?view=help', selector: '.help-page', expected: [], modules: 75, templates: 24},
  {query: '?view=settings', selector: '.settings-page', expected: ['/api/collection/settings'], modules: 87, templates: 27},
  {query: '?view=map', selector: '.map-layout', expected: ['/api/collection/map'], modules: 85, templates: 24},
  {query: '?view=analysis', selector: '.analytics-page', expected: ['/api/collection'], modules: 85, templates: 24},
  {query: '?view=tastings', selector: '.tasting-home-page', expected: ['/api/collection'], modules: 93, templates: 28},
  {query: '?view=warehouse', selector: '.warehouse-page', expected: ['/api/warehouse'], modules: 114, templates: 32},
];
for (const entry of routes) {
  test(`browser: startup resource budget ${entry.query || 'collection'}`, async t => {
    await session(async ({page, open}) => {
      await page.setViewportSize({width: 390, height: 844});
      const requests = observeRequests(page);
      await open({query: entry.query});
      await page.locator(entry.selector).waitFor();
      const data = requests.filter(path => path.startsWith('/api/') && !['/api/auth/session', '/api/version'].includes(path));
      assert.deepEqual(data.sort(), [...entry.expected].sort());
      assertBudget(requests, entry.modules, entry.templates, message => t.diagnostic(message));
      assert.ok(!requests.some(path => path.endsWith('/features/photo-editor/controller.js')));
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
      if (hasPlan) assert.equal(await page.locator('[data-act="flight-plan-location"]').innerText(), 'Flight room / Flight rack / Flight shelf');
    });
  });
}
