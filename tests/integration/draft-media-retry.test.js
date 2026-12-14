import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import fs from 'node:fs';
import {startTestServer, requestJson} from '../helpers/server.js';

const image = `data:image/png;base64,${fs.readFileSync(new URL('../fixtures/photo-import-reference.png', import.meta.url)).toString('base64')}`;
const documentData = `data:text/plain;base64,${Buffer.from('receipt').toString('base64')}`;

test('deferred bottle and attachment creation replays a committed response without duplicate records or files', async () => {
  const ctx = await startTestServer();
  try {
    const post = (url, body) => requestJson(ctx.base, url, 'POST', body);
    const first = {creationId: randomUUID(), name: 'Deferred attachments', firstBottle: {creationId: randomUUID(), inventoryNumber: 'DEFERRED-1'}};
    assert.equal((await post('/api/bottlings', {...first, creationId: '../invalid'})).status, 400);
    const [created, replay] = await Promise.all([post('/api/bottlings', first), post('/api/bottlings', first)]);
    assert.equal(created.status, 201, JSON.stringify(created.data));
    assert.equal(replay.status, 201, JSON.stringify(replay.data));
    assert.equal(created.data.bottling.id, first.creationId);
    assert.equal(replay.data.bottle.id, first.firstBottle.creationId);
    const second = {creationId: randomUUID(), bottlingId: first.creationId, inventoryNumber: 'DEFERRED-2', volumeType: 'sample', volumeMl: 20};
    const [bottle, repeatedBottle] = await Promise.all([post('/api/bottles', second), post('/api/bottles', second)]);
    assert.equal(bottle.status, 201, JSON.stringify(bottle.data));
    assert.equal(repeatedBottle.data.id, second.creationId);
    assert.equal(bottle.data.volumeType, 'sample');
    const other = await post('/api/bottlings', {name: 'Other parent', firstBottle: {inventoryNumber: 'DEFERRED-3'}});
    assert.equal((await post('/api/bottles', {...second, bottlingId: other.data.bottling.id})).status, 409);
    const owner = `/api/bottles/${second.creationId}`;
    const photoIds = [randomUUID(), randomUUID(), randomUUID()];
    const [photo, repeatedPhoto] = await Promise.all([post(`${owner}/photos`, {creationId: photoIds[0], image}), post(`${owner}/photos`, {creationId: photoIds[0], image})]);
    assert.equal(photo.status, 201);
    assert.equal(photo.data.id, photoIds[0]);
    assert.deepEqual(repeatedPhoto.data, photo.data);
    // A definitive validation failure must not invalidate previously committed work.
    assert.equal((await post(`${owner}/photos`, {creationId: photoIds[1], image: 'invalid'})).status, 400);
    assert.equal((await post(`${owner}/photos`, {creationId: photoIds[1], image})).status, 201);
    const staged = await post('/api/import-image/stage', {image, source: 'whiskybase'});
    const reference = {creationId: photoIds[2], token: staged.data.token};
    const imported = await post(`${owner}/photos/from-stage`, reference);
    assert.equal(imported.status, 201);
    assert.deepEqual((await post(`${owner}/photos/from-stage`, reference)).data, imported.data);
    const receipt = {creationId: randomUUID(), filename: 'receipt.txt', data: documentData, purchaseEvidence: true};
    const [file, repeatedFile] = await Promise.all([post(`${owner}/files`, receipt), post(`${owner}/files`, receipt)]);
    assert.equal(file.status, 201, JSON.stringify(file.data));
    assert.equal(file.data.id, receipt.creationId);
    assert.equal(file.data.purchaseEvidence, true);
    assert.deepEqual(repeatedFile.data, file.data);
    assert.equal((await post(`${owner}/files`, {...receipt, creationId: randomUUID(), purchaseEvidence: 'yes'})).status, 400);
    const collection = (await requestJson(ctx.base, '/api/collection')).data;
    assert.equal(collection.bottlings.length, 2);
    const bottles = collection.bottlings.find(entry => entry.id === first.creationId).bottles;
    assert.equal(bottles.length, 2);
    assert.deepEqual(bottles[0].photos, []);
    assert.deepEqual(bottles[0].files, []);
    assert.deepEqual(bottles[1].photos.map(entry => entry.id), photoIds);
    assert.deepEqual(bottles[1].files.map(entry => entry.id), [receipt.creationId]);
    for (const entry of bottles[1].photos) assert.equal((await fetch(`${ctx.base}/${entry.path}`)).status, 200);
    assert.equal(await (await fetch(`${ctx.base}${owner}/files/${receipt.creationId}`)).text(), 'receipt');
    assert.equal((await fetch(`${ctx.base}/api/bottles/${first.firstBottle.creationId}/files/${receipt.creationId}`)).status, 404);
    await ctx.restart();
    assert.deepEqual((await post(`${owner}/photos`, {creationId: photoIds[0], image})).data, photo.data);
    assert.deepEqual((await post(`${owner}/files`, receipt)).data, file.data);
    const persisted = (await requestJson(ctx.base, '/api/collection')).data.bottlings.find(entry => entry.id === first.creationId).bottles[1];
    assert.deepEqual(persisted.photos.map(entry => entry.id), photoIds);
    assert.equal(persisted.files.length, 1);
  } finally {await ctx.stop();}
});


