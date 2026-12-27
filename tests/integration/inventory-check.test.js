import {accounts, json} from '../helpers/quality-fixtures.js';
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

test('orphan deletion requires the current admin report and an unchanged, unreferenced raster file', async t => {
  const ctx = await startTestServer();
  t.after(() => ctx.stop());
  const {base, dir} = ctx;
  const {admin, collector} = await accounts(base, ctx.initialPassword);
  const api = (url, method, data, cookie = admin) => json(base, url, method, data, {Cookie: cookie});
  const data = fs.readFileSync('tests/fixtures/photo-import-reference.png');
  const {data: {bottle}} = await api('/api/bottlings', 'POST', {name: 'Protected'});
  const {data: original} = await api('/api/bottles/' + bottle.id + '/photos', 'POST', {image: 'data:image/png;base64,' + data.toString('base64')});
  const folder = path.join(dir, 'images');
  for (const name of ['old.png', 'changed.png', 'replaced.png', 'keep.png', 'later.png']) fs.writeFileSync(path.join(folder, name), data);
  fs.writeFileSync(path.join(folder, 'bad.png'), 'not a picture');
  fs.writeFileSync(path.join(dir, 'documents', 'invoice.png'), data);
  if (process.platform !== 'win32') {
    fs.symlinkSync(path.join(dir, original.path), path.join(folder, 'linked.png'));
    fs.linkSync(path.join(dir, original.path), path.join(folder, 'hard.png'));
  }
  const {data: job} = await api('/api/inventory-check', 'POST', {});
  const url = '/api/inventory-check/' + job.id;
  let report;
  for (let i = 0; i < 100 && !report; i++) {
    await delay(50);
    report = (await api(url, 'GET')).data.result;
  }
  assert.ok(report);
  const ids = new Map(report.issues.filter(item => item.imageId).map(item => [item.path, item.imageId]));
  assert.deepEqual([...ids.keys()].sort(), ['images/changed.png', 'images/keep.png', 'images/later.png', 'images/old.png', 'images/replaced.png']);
  const remove = (name, cookie = admin) => api(url + '/images/' + ids.get('images/' + name), 'DELETE', undefined, cookie);
  assert.equal((await remove('old.png', collector)).status, 403);
  assert.equal((await api(url + '/images/' + original.id, 'DELETE')).status, 409);
  assert.equal((await remove('old.png')).status, 200);
  assert.equal(fs.existsSync(path.join(folder, 'old.png')), false);
  assert.equal((await remove('old.png')).status, 409);
  fs.appendFileSync(path.join(folder, 'changed.png'), 'changed');
  assert.equal((await remove('changed.png')).status, 409);
  fs.renameSync(path.join(folder, 'replaced.png'), path.join(folder, 'before.png'));
  fs.writeFileSync(path.join(folder, 'replaced.png'), data);
  assert.equal((await remove('replaced.png')).status, 409);
  if (process.platform !== 'win32') {
    fs.renameSync(path.join(folder, 'keep.png'), path.join(folder, 'saved.png'));
    fs.symlinkSync(path.join(dir, original.path), path.join(folder, 'keep.png'));
    assert.equal((await remove('keep.png')).status, 409);
  }
  await api('/api/bottles/' + bottle.id, 'PATCH', {comment: 'new revision'});
  assert.equal((await remove('later.png')).status, 409);
  assert.deepEqual(fs.readFileSync(path.join(folder, 'later.png')), data);
  assert.deepEqual(fs.readFileSync(path.join(dir, original.path)), data);
  assert.deepEqual(fs.readFileSync(path.join(dir, 'documents', 'invoice.png')), data);
});
