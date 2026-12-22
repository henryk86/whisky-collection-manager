import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {startTestServer} from '../helpers/server.js';
import {writeReadableZip} from '../../shared/backup-zip.js';

const token = 'a'.repeat(64);
const password = 'SicheresTestpasswort-2026-mindestens-14!';

/**
 * Sends an authorized backup API request to the isolated server.
 * @param {string} base Server origin.
 * @param {string} resource API path.
 * @param {string=} method HTTP verb.
 * @param {Object=} body Optional JSON payload.
 * @param {string=} credential Administrator token.
 * @return {Promise<{status: number, data: Object}>} Server response.
 */
async function api(base, resource, method = 'GET', body, credential = token) {
  const response = await fetch(base + resource, {
    method, headers: {'X-Backup-Admin-Token': credential, ...(body ? {'Content-Type': 'application/json'} : {})},
    body: body && JSON.stringify(body),
  });
  return {status: response.status, data: await response.json()};
}

test('safety copy inventory rejects symlinks, requires the administrator and deletes exactly the requested archive', async () => {
  const server = await startTestServer();
  try {
    const directory = path.join(server.dir, 'backups');
    fs.mkdirSync(directory, {recursive: true});
    const id = '11111111-2222-4333-8444-555555555555';
    const other = '22222222-3333-4444-8555-666666666666';
    fs.writeFileSync(path.join(directory, `pre-restore-${id}.zip`), 'complete');
    fs.writeFileSync(path.join(directory, `pre-restore-${other}.zip`), 'another');
    fs.writeFileSync(path.join(directory, 'whisky-backup-manual.zip'), 'manual');
    const link = path.join(directory, 'pre-restore-33333333-4444-4555-8666-777777777777.zip');
    try {fs.symlinkSync(path.join(directory, `pre-restore-${id}.zip`), link);} catch { /* Windows non-admin test environments can forbid links. */ }
    const denied = await api(server.base, '/api/backups/safety-copies', 'GET', undefined, 'wrong');
    assert.equal(denied.status, 401);
    const listing = await api(server.base, '/api/backups/safety-copies');
    assert.equal(listing.status, 200);
    assert.equal(listing.data.archives.length, 2);
    assert.equal(listing.data.bytes, 15);
    assert.equal((await api(server.base, '/api/backups/safety-copies/invalid', 'DELETE')).status, 404);
    assert.equal((await api(server.base, `/api/backups/safety-copies/${id}`, 'DELETE', undefined, 'wrong')).status, 401);
    assert.equal((await api(server.base, `/api/backups/safety-copies/${id}`, 'DELETE')).status, 200);
    assert.equal(fs.existsSync(path.join(directory, `pre-restore-${id}.zip`)), false);
    assert.equal(fs.existsSync(path.join(directory, `pre-restore-${other}.zip`)), true);
    assert.equal(fs.existsSync(path.join(directory, 'whisky-backup-manual.zip')), true);
  } finally {await server.stop();}
});

test('restore can be cancelled by administrator while an isolated worker prepares its safety copy', {timeout: 30000}, async () => {
  const server = await startTestServer();
  const archive = path.join(os.tmpdir(), `restore-cancel-${process.pid}.zip`);
  try {
    writeReadableZip(server.dir, archive, password);
    const document = path.join(server.dir, 'documents', 'existing-document.pdf');
    fs.mkdirSync(path.dirname(document), {recursive: true});
    fs.writeFileSync(document, Buffer.alloc(48 * 1024 * 1024, 42));
    const upload = await fetch(server.base + '/api/backups/import-zip', {
      method: 'POST', headers: {
        'Content-Type': 'application/zip', 'X-Backup-Admin-Token': token,
        'X-Backup-Zip-Password': encodeURIComponent(password),
      }, body: fs.readFileSync(archive),
    });
    assert.equal(upload.status, 201, await upload.clone().text());
    const {id} = await upload.json();
    const applied = api(server.base, `/api/backups/import-zip/${id}/apply`, 'POST', {acknowledge: true, password});
    let progress;
    for (let attempt = 0; attempt < 150; attempt++) {
      progress = await api(server.base, `/api/backups/import-zip/${id}/status`);
      if (['extracting', 'safety-backup'].includes(progress.data.phase)) break;
      if (['committing', 'complete'].includes(progress.data.phase)) break;
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    assert.equal(progress.status, 200);
    assert.equal(progress.data.cancellable, true, `restore advanced too quickly: ${progress.data.phase}`);
    assert.equal((await api(server.base, `/api/backups/import-zip/${id}`, 'DELETE')).status, 200);
    const outcome = await applied;
    assert.equal(outcome.status, 409, JSON.stringify(outcome.data));
    assert.equal(outcome.data.errorCode, 'api.errors.restoreCancelled');
    assert.equal(fs.statSync(document).size, 48 * 1024 * 1024);
    assert.equal((await api(server.base, '/api/collection')).status, 200);
  } finally {
    await server.stop();
    fs.rmSync(archive, {force: true});
  }
});
