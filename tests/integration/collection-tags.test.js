import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {startTestServer, requestJson} from '../helpers/server.js';

test('direct tags persist, preserve unrelated fields, merge globally, and survive JSON transfer', async () => {
  const {base, dir, stop} = await startTestServer();
  try {
    const created = await requestJson(base, '/api/bottlings', 'POST', {name: 'Tag Test', tags: [' Rarität ', 'rarität'], firstBottle: {inventoryNumber: '00123', tags: ['RARITÄT', 'Geschenk']}});
    assert.equal(created.status, 201);
    const {bottling, bottle} = created.data;
    assert.deepEqual(bottling.tags, ['Rarität']);
    assert.deepEqual(bottle.tags, ['Rarität', 'Geschenk']);
    const second = await requestJson(base, '/api/bottles', 'POST', {bottlingId: bottling.id, inventoryNumber: '00124', status: 'open'});
    assert.equal(second.status, 201);
    const patch = await requestJson(base, `/api/bottles/${second.data.id}`, 'PATCH', {tags: ['geschenk', 'Verkauf']});
    assert.equal(patch.status, 200);
    assert.deepEqual(patch.data.tags, ['Geschenk', 'Verkauf']);
    const invalid = await requestJson(base, `/api/bottlings/${bottling.id}`, 'PATCH', {tags: [42]});
    assert.equal(invalid.status, 400);
    const view = {id: 'tags-view', name: 'Gifts', filters: {search: '', status: 'all', completion: 'all', distillery: 'all', rating: 'all', volumeType: 'all', flavorCriteria: [], profileMissing: false, tags: ['Rarität', 'Geschenk'], tagMatch: 'all', tagScope: 'both'}, display: {sort: 'name', view: 'cards', mode: 'bottlings', columns: {bottlings: ['name', 'tags'], bottles: ['name']}}};
    assert.equal((await requestJson(base, '/api/settings/saved-views', 'PUT', {views: [view]})).status, 200);
    const rename = await requestJson(base, '/api/tags', 'PATCH', {oldName: 'rarität', newName: 'geschenk'});
    assert.equal(rename.status, 200);
    assert.deepEqual(rename.data, {name: 'Geschenk', bottlings: 1, bottles: 1});
    let collection = (await requestJson(base, '/api/collection')).data;
    assert.equal(collection.schemaVersion, 11);
    assert.deepEqual(collection.bottlings[0].tags, ['Geschenk']);
    assert.deepEqual(collection.bottlings[0].bottles[0].tags, ['Geschenk']);
    assert.deepEqual(collection.settings.savedViews[0].filters.tags, ['Geschenk']);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'data/collection.json'), 'utf8')).bottlings[0].tags, ['Geschenk']);
    const exported = await fetch(`${base}/api/test-fixtures/collection`);
    assert.equal(exported.status, 200);
    const json = await exported.json();
    assert.deepEqual(json.bottlings[0].tags, ['Geschenk']);
    const csv = await (await fetch(`${base}/api/export/csv`)).text();
    assert.match(csv, /"Abfüllungstags";"Flaschentags"/);
    assert.match(csv, /"Geschenk";"Geschenk \| Verkauf"/);
    assert.equal((await requestJson(base, '/api/test-fixtures/collection', 'POST', json)).status, 200);
    assert.equal((await requestJson(base, '/api/tags', 'PATCH', {oldName: 'Geschenk', newName: null})).status, 200);
    collection = (await requestJson(base, '/api/collection')).data;
    assert.deepEqual(collection.bottlings[0].tags, []);
    assert.deepEqual(collection.bottlings[0].bottles[1].tags, ['Verkauf']);
    assert.equal(collection.bottlings[0].name, 'Tag Test');
    assert.equal(collection.bottlings[0].bottles[0].inventoryNumber, '00123');
    assert.equal(collection.bottlings[0].bottles[1].status, 'open');
    assert.deepEqual(collection.settings.savedViews[0].filters.tags, []);
    const malformed = structuredClone(collection);
    malformed.bottlings[0].tags = ['x', 'X'];
    assert.equal((await requestJson(base, '/api/test-fixtures/collection', 'POST', malformed)).status, 400);
    assert.deepEqual((await requestJson(base, '/api/collection')).data, collection);
  } finally {await stop();}
});

test('concurrent assignments reuse the same tag spelling in serialized transactions', async () => {
  const {base, stop} = await startTestServer();
  try {
    const created = await requestJson(base, '/api/bottlings', 'POST', {name: 'Concurrent tags', firstBottle: {inventoryNumber: '00001'}});
    assert.equal(created.status, 201);
    const {bottling, bottle} = created.data;
    const [a, b] = await Promise.all([
      requestJson(base, `/api/bottlings/${bottling.id}`, 'PATCH', {tags: ['Rarität']}),
      requestJson(base, `/api/bottles/${bottle.id}`, 'PATCH', {tags: ['rarität']}),
    ]);
    assert.equal(a.status, 200);
    assert.equal(b.status, 200);
    assert.deepEqual(a.data.tags, b.data.tags);
  } finally {await stop();}
});


test('legacy collection documents without tags remain importable and new tag fields survive reimport', async () => {
  const {base, stop} = await startTestServer();
  try {
    const created = await requestJson(base, '/api/bottlings', 'POST', {name: 'Legacy whisky', firstBottle: {inventoryNumber: '00001'}});
    assert.equal(created.status, 201);
    const snapshot = await (await fetch(`${base}/api/test-fixtures/collection`)).json();
    assert.equal(snapshot.bottlings[0].tags, undefined);
    assert.equal(snapshot.bottlings[0].bottles[0].tags, undefined);
    assert.equal((await requestJson(base, '/api/test-fixtures/collection', 'POST', snapshot)).status, 200);
    const {bottling, bottle} = created.data;
    assert.equal((await requestJson(base, `/api/bottlings/${bottling.id}`, 'PATCH', {tags: ['New release']})).status, 200);
    assert.equal((await requestJson(base, `/api/bottles/${bottle.id}`, 'PATCH', {tags: ['New bottle']})).status, 200);
    const tagged = await (await fetch(`${base}/api/test-fixtures/collection`)).json();
    assert.equal((await requestJson(base, '/api/test-fixtures/collection', 'POST', tagged)).status, 200);
    const stored = (await requestJson(base, '/api/collection')).data;
    assert.deepEqual(stored.bottlings[0].tags, ['New release']);
    assert.deepEqual(stored.bottlings[0].bottles[0].tags, ['New bottle']);
    assert.equal(stored.bottlings[0].bottles[0].inventoryNumber, '00001');
  } finally {await stop();}
});
