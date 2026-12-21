import {removeSeparateCollectionFiles} from '../helpers/fixtures.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import http from 'node:http';
import {once} from 'node:events';
import {startTestServer} from '../helpers/server.js';

const token = 'a'.repeat(64), workerToken = 'b'.repeat(64);
const zipPass = 'SicheresTestpasswort-2026-mindestens-14!';
const validProfile = {
  name: 'USB tagsüber',
  format: 'zip',
  provider: 'local',
  targetPath: 'usb/sammlung',
  enabled: true,
  schedule: {frequency: 'daily', hour: 3, minute: 15, weekday: 1},
  retention: {daily: 7, weekly: 4, monthly: 12},
};
/**
 * Serializes request data to JSON.
 *
 * @param {*} base Base value or reference for the calculation.
 * @param {*} endpoint Value used by this operation.
 * @param {string=} method Value used by this operation.
 * @param {*} body Body content to validate or process.
 * @param {string=} auth Value used by this operation.
 * @return {!Promise<*>} Promise for the asynchronous operation.
 */
async function request(base, endpoint, method = 'GET', body, auth = token) {
  const response = await fetch(base + endpoint, {
    method,
    headers: {
      'X-Backup-Admin-Token': auth,
      ...(body ? {'Content-Type': 'application/json'} : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return {status: response.status, data: await response.json()};
}

/**
 * Transforms the entries used by fixture.
 *
 * @param {!Object=} options Options controlling the operation.
 * @return {!Promise<*>} Promise for the asynchronous operation.
 */
async function fixture({withTargets = false} = {}) {
  const control = fs.mkdtempSync(path.join(os.tmpdir(), 'whisky-backup-test-'));
  const env = Object.fromEntries([
    'BACKUP_ADMIN_TOKEN',
    'BACKUP_WORKER_TOKEN',
    'BACKUP_CONTROL_DIR',
    'BACKUP_TARGET_ROOT',
  ].map(name => [name, process.env[name]]));
  process.env.BACKUP_ADMIN_TOKEN = token;
  process.env.BACKUP_WORKER_TOKEN = workerToken;
  process.env.BACKUP_CONTROL_DIR = control;
  if (withTargets) process.env.BACKUP_TARGET_ROOT = path.join(control, 'targets');
  const server = await startTestServer();
  for (const [k, v] of Object.entries(env)) {
    if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
  return {
    ...server,
    control,
    /**
     * Performs the stop lifecycle action.
     * @return {!Promise<*>} Promise for the asynchronous operation.
     */
    stop: async () => {
      await server.stop(); fs.rmSync(control, {
        recursive: true, force: true,
      });
    },
  };
}
test(
  'backup password is admin-only, persistent, never returned, and required for new ZIPs',
  async () => {
    const ctx = await fixture();
    try {
      const passwordFile = path.join(ctx.control, 'backup-zip-password');
      fs.unlinkSync(passwordFile);
      assert.equal((await request(ctx.base, '/api/backups')).data.passwordConfigured, false);
      assert.equal(
        (await fetch(ctx.base + '/api/export/zip', {headers: {'X-Backup-Admin-Token': token}})).status,
        409
      );
      const denied = await request(ctx.base, '/api/backups/password', 'POST', {password: zipPass, confirm: zipPass}, 'bad');
      assert.equal(denied.status, 401);
      assert.equal(fs.existsSync(passwordFile), false);
      assert.equal(
        (await request(ctx.base, '/api/backups/password', 'POST', {password: 'short', confirm: 'short'})).status,
        400
      );
      assert.equal(
        (await request(ctx.base, '/api/backups/password', 'POST', {password: zipPass, confirm: zipPass})).status,
        200
      );
      assert.equal(fs.readFileSync(passwordFile, 'utf8').trim(), zipPass);
      const dashboard = await request(ctx.base, '/api/backups');
      assert.equal(dashboard.data.passwordConfigured, true);
      assert.equal(JSON.stringify(dashboard.data).includes(zipPass), false);
      assert.equal((await request(ctx.base, '/api/backups/password', 'POST', {
        password: 'NeuesBackupPasswort-weitere-2026',
        confirm: 'NeuesBackupPasswort-weitere-2026',
        previous: 'incorrect',
      })).status, 400);
      assert.equal(fs.readFileSync(passwordFile, 'utf8').trim(), zipPass);
      assert.equal((await request(ctx.base, '/api/backups/password', 'POST', {
        password: 'NeuesBackupPasswort-weitere-2026',
        confirm: 'NeuesBackupPasswort-weitere-2026',
        previous: zipPass,
      })).status, 200);
      const response = await fetch(ctx.base + '/api/export/zip', {headers: {'X-Backup-Admin-Token': token}});
      assert.equal(response.status, 200);
      const archive = path.join(ctx.control, 'password-test.zip');
      fs.writeFileSync(archive, Buffer.from(await response.arrayBuffer()));
      const {inspectReadableZip} = await import('../../shared/backup-zip.js');
      assert.throws(() => inspectReadableZip(archive, null, zipPass), /Passwort/);
      assert.equal(inspectReadableZip(archive, null, 'NeuesBackupPasswort-weitere-2026').encrypted, true);
    } finally {await ctx.stop();}
  }
);

test('manual download job returns promptly, requires the backup key, and streams a verified archive once', async () => {
  const ctx = await fixture();
  try {
    const endpoint = '/api/export/zip/jobs';
    assert.equal((await request(ctx.base, endpoint, 'POST', null, 'wrong')).status, 401);
    const job = await request(ctx.base, endpoint, 'POST');
    assert.equal(job.status, 202);
    assert.equal(job.data.state, 'preparing');
    const statusPath = `${endpoint}/${job.data.id}`;
    assert.equal((await request(ctx.base, statusPath, 'GET', null, 'wrong')).status, 401);
    assert.equal((await request(ctx.base, endpoint, 'POST')).status, 409);
    let status;
    const deadline = Date.now() + 15000;
    do {
      status = await request(ctx.base, statusPath);
      assert.equal(status.status, 200);
      if (status.data.state === 'ready') break;
      await new Promise(resolve => setTimeout(resolve, 50));
    } while (Date.now() < deadline);
    assert.equal(status.data.state, 'ready');
    assert.equal((await fetch(ctx.base + statusPath + '/download')).status, 401);
    const result = await fetch(ctx.base + statusPath + '/download', {headers: {'X-Backup-Admin-Token': token}});
    assert.equal(result.status, 200);
    const archive = path.join(ctx.control, 'manual-download.zip');
    fs.writeFileSync(archive, Buffer.from(await result.arrayBuffer()));
    const {inspectReadableZip} = await import('../../shared/backup-zip.js');
    assert.equal(inspectReadableZip(archive, null, zipPass).encrypted, true);
    const cleanupDeadline = Date.now() + 2000;
    do {
      status = await request(ctx.base, statusPath);
      if (status.status === 404) break;
      await new Promise(resolve => setTimeout(resolve, 10));
    } while (Date.now() < cleanupDeadline);
    assert.equal(status.status, 404);
  } finally {await ctx.stop();}
});

test('manual backup start correlation recovers the exact job without creating another or granting download access', async () => {
  const ctx = await fixture();
  try {
    const endpoint = '/api/export/zip/jobs';
    const requestId = 'c'.repeat(32);
    const start = requestId => fetch(ctx.base + endpoint, {method: 'POST', headers: {'X-Backup-Admin-Token': token, 'X-WCM-Backup-Request-Id': requestId}});
    assert.equal((await start('../not-a-job')).status, 400);
    const started = await start(requestId);
    assert.equal(started.status, 202);
    const job = await started.json();
    assert.notEqual(job.id, requestId);
    const retried = await start(requestId);
    assert.equal(retried.status, 202);
    assert.equal((await retried.json()).id, job.id);
    const recoveryPath = endpoint + '/' + requestId;
    assert.equal((await request(ctx.base, recoveryPath, 'GET', null, 'wrong')).status, 401);
    assert.equal((await request(ctx.base, endpoint + '/' + 'd'.repeat(32))).status, 404);
    assert.equal((await request(ctx.base, recoveryPath + '/ticket', 'POST')).status, 404);
    let status;
    const deadline = Date.now() + 15000;
    do {
      status = await request(ctx.base, recoveryPath);
      assert.equal(status.status, 200);
      assert.equal(status.data.id, job.id);
      if (status.data.state === 'ready') break;
      await new Promise(resolve => setTimeout(resolve, 50));
    } while (Date.now() < deadline);
    assert.equal(status.data.state, 'ready');
    assert.equal((await start('e'.repeat(32))).status, 409);
    const ticket = await request(ctx.base, endpoint + '/' + job.id + '/ticket', 'POST');
    assert.equal(ticket.status, 200);
    const response = await fetch(ctx.base + endpoint + '/' + job.id + '/download/' + ticket.data.ticket);
    assert.equal(response.status, 200);
    await response.arrayBuffer();
    let completed;
    do {
      completed = await request(ctx.base, recoveryPath);
      if (completed.data.state === 'complete') break;
      await new Promise(resolve => setTimeout(resolve, 50));
    } while (Date.now() < deadline);
    assert.equal(completed.data.id, job.id);
    assert.equal(completed.data.state, 'complete');
  } finally {await ctx.stop();}
});

test('native manual backup download requires a scoped ticket and reports completed transfer', async () => {
  const ctx = await fixture();
  try {
    const endpoint = '/api/export/zip/jobs';
    const job = await request(ctx.base, endpoint, 'POST');
    assert.equal(job.status, 202);
    const statusPath = `${endpoint}/${job.data.id}`;
    const deadline = Date.now() + 15000;
    let status;
    do {
      status = await request(ctx.base, statusPath);
      assert.equal(status.status, 200);
      if (status.data.state === 'ready') break;
      await new Promise(resolve => setTimeout(resolve, 50));
    } while (Date.now() < deadline);
    assert.equal(status.data.state, 'ready');
    assert.equal((await request(ctx.base, `${statusPath}/ticket`, 'POST', null, 'wrong')).status, 401);
    const issued = await request(ctx.base, `${statusPath}/ticket`, 'POST');
    assert.equal(issued.status, 200);
    assert.match(issued.data.ticket, /^[a-f0-9]{64}$/);
    assert.equal((await fetch(`${ctx.base}${statusPath}/download/${'0'.repeat(64)}`)).status, 404);
    const downloadUrl = `${ctx.base}${statusPath}/download/${issued.data.ticket}`;
    const response = await fetch(downloadUrl);
    assert.equal(response.status, 200);
    const bytes = Buffer.from(await response.arrayBuffer());
    assert.equal(bytes.length, Number(response.headers.get('content-length')));
    assert.equal(response.headers.get('x-accel-buffering'), 'no');
    const archive = path.join(ctx.control, 'native-manual-download.zip');
    fs.writeFileSync(archive, bytes);
    const {inspectReadableZip} = await import('../../shared/backup-zip.js');
    assert.equal(inspectReadableZip(archive, null, zipPass).encrypted, true);
    const completionDeadline = Date.now() + 2000;
    do {
      status = await request(ctx.base, statusPath);
      if (status.data.state === 'complete') break;
      await new Promise(resolve => setTimeout(resolve, 10));
    } while (Date.now() < completionDeadline);
    assert.equal(status.data.state, 'complete');
    assert.equal((await fetch(downloadUrl)).status, 404);
    assert.equal((await request(ctx.base, statusPath, 'GET', null, 'wrong')).status, 401);
    const staging = path.join(ctx.dir, 'backups', `.manual-backup-${job.data.id}`);
    assert.equal(fs.existsSync(staging), true);
    const offset = Math.floor(bytes.length / 2);
    const suffix = await fetch(downloadUrl, {headers: {range: `bytes=${offset}-`, 'if-range': response.headers.get('etag')}});
    assert.equal(suffix.status, 206);
    assert.equal(suffix.headers.get('content-range'), `bytes ${offset}-${bytes.length - 1}/${bytes.length}`);
    assert.deepEqual(Buffer.from(await suffix.arrayBuffer()), bytes.subarray(offset));
    const resumeDeadline = Date.now() + 2000;
    do {
      status = await request(ctx.base, statusPath);
      if (status.data.state === 'complete') break;
      await new Promise(resolve => setTimeout(resolve, 10));
    } while (Date.now() < resumeDeadline);
    assert.equal(status.data.state, 'complete');
    const next = await request(ctx.base, endpoint, 'POST');
    assert.equal(next.status, 202);
    assert.notEqual(next.data.id, job.data.id);
    assert.equal(fs.existsSync(staging), false);
    assert.equal((await fetch(downloadUrl, {headers: {range: `bytes=${offset}-`}})).status, 404);
  } finally {await ctx.stop();}
});

test(
  'backup admin API requires separate key and manages 1-n schedules without touching collection.json',
  async () => {
    const ctx = await fixture();
    try {
      assert.equal((await request(ctx.base, '/api/backups', 'GET', null, '')).status, 401);
      assert.equal((await request(ctx.base, '/api/backups', 'GET', null, 'wrong')).status, 401);
      const original = fs.readFileSync(path.join(ctx.dir, 'data/collection.json'));
      const first = await request(ctx.base, '/api/backups', 'POST', validProfile);
      assert.equal(first.status, 201);
      assert.match(first.data.id, /^[0-9a-f-]{36}$/i);
      const second = await request(
        ctx.base,
        '/api/backups',
        'POST',
        {
          ...validProfile,
          name: 'Dropbox',
          provider: 'dropbox',
          remote: 'cloud',
          targetPath: 'whisky',
        }
      );
      assert.equal(second.status, 201);
      const duplicateRepo = await request(ctx.base, '/api/backups', 'POST', {...validProfile, name: 'Gleicher USB-Ordner'});
      assert.equal(duplicateRepo.status, 409);
      const duplicateRemote = await request(
        ctx.base,
        '/api/backups',
        'POST',
        {
          ...validProfile,
          name: 'Gleiche Cloud',
          provider: 'onedrive',
          remote: 'cloud',
          targetPath: 'whisky',
        }
      );
      assert.equal(duplicateRemote.status, 409);
      const newZip = await request(
        ctx.base,
        '/api/backups',
        'POST',
        {
          ...validProfile,
          format: undefined,
          name: 'ZIP einfach',
          targetPath: 'usb/whisky-zip',
        }
      );
      assert.equal(newZip.status, 201);
      assert.equal(newZip.data.format, 'zip', 'new profiles default to readable ZIP');
      const dash = await request(ctx.base, '/api/backups');
      assert.equal(dash.data.profiles.length, 3);
      assert.equal(dash.data.worker.online, false);
      assert.deepEqual(fs.readFileSync(path.join(ctx.dir, 'data/collection.json')), original);
      const updated = await request(ctx.base, `/api/backups/${first.data.id}`, 'PUT', {...validProfile, enabled: false});
      assert.equal(updated.data.enabled, false);
      const bad = await request(ctx.base, '/api/backups', 'POST', {...validProfile, targetPath: '../escape'});
      assert.equal(bad.status, 400);
      const run = await request(ctx.base, `/api/backups/${first.data.id}/run`, 'POST', {});
      assert.equal(run.status, 202);
      assert.equal(fs.existsSync(path.join(ctx.control, 'jobs', `${run.data.id}.json`)), true);
      const repeat = await request(ctx.base, `/api/backups/${first.data.id}/run`, 'POST', {});
      assert.equal(repeat.status, 202);
      assert.equal(repeat.data.id, run.data.id, 'Duplicate starts reuse the pending job');
      const queued = (await request(ctx.base, '/api/backups')).data.jobs.find(job => job.id === run.data.id);
      assert.equal(queued.state, 'queued', 'Authorized dashboards expose pending jobs for reattachment');
      assert.equal((await request(ctx.base, `/api/backups/jobs/${run.data.id}`, 'DELETE', undefined, 'bad')).status, 401);
      assert.equal((await request(ctx.base, `/api/backups/jobs/${run.data.id}`, 'DELETE')).data.state, 'cancelling');
      assert.equal((await request(ctx.base, '/api/backups')).data.jobs.find(job => job.id === run.data.id).state, 'cancelling');
      const check = await request(ctx.base, `/api/backups/${first.data.id}/check`, 'POST', {});
      assert.notEqual(check.data.id, run.data.id, 'A different operation remains available');

      const invalidRestore = await request(ctx.base, `/api/backups/${first.data.id}/prepare`, 'POST', {snapshotId: '../../secret'});
      assert.equal(invalidRestore.status, 400);
      const restore = await request(ctx.base, `/api/backups/${first.data.id}/prepare`, 'POST', {snapshotId: 'latest'});
      assert.equal(restore.status, 202);
      assert.equal((await request(ctx.base, `/api/backups/jobs/${restore.data.id}`, 'DELETE')).status, 409);
      const deleted = await request(ctx.base, `/api/backups/${second.data.id}`, 'DELETE');
      assert.equal(deleted.data.repositoryDeleted, false);
      assert.equal((await request(ctx.base, '/api/backups')).data.profiles.length, 2);
    } finally {await ctx.stop();}
  }
);
test(
  'worker-only endpoint produces consistent data, image and document directories',
  async () => {
    const ctx = await fixture();
    try {
      const photo = path.join(ctx.dir, 'images', 'test.jpg');
      const document = path.join(ctx.dir, 'documents', 'invoice.pdf');
      fs.mkdirSync(path.dirname(photo), {recursive: true});
      fs.mkdirSync(path.dirname(document), {recursive: true});
      fs.writeFileSync(photo, 'picture'); fs.writeFileSync(document, 'receipt');
      const id = crypto.randomUUID();
      const endpoint = `/internal/backup/snapshot/${id}`;
      const denied = await fetch(
        ctx.base + endpoint,
        {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: '{}',
        }
      );
      assert.equal(denied.status, 403);
      const res = await fetch(
        ctx.base + endpoint,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Backup-Worker-Token': workerToken,
          },
          body: '{}',
        }
      );
      assert.equal(res.status, 200);
      const folder = path.join(ctx.control, 'staging', id);
      assert.equal(fs.readFileSync(path.join(folder, 'images', 'test.jpg'), 'utf8'), 'picture');
      assert.equal(fs.readFileSync(path.join(folder, 'documents', 'invoice.pdf'), 'utf8'), 'receipt');
      assert.deepEqual(
        JSON.parse(fs.readFileSync(path.join(folder, 'data', 'collection.json'))),
        JSON.parse(fs.readFileSync(path.join(ctx.dir, 'data', 'collection.json')))
      );
      const duplicate = await fetch(
        ctx.base + endpoint,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Backup-Worker-Token': workerToken,
          },
          body: '{}',
        }
      );
      assert.equal(duplicate.status, 200);
      assert.equal((await duplicate.json()).created, false);
    } finally {await ctx.stop();}
  }
);

test(
  'browser can download an existing readable USB ZIP with admin key; USB target is discovered',
  async () => {
    const ctx = await fixture({withTargets: true});
    try {
      const targetRoot = path.join(ctx.control, 'targets');
      const target = path.join(targetRoot, 'usb', 'whisky-zip');
      fs.mkdirSync(target, {recursive: true});
      fs.writeFileSync(path.join(targetRoot, 'usb', '.whisky-backup-target'), 'mounted');
      const input = {
        ...validProfile,
        format: 'zip',
        name: 'USB ZIP',
        targetPath: 'usb/whisky-zip',
      };
      const profile = await request(ctx.base, '/api/backups', 'POST', input);
      assert.equal(profile.status, 201);
      const filename = 'whisky-backup-2026-11-07T12-00-00-000-12345678.zip';
      fs.writeFileSync(path.join(target, filename), Buffer.from('dummy-zip-for-stream-test'));
      const dashboard = await request(ctx.base, '/api/backups');
      assert.deepEqual(dashboard.data.targets, [{name: 'usb', label: 'USB-Stick'}]);
      const url = `${ctx.base}/api/backups/${profile.data.id}/files/${filename}`;
      assert.equal((await fetch(url)).status, 401);
      const downloaded = await fetch(url, {headers: {'X-Backup-Admin-Token': token}});
      assert.equal(downloaded.status, 200);
      assert.match(downloaded.headers.get('content-disposition'), /attachment/);
      assert.equal(downloaded.headers.get('content-type'), 'application/zip');
      assert.equal(Buffer.from(await downloaded.arrayBuffer()).toString(), 'dummy-zip-for-stream-test');
      assert.equal(
        (await fetch(
          `${ctx.base}/api/backups/${profile.data.id}/files/not-valid.zip`,
          {
            headers: {'X-Backup-Admin-Token': token},
          }
        )).status,
        404
      );
    } finally {
      await ctx.stop();
    }
  }
);

test(
  'ZIP restore is previewed before confirmation and saves the current collection before replacement',
  async () => {
    const ctx = await fixture();
    try {
      const {writeReadableZip, inspectReadableZip} = await import('../../shared/backup-zip.js');
      fs.mkdirSync(path.join(ctx.dir, 'images'), {recursive: true});
      fs.mkdirSync(path.join(ctx.dir, 'documents'), {recursive: true});
      fs.writeFileSync(path.join(ctx.dir, 'images', 'existing.png'), Buffer.from([1, 2, 3]));
      const original = (await request(ctx.base, '/api/collection')).data;
      const archive = path.join(ctx.control, 'my-backup.zip');
      writeReadableZip(ctx.dir, archive, zipPass);
      const added = await request(ctx.base, '/api/bottlings', 'POST', {name: 'Only in current collection'}, '');
      // Above API isn't admin-gated; request helper sends the extra header
      // harmlessly.
      assert.equal(added.status, 201);
      assert.equal((await request(ctx.base, '/api/collection')).data.bottlings.length, 1);
      const uploadUrl = `${ctx.base}/api/backups/import-zip`;
      assert.equal(
        (await fetch(
          uploadUrl,
          {
            method: 'POST',
            headers: {'Content-Type': 'application/zip'},
            body: fs.readFileSync(archive),
          }
        )).status,
        401
      );
      const badPassword = await fetch(
        uploadUrl,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/zip',
            'X-Backup-Admin-Token': token,
            'X-Backup-Zip-Password': 'wrong-password',
          },
          body: fs.readFileSync(archive),
        }
      );
      assert.equal(badPassword.status, 400);
      const uploaded = await fetch(
        uploadUrl,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/zip',
            'X-Backup-Admin-Token': token,
            'X-Backup-Zip-Password': encodeURIComponent(zipPass),
          },
          body: fs.readFileSync(archive),
        }
      );
      assert.equal(uploaded.status, 201, await uploaded.clone().text());
      const preview = await uploaded.json();
      assert.equal(preview.bottlings, 0);
      assert.equal(
        (await request(ctx.base, '/api/collection')).data.bottlings.length,
        1,
        'preview must not replace live data'
      );
      const endpoint = `/api/backups/import-zip/${preview.id}/apply`;
      const denied = await request(ctx.base, endpoint, 'POST', {acknowledge: false, });
      assert.equal(denied.status, 400);
      const wrongApply = await request(ctx.base, endpoint, 'POST', {acknowledge: true, password: 'wrong'});
      assert.equal(wrongApply.status, 400);
      const applied = await request(ctx.base, endpoint, 'POST', {acknowledge: true, password: zipPass});
      assert.equal(applied.status, 200, JSON.stringify(applied.data));
      assert.equal(applied.data.applied, true);
      assert.equal(applied.data.cleanupStatus, 'complete');
      const restored = (await request(ctx.base, '/api/collection')).data;
      assert.deepEqual(restored, original);
      assert.equal(fs.readFileSync(path.join(ctx.dir, 'images', 'existing.png')).length, 3);
      const safety = path.join(ctx.dir, applied.data.safetyBackup);
      assert.equal(inspectReadableZip(safety, null, zipPass).files >= 3, true);
      const oldCollection = path.join(ctx.control, 'old-collection');
      inspectReadableZip(safety, oldCollection, zipPass);
      assert.equal(
        JSON.parse(fs.readFileSync(path.join(oldCollection, 'data/collection.json'), 'utf8')).bottlings.length,
        1
      );
    } finally {await ctx.stop();}
  }
);


