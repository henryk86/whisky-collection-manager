import test from 'node:test';
import fs from 'node:fs';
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


test('photo changes do not invalidate independent metadata edits', async () => {
  const ctx = await startTestServer();
  try {
    const {base} = ctx;
    const {bottling, bottle} = await create(base, 'Independent photo', '000204');
    const url = `/api/bottlings/${bottling.id}`;
    const initial = (await requestJson(base, url)).data.bottling;
    const png = fs.readFileSync(new URL('../fixtures/photo-import-reference.png', import.meta.url));
    const upload = await requestJson(base, `/api/bottles/${bottle.id}/photos`, 'POST', {image: `data:image/png;base64,${png.toString('base64')}`});
    assert.equal(upload.status, 201);
    const updated = (await requestJson(base, url)).data.bottling;
    assert.equal(updated.editRevision, initial.editRevision);
    assert.equal(updated.bottles[0].editRevision, initial.bottles[0].editRevision);
    assert.equal((await patch(base, `/api/bottles/${bottle.id}`, initial.bottles[0].editRevision, {comment: 'Independent edit'})).status, 200);
    assert.equal((await patch(base, `/api/bottles/${bottle.id}`, initial.bottles[0].editRevision, {comment: 'Stale'})).status, 412);
  } finally {await ctx.stop();}
});

test('tastings, flights, settings and catalog edits reject stale validators', async () => {
  const ctx = await startTestServer();
  try {
    const {base} = ctx;
    const {bottling} = await create(base, 'Tasting revision', '000205');
    const root = `/api/bottlings/${bottling.id}/tastings`;
    const owned = await requestJson(base, root, 'POST', {tastedOn: '2026-11-30', rating: 80});
    assert.equal(owned.status, 201);
    const external = await requestJson(base, '/api/external-tastings', 'POST', {bottling: {name: 'External revision'}, tastedOn: '2026-11-30', rating: 80});
    assert.equal(external.status, 201);
    const flight = await requestJson(base, '/api/tasting-flights', 'POST', {name: 'Flight revision', date: '2026-11-30'});
    assert.equal(flight.status, 201);
    const settings = (await requestJson(base, '/api/collection/settings')).data;
    const distillery = settings.distilleries[0];
    for (const [url, first, second] of [
      [`${root}/${owned.data.id}`, {rating: 81}, {rating: 82}],
      [`/api/external-tastings/${external.data.id}`, {rating: 81}, {rating: 82}],
      [`/api/tasting-flights/${flight.data.id}`, {name: 'Updated flight'}, {name: 'Stale flight'}],
      [`/api/distilleries/${distillery.id}`, {name: 'Updated catalog entry'}, {name: 'Stale catalog entry'}],
    ]) {
      const current = (await requestJson(base, url)).data;
      assert.match(current.editRevision, /^"[a-f0-9]{64}"$/, url);
      assert.equal((await patch(base, url, current.editRevision, first)).status, 200, url);
      const stale = await patch(base, url, current.editRevision, second);
      assert.equal(stale.status, 412, url);
      assert.equal((await stale.json()).errorCode, 'api.errors.editConflict');
    }
    assert.equal((await patch(base, '/api/settings', settings.settings.editRevision, {establishedYear: 2016})).status, 200);
    assert.equal((await patch(base, '/api/settings', settings.settings.editRevision, {establishedYear: 2015})).status, 412);
  } finally {await ctx.stop();}
});

test('room, furniture and shelf updates validate the captured record revision atomically', async () => {
  const ctx = await startTestServer();
  try {
    const {base} = ctx;
    const roomInput = {name: 'Room', width: 5, height: 4};
    const room = (await requestJson(base, '/api/warehouse/rooms', 'POST', roomInput)).data;
    const furnitureInput = {name: 'Cabinet', type: 'schrank', x: .5, y: .4, width: 1.6, depth: .5, rotation: 0, elevation: 0, itemHeight: 2};
    const furniture = (await requestJson(base, `/api/warehouse/rooms/${room.id}/furniture`, 'POST', furnitureInput)).data;
    const shelfInput = {name: 'Shelf', capacity: 5, front: 'open', heightCm: 60};
    const shelf = (await requestJson(base, `/api/warehouse/furniture/${furniture.id}/shelves`, 'POST', shelfInput)).data;
    const current = (await requestJson(base, '/api/warehouse')).data.rooms[0];
    for (const [url, record, input] of [
      [`/api/warehouse/rooms/${room.id}`, current, roomInput],
      [`/api/warehouse/furniture/${furniture.id}`, current.furniture[0], furnitureInput],
      [`/api/warehouse/shelves/${shelf.id}`, current.furniture[0].shelves[0], shelfInput],
    ]) {
      assert.match(record.editRevision, /^"[a-f0-9]{64}"$/, url);
      assert.equal((await patch(base, url, record.editRevision, {...input, name: 'Updated'})).status, 200, url);
      assert.equal((await patch(base, url, record.editRevision, {...input, name: 'Stale'})).status, 412, url);
    }
  } finally {await ctx.stop();}
});
