import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {startTestServer, requestJson as api} from '../helpers/server.js';

// 64 x 128 transparent PNG with a 40 x 112 bottle, 12-pixel neck.
const silhouette = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAACACAYAAAC7gW9qAAABH0lEQVR4nO3ZsQ2DQBQFwTOFUJgjSiOiMBqxa7jkBomdGOlWT2R/jCRJ8lafVQ+d3/038/1x3UvathWPPFkD6ACtAXSA1gA6QGsAHaA1gA7QGkAHaA2gA7QG0AFaA+gArQF0gNYAOkBrAB2gNYAO0Kbvb7M3vtVmb4qv/wMaQAdoDaADtAbQAVoD6ACtAXSA1gA6QGsAHaA1gA7QGkAHaA2gA7QG0AFaA+gArQF0gNYAOkBrAB2gNYAO0BpAB2gNoAO0BtABWgPoAK0BdIDWADpAawAdoDWADtAaQAdoDaADtAbQAVoD6ACtAXSA1gA6QGsAHaA1gA7QGkAHaA2gA7QG0AFaA+gArQF0gNYAOkBrAB2gNYAO0BpAByRJkih/17UI3zJIkVkAAAAASUVORK5CYII=';

async function roomFixture(ctx) {
  const room = await api(ctx.base, '/api/warehouse/rooms', 'POST', {name: 'Room', width: 3, height: 3});
  assert.equal(room.status, 201);
  const furniture = await api(ctx.base, `/api/warehouse/rooms/${room.data.id}/furniture`, 'POST', {
    name: 'Rack', type: 'regal', x: 0, y: 0, width: 1, depth: 0.4, rotation: 0,
  });
  assert.equal(furniture.status, 201);
  const shelf = await api(ctx.base, `/api/warehouse/furniture/${furniture.data.id}/shelves`, 'POST', {name: 'Shelf', capacity: 10});
  assert.equal(shelf.status, 201);
  const created = await api(ctx.base, '/api/bottlings', 'POST', {name: 'Whisky', volumeMl: 700});
  assert.equal(created.status, 201);
  const bottle = created.data.bottle;
  assert.equal((await api(ctx.base, `/api/warehouse/bottles/${bottle.id}`, 'PUT', {shelfId: shelf.data.id})).status, 200);
  return {room: room.data, bottle, shelf: shelf.data};
}

test('room contour endpoint is scoped to existing rooms and does not change inventory', async () => {
  const ctx = await startTestServer();
  try {
    const {room} = await roomFixture(ctx);
    const before = (await api(ctx.base, '/api/warehouse')).data;
    const response = await api(ctx.base, `/api/warehouse/rooms/${room.id}/contours`);
    assert.equal(response.status, 200);
    assert.deepEqual(response.data, {});
    assert.equal((await api(ctx.base, '/api/warehouse/rooms/not-found/contours')).status, 404);
    assert.deepEqual((await api(ctx.base, '/api/warehouse')).data, before);
  } finally {await ctx.stop();}
});

test('room contours measure real alpha, reuse the persisted index after restart, and invalidate replaced sources', async () => {
  const ctx = await startTestServer();
  try {
    const {room, bottle} = await roomFixture(ctx);
    const photo = await api(ctx.base, `/api/bottles/${bottle.id}/photos`, 'POST', {image: silhouette});
    assert.equal(photo.status, 201);
    const other = await api(ctx.base, '/api/warehouse/rooms', 'POST', {name: 'Other', width: 3, height: 3});
    assert.equal(other.status, 201);
    assert.deepEqual((await api(ctx.base, `/api/warehouse/rooms/${other.data.id}/contours`)).data, {});
    const endpoint = `/api/warehouse/rooms/${room.id}/contours`;
    const original = fs.readFileSync(path.join(ctx.dir, photo.data.path));
    const first = await api(ctx.base, endpoint);
    assert.equal(first.status, 200);
    assert.deepEqual(Object.keys(first.data), [bottle.id]);
    const contour = first.data[bottle.id];
    assert.equal(contour.width, 40);
    assert.equal(contour.height, 112);
    assert.ok(Math.abs(contour.volume - Math.PI / 4 * (28 * 12 ** 2 + 84 * 40 ** 2)) < 1e-8);
    assert.deepEqual(fs.readFileSync(path.join(ctx.dir, photo.data.path)), original);
    const index = path.join(ctx.dir, '.wcm-photo-cache', 'warehouse-contours-v1.json');
    const cached = fs.readFileSync(index);
    const mtime = fs.statSync(index).mtimeMs;
    const source = path.join(ctx.dir, photo.data.path);
    const linked = path.join(ctx.dir, 'backup-photo-link');
    // A real manual snapshot uses hardlinks; neither creating nor removing
    // them may invalidate the persisted contour of unchanged source bytes.
    fs.linkSync(source, linked);
    assert.deepEqual((await api(ctx.base, endpoint)).data, first.data);
    assert.deepEqual(fs.readFileSync(index), cached);
    fs.unlinkSync(linked);
    await ctx.restart();
    assert.deepEqual((await api(ctx.base, endpoint)).data, first.data);
    assert.deepEqual(fs.readFileSync(index), cached);
    assert.equal(fs.statSync(index).mtimeMs, mtime, 'cache hit does not rewrite the index');
    // Atomic replacement, even with the same byte length and a restored
    // modification time, must not reuse the previous source's statistics.
    await ctx.restart(() => {
      const previous = fs.statSync(source);
      const replacement = source + '.replacement';
      fs.writeFileSync(replacement, Buffer.alloc(original.length));
      fs.utimesSync(replacement, previous.atime, previous.mtime);
      fs.renameSync(replacement, source);
    });
    assert.deepEqual((await api(ctx.base, endpoint)).data, {});
  } finally {await ctx.stop();}
});
