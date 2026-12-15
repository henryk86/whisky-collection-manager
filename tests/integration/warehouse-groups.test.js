import test from 'node:test';
import assert from 'node:assert/strict';
import {startTestServer, requestJson as api} from '../helpers/server.js';

/**
 * Creates a room for the group lifecycle scenario.
 * @param {string} base Server origin.
 * @param {string} name Room name.
 * @return {!Promise<!Object>} Created room.
 */
const room = async (base, name) => (await api(base, '/api/warehouse/rooms', 'POST', {name, width: 6, height: 5})).data;

/**
 * Creates a non-overlapping piece of furniture.
 * @param {string} base Server origin.
 * @param {string} roomId Room identifier.
 * @param {string} name Furniture name.
 * @param {number} x Horizontal position.
 * @return {!Promise<!Object>} Created furniture.
 */
const rack = async (base, roomId, name, x) => (await api(base, `/api/warehouse/rooms/${roomId}/furniture`, 'POST', {name, type: 'regal', x, y: 0, width: .5, depth: .5, rotation: 0})).data;

/**
 * Issues a conditional group mutation.
 * @param {string} base Server origin.
 * @param {!Object} room Current room snapshot.
 * @param {!Object} body Group operation.
 * @return {!Promise<!Object>} HTTP result.
 */
async function change(base, room, body) {
  const response = await fetch(`${base}/api/warehouse/rooms/${room.id}/groups`, {method: 'PATCH', headers: {'Content-Type': 'application/json', 'If-Match': room.groupRevision}, body: JSON.stringify(body)});
  return {status: response.status, data: await response.json()};
}

test('room-local groups preserve inventory, reject stale membership, and survive restart and transfer', async () => {
  const ctx = await startTestServer();
  try {
    const first = await room(ctx.base, 'First'), second = await room(ctx.base, 'Second');
    const a = await rack(ctx.base, first.id, 'A', 0), b = await rack(ctx.base, first.id, 'B', 1), c = await rack(ctx.base, first.id, 'C', 2);
    const foreign = await rack(ctx.base, second.id, 'Foreign', 0);
    const shelf = (await api(ctx.base, `/api/warehouse/furniture/${a.id}/shelves`, 'POST', {name: 'Fach', capacity: 3})).data;
    const bottle = (await api(ctx.base, '/api/bottlings', 'POST', {name: 'Test whisky', firstBottle: {inventoryNumber: 'GROUP-1'}})).data.bottle;
    assert.equal((await api(ctx.base, `/api/warehouse/bottles/${bottle.id}`, 'PUT', {shelfId: shelf.id})).status, 200);
    /** @return {!Promise<!Object>} Latest warehouse snapshot. */
    const read = async () => (await api(ctx.base, '/api/warehouse')).data;

    /** @return {!Promise<!Object>} Latest room snapshot. */
    const current = async () => (await read()).rooms.find(item => item.id === first.id);
    const before = await current();
    const created = await change(ctx.base, before, {operation: 'create', name: 'Kaminseite', furnitureIds: [a.id, b.id]});
    assert.equal(created.status, 200, JSON.stringify(created.data));
    const g = created.data.group;
    assert.equal(g.name, 'Kaminseite');
    assert.equal((await change(ctx.base, before, {operation: 'create', name: 'Stale', furnitureIds: [c.id]})).status, 412);
    const grouped = await current();
    assert.deepEqual(grouped.furniture.map(item => item.groupId || null), [g.id, g.id, null]);
    for (const ids of [[foreign.id], [a.id, a.id], ['missing']]) assert.equal((await change(ctx.base, grouped, {operation: 'assign', groupId: g.id, furnitureIds: ids})).status, 400);
    assert.deepEqual(await current(), grouped);
    assert.equal((await change(ctx.base, grouped, {operation: 'assign', groupId: g.id, furnitureIds: [c.id]})).status, 200);
    assert.equal((await change(ctx.base, grouped, {operation: 'edit', groupId: g.id, name: 'Stale membership', furnitureIds: [a.id]})).status, 412);
    assert.equal((await change(ctx.base, await current(), {operation: 'edit', groupId: g.id, name: 'Regalwand', furnitureIds: [a.id, c.id]})).status, 200);
    assert.equal((await change(ctx.base, await current(), {operation: 'assign', groupId: null, furnitureIds: [c.id]})).status, 200);
    const same = await api(ctx.base, `/api/warehouse/furniture/${a.id}/copy`, 'POST', {withShelves: true});
    assert.equal(same.status, 201); assert.equal(same.data.groupId, g.id);
    const other = await api(ctx.base, `/api/warehouse/furniture/${a.id}/copy`, 'POST', {roomId: second.id});
    assert.equal(other.status, 201); assert.equal(other.data.groupId, undefined);
    await ctx.restart();
    const saved = await current();
    assert.equal(saved.groups[0].name, 'Regalwand');
    assert.deepEqual(saved.furniture.filter(item => item.groupId === g.id).map(item => item.id), [a.id, same.data.id]);
    const document = (await api(ctx.base, '/api/warehouse/rooms/export', 'POST', {roomIds: [first.id], includeAssignments: true})).data;
    assert.equal(document.rooms[0].groups[0].id, g.id);
    assert.equal(document.assignments[0].shelfId, shelf.id);
    const target = await startTestServer();
    try {
      const targetBottle = (await api(target.base, '/api/bottlings', 'POST', {name: 'Test whisky', firstBottle: {inventoryNumber: 'GROUP-1'}})).data.bottle;
      assert.equal((await api(target.base, '/api/warehouse/rooms/import', 'POST', {document})).status, 200);
      const imported = (await api(target.base, '/api/warehouse')).data;
      const r = imported.rooms[0], newGroup = r.groups[0];
      assert.equal(newGroup.name, 'Regalwand'); assert.notEqual(newGroup.id, g.id);
      assert.equal(r.furniture.filter(item => item.groupId === newGroup.id).length, 2);
      assert.equal(imported.assignments[targetBottle.id], r.furniture[0].shelves[0].id);
      const bad = structuredClone(document);
      bad.rooms[0].furniture[0].groupId = 'unknown-group';
      assert.equal((await api(target.base, '/api/warehouse/rooms/import/preview', 'POST', {document: bad})).status, 400);
    } finally {await target.stop();}
    assert.equal((await change(ctx.base, saved, {operation: 'delete', groupId: g.id})).status, 200);
    const after = await current();
    assert.deepEqual(after.groups, []); assert.ok(after.furniture.every(item => !item.groupId));
    assert.deepEqual(after.furniture.map(item => item.id), saved.furniture.map(item => item.id));
    assert.equal(after.furniture[0].shelves[0].id, shelf.id);
    assert.equal((await read()).assignments[bottle.id], shelf.id);
  } finally {await ctx.stop();}
});
