import test from 'node:test';
import assert from 'node:assert/strict';
import {startTestServer, requestJson} from '../helpers/server.js';

const collectionRevision = 'x-wcm-collection-revision';
const warehouseRevision = 'x-wcm-warehouse-revision';

async function create(base, name, number) {
  const result = await requestJson(base, '/api/bottlings', 'POST', {name, abv: 46, firstBottle: {inventoryNumber: number}});
  assert.equal(result.status, 201);
  return result.data;
}

async function patch(base, url, tag, body) {
  return fetch(base + url, {method: 'PATCH', headers: {'Content-Type': 'application/json', 'If-Match': tag, 'X-WCM-State-Delta': '1'}, body: JSON.stringify(body)});
}

test('full resources, projections, conditional GETs and committed deltas share server revision stamps', async () => {
  const ctx = await startTestServer();
  try {
    const {base} = ctx;
    const {bottling} = await create(base, 'Revision test', '000201');
    const detailUrl = `/api/bottlings/${bottling.id}`;
    const full = await fetch(base + '/api/collection');
    const first = full.headers.get(collectionRevision);
    assert.match(first, /^[a-f0-9-]+:\d+:W\/".+"$/);
    const firstTag = full.headers.get('etag');
    await full.json();
    const warehouse = await fetch(base + '/api/warehouse');
    const layout = warehouse.headers.get(warehouseRevision);
    assert.ok(layout);
    assert.equal(warehouse.headers.get(collectionRevision), first);
    await warehouse.json();
    for (const url of [detailUrl, detailUrl + '/storage', '/api/collection/map', '/api/collection/settings']) {
      const res = await fetch(base + url);
      assert.equal(res.headers.get(collectionRevision), first, url);
      if (url.endsWith('/storage')) assert.equal(res.headers.get(warehouseRevision), layout);
      await res.json();
    }
    const cached = await fetch(base + '/api/collection', {headers: {'If-None-Match': firstTag}});
    assert.equal(cached.status, 304);
    assert.equal(cached.headers.get(collectionRevision), first);
    const current = (await requestJson(base, detailUrl)).data.bottling;
    const updated = await patch(base, detailUrl, current.editRevision, {name: 'Renamed'});
    assert.equal(updated.status, 200);
    const delta = (await updated.json()).updates[0];
    assert.notEqual(delta.revision, first);
    assert.ok(Number(delta.revision.split(':')[1]) > Number(first.split(':')[1]));
    const newer = await fetch(base + detailUrl);
    assert.equal(newer.headers.get(collectionRevision), delta.revision);
    assert.equal((await newer.json()).bottling.name, 'Renamed');
    const newWarehouse = await fetch(base + '/api/warehouse');
    assert.equal(newWarehouse.headers.get(collectionRevision), delta.revision);
    assert.equal(newWarehouse.headers.get(warehouseRevision), layout);
    await newWarehouse.json();
    const revalidated = await fetch(base + '/api/collection', {headers: {'If-None-Match': firstTag}});
    assert.equal(revalidated.status, 200);
    assert.equal(revalidated.headers.get(collectionRevision), delta.revision);
    await revalidated.json();
  } finally {await ctx.stop();}
});

test('conditional bottling and bottle writes reject stale editors atomically without blocking unrelated records', async () => {
  const ctx = await startTestServer();
  try {
    const {base} = ctx;
    const a = await create(base, 'First', '000202');
    const b = await create(base, 'Second', '000203');
    const snapshot = (await requestJson(base, '/api/collection')).data;
    const original = snapshot.bottlings.find(item => item.id === a.bottling.id);
    const independent = snapshot.bottlings.find(item => item.id === b.bottling.id);
    const releaseUrl = `/api/bottlings/${original.id}`;
    const bottleUrl = `/api/bottles/${original.bottles[0].id}`;
    const changes = [{abv: 50}, {abv: 55}];
    const attempts = await Promise.all(changes.map(change => patch(base, releaseUrl, original.editRevision, change)));
    assert.deepEqual(attempts.map(res => res.status).sort(), [200, 412]);
    const winner = changes[attempts.findIndex(res => res.status === 200)];
    for (const attempt of attempts) {
      const body = await attempt.json();
      if (attempt.status === 412) assert.equal(body.errorCode, 'api.errors.editConflict');
    }
    assert.equal((await patch(base, `/api/bottlings/${independent.id}`, independent.editRevision, {name: 'Independent edit'})).status, 200);
    const bottleTag = original.bottles[0].editRevision;
    assert.equal((await patch(base, bottleUrl, bottleTag, {comment: 'Saved by other device'})).status, 200);
    const rejected = await patch(base, bottleUrl, bottleTag, {comment: 'Stale draft'});
    assert.equal(rejected.status, 412);
    assert.equal((await rejected.json()).errorCode, 'api.errors.editConflict');
    const actual = (await requestJson(base, releaseUrl)).data.bottling;
    assert.equal(actual.abv, winner.abv);
    assert.equal(actual.bottles[0].comment, 'Saved by other device');
    assert.notEqual(actual.editRevision, original.editRevision);
    assert.notEqual(actual.bottles[0].editRevision, bottleTag);
  } finally {await ctx.stop();}
});
