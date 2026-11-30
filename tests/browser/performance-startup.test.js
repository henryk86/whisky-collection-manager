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