test(
  'schema-4 ZIP restore upgrades collection without losing bottles, warehouse assignments or media',
  async () => {
    const ctx = await fixture();
    const legacyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'whisky-v4-restore-'));
    try {
      const {writeReadableZip} = await import('../../shared/backup-zip.js');
      const created = await request(ctx.base, '/api/bottlings', 'POST', {
        name: 'Private inventory',
        firstBottle: {inventoryNumber: '000765', comment: 'Do not discard'},
      });
      assert.equal(created.status, 201);
      const bottleId = created.data.bottle.id;
      const room = (await request(ctx.base, '/api/warehouse/rooms', 'POST', {name: 'Storage', width: 5, height: 3})).data;
      const furniture = (await request(
        ctx.base,
        `/api/warehouse/rooms/${room.id}/furniture`,
        'POST',
        {
          name: 'Rack', type: 'regal', x: 0, y: 0, width: 1, depth: 0.5,
        }
      )).data;
      const shelf = (await request(ctx.base, `/api/warehouse/furniture/${furniture.id}/shelves`, 'POST', {name: 'Shelf'})).data;
      assert.equal(
        (await request(ctx.base, `/api/warehouse/bottles/${bottleId}`, 'PUT', {shelfId: shelf.id})).status,
        200
      );
      const collection = (await request(ctx.base, '/api/collection')).data;
      collection.schemaVersion = 4;
      collection.bottlings[0].tastings = [{id: 'demo-score'}];
      collection.bottlings[0].rating = 88;
      const warehouse = JSON.parse(fs.readFileSync(path.join(ctx.dir, 'data/warehouse.json'), 'utf8'));
      for (const folder of ['data', 'images', 'documents']) fs.cpSync(path.join(ctx.dir, folder), path.join(legacyDir, folder), {recursive: true});
      removeSeparateCollectionFiles(path.join(legacyDir, 'data'));
      fs.writeFileSync(path.join(legacyDir, 'data/collection.json'), JSON.stringify(collection));
      fs.mkdirSync(path.join(legacyDir, 'images', bottleId), {recursive: true});
      fs.writeFileSync(path.join(legacyDir, 'images', bottleId, 'preserve.png'), 'picture content');
      fs.mkdirSync(path.join(legacyDir, 'documents', bottleId), {recursive: true});
      fs.writeFileSync(path.join(legacyDir, 'documents', bottleId, 'preserve.pdf'), 'receipt content');
      const archive = path.join(ctx.control, 'schema4-backup.zip');
      writeReadableZip(legacyDir, archive, zipPass);
      const uploaded = await fetch(ctx.base + '/api/backups/import-zip', {
        method: 'POST', headers: {
          'Content-Type': 'application/zip', 'X-Backup-Admin-Token': token,
          'X-Backup-Zip-Password': encodeURIComponent(zipPass),
        }, body: fs.readFileSync(archive),
      });
      assert.equal(uploaded.status, 201, await uploaded.clone().text());
      const preview = await uploaded.json();
      assert.equal(preview.bottlings, 1);
      const apply = await request(
        ctx.base,
        `/api/backups/import-zip/${preview.id}/apply`,
        'POST',
        {
          acknowledge: true, password: zipPass,
        }
      );
      assert.equal(apply.status, 200, JSON.stringify(apply.data));
      const upgraded = (await request(ctx.base, '/api/collection')).data;
      assert.equal(upgraded.schemaVersion, 14);
      assert.equal(upgraded.bottlings[0].id, created.data.bottling.id);
      assert.equal(upgraded.bottlings[0].bottles[0].id, bottleId);
      assert.equal(upgraded.bottlings[0].bottles[0].comment, 'Do not discard');
      assert.deepEqual(upgraded.bottlings[0].tastings, []);
      assert.equal(upgraded.bottlings[0].rating, undefined);
      const warehouseAfter = JSON.parse(fs.readFileSync(path.join(ctx.dir, 'data/warehouse.json'), 'utf8'));
      assert.deepEqual(warehouseAfter, warehouse);
      assert.equal(
        fs.readFileSync(path.join(ctx.dir, 'images', bottleId, 'preserve.png'), 'utf8'),
        'picture content'
      );
      assert.equal(
        fs.readFileSync(path.join(ctx.dir, 'documents', bottleId, 'preserve.pdf'), 'utf8'),
        'receipt content'
      );
    } finally {
      fs.rmSync(legacyDir, {recursive: true, force: true});
      await ctx.stop();
    }
  }
);

