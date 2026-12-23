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
    assert.deepEqual(JSON.parse(fs.readFileSync(savedFile, 'utf8')).guest, [sample]);
    await ctx.restart();
    assert.deepEqual((await api(ctx.base, '/api/quick-capture/profiles')).data.profiles, [sample]);
    assert.deepEqual(await status(), before);
  } finally {await ctx.stop();}
});
