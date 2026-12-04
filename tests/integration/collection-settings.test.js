import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {startTestServer, requestJson} from '../helpers/server.js';

test(
  'founding year persists in settings.json, is included in API data and can be cleared',
  async () => {
    const server = await startTestServer();
    try {
      const initial = await requestJson(server.base, '/api/collection');
      assert.equal(initial.data.settings.establishedYear, null);
      const response = await requestJson(server.base, '/api/settings', 'PATCH', {establishedYear: 1996});
      assert.equal(response.status, 200);
      assert.equal(response.data.establishedYear, 1996);
      const current = await requestJson(server.base, '/api/collection');
      assert.equal(current.data.settings.establishedYear, 1996);
      const stored = JSON.parse(fs.readFileSync(path.join(server.dir, 'data/settings.json'), 'utf8'));
      assert.equal(stored.settings.establishedYear, 1996);
      for (const year of ['1997', 1599, 2100, 2010.5, false, {}, undefined]) {
        const invalid = await requestJson(server.base, '/api/settings', 'PATCH', {establishedYear: year});
        assert.equal(invalid.status, 400, `Rejected invalid value ${year}`);
      }
      const afterInvalid = await requestJson(server.base, '/api/collection');
      assert.equal(afterInvalid.data.settings.establishedYear, 1996);
      const cleared = await requestJson(server.base, '/api/settings', 'PATCH', {establishedYear: null});
      assert.equal(cleared.status, 200);
      assert.equal((await requestJson(server.base, '/api/collection')).data.settings.establishedYear, null);
      // Older pre-settings backups remain valid in the same schema version.
      const legacy = {...current.data, schemaVersion: 7};
      delete legacy.settings;
      const imported = await requestJson(server.base, '/api/test-fixtures/collection', 'POST', legacy);
      assert.equal(imported.status, 200);
      const updated = await requestJson(server.base, '/api/settings', 'PATCH', {establishedYear: 1988});
      assert.equal(updated.status, 200);
      assert.equal((await requestJson(server.base, '/api/collection')).data.settings.establishedYear, 1988);
    } finally {
      await server.stop();
    }
  }
);

test('photo automation preferences are optional, strictly validated and independently selectable', async () => {
  const server = await startTestServer();
  try {
    const initial = (await requestJson(server.base, '/api/collection')).data;
    assert.equal(initial.settings.photoAutomation, undefined);
    await requestJson(server.base, '/api/settings', 'PATCH', {establishedYear: 1999});
    for (const photoAutomation of [{cutout: true, adjustments: false}, {cutout: true, adjustments: true}, {cutout: false, adjustments: false}, {cutout: false, adjustments: true}]) {
      const saved = await requestJson(server.base, '/api/settings', 'PATCH', {photoAutomation});
      assert.equal(saved.status, 200);
      assert.deepEqual(saved.data.photoAutomation, photoAutomation);
      assert.equal(saved.data.establishedYear, 1999);
    }
    for (const photoAutomation of [null, {}, [], {cutout: true}, {cutout: 'true', adjustments: true}, {cutout: false, adjustments: true, unknown: false}]) {
      assert.equal((await requestJson(server.base, '/api/settings', 'PATCH', {photoAutomation})).status, 400);
    }
    const current = (await requestJson(server.base, '/api/collection')).data;
    assert.deepEqual(current.settings.photoAutomation, {cutout: false, adjustments: true});
    const stored = JSON.parse(fs.readFileSync(path.join(server.dir, 'data/settings.json'), 'utf8'));
    assert.deepEqual(stored.settings.photoAutomation, current.settings.photoAutomation);
    const invalid = {...current, settings: {...current.settings, photoAutomation: {cutout: true}}};
    assert.equal((await requestJson(server.base, '/api/test-fixtures/collection', 'POST', invalid)).status, 400);
    assert.equal((await requestJson(server.base, '/api/test-fixtures/collection', 'POST', current)).status, 200);
    await requestJson(server.base, '/api/settings', 'PATCH', {establishedYear: 2001});
    assert.deepEqual((await requestJson(server.base, '/api/collection')).data.settings.photoAutomation, current.settings.photoAutomation);
  } finally {await server.stop();}
});