test('creation identities are scoped by type and attachment owner', async () => {
  const ctx = await startTestServer();
  try {
    const post = (url, body) => requestJson(ctx.base, url, 'POST', body);
    const id = randomUUID();
    const created = await post('/api/bottlings', {creationId: id, name: 'Scoped release', firstBottle: {creationId: id, inventoryNumber: 'SCOPE-1'}});
    assert.equal(created.status, 201, JSON.stringify(created.data));
    assert.equal(created.data.bottling.id, id);
    assert.equal(created.data.bottle.id, id);
    const second = await post('/api/bottles', {bottlingId: id, creationId: randomUUID(), inventoryNumber: 'SCOPE-2'});
    assert.equal(second.status, 201, JSON.stringify(second.data));
    const owners = [id, second.data.id].map(bottleId => `/api/bottles/${bottleId}`);
    const mediaId = randomUUID();
    const photos = [];
    const files = [];
    for (const owner of owners) {
      const photo = await post(`${owner}/photos`, {creationId: mediaId, image});
      const file = await post(`${owner}/files`, {creationId: mediaId, filename: 'receipt.txt', data: documentData});
      assert.equal(photo.status, 201, JSON.stringify(photo.data));
      assert.equal(file.status, 201, JSON.stringify(file.data));
      assert.equal(photo.data.id, mediaId);
      assert.equal(file.data.id, mediaId);
      photos.push(photo.data);
      files.push(file.data);
    }
    assert.notEqual(photos[0].path, photos[1].path);
    assert.notEqual(files[0].path, files[1].path);
    for (const [index, owner] of owners.entries()) {
      assert.deepEqual((await post(`${owner}/photos`, {creationId: mediaId, image})).data, photos[index]);
      assert.equal((await fetch(`${ctx.base}/${photos[index].path}`)).status, 200);
      assert.equal(await (await fetch(`${ctx.base}${owner}/files/${mediaId}`)).text(), 'receipt');
    }
    const collection = (await requestJson(ctx.base, '/api/collection')).data;
    const bottles = collection.bottlings.find(b => b.id === id).bottles;
    assert.deepEqual(bottles.map(b => b.photos.map(photo => photo.path)), photos.map(photo => [photo.path]));
    assert.deepEqual(bottles.map(b => b.files.map(file => file.path)), files.map(file => [file.path]));
    assert.equal((await requestJson(ctx.base, `${owners[0]}/photos/${mediaId}`, 'DELETE')).status, 200);
    assert.equal((await requestJson(ctx.base, `${owners[0]}/files/${mediaId}`, 'DELETE')).status, 200);
    const remaining = (await requestJson(ctx.base, '/api/collection')).data.bottlings.find(b => b.id === id).bottles;
    assert.deepEqual(remaining.map(b => b.photos.map(photo => photo.path)), [[], [photos[1].path]]);
    assert.deepEqual(remaining.map(b => b.files.map(file => file.path)), [[], [files[1].path]]);
    assert.equal((await fetch(`${ctx.base}/${photos[1].path}`)).status, 200);
    assert.equal(await (await fetch(`${ctx.base}${owners[1]}/files/${mediaId}`)).text(), 'receipt');
  } finally {await ctx.stop();}
});
