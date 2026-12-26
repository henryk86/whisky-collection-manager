import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {startTestServer, requestJson as api} from '../helpers/server.js';

test('profile storage is persistent and never alters producer pairing, queue or device status', async () => {
  const ctx = await startTestServer();
  try {
    const initial = await api(ctx.base, '/api/quick-capture/profiles');
    assert.equal(initial.status, 200);
    assert.deepEqual(initial.data.profiles, []);
    const paired = await api(ctx.base, '/api/quick-capture/start', 'POST', {});
    assert.equal(paired.status, 201);
    const pair = paired.data;
    const status = async () => {
      const response = await fetch(`${ctx.base}/api/quick-capture/status`, {headers: {'X-WCM-Capture': pair.token}});
      assert.equal(response.status, 200);
      return response.json();
    };
    const before = await status();
    const sample = {id: '11111111-1111-4111-8111-111111111111', name: 'Samples', target: 'sample', queuePhotos: true,
      fields: [{key: 'name', required: true, remember: false, defaultValue: ''},
        {key: 'volumeMl', required: true, remember: false, defaultValue: '50'}]};
    const stored = await api(ctx.base, '/api/quick-capture/profiles', 'PUT', {revision: initial.data.revision, profiles: [sample]});
    assert.equal(stored.status, 200);
    assert.deepEqual(stored.data.profiles, [sample]);
    assert.deepEqual(await status(), before);
    assert.equal((await api(ctx.base, '/api/quick-capture/profiles', 'PUT', {revision: initial.data.revision, profiles: []})).status, 409);
    assert.equal((await api(ctx.base, '/api/quick-capture/profiles', 'PUT', {revision: stored.data.revision, profiles: [{...sample, fields: [{key: 'unsafe', required: false, remember: false, defaultValue: ''}]}]})).status, 400);
    const savedFile = path.join(ctx.dir, 'data', 'capture-profiles.json');
    assert.deepEqual(JSON.parse(fs.readFileSync(savedFile, 'utf8')).profilesByUser.guest, [sample]);
    await ctx.restart();
    assert.deepEqual((await api(ctx.base, '/api/quick-capture/profiles')).data.profiles, [sample]);
    assert.deepEqual(await status(), before);
  } finally {await ctx.stop();}
});

test('capture profiles: strong If-Match is account-scoped, required for new clients and never ignored', async () => {
  const ctx = await startTestServer();
  try {
    const url = `${ctx.base}/api/quick-capture/profiles`;
    const read = async () => (await fetch(url)).json();

    const write = async (profiles, validator, bodyRevision) => {
      const response = await fetch(url, {method: 'PUT', headers: {
        'Content-Type': 'application/json', ...(validator !== undefined ? {'If-Match': validator} : {}),
      }, body: JSON.stringify({profiles, ...(bodyRevision !== undefined ? {revision: bodyRevision} : {})})});
      return {status: response.status, data: await response.json()};
    };
    const before = await read();
    assert.match(before.editRevision, /^"[a-f0-9]{64}"$/);
    assert.equal(before.revision, before.editRevision.slice(1, -1), 'legacy revision is compatible');
    const sample = {id: '11111111-1111-4111-8111-111111111111', name: 'Samples', target: 'sample', queuePhotos: true,
      fields: [{key: 'name', required: true, remember: false, defaultValue: ''}]};
    assert.equal((await write([sample], before.editRevision)).status, 200);
    const current = await read();
    assert.notEqual(current.editRevision, before.editRevision);
    const stale = await write([], before.editRevision);
    assert.equal(stale.status, 412);
    assert.equal(stale.data.errorCode, 'api.errors.editConflict');
    const wrongBody = await write([], current.editRevision, before.revision);
    assert.equal(wrongBody.status, 412, 'a correct header must not silently override an incorrect body revision');
    assert.equal((await read()).editRevision, current.editRevision, 'conflicts never change profiles');
    assert.equal((await write([], 'W/' + current.editRevision)).status, 412, 'weak validators do not match');
    assert.equal((await write([], undefined)).status, 400, 'unconditional writes are not supported');
    assert.equal((await write([], current.editRevision)).status, 200);
    const legacy = await read();
    assert.equal((await write([sample], undefined, legacy.revision)).status, 200, 'old clients continue to work');
    assert.equal((await write([], undefined, legacy.revision)).status, 409, 'legacy conflicts retain their original code');
  } finally {await ctx.stop();}
});