test(
  'manual full ZIP download uses shared backup archive and can be inspected with the restore reader',
  async () => {
    const ctx = await fixture();
    try {
      const img = path.join(ctx.dir, 'images', 'manual-photo.png');
      const doc = path.join(ctx.dir, 'documents', 'manual-invoice.pdf');
      fs.mkdirSync(path.dirname(img), {recursive: true});
      fs.mkdirSync(path.dirname(doc), {recursive: true});
      fs.writeFileSync(img, Buffer.from([1, 2, 3, 255]));
      fs.writeFileSync(doc, 'evidence');
      const response = await fetch(ctx.base + '/api/export/zip', {headers: {'X-Backup-Admin-Token': token}});
      assert.equal(response.status, 200, await response.clone().text().then(s => s.slice(0, 150)));
      assert.match(response.headers.get('content-disposition'), /attachment/);
      const content = Buffer.from(await response.arrayBuffer());
      const archive = path.join(ctx.control, 'manual.zip');
      fs.writeFileSync(archive, content);
      const {inspectReadableZip} = await import('../../shared/backup-zip.js');
      const restored = path.join(ctx.control, 'inspect');
      inspectReadableZip(archive, restored, zipPass);
      assert.deepEqual(fs.readFileSync(path.join(restored, 'images', 'manual-photo.png')), Buffer.from([1, 2, 3, 255]));
      assert.equal(fs.readFileSync(path.join(restored, 'documents', 'manual-invoice.pdf'), 'utf8'), 'evidence');
      assert.deepEqual(
        JSON.parse(fs.readFileSync(path.join(restored, 'data/collection.json'))),
        JSON.parse(fs.readFileSync(path.join(ctx.dir, 'data/collection.json')))
      );
      // The client may finish receiving the last byte just before the server's
      // streaming pipeline resolves and removes its temporary file.
      let pending = 1;
      for (let attempt = 0; attempt < 40; attempt++) {
        pending = fs.readdirSync(path.join(ctx.dir, 'backups')).filter(name => name.startsWith('.download-')).length;
        if (!pending) break;
        await new Promise(resolve => setTimeout(resolve, 25));
      }
      assert.equal(pending, 0, 'temporary download file should be removed after streaming');
    } finally {await ctx.stop();}
  }
);


