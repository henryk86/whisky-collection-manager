import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {startTestServer, requestJson} from '../helpers/server.js';

test('API rejects dangerous new Whiskybase references while preserving legacy records and unrelated edits', async () => {
  const server = await startTestServer();
  const api = (url, method, data) => requestJson(server.base, url, method, data);
  const url = 'https://whiskybase.com/whiskies/whisky/12345/example';
  try {
    for (const invalid of ['javascript:alert(1)', 'data:text/html,test', 'vbscript:msgbox(1)', 'https://evil.example/whiskies/whisky/12345']) {
      const denied = await api('/api/bottlings', 'POST', {name: 'Invalid', whiskybaseUrl: invalid, firstBottle: {inventoryNumber: 'WB-BAD'}});
      assert.equal(denied.status, 400);
      assert.equal(denied.data.errorCode, 'api.errors.invalidWhiskybaseReference');
    }
    const created = await api('/api/bottlings', 'POST', {name: 'Valid', whiskybaseUrl: url, firstBottle: {inventoryNumber: 'WB-OK'}});
    assert.equal(created.status, 201);
    const id = created.data.bottling.id;
    const endpoint = `/api/bottlings/${id}`;
    assert.equal((await api(endpoint, 'PATCH', {whiskybaseId: '54321'})).status, 400);
    const changed = await api(endpoint, 'PATCH', {whiskybaseId: 12345});
    assert.equal(changed.status, 200);
    assert.equal(changed.data.whiskybaseId, '12345');
    assert.equal((await api(endpoint, 'PATCH', {whiskybaseUrl: 'javascript:alert(1)'})).status, 400);
    const exported = await api('/api/collection');
    const invalidImport = structuredClone(exported.data);
    invalidImport.bottlings.find(item => item.id === id).whiskybaseUrl = 'javascript:alert(1)';
    const rejected = await api('/api/import/json', 'POST', invalidImport);
    assert.equal(rejected.status, 400);
    assert.equal(rejected.data.errorCode, 'api.errors.invalidWhiskybaseReference');
    assert.equal((await api(endpoint)).data.bottling.whiskybaseUrl, url);
    await server.restart(() => {
      const file = path.join(server.dir, 'data', 'collection.json');
      const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
      saved.bottlings.find(item => item.id === id).whiskybaseUrl = 'javascript:alert(1)';
      fs.writeFileSync(file, JSON.stringify(saved));
    });
    const legacy = await api(endpoint, 'PATCH', {name: 'Legacy renamed', whiskybaseUrl: 'javascript:alert(1)', whiskybaseId: '12345'});
    assert.equal(legacy.status, 200);
    assert.equal(legacy.data.whiskybaseUrl, 'javascript:alert(1)');
    const csv = await (await fetch(server.base + '/api/export/csv')).text();
    assert.ok(!csv.includes('javascript:alert(1)'));
    const cleared = await api(endpoint, 'PATCH', {whiskybaseUrl: null});
    assert.equal(cleared.status, 200);
    assert.equal(cleared.data.whiskybaseUrl, null);
    const validImport = await api('/api/import/json', 'POST', exported.data);
    assert.equal(validImport.status, 200);
    assert.equal((await api(endpoint)).data.bottling.whiskybaseUrl, url);
  } finally {await server.stop();}
});
