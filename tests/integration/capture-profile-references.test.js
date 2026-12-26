import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {startTestServer, requestJson as api} from '../helpers/server.js';

const category = {id: 'custom_17219328-2e95-47fb-9142-9088ed91cc6a', name: 'Local special'};
const id = '11111111-1111-4111-8111-111111111111';
const field = (key, defaultValue, fixed = true) => ({key, defaultValue, required: false, remember: false, ...(fixed ? {fixed: true} : {})});

const profile = (fields, name = 'References') => ({id, name, target: 'sample', queuePhotos: false, fields: [field('name', '', false), ...fields]});

// A saved category used only in an account profile must be as protected as
// one used by a bottling or a collection view.
test('category referenced only by capture profile cannot be deleted; valid removal becomes possible after unsetting it', async () => {
  const ctx = await startTestServer();
  try {
    assert.equal((await api(ctx.base, '/api/settings/categories', 'PUT', {categories: [category]})).status, 200);
    const before = (await api(ctx.base, '/api/quick-capture/profiles')).data;
    const created = await api(ctx.base, '/api/quick-capture/profiles', 'PUT', {
      revision: before.revision, profiles: [profile([field('whiskyType', category.id)])],
    });
    assert.equal(created.status, 200, JSON.stringify(created.data));
    assert.deepEqual(created.data.invalidReferences, []);
    const blocked = await api(ctx.base, '/api/settings/categories', 'PUT', {categories: []});
    assert.equal(blocked.status, 409);
    assert.equal(blocked.data.errorCode, 'api.errors.categoryStillUsed');
    const collection = (await api(ctx.base, '/api/collection')).data;
    assert.deepEqual(collection.settings.customCategories, [category]);
    assert.equal((await api(ctx.base, '/api/quick-capture/profiles', 'PUT', {
      revision: created.data.revision, profiles: [profile([field('whiskyType', 'single_malt')])],
    })).status, 200);
    assert.equal((await api(ctx.base, '/api/settings/categories', 'PUT', {categories: []})).status, 200);
  } finally {await ctx.stop();}
});

test('profile writes reject missing category, distillery and shelf, including non-fixed defaults', async () => {
  const ctx = await startTestServer();
  try {
    const before = (await api(ctx.base, '/api/quick-capture/profiles')).data;
    const catalog = (await api(ctx.base, '/api/collection')).data;
    const knownDistillery = catalog.distilleries[0].id;
    for (const [key, value] of [['whiskyType', category.id], ['distilleryId', 'missing-distillery'], ['shelfId', 'missing-shelf']]) {
      const response = await api(ctx.base, '/api/quick-capture/profiles', 'PUT', {
        revision: before.revision, profiles: [profile([field(key, value, false)])],
      });
      assert.equal(response.status, 400, `${key}: ${JSON.stringify(response.data)}`);
      assert.equal(response.data.errorCode, 'api.errors.profileRefMissing');
    }
    assert.equal((await api(ctx.base, '/api/quick-capture/profiles', 'PUT', {
      revision: before.revision, profiles: [profile([field('distilleryId', knownDistillery)])],
    })).status, 200);
  } finally {await ctx.stop();}
});

test('legacy orphaned defaults remain readable, explicitly diagnosed and repairable without guessing replacements', async () => {
  const ctx = await startTestServer();
  try {
    const before = (await api(ctx.base, '/api/quick-capture/profiles')).data;
    const saved = await api(ctx.base, '/api/quick-capture/profiles', 'PUT', {
      revision: before.revision, profiles: [profile([field('whiskyType', 'single_malt'), field('distilleryId', '', false)])],
    });
    assert.equal(saved.status, 200);
    const filename = path.join(ctx.dir, 'data/capture-profiles.json');
    const sidecar = JSON.parse(fs.readFileSync(filename, 'utf8'));
    sidecar.profilesByUser.guest[0].fields.push(field('shelfId', 'missing-shelf'));
    sidecar.profilesByUser.guest[0].fields.find(item => item.key === 'whiskyType').defaultValue = category.id;
    sidecar.profilesByUser.guest[0].fields.find(item => item.key === 'distilleryId').defaultValue = 'missing-distillery';
    fs.writeFileSync(filename, JSON.stringify(sidecar, null, 2));
    const orphaned = await api(ctx.base, '/api/quick-capture/profiles');
    assert.equal(orphaned.status, 200);
    assert.equal(orphaned.data.profiles.length, 1);
    assert.deepEqual(orphaned.data.invalidReferences[0].fields.map(item => item.key), ['whiskyType', 'distilleryId', 'shelfId']);
    const badWrite = await api(ctx.base, '/api/quick-capture/profiles', 'PUT', {
      revision: orphaned.data.revision, profiles: orphaned.data.profiles,
    });
    assert.equal(badWrite.status, 400, 'an unchanged orphan must not be silently republished');
    assert.deepEqual(JSON.parse(fs.readFileSync(filename, 'utf8')), sidecar, 'failed writes must keep original sidecar bytes');
    const recovered = await api(ctx.base, '/api/quick-capture/profiles', 'PUT', {
      revision: orphaned.data.revision, profiles: [profile([field('whiskyType', 'single_malt')])],
    });
    assert.equal(recovered.status, 200);
    assert.deepEqual(recovered.data.invalidReferences, []);
  } finally {await ctx.stop();}
});

test('parallel category removal and profile PUT never commit a dangling category reference', async () => {
  const ctx = await startTestServer();
  try {
    for (let attempt = 0; attempt < 4; attempt++) {
      assert.equal((await api(ctx.base, '/api/settings/categories', 'PUT', {categories: [category]})).status, 200);
      const before = (await api(ctx.base, '/api/quick-capture/profiles')).data;
      const [capture, deletion] = await Promise.all([
        api(ctx.base, '/api/quick-capture/profiles', 'PUT', {revision: before.revision, profiles: [profile([field('whiskyType', category.id)])]}),
        api(ctx.base, '/api/settings/categories', 'PUT', {categories: []}),
      ]);
      assert.ok([200, 400].includes(capture.status), `profile result ${capture.status}`);
      assert.ok([200, 409].includes(deletion.status), `category result ${deletion.status}`);
      assert.notEqual(capture.status === 200, deletion.status === 200, 'exactly one conflicting write may succeed');
      const current = (await api(ctx.base, '/api/quick-capture/profiles')).data;
      const stored = (await api(ctx.base, '/api/collection')).data.settings.customCategories || [];
      assert.ok(!current.profiles.length || stored.some(item => item.id === category.id), 'never keep an orphaned category');
      if (current.profiles.length) {
        assert.equal((await api(ctx.base, '/api/quick-capture/profiles', 'PUT', {revision: current.revision, profiles: []})).status, 200);
      }
    }
  } finally {await ctx.stop();}
});

test('even malformed saved profile records protect category references from deletion', async () => {
  const ctx = await startTestServer();
  try {
    assert.equal((await api(ctx.base, '/api/settings/categories', 'PUT', {categories: [category]})).status, 200);
    const filename = path.join(ctx.dir, 'data/capture-profiles.json');
    fs.writeFileSync(filename, JSON.stringify({schemaVersion: 1, profilesByUser: {
      guest: [{id, name: 'Damaged', fields: [{key: 'whiskyType', defaultValue: category.id}]}],
    }}));
    const reply = await api(ctx.base, '/api/settings/categories', 'PUT', {categories: []});
    assert.equal(reply.status, 409);
    assert.equal(reply.data.errorCode, 'api.errors.categoryStillUsed');
  } finally {await ctx.stop();}
});
