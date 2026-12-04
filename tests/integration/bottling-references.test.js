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
    const validImport = await api('/api/test-fixtures/collection', 'POST', exported.data);
    assert.equal(validImport.status, 200);
    assert.equal((await api(endpoint)).data.bottling.whiskybaseUrl, url);
  } finally {await server.stop();}
});


test('historical Whiskybase references survive fixture replacement and ZIP restore', async () => {
  const source = await startTestServer();
  let target;
  const url = 'https://whiskybase.com/whiskies/whisky/12345/example';
  const token = process.env.BACKUP_ADMIN_TOKEN || 'a'.repeat(64);
  const password = 'SicheresTestpasswort-2026-mindestens-14!';
  const references = [
    {whiskybaseUrl: 'javascript:alert(1)', whiskybaseId: '12345'},
    {whiskybaseUrl: url, whiskybaseId: '54321'},
    {whiskybaseUrl: url, whiskybaseId: 'WB-12345'},
    {whiskybaseUrl: url, whiskybaseId: '12345'},
  ];
  try {
    const ids = [];
    for (let i = 0; i < references.length; i++) {
      const created = await requestJson(source.base, '/api/bottlings', 'POST', {name: `Historical ${i}`, firstBottle: {inventoryNumber: `LEGACY-${i}`}});
      assert.equal(created.status, 201);
      ids.push(created.data.bottling.id);
    }
    await source.restart(() => {
      const file = path.join(source.dir, 'data', 'collection.json');
      const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
      for (let i = 0; i < ids.length; i++) Object.assign(saved.bottlings.find(item => item.id === ids[i]), references[i]);
      fs.writeFileSync(file, JSON.stringify(saved));
    });
    const exported = await fetch(source.base + '/api/test-fixtures/collection');
    assert.equal(exported.status, 200);
    const json = await exported.text();
    const snapshot = JSON.parse(json);
    for (let i = 0; i < ids.length; i++) {
      const record = snapshot.bottlings.find(item => item.id === ids[i]);
      assert.equal(record.whiskybaseUrl, references[i].whiskybaseUrl);
      assert.equal(record.whiskybaseId, references[i].whiskybaseId);
    }
    target = await startTestServer();
    for (const installation of [source, target]) {
      const imported = await fetch(installation.base + '/api/test-fixtures/collection', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: json});
      assert.equal(imported.status, 200, await imported.text());
      assert.deepEqual((await requestJson(installation.base, '/api/test-fixtures/collection')).data, snapshot);
      const csv = await (await fetch(installation.base + '/api/export/csv')).text();
      assert.ok(!csv.includes(references[0].whiskybaseUrl));
      assert.ok(csv.includes(url), 'valid historical and current links still appear in CSV');
      const invalid = await requestJson(installation.base, `/api/bottlings/${ids[0]}`, 'PATCH', {whiskybaseUrl: 'data:text/html,test'});
      assert.equal(invalid.status, 400);
      assert.equal(invalid.data.errorCode, 'api.errors.invalidWhiskybaseReference');
      assert.deepEqual((await requestJson(installation.base, '/api/test-fixtures/collection')).data, snapshot);
    }
    const archive = await fetch(source.base + '/api/export/zip', {headers: {'X-Backup-Admin-Token': token}});
    assert.equal(archive.status, 200);
    const zip = Buffer.from(await archive.arrayBuffer());
    const edited = await requestJson(target.base, `/api/bottlings/${ids[0]}`, 'PATCH', {name: 'Before ZIP restore', whiskybaseUrl: null});
    assert.equal(edited.status, 200);
    assert.notDeepEqual((await requestJson(target.base, '/api/test-fixtures/collection')).data, snapshot);
    const uploaded = await fetch(target.base + '/api/backups/import-zip', {
      method: 'POST', headers: {'Content-Type': 'application/zip', 'X-Backup-Admin-Token': token, 'X-Backup-Zip-Password': encodeURIComponent(password)}, body: zip,
    });
    assert.equal(uploaded.status, 201, await uploaded.clone().text());
    const preview = await uploaded.json();
    const applied = await fetch(target.base + `/api/backups/import-zip/${preview.id}/apply`, {
      method: 'POST', headers: {'Content-Type': 'application/json', 'X-Backup-Admin-Token': token}, body: JSON.stringify({acknowledge: true, password}),
    });
    assert.equal(applied.status, 200, await applied.text());
    assert.deepEqual((await requestJson(target.base, '/api/test-fixtures/collection')).data, snapshot);
  } finally {
    try {await target?.stop();}
    finally {await source.stop();}
  }
});
