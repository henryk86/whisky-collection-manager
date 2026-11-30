import test from 'node:test';
import assert from 'node:assert/strict';
import {session, domOnly} from './support.js';
import {requestJson} from '../helpers/server.js';

test('browser: direct detail renders before storage and without full collection or unrelated features', async () => {
  await session(async ({page, base, open}) => {
    const result = await requestJson(base, '/api/bottlings', 'POST', {name: 'Direct detail', firstBottle: {inventoryNumber: '000109'}});
    assert.equal(result.status, 201);
    const requests = [];
    page.on('request', request => requests.push(new URL(request.url()).pathname));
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
      assert.ok(!requests.some(path => /\/js\/views\/(warehouse|analytics|map|settings)\.js$/.test(path)));
      assert.ok(!requests.some(path => path.endsWith('/features/photo-editor/controller.js')));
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
