import test from 'node:test';
import assert from 'node:assert/strict';
import {startTestServer, requestJson as api} from '../helpers/server.js';

const sample = {id: '11111111-1111-4111-8111-111111111111', name: 'Fixed values', target: 'sample', queuePhotos: true,
  fields: [{key: 'name', required: true, remember: false, defaultValue: ''}]};

/**
 * Constructs an untrusted profile PUT with a fixed field value.
 * @param {string} key Whitelisted field ID.
 * @param {string} value Untrusted default value.
 * @return {Object} Submitted profile.
 */
function profileWith(key, value) {
  return {...sample, fields: [...sample.fields, {key, fixed: true, required: false, remember: false, defaultValue: value}]};
}

test('capture profile writes reject fixed values that bypass native inputs and keep the previous revision', async () => {
  const ctx = await startTestServer();
  try {
    const before = await api(ctx.base, '/api/quick-capture/profiles');
    for (const [key, value] of [['abv', '500'], ['volumeMl', '0'], ['purchaseDate', '2026-99-99'],
      ['bottlingDate', '2026-02-29'], ['status', 'used']]) {
      const response = await api(ctx.base, '/api/quick-capture/profiles', 'PUT', {
        revision: before.data.revision, profiles: [profileWith(key, value)],
      });
      assert.equal(response.status, 400, `${key}: ${value}`);
      assert.equal(response.data.errorCode, 'api.errors.invalidCaptureProfiles');
    }
    assert.deepEqual((await api(ctx.base, '/api/quick-capture/profiles')).data.profiles, []);
    const good = await api(ctx.base, '/api/quick-capture/profiles', 'PUT', {
      revision: before.data.revision, profiles: [profileWith('volumeMl', '0.5')],
    });
    assert.equal(good.status, 200);
  } finally {await ctx.stop();}
});

test('direct bottling and physical bottle APIs enforce the same limits as fixed profile values', async () => {
  const ctx = await startTestServer();
  try {
    for (const patch of [{abv: 500}, {abv: 100.01}, {bottlingDate: '2026-99-99'},
      {volumeMl: 0}, {releaseYear: 10000}]) {
      const created = await api(ctx.base, '/api/bottlings', 'POST', {name: 'Unwanted', firstBottle: {status: 'closed'}, ...patch});
      assert.equal(created.status, 400, JSON.stringify(patch));
    }
    const created = await api(ctx.base, '/api/bottlings', 'POST', {
      name: 'Half-millilitre test', abv: 40.5, firstBottle: {status: 'closed', volumeMl: 0.5},
    });
    assert.equal(created.status, 201);
    const id = created.data.bottling.id;
    assert.equal(created.data.bottle.volumeMl, 0.5);
    for (const patch of [{status: 'bad'}, {purchaseDate: '2026-99-99'}, {openedAt: '2026-02-30'}, {volumeMl: 0}]) {
      const invalid = await api(ctx.base, '/api/bottles', 'POST', {bottlingId: id, ...patch});
      assert.equal(invalid.status, 400, JSON.stringify(patch));
    }
    const after = await api(ctx.base, '/api/collection');
    assert.equal(after.data.bottlings.filter(item => item.name === 'Unwanted').length, 0);
    assert.equal(after.data.bottlings.find(item => item.id === id).bottles.length, 1);
  } finally {await ctx.stop();}
});
