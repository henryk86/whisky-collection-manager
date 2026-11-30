import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {startTestServer} from '../helpers/server.js';
import {accounts, json, warehouseFixture, seeded} from '../helpers/quality-fixtures.js';

const photo = fs.readFileSync(new URL('../fixtures/photo-import-reference.png', import.meta.url)).toString('base64');

test('destructive validators include attachments and nested tastings; stale operations leave data intact', async () => {
  const ctx = await startTestServer();
  try {
    const call = (url, method, body, headers) => json(ctx.base, url, method, body, headers);
    const created = await call('/api/bottlings', 'POST', {name: 'Destructive guard', firstBottle: {inventoryNumber: 'QA-1'}});
    assert.equal(created.status, 201);
    const root = `/api/bottlings/${created.data.bottling.id}`;
    const bottle = `/api/bottles/${created.data.bottle.id}`;
    const initial = (await call(root)).data.bottling;
    const uploaded = await call(bottle + '/photos', 'POST', {image: `data:image/png;base64,${photo}`});
    assert.equal(uploaded.status, 201);
    const later = (await call(root)).data.bottling;
    assert.equal(later.bottles[0].editRevision, initial.bottles[0].editRevision);
    assert.notEqual(later.bottles[0].deleteRevision, initial.bottles[0].deleteRevision);
    assert.equal((await call(bottle, 'DELETE', undefined, {'If-Match': initial.bottles[0].deleteRevision})).status, 412);
    assert.equal((await call(root)).data.bottling.bottles[0].photos.length, 1);
    assert.equal((await call(bottle, 'DELETE', undefined, {'If-Match': later.bottles[0].deleteRevision})).status, 200);
    const empty = (await call(root)).data.bottling;
    const tasting = await call(root + '/tastings', 'POST', {tastedOn: '2026-11-30', rating: 80});
    assert.equal(tasting.status, 201);
    assert.equal((await call(root, 'DELETE', undefined, {'If-Match': empty.deleteRevision})).status, 412);
    const withTasting = (await call(root)).data.bottling;
    assert.equal(withTasting.tastings.length, 1);
    const record = withTasting.tastings[0];
    assert.equal((await call(root + '/tastings/' + record.id, 'PATCH', {rating: 90})).status, 200);
    assert.equal((await call(root + '/tastings/' + record.id, 'DELETE', undefined, {'If-Match': record.editRevision})).status, 412);
    const fresh = (await call(root)).data.bottling;
    assert.equal(fresh.tastings[0].rating, 90);
    assert.equal((await call(root, 'DELETE', undefined, {'If-Match': fresh.deleteRevision})).status, 200);
  } finally {await ctx.stop();}
});

test('two authenticated users cannot overwrite assignments or delete newly occupied rooms from stale snapshots', async () => {
  const ctx = await startTestServer();
  try {
    const login = await accounts(ctx.base, ctx.initialPassword);
    const client = cookie => (url, method, body, headers) => json(ctx.base, url, method, body, {Cookie: cookie, ...headers});
    const a = client(login.admin), b = client(login.collector);
    const {room, shelves} = await warehouseFixture(a);
    const ids = [];
    for (let i = 0; i < 2; i++) {
      const created = await a('/api/bottlings', 'POST', {name: 'Shared ' + i, firstBottle: {inventoryNumber: `SHARED-${i}`}});
      assert.equal(created.status, 201);
      ids.push(created.data.bottle.id);
    }
    const old = (await a('/api/warehouse')).data;
    const targetRevision = old.rooms[0].furniture[0].shelves[0].deleteRevision;
    const bulk = {ids, shelfId: shelves[0].id, expectedAssignments: Object.fromEntries(ids.map(id => [id, null])), targetRevision};
    const single = {shelfId: shelves[1].id, expectedAssignments: {[ids[0]]: null}, targetRevision: old.rooms[0].furniture[0].shelves[1].deleteRevision};
    // One account moves a bottle while another holds a batch selection.
    assert.equal((await b(`/api/warehouse/bottles/${ids[0]}`, 'PUT', single)).status, 200);
    assert.equal((await a('/api/warehouse/bottles/bulk', 'POST', bulk)).status, 412);
    const state = (await b('/api/warehouse')).data;
    assert.deepEqual(state.assignments, {[ids[0]]: shelves[1].id}, 'failed batch must not partially move the other bottle');
    assert.equal((await a(`/api/warehouse/rooms/${room.id}?unassignBottles=true`, 'DELETE', undefined, {'If-Match': old.rooms[0].deleteRevision})).status, 412);
    assert.equal((await b('/api/warehouse')).data.rooms.length, 1);
    const staleTarget = {shelfId: shelves[1].id, expectedAssignments: {[ids[1]]: null}, targetRevision: old.rooms[0].furniture[0].shelves[1].deleteRevision};
    assert.equal((await a(`/api/warehouse/bottles/${ids[1]}`, 'PUT', staleTarget)).status, 412, 'new occupancy invalidates approval');
    const freshTarget = {...staleTarget, targetRevision: state.rooms[0].furniture[0].shelves[1].deleteRevision};
    assert.equal((await a(`/api/warehouse/bottles/${ids[1]}`, 'PUT', freshTarget)).status, 200);
    assert.equal((await b('/api/auth/logout', 'POST')).status, 200);
    assert.equal((await b('/api/warehouse')).status, 401);
    assert.equal((await a('/api/warehouse')).status, 200);
    assert.equal((await a('/api/warehouse')).data.assignments[ids[1]], shelves[1].id);
  } finally {await ctx.stop();}
});

