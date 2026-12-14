import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {startTestServer, requestJson} from '../helpers/server.js';

test('both creation endpoints share initialization, inventory registration and nominal volume rules without losing idempotency', async () => {
  const ctx = await startTestServer();
  try {
    const post = (url, body) => requestJson(ctx.base, url, 'POST', body);
    const firstInput = {name: 'Release', volumeMl: 700, creationId: randomUUID(), firstBottle: {creationId: randomUUID(), inventoryNumber: '000081', status: 'open'}};
    const first = await post('/api/bottlings', firstInput);
    assert.equal(first.status, 201);
    const {bottling, bottle} = first.data;
    const nextInput = {bottlingId: bottling.id, creationId: randomUUID(), inventoryNumber: '000082', status: 'open'};
    const next = await post('/api/bottles', nextInput);
    assert.equal(next.status, 201);
    for (const item of [bottle, next.data]) {
      assert.equal(item.volumeMl, 700);
      assert.equal(item.volumeType, 'standard');
      assert.equal(item.status, 'open');
      assert.deepEqual(item.photos, []);
      assert.deepEqual(item.files, []);
      assert.equal(item.createdAt, item.updatedAt);
      assert.ok(Number.isFinite(Date.parse(item.createdAt)));
    }
    assert.equal(bottle.createdAt, bottling.createdAt);
    const firstRetry = await post('/api/bottlings', firstInput);
    const nextRetry = await post('/api/bottles', nextInput);
    assert.equal(firstRetry.data.bottle.id, bottle.id);
    assert.equal(nextRetry.data.id, next.data.id);
    const sample = await post('/api/bottles', {bottlingId: bottling.id, volumeType: 'sample', inventoryNumber: '000083', volumeMl: 50});
    assert.equal(sample.status, 201);
    assert.equal(sample.data.volumeMl, 50);
    const invalid = await post('/api/bottlings', {name: 'Must roll back', volumeMl: 700, firstBottle: {inventoryNumber: '000084', volumeMl: -1}});
    assert.equal(invalid.status, 400);
    const collection = (await requestJson(ctx.base, '/api/collection')).data;
    assert.equal(collection.bottlings.length, 1);
    assert.equal(collection.bottlings[0].bottles.length, 3);
    assert.deepEqual(collection.reservedInventoryNumbers, ['000081', '000082', '000083']);
    assert.equal(collection.nextInventoryNumber, 84);
  } finally {
    await ctx.stop();
  }
});
