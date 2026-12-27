import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {requestJson, startTestServer} from '../helpers/server.js';

async function scan(base, deep) {
  const started = await requestJson(base, '/api/inventory-check', 'POST', {deep});
  assert.equal(started.status, 200);
  for (let i = 0; i < 100; i++) {
    const status = await requestJson(base, '/api/inventory-check/' + started.data.id);
    assert.equal(status.status, 200, JSON.stringify(status.data));
    if (status.data.result) return status.data.result;
    await delay(50);
  }
  assert.fail('No report received');
}

test('inventory check identifies missing, damaged and unused images without writing to the collection', async t => {
  const ctx = await startTestServer();
  t.after(() => ctx.stop());
  const {base, dir} = ctx;
  const {data: {bottle}} = await requestJson(base, '/api/bottlings', 'POST', {name: 'Scan'});
  const image = 'data:image/png;base64,' + fs.readFileSync('tests/fixtures/photo-import-reference.png').toString('base64');
  const endpoint = '/api/bottles/' + bottle.id + '/photos';
  const {data: original} = await requestJson(base, endpoint, 'POST', {image});
  const {data: reference} = await requestJson(base, endpoint, 'POST', {image, source: 'whiskybase'});
  const before = fs.readFileSync(path.join(dir, 'data/collection.json'));
  const good = await scan(base, true);
  assert.deepEqual(good.issues, []);
  assert.ok(good.sizes.reference && good.sizes.original);
  fs.renameSync(path.join(dir, original.path), path.join(dir, 'images/unused.png'));
  fs.truncateSync(path.join(dir, reference.path), 12);
  const report = await scan(base, true);
  assert.deepEqual(report.issues.map(row => row.code).sort(), ['missing', 'unreadable', 'unused']);
  assert.equal(report.issues.find(row => row.code === 'missing').bottleId, bottle.id);
  assert.equal(report.sizes.unused, good.sizes.original);
  assert.deepEqual(fs.readFileSync(path.join(dir, 'data/collection.json')), before);
  const {data: job} = await requestJson(base, '/api/inventory-check', 'POST', {});
  await requestJson(base, '/api/bottles/' + bottle.id, 'PATCH', {comment: 'changed'});
  assert.equal((await requestJson(base, '/api/inventory-check/' + job.id)).status, 409);
});