test('generated assignment sequences preserve model, capacity and atomic rejection across restart', async () => {
  const ctx = await startTestServer();
  try {
    const call = (url, method, body, headers) => json(ctx.base, url, method, body, headers);
    const {shelves} = await warehouseFixture(call);
    const ids = [];
    for (let i = 0; i < 5; i++) {
      const result = await call('/api/bottlings', 'POST', {name: `Generated ${i}`, firstBottle: {inventoryNumber: `PROP-${i}`}});
      assert.equal(result.status, 201);
      ids.push(result.data.bottle.id);
    }
    const random = seeded(0x2351);
    const model = {};
    for (let step = 0; step < 32; step++) {
      const state = (await call('/api/warehouse')).data;
      assert.deepEqual(state.assignments, model, `seed 0x2351 step ${step}`);
      const selected = [ids[random(ids.length)]];
      if (random(3) === 0) {
        const other = ids[(ids.indexOf(selected[0]) + 1 + random(ids.length - 1)) % ids.length];
        selected.push(other);
      }
      const shelf = shelves[random(shelves.length + 1)];
      const target = shelf?.id ?? null;
      const expectedAssignments = Object.fromEntries(selected.map(id => [id, model[id] ?? null]));
      const invalid = step % 7 === 0;
      if (invalid) expectedAssignments[selected[0]] = 'stale-location';
      const targetRevision = target ? state.rooms[0].furniture[0].shelves.find(item => item.id === target).deleteRevision : undefined;
      const capacity = !target || Object.entries(model).filter(([id, value]) => value === target && !selected.includes(id)).length + selected.length <= 2;
      const response = await call('/api/warehouse/bottles/bulk', 'POST', {ids: selected, shelfId: target, expectedAssignments, targetRevision});
      assert.equal(response.status, invalid ? 412 : capacity ? 200 : 409, `seed 0x2351 step ${step}`);
      if (!invalid && capacity) for (const id of selected) {if (target) model[id] = target; else delete model[id];}
      assert.deepEqual((await call('/api/warehouse')).data.assignments, model);
      if (step === 15) await ctx.restart();
    }
  } finally {await ctx.stop();}
});

test('authenticated devices share committed revisions but preserve independent metadata and session boundaries', async () => {
  const ctx = await startTestServer();
  try {
    const login = await accounts(ctx.base, ctx.initialPassword);
    const client = cookie => (url, method, body, headers) => json(ctx.base, url, method, body, {Cookie: cookie, ...headers});
    const a = client(login.admin), b = client(login.collector);
    const created = await a('/api/bottlings', 'POST', {name: 'Shared metadata', firstBottle: {inventoryNumber: 'SHARED-META'}});
    assert.equal(created.status, 201);
    const url = `/api/bottlings/${created.data.bottling.id}`;
    const bottle = `/api/bottles/${created.data.bottle.id}`;
    const snapshot = (await a(url)).data.bottling;
    assert.deepEqual((await b(url)).data.bottling, snapshot);
    const attempts = await Promise.all([
      a(url, 'PATCH', {name: 'Edited by admin'}, {'If-Match': snapshot.editRevision}),
      b(url, 'PATCH', {name: 'Edited by collector'}, {'If-Match': snapshot.editRevision}),
    ]);
    assert.deepEqual(attempts.map(result => result.status).sort(), [200, 412]);
    const winningName = attempts[0].status === 200 ? 'Edited by admin' : 'Edited by collector';
    const uploaded = await b(bottle + '/photos', 'POST', {image: `data:image/png;base64,${photo}`});
    assert.equal(uploaded.status, 201);
    assert.equal((await a(bottle, 'PATCH', {comment: 'Independent metadata'}, {'If-Match': snapshot.bottles[0].editRevision})).status, 200);
    const tasting = await a(url + '/tastings', 'POST', {tastedOn: '2026-11-30', rating: 80});
    assert.equal(tasting.status, 201);
    const tastingUrl = url + '/tastings/' + tasting.data.id;
    const tastingTag = (await b(tastingUrl)).data.editRevision;
    assert.equal((await a(tastingUrl, 'PATCH', {rating: 91}, {'If-Match': tastingTag})).status, 200);
    assert.equal((await b(tastingUrl, 'DELETE', undefined, {'If-Match': tastingTag})).status, 412);
    const settings = (await a('/api/collection/settings')).data.settings;
    assert.equal((await b('/api/settings', 'PATCH', {establishedYear: 2017}, {'If-Match': settings.editRevision})).status, 200);
    assert.equal((await a('/api/settings', 'PATCH', {establishedYear: 2016}, {'If-Match': settings.editRevision})).status, 412);
    for (const call of [a, b]) {
      const current = (await call(url)).data.bottling;
      assert.equal(current.name, winningName);
      assert.equal(current.bottles[0].comment, 'Independent metadata');
      assert.equal(current.bottles[0].photos.length, 1);
      assert.equal(current.tastings[0].rating, 91);
      assert.equal((await call('/api/collection/settings')).data.settings.establishedYear, 2017);
    }
    await ctx.restart();
    assert.equal((await a(url)).status, 401);
    assert.equal((await b(url)).status, 401);
    const response = await fetch(ctx.base + '/api/auth/login', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({username: 'collector', password: login.userPassword})});
    assert.equal(response.status, 200);
    const freshCookie = response.headers.get('set-cookie').split(';')[0];
    assert.equal((await client(freshCookie)(url)).data.bottling.name, winningName);
  } finally {await ctx.stop();}
});
