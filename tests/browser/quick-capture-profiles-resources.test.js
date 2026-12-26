import test from 'node:test';
import assert from 'node:assert/strict';
import {session} from './support.js';
import {requestJson} from '../helpers/server.js';

const profileId = 'c0ffee00-1111-4111-8111-111111111111';

test('browser: 538-bottle capture uses one initial collection snapshot and no full reload for successive saves', async t => {
  await session(async ({page, base, open}) => {
    const {data: collection} = await requestJson(base, '/api/collection');
    collection.bottlings = Array.from({length: 538}, (_, index) => ({
      id: `perf-${index + 1}`, name: `Malt ${index + 1}`, distilleryIds: [], tastings: [],
      bottles: [{id: `perf-bottle-${index + 1}`, inventoryNumber: String(index + 1), status: 'closed', volumeType: 'standard'}],
      createdAt: '2026-11-06T08:00:00.000Z',
    }));
    assert.equal((await requestJson(base, '/api/test-fixtures/collection', 'POST', collection)).status, 200);
    const {data: initial} = await requestJson(base, '/api/quick-capture/profiles');
    assert.equal((await requestJson(base, '/api/quick-capture/profiles', 'PUT', {
      revision: initial.revision, profiles: [{id: profileId, name: 'Fast capture', target: 'sample', queuePhotos: false,
        fields: [{key: 'name', required: true, remember: false, defaultValue: ''},
          {key: 'volumeMl', required: false, remember: false, defaultValue: '50'}]}],
    })).status, 200);
    const requests = [];
    page.on('request', request => {
      if (request.method() === 'GET' && /\/api\/(?:collection|warehouse)(?:\?|$)/.test(request.url())) {
        requests.push(new URL(request.url()).pathname);
      }
    });
    await open({query: '?view=quick-capture'});
    await page.locator('[name="captureProfileId"]').waitFor();
    assert.deepEqual(requests, [], 'standard capture never preloads full collection data');
    await page.locator('[name="captureProfileId"]').selectOption(profileId);
    await page.locator('#quick-capture-entry-form').waitFor();
    assert.deepEqual(requests, ['/api/collection'], 'custom entry loads one validated collection snapshot');
    const baselineReads = requests.length;
    for (const [index, title] of ['Fresh capture one', 'Fresh capture two'].entries()) {
      await page.locator('[name="entry-name"]').fill(title);
      await page.locator('#quick-capture-entry-form button[type="submit"]').click();
      await page.getByText(`In diesem Durchgang erfasst: ${index + 1}`).waitFor();
      assert.deepEqual(requests.slice(baselineReads), [], 'confirmed mutation reuses cache delta instead of full collection GET');
    }
    await page.locator('[name="existingSearch"]').fill('Fresh capture one');
    await page.locator('[name="existingBottlingId"] option').last().waitFor({state: 'attached'});
    assert.ok((await page.locator('[name="existingBottlingId"] option').allTextContents()).some(text => text.includes('Fresh capture one')),
      'new release is selectable immediately without another full download');
    const stored = await requestJson(base, '/api/collection');
    assert.equal(stored.data.bottlings.length, 540);
    assert.ok(stored.data.bottlings.some(item => item.name === 'Fresh capture two'));
    t.diagnostic(`538 initial bottles; 2 persisted, initial full GETs: ${baselineReads}; full GETs after saves: ${requests.length - baselineReads}`);
  });
});

test('browser: capture route handlers are removed on navigation and rebound once on return', async () => {
  await session(async ({page, open}) => {
    await open({query: '?view=quick-capture'});
    await page.locator('[name="captureProfileId"]').waitFor();
    const getCount = () => page.evaluate(() => document.querySelectorAll('.quick-capture-page').length);
    assert.equal(await getCount(), 1);
    await page.locator('[data-act="goto-home"]').first().click();
    await page.locator('.collection-heading').waitFor();
    await page.locator('#menu-button').click();
    await page.locator('#site-drawer [data-act="goto-quick-capture"]').click();
    await page.locator('[name="captureProfileId"]').waitFor();
    await page.locator('[data-act="quick-capture-profile-manage"]').click();
    await page.locator('[data-act="quick-capture-profile-new"]').click();
    await page.locator('#quick-capture-profile-form').waitFor();
    assert.equal(await page.locator('#quick-capture-profile-form').count(), 1);
  });
});

test('browser: capture assignment keeps the separate warehouse write and its shared snapshot', async () => {
  await session(async ({page, base, open}) => {
    const room = (await requestJson(base, '/api/warehouse/rooms', 'POST', {name: 'Capture room', width: 4, height: 3})).data;
    const furniture = (await requestJson(base, `/api/warehouse/rooms/${room.id}/furniture`, 'POST', {
      name: 'Capture rack', type: 'regal', x: .2, y: .2, width: 1, depth: .5, rotation: 0, elevation: 0, itemHeight: 1.8,
    })).data;
    const shelf = (await requestJson(base, `/api/warehouse/furniture/${furniture.id}/shelves`, 'POST', {
      name: 'Capture shelf', capacity: 5,
    })).data;
    const {data: initial} = await requestJson(base, '/api/quick-capture/profiles');
    const id = 'c0ffee00-1111-4111-8111-333333333333';
    assert.equal((await requestJson(base, '/api/quick-capture/profiles', 'PUT', {
      revision: initial.revision, profiles: [{id, name: 'Shelf capture', target: 'sample', queuePhotos: false,
        fields: [{key: 'name', required: true, remember: false, defaultValue: ''},
          {key: 'shelfId', required: false, remember: false, defaultValue: shelf.id}]}],
    })).status, 200);
    await open({query: '?view=quick-capture'});
    await page.locator('[name="captureProfileId"]').selectOption(id);
    await page.locator(`[name="entry-shelfId"] option[value="${shelf.id}"]`).waitFor({state: 'attached'});
    assert.equal(await page.locator('[name="entry-shelfId"]').inputValue(), shelf.id);
    await page.locator('[name="entry-name"]').fill('Assigned capture');
    await page.locator('#quick-capture-entry-form button[type="submit"]').click();
    await page.getByText('In diesem Durchgang erfasst: 1').waitFor();
    const collection = (await requestJson(base, '/api/collection')).data;
    const bottle = collection.bottlings.find(item => item.name === 'Assigned capture')?.bottles?.[0];
    assert.ok(bottle?.id, 'saved capture has a physical bottle');
    const warehouse = (await requestJson(base, '/api/warehouse')).data;
    assert.equal(warehouse.assignments[bottle.id], shelf.id, 'separate warehouse aggregate records the assignment');
  });
});
