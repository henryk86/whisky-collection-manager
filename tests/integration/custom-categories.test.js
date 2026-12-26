import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {startTestServer, requestJson} from '../helpers/server.js';

const vodka = {id: 'custom_17219328-2e95-47fb-9142-9088ed91cc6a', name: 'Vodka'};

test('custom categories persist, appear on bottlings and exports, and protect used IDs', async () => {
  const server = await startTestServer();
  try {
    const before = await requestJson(server.base, '/api/collection');
    assert.equal(before.data.settings.customCategories, undefined);
    assert.equal((await requestJson(server.base, '/api/bottlings', 'POST', {
      name: 'Unknown category', whiskyType: vodka.id,
    })).status, 400);
    const added = await requestJson(server.base, '/api/settings/categories', 'PUT', {categories: [vodka]});
    assert.equal(added.status, 200, JSON.stringify(added.data));
    assert.deepEqual(added.data.customCategories, [vodka]);
    const created = await requestJson(server.base, '/api/bottlings', 'POST', {
      name: 'Custom sample', whiskyType: vodka.id, firstBottle: {status: 'closed'},
    });
    assert.equal(created.status, 201, JSON.stringify(created.data));
    assert.equal(created.data.bottling.whiskyType, vodka.id);
    const detail = await requestJson(server.base, `/api/bottlings/${created.data.bottling.id}`);
    assert.equal(detail.status, 200);
    assert.deepEqual(detail.data.settings.customCategories, [vodka]);
    const csv = await fetch(`${server.base}/api/export/csv`);
    assert.equal(csv.status, 200);
    assert.match(await csv.text(), /Vodka/);
    const renamed = await requestJson(server.base, '/api/settings/categories', 'PUT', {
      categories: [{...vodka, name: 'Polish Vodka'}],
    });
    assert.equal(renamed.status, 200);
    const reread = await requestJson(server.base, '/api/collection');
    assert.deepEqual(reread.data.settings.customCategories, [{...vodka, name: 'Polish Vodka'}]);
    assert.equal(reread.data.bottlings.find(b => b.id === created.data.bottling.id).whiskyType, vodka.id);
    assert.equal((await requestJson(server.base, '/api/settings/categories', 'PUT', {categories: []})).status, 409);
    const stored = JSON.parse(fs.readFileSync(path.join(server.dir, 'data/settings.json'), 'utf8'));
    assert.deepEqual(stored.settings.customCategories, [{...vodka, name: 'Polish Vodka'}]);
  } finally {
    await server.stop();
  }
});

test('custom category names and IDs are validated; unused categories can be deleted', async () => {
  const server = await startTestServer();
  try {
    const cases = [
      {categories: [{...vodka, name: 'Single Malt Scotch Whisky'}], status: 409},
      {categories: [{...vodka, name: 'Vodka'}, {...vodka, id: 'custom_83683a0a-5fe8-478a-9b46-c4e3a8b8b59f', name: 'vodka'}], status: 409},
      {categories: [{...vodka, name: ''}], status: 400},
      {categories: [{...vodka, id: 'single_malt'}], status: 400},
    ];
    for (const {categories, status} of cases) {
      assert.equal((await requestJson(server.base, '/api/settings/categories', 'PUT', {categories})).status, status);
    }
    assert.equal((await requestJson(server.base, '/api/settings/categories', 'PUT', {categories: [vodka]})).status, 200);
    assert.equal((await requestJson(server.base, '/api/settings/categories', 'PUT', {categories: []})).status, 200);
    assert.deepEqual((await requestJson(server.base, '/api/collection')).data.settings.customCategories, []);
    const generated = await requestJson(server.base, '/api/settings/categories', 'PUT', {categories: [{name: 'Rum'}]});
    assert.equal(generated.status, 200);
    assert.match(generated.data.customCategories[0].id, /^custom_[0-9a-f-]{36}$/);
    assert.equal(generated.data.customCategories[0].name, 'Rum');
  } finally {await server.stop();}
});


test('category name collisions return a dedicated localized error without changing stored categories', async () => {
  const server = await startTestServer();
  try {
    const duplicate = {...vodka, id: 'custom_83683a0a-5fe8-478a-9b46-c4e3a8b8b59f', name: 'vOdKa'};
    for (const categories of [
      [vodka, duplicate],
      [{...vodka, name: 'SINGLE MALT SCOTCH WHISKY'}],
    ]) {
      const reply = await requestJson(server.base, '/api/settings/categories', 'PUT', {categories});
      assert.equal(reply.status, 409, JSON.stringify(reply.data));
      assert.equal(reply.data.errorCode, 'api.errors.categoryNameTaken');
      assert.deepEqual((await requestJson(server.base, '/api/collection')).data.settings.customCategories, undefined);
    }
    const malformed = await requestJson(server.base, '/api/settings/categories', 'PUT', {
      categories: [{...vodka, id: 'not-an-id'}, duplicate],
    });
    assert.equal(malformed.status, 400);
    assert.equal(malformed.data.errorCode, 'api.errors.invalidCollectionSettings');
    assert.equal((await requestJson(server.base, '/api/settings/categories', 'PUT', {categories: [vodka]})).status, 200);
    const stillUsed = await requestJson(server.base, '/api/bottlings', 'POST', {
      name: 'With category', whiskyType: vodka.id, firstBottle: {status: 'closed'},
    });
    assert.equal(stillUsed.status, 201);
    const blocked = await requestJson(server.base, '/api/settings/categories', 'PUT', {categories: []});
    assert.equal(blocked.status, 409);
    assert.equal(blocked.data.errorCode, 'api.errors.categoryStillUsed');
  } finally {await server.stop();}
});