async function uploadRestore(ctx, archive) {
  const response = await fetch(ctx.base + '/api/backups/import-zip', {
    method: 'POST', headers: {
      'Content-Type': 'application/zip', 'X-Backup-Admin-Token': token,
      'X-Backup-Zip-Password': encodeURIComponent(zipPass),
    }, body: fs.readFileSync(archive),
  });
  return {status: response.status, data: await response.json()};
}

test('restore rejects invalid warehouse and account schemas, invalid image signatures and missing or changed media before touching live data', async () => {
  const ctx = await fixture();
  const source = fs.mkdtempSync(path.join(os.tmpdir(), 'wcm-restore-validation-'));
  try {
    const {writeReadableZip} = await import('../../shared/backup-zip.js');
    const created = await request(ctx.base, '/api/bottlings', 'POST', {name: 'Restore validation'});
    assert.equal(created.status, 201);
    const id = created.data.bottle.id;
    const photo = await request(ctx.base, `/api/bottles/${id}/photos`, 'POST', {image: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/fG8AAAAASUVORK5CYII='});
    const document = await request(ctx.base, `/api/bottles/${id}/files`, 'POST', {filename: 'receipt.pdf', data: `data:application/pdf;base64,${Buffer.from('%PDF-1.4 receipt').toString('base64')}`});
    assert.equal(photo.status, 201);
    assert.equal(document.status, 201);
    const tracked = ['data/collection.json', 'data/warehouse.json', 'data/user.json', photo.data.path, document.data.path];
    const original = tracked.map(name => fs.readFileSync(path.join(ctx.dir, name)));
    const cases = [
      ['data/warehouse.json', JSON.stringify({schemaVersion: 999, rooms: [], assignments: {}}), 'api.errors.invalidStorageFile'],
      ['data/warehouse.json', JSON.stringify({schemaVersion: 1, rooms: [], assignments: {[id]: 'missing-shelf'}}), 'api.errors.invalidStorageFile'],
      ['data/user.json', '{', 'api.errors.invalidRestoreUsers'],
      ['data/user.json', JSON.stringify({schemaVersion: 1, loginRequired: true, users: []}), 'api.errors.invalidRestoreUsers'],
      [photo.data.path, null, 'api.errors.invalidRestoreMedia'],
      [photo.data.path, 'invalid image bytes', 'api.errors.invalidRestoreMedia'],
      [document.data.path, null, 'api.errors.invalidRestoreMedia'],
      [document.data.path, '%PDF-1.4 changed', 'api.errors.invalidRestoreMedia'],
    ];
    for (const [index, [name, replacement, code]] of cases.entries()) {
      for (const folder of ['data', 'images', 'documents']) {
        fs.rmSync(path.join(source, folder), {recursive: true, force: true});
        fs.cpSync(path.join(ctx.dir, folder), path.join(source, folder), {recursive: true});
      }
      if (replacement === null) fs.unlinkSync(path.join(source, name));
      else fs.writeFileSync(path.join(source, name), replacement);
      const archive = path.join(ctx.control, `invalid-${index}.zip`);
      writeReadableZip(source, archive, zipPass);
      const uploaded = await uploadRestore(ctx, archive);
      assert.equal(uploaded.status, 400, JSON.stringify(uploaded.data));
      assert.equal(uploaded.data.errorCode, code, name);
      assert.deepEqual(tracked.map(file => fs.readFileSync(path.join(ctx.dir, file))), original);
    }
    assert.deepEqual(fs.readdirSync(path.join(ctx.control, 'imports')), []);
    assert.equal(fs.readdirSync(path.join(ctx.dir, 'backups')).some(name => name.startsWith('pre-restore-')), false);
    const valid = path.join(ctx.control, 'valid-with-media.zip');
    writeReadableZip(ctx.dir, valid, zipPass);
    const uploaded = await uploadRestore(ctx, valid);
    assert.equal(uploaded.status, 201, JSON.stringify(uploaded.data));
    const endpoint = `/api/backups/import-zip/${uploaded.data.id}/apply`;
    const applied = await request(ctx.base, endpoint, 'POST', {acknowledge: true, password: zipPass});
    assert.equal(applied.status, 200, JSON.stringify(applied.data));
    assert.deepEqual(tracked.map(file => fs.readFileSync(path.join(ctx.dir, file))), original);
  } finally {
    fs.rmSync(source, {recursive: true, force: true});
    await ctx.stop();
  }
});

test('restore binds the confirmation to the exact verified ZIP and unlock validates saved archives again', async () => {
  const ctx = await fixture();
  try {
    const {writeReadableZip} = await import('../../shared/backup-zip.js');
    const first = path.join(ctx.control, 'first.zip');
    writeReadableZip(ctx.dir, first, zipPass);
    const uploaded = await uploadRestore(ctx, first);
    assert.equal(uploaded.status, 201);
    const id = uploaded.data.id;
    const importDir = path.join(ctx.control, 'imports', id);
    const prefix = `/api/backups/import-zip/${id}`;
    const get = await fetch(ctx.base + prefix, {headers: {'X-Backup-Admin-Token': token, 'X-Backup-Zip-Password': encodeURIComponent(zipPass)}});
    assert.equal(get.status, 200);
    assert.equal((await get.json()).bottlings, 0);
    assert.equal(fs.existsSync(path.join(importDir, 'preview')), false, 'decrypted preview must not persist');
    const added = await request(ctx.base, '/api/bottlings', 'POST', {name: 'Newer archive'});
    assert.equal(added.status, 201);
    const second = path.join(ctx.control, 'second.zip');
    writeReadableZip(ctx.dir, second, zipPass);
    fs.copyFileSync(second, path.join(importDir, 'uploaded.zip'));
    const refused = await request(ctx.base, prefix + '/apply', 'POST', {acknowledge: true, password: zipPass});
    assert.equal(refused.status, 409);
    assert.equal(refused.data.errorCode, 'api.errors.restorePreviewChanged');
    assert.equal((await request(ctx.base, '/api/collection')).data.bottlings.length, 1);
    const unlocked = await request(ctx.base, prefix + '/unlock', 'POST', {password: zipPass});
    assert.equal(unlocked.status, 200);
    assert.equal(unlocked.data.bottlings, 1);
    // Any leftover preview folder is not the restore source.
    fs.mkdirSync(path.join(importDir, 'preview', 'data'), {recursive: true});
    fs.writeFileSync(path.join(importDir, 'preview/data/collection.json'), '{invalid');
    const applied = await request(ctx.base, prefix + '/apply', 'POST', {acknowledge: true, password: zipPass});
    assert.equal(applied.status, 200, JSON.stringify(applied.data));
    assert.equal((await request(ctx.base, '/api/collection')).data.bottlings[0].name, 'Newer archive');
  } finally {await ctx.stop();}
});

test('legacy ZIP without a warehouse or account file creates an empty warehouse and preserves current accounts', async () => {
  const ctx = await fixture();
  const legacy = fs.mkdtempSync(path.join(os.tmpdir(), 'wcm-old-restore-'));
  try {
    const {writeReadableZip} = await import('../../shared/backup-zip.js');
    const room = await request(ctx.base, '/api/warehouse/rooms', 'POST', {name: 'Current room', width: 4, height: 3});
    assert.equal(room.status, 201);
    const accounts = fs.readFileSync(path.join(ctx.dir, 'data/user.json'));
    fs.mkdirSync(path.join(legacy, 'data'));
    const legacyCollection = (await request(ctx.base, '/api/collection')).data;
    fs.writeFileSync(path.join(legacy, 'data/collection.json'), JSON.stringify({...legacyCollection, schemaVersion: 7}));
    const archive = path.join(ctx.control, 'legacy.zip');
    writeReadableZip(legacy, archive, zipPass);
    const uploaded = await uploadRestore(ctx, archive);
    assert.equal(uploaded.status, 201, JSON.stringify(uploaded.data));
    const applied = await request(ctx.base, `/api/backups/import-zip/${uploaded.data.id}/apply`, 'POST', {acknowledge: true, password: zipPass});
    assert.equal(applied.status, 200, JSON.stringify(applied.data));
    assert.deepEqual(fs.readFileSync(path.join(ctx.dir, 'data/user.json')), accounts);
    const warehouse = await request(ctx.base, '/api/warehouse');
    assert.equal(warehouse.status, 200);
    assert.deepEqual(warehouse.data.rooms, []);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(ctx.dir, 'data/warehouse.json'))), {schemaVersion: 1, rooms: [], assignments: {}});
  } finally {
    fs.rmSync(legacy, {recursive: true, force: true});
    await ctx.stop();
  }
});