test('maximum uploaded photo edge is optional, persisted and validated atomically with automation', async () => {
  const server = await startTestServer();
  try {
    const initial = (await requestJson(server.base, '/api/collection')).data;
    assert.equal(initial.settings.photoMaxSide, undefined);
    const photoAutomation = {cutout: true, adjustments: true};
    const saved = await requestJson(server.base, '/api/settings', 'PATCH', {photoAutomation, photoMaxSide: 1600});
    assert.equal(saved.status, 200);
    assert.equal(saved.data.photoMaxSide, 1600);
    assert.deepEqual(saved.data.photoAutomation, photoAutomation);
    const stored = JSON.parse(fs.readFileSync(path.join(server.dir, 'data/settings.json'), 'utf8'));
    assert.equal(stored.settings.photoMaxSide, 1600);
    for (const photoMaxSide of [0, -1, 1.5, '1600', false, {}, [], Number.MAX_SAFE_INTEGER + 1]) {
      assert.equal((await requestJson(server.base, '/api/settings', 'PATCH', {photoMaxSide, photoAutomation: {cutout: false, adjustments: false}})).status, 400);
    }
    const current = (await requestJson(server.base, '/api/collection')).data;
    assert.equal(current.settings.photoMaxSide, 1600);
    assert.deepEqual(current.settings.photoAutomation, photoAutomation);
    assert.equal((await requestJson(server.base, '/api/test-fixtures/collection', 'POST', {...current, settings: {...current.settings, photoMaxSide: 0}})).status, 400);
    assert.equal((await requestJson(server.base, '/api/settings', 'PATCH', {photoMaxSide: null})).status, 200);
    const cleared = (await requestJson(server.base, '/api/collection')).data.settings;
    assert.equal(cleared.photoMaxSide, null);
    assert.deepEqual(cleared.photoAutomation, photoAutomation);
  } finally {await server.stop();}
});

test('display derivative edge persists independently of the original and rejects invalid imported settings', async () => {
  const server = await startTestServer();
  try {
    const initial = (await requestJson(server.base, '/api/collection')).data;
    assert.equal(initial.settings.photoDisplayMaxSide, undefined);
    const photoAutomation = {cutout: true, adjustments: true};
    const saved = await requestJson(server.base, '/api/settings', 'PATCH', {photoAutomation, photoMaxSide: 3000, photoDisplayMaxSide: 2400});
    assert.equal(saved.status, 200);
    assert.equal(saved.data.photoDisplayMaxSide, 2400);
    const stored = JSON.parse(fs.readFileSync(path.join(server.dir, 'data/settings.json'), 'utf8'));
    assert.equal(stored.settings.photoDisplayMaxSide, 2400);
    assert.equal(stored.settings.photoMaxSide, 3000);
    for (const photoDisplayMaxSide of [null, 0, 2, 4097, 1.5, '1600', false, {}, []]) {
      assert.equal((await requestJson(server.base, '/api/settings', 'PATCH', {photoDisplayMaxSide, photoMaxSide: null})).status, 400);
    }
    const current = (await requestJson(server.base, '/api/collection')).data;
    assert.equal(current.settings.photoMaxSide, 3000);
    assert.equal(current.settings.photoDisplayMaxSide, 2400);
    assert.equal((await requestJson(server.base, '/api/test-fixtures/collection', 'POST', {...current, settings: {...current.settings, photoDisplayMaxSide: 4097}})).status, 400);
    assert.equal((await requestJson(server.base, '/api/test-fixtures/collection', 'POST', current)).status, 200);
    assert.equal((await requestJson(server.base, '/api/settings', 'PATCH', {photoDisplayMaxSide: 800})).status, 200);
    const updated = (await requestJson(server.base, '/api/collection')).data.settings;
    assert.equal(updated.photoDisplayMaxSide, 800);
    assert.equal(updated.photoMaxSide, 3000);
    assert.deepEqual(updated.photoAutomation, photoAutomation);
  } finally {await server.stop();}
});
