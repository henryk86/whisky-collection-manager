import test from 'node:test';
import assert from 'node:assert/strict';
import {startTestServer, requestJson} from '../helpers/server.js';

const properties = {coloured: false, chillFiltered: true, caskStrength: null, singleCask: false};
const keys = Object.keys(properties);
const pick = record => Object.fromEntries(keys.map(key => [key, record[key]]));

test('bottling properties persist through API changes, fixture replacement, CSV export and ZIP restore', async () => {
  const server = await startTestServer();
  const api = (url, method, data) => requestJson(server.base, url, method, data);
  const token = process.env.BACKUP_ADMIN_TOKEN || 'a'.repeat(64);
  const password = 'SicheresTestpasswort-2026-mindestens-14!';
  try {
    const created = await api('/api/bottlings', 'POST', {name: 'Properties', ...properties, firstBottle: {inventoryNumber: 'PROP-1'}});
    assert.equal(created.status, 201);
    const endpoint = `/api/bottlings/${created.data.bottling.id}`;
    assert.deepEqual(pick(created.data.bottling), properties);
    for (const key of keys) assert.equal((await api(endpoint, 'PATCH', {[key]: 'false'})).status, 400);
    await server.restart();
    assert.deepEqual(pick((await api(endpoint)).data.bottling), properties);
    const snapshot = (await api('/api/test-fixtures/collection')).data;
    const csv = await (await fetch(server.base + '/api/export/csv')).text();
    for (const label of ['Farbstoff', 'Kühlfiltrierung', 'Fassstärke', 'Einzelfassabfüllung']) assert.ok(csv.includes(label));
    assert.ok(csv.split('\r\n')[1].endsWith(';"false";"true";"";"false"'));
    const archive = await fetch(server.base + '/api/export/zip', {headers: {'X-Backup-Admin-Token': token}});
    assert.equal(archive.status, 200);
    const zip = Buffer.from(await archive.arrayBuffer());
    assert.equal((await api(endpoint, 'PATCH', {coloured: true, chillFiltered: null, caskStrength: false, singleCask: true})).status, 200);
    assert.equal((await api('/api/test-fixtures/collection', 'POST', snapshot)).status, 200);
    assert.deepEqual(pick((await api(endpoint)).data.bottling), properties);
    assert.equal((await api(endpoint, 'PATCH', {coloured: true})).status, 200);
    const uploaded = await fetch(server.base + '/api/backups/import-zip', {method: 'POST', headers: {'Content-Type': 'application/zip', 'X-Backup-Admin-Token': token, 'X-Backup-Zip-Password': encodeURIComponent(password)}, body: zip});
    assert.equal(uploaded.status, 201, await uploaded.clone().text());
    const preview = await uploaded.json();
    const applied = await fetch(server.base + `/api/backups/import-zip/${preview.id}/apply`, {method: 'POST', headers: {'Content-Type': 'application/json', 'X-Backup-Admin-Token': token}, body: JSON.stringify({acknowledge: true, password})});
    assert.equal(applied.status, 200, await applied.text());
    assert.deepEqual(pick((await api(endpoint)).data.bottling), properties);
  } finally {await server.stop();}
});