test('confirmed restore waits for a suspended mutation and rejects new requests until the consistent replacement finishes', {timeout: 15000}, async () => {
  const ctx = await fixture();
  let pending;
  try {
    const {writeReadableZip, inspectReadableZip} = await import('../../shared/backup-zip.js');
    const archive = path.join(ctx.control, 'before-mutation.zip');
    writeReadableZip(ctx.dir, archive, zipPass);
    const uploaded = await uploadRestore(ctx, archive);
    assert.equal(uploaded.status, 201);
    const body = JSON.stringify({name: 'Mutation before restore'});
    pending = http.request(ctx.base + '/api/bottlings', {
      method: 'POST', headers: {'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body), Expect: '100-continue'},
    });
    const continued = once(pending, 'continue');
    const result = new Promise((resolve, reject) => {
      pending.once('error', reject);
      pending.once('response', response => {response.resume(); response.once('end', () => resolve(response.statusCode));});
    });
    // Prevent an unhandled rejection if the test fails before the socket is released.
    result.catch(() => {});
    pending.flushHeaders();
    await continued;
    let completed = false;
    const restoring = request(ctx.base, `/api/backups/import-zip/${uploaded.data.id}/apply`, 'POST', {acknowledge: true, password: zipPass});
    restoring.then(() => {completed = true;}, () => {completed = true;});
    let rejected;
    for (let attempt = 0; attempt < 50; attempt++) {
      const response = await request(ctx.base, '/api/version');
      if (response.status === 503) {rejected = response; break;}
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    assert.equal(rejected?.data.errorCode, 'api.errors.restoreInProgress');
    assert.equal(completed, false);
    pending.end(body);
    assert.equal(await result, 201);
    const applied = await restoring;
    assert.equal(applied.status, 200, JSON.stringify(applied.data));
    assert.equal((await request(ctx.base, '/api/collection')).data.bottlings.length, 0);
    const safety = path.join(ctx.control, 'safety-inspection');
    inspectReadableZip(path.join(ctx.dir, applied.data.safetyBackup), safety, zipPass);
    const saved = JSON.parse(fs.readFileSync(path.join(safety, 'data/collection.json')));
    assert.equal(saved.bottlings[0].name, 'Mutation before restore');
  } finally {
    pending?.destroy();
    await ctx.stop();
  }
});

test('schema 6 ZIP restore upgrades to 10 without modifying evidence files or warehouse', async () => {
  const ctx = await fixture();
  const legacyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'whisky-v6-restore-'));
  try {
    const {writeReadableZip} = await import('../../shared/backup-zip.js');
    const created = await request(ctx.base, '/api/bottlings', 'POST', {name: 'Legacy evidence'});
    const id = created.data.bottle.id;
    const pdf = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n');
    for (const filename of ['invoice.pdf', 'unclassified.pdf']) {
      const result = await request(ctx.base, `/api/bottles/${id}/files`, 'POST', {filename, data: `data:application/pdf;base64,${pdf.toString('base64')}`});
      assert.equal(result.status, 201);
    }
    const collection = (await request(ctx.base, '/api/test-fixtures/collection')).data;
    const files = collection.bottlings[0].bottles[0].files;
    files[0].purchaseEvidence = true;
    assert.equal(files[1].purchaseEvidence, undefined);
    const warehouse = fs.readFileSync(path.join(ctx.dir, 'data/warehouse.json'));
    for (const folder of ['data', 'images', 'documents']) fs.cpSync(path.join(ctx.dir, folder), path.join(legacyDir, folder), {recursive: true});
    removeSeparateCollectionFiles(path.join(legacyDir, 'data'));
    fs.writeFileSync(path.join(legacyDir, 'data/collection.json'), JSON.stringify({...collection, schemaVersion: 6}));
    const archive = path.join(ctx.control, 'schema6-backup.zip');
    writeReadableZip(legacyDir, archive, zipPass);
    const uploaded = await fetch(ctx.base + '/api/backups/import-zip', {method: 'POST', headers: {'Content-Type': 'application/zip', 'X-Backup-Admin-Token': token, 'X-Backup-Zip-Password': encodeURIComponent(zipPass)}, body: fs.readFileSync(archive)});
    assert.equal(uploaded.status, 201, await uploaded.clone().text());
    const preview = await uploaded.json();
    const apply = await request(ctx.base, `/api/backups/import-zip/${preview.id}/apply`, 'POST', {acknowledge: true, password: zipPass});
    assert.equal(apply.status, 200, JSON.stringify(apply.data));
    assert.deepEqual((await request(ctx.base, '/api/test-fixtures/collection')).data, collection);
    for (const file of files) assert.deepEqual(fs.readFileSync(path.join(ctx.dir, file.path)), pdf);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(ctx.dir, 'data/warehouse.json'))), JSON.parse(warehouse));
  } finally {
    fs.rmSync(legacyDir, {recursive: true, force: true});
    await ctx.stop();
  }
});
