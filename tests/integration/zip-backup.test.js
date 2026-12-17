import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import crypto from 'node:crypto';
import {writeReadableZip, inspectReadableZip} from '../../shared/backup-zip.js';

const zipPass = 'SicheresTestpasswort-2026-mindestens-14!';
/**
 * Writes create data to the local filesystem.
 *
 * @param {*} dir Directory containing the affected files.
 * @param {*} relative Relative path or position to resolve.
 * @param {*} text Text to process.
 * @return {*} Combined text from the input values.
 */
const create = (dir, relative, text) => {
  const full = path.join(dir, relative);
  fs.mkdirSync(path.dirname(full), {recursive: true});
  fs.writeFileSync(full, text, {mode: 0o600});
  return full;
};
test(
  'AES-256 ZIP encrypts collection, images, documents; HMAC detects damaged archives',
  () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'whisky-readable-zip-'));
    try {
      const source = path.join(root, 'source');
      create(source, 'data/collection.json', JSON.stringify({schemaVersion: 7}));
      create(source, 'images/subfolder/photo.jpg', Buffer.from([0, 1, 2, 3, 255]));
      create(source, 'documents/rechnung.pdf', '%PDF-1.4 test');
      const archive = path.join(root, 'backup.zip');
      const result = writeReadableZip(source, archive, zipPass, '2026-11-07T14:00:00.000Z');
      assert.equal(result.files, 4);
      assert.throws(() => inspectReadableZip(archive), /Passwort/);
      assert.throws(() => inspectReadableZip(archive, null, 'falsch'), /Passwort/);
      assert.equal(inspectReadableZip(archive, null, zipPass).files, 4);
      assert.equal(fs.readFileSync(archive).includes(Buffer.from('\"schemaVersion\":7')), false);
      const extract = path.join(root, 'extracted');
      inspectReadableZip(archive, extract, zipPass);
      assert.equal(fs.readFileSync(path.join(extract, 'data/collection.json'), 'utf8'), '{"schemaVersion":7}');
      assert.deepEqual(
        fs.readFileSync(path.join(extract, 'images/subfolder/photo.jpg')),
        Buffer.from([0, 1, 2, 3, 255])
      );
      assert.equal(fs.readFileSync(path.join(extract, 'documents/rechnung.pdf'), 'utf8'), '%PDF-1.4 test');
      // Tamper with README ciphertext; AES authentication must reject it.
      const data = fs.readFileSync(archive);
      const changed = Buffer.from(data);
      changed[30 + Buffer.byteLength('README.txt') + 11 + 18] ^= 1;
      fs.writeFileSync(archive, changed);
      assert.throws(() => inspectReadableZip(archive, null, zipPass), /Authentifizierung/);
      assert.throws(() => inspectReadableZip(archive, path.join(root, 'failed'), zipPass), /Authentifizierung/);
      assert.equal(fs.existsSync(path.join(root, 'failed')), false, 'failed extraction must clean up');
    } finally {fs.rmSync(root, {recursive: true, force: true});}
  }
);
test(
  'ZIP backup worker writes portable archives, prunes old runs and restores without changing live data',
  async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'whisky-zip-worker-'));
    const control = path.join(root, 'control'), targets = path.join(root, 'targets');
    const token = 'a'.repeat(64), profileId = crypto.randomUUID();
    const profile = {
      id: profileId,
      name: 'USB ZIP',
      provider: 'local',
      format: 'zip',
      remote: '',
      targetPath: 'usb/whisky-zip',
      enabled: false,
      schedule: {frequency: 'daily', hour: 2, minute: 0, weekday: 0},
      retention: {daily: 1, weekly: 0, monthly: 0},
    };
    create(targets, 'usb/.whisky-backup-target', 'test');
    create(control, 'backup-zip-password', zipPass);
    create(control, 'profiles.json', JSON.stringify({version: 1, profiles: [profile]}));
    create(root, 'worker-token', token);
    const original = Object.fromEntries([
      'BACKUP_CONTROL_DIR',
      'BACKUP_TARGET_ROOT',
      'BACKUP_WORKER_TOKEN_FILE',
      'APP_INTERNAL_URL',
    ].map(key => [key, process.env[key]]));
    let server;
    let cancelDuringSnapshot = false;
    try {
      server = http.createServer((req, res) => {
        if (req.headers['x-backup-worker-token'] !== token || req.method !== 'POST') {
          res.writeHead(403); return res.end('{}');
        }
        const id = req.url.split('/').at(-1);
        create(control, `staging/${id}/data/collection.json`, '{"schemaVersion":7}');
        create(control, `staging/${id}/images/pic.png`, 'photo');
        create(control, `staging/${id}/documents/bill.pdf`, 'invoice');
        if (cancelDuringSnapshot) create(control, `jobs/${id}.cancel`, '');
        res.setHeader('Content-Type', 'application/json'); res.end('{}');
      });
      await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
      Object.assign(process.env, {
        BACKUP_CONTROL_DIR: control, BACKUP_TARGET_ROOT: targets,
        BACKUP_WORKER_TOKEN_FILE: path.join(root, 'worker-token'),
        APP_INTERNAL_URL: `http://127.0.0.1:${server.address().port}`,
      });
      const {createWorker} = await import('../../worker/backup-worker.js?zip-integration');
      const worker = createWorker();
      /**
       * Serializes queue data to JSON.
       *
       * @param {*} type Type or category used to select behavior.
       * @param {!Object=} extras Value used by this operation.
       * @return {*} Serialized JSON text.
       */
      const queue = (type, extras = {}) => {
        const id = crypto.randomUUID();
        create(
          control,
          `jobs/${id}.json`,
          JSON.stringify({
            id, profileId, type, createdAt: new Date().toISOString(), ...extras,
          })
        );
        return id;
      };
      const first = queue('run');
      await worker.processQueue();
      assert.equal(worker.getStatus().jobs.find(j => j.id === first).state, 'success');
      let archives = fs.readdirSync(path.join(targets, 'usb/whisky-zip')).filter(f => f.endsWith('.zip'));
      assert.equal(archives.length, 1);
      assert.equal(inspectReadableZip(path.join(targets, 'usb/whisky-zip', archives[0]), null, zipPass).files, 4);
      const cancelled = queue('run');
      create(control, `jobs/${cancelled}.cancel`, '');
      await worker.processQueue();
      assert.equal(worker.getStatus().jobs.find(j => j.id === cancelled).state, 'cancelled');
      assert.equal(fs.existsSync(path.join(control, 'jobs', `${cancelled}.json`)), false);
      assert.deepEqual(fs.readdirSync(path.join(targets, 'usb/whisky-zip')).filter(f => f.endsWith('.zip')), archives);
      cancelDuringSnapshot = true;
      const active = queue('run');
      await worker.processQueue();
      cancelDuringSnapshot = false;
      assert.equal(worker.getStatus().jobs.find(j => j.id === active).state, 'cancelled');
      assert.equal(fs.existsSync(path.join(control, 'staging', active)), false);
      assert.deepEqual(fs.readdirSync(path.join(targets, 'usb/whisky-zip')).filter(f => f.endsWith('.zip')), archives);
      const second = queue('run');
      await worker.processQueue();
      archives = fs.readdirSync(path.join(targets, 'usb/whisky-zip')).filter(f => f.endsWith('.zip'));
      assert.equal(archives.length, 1, 'retention keeps only one per day');
      const directory = path.join(targets, 'usb/whisky-zip');
      const blocked = 'whisky-backup-2020-01-01T00-00-00-000-deadbeef.zip';
      const removable = 'whisky-backup-2020-01-02T00-00-00-000-deadbeef.zip';
      fs.copyFileSync(path.join(directory, archives[0]), path.join(directory, blocked));
      fs.copyFileSync(path.join(directory, archives[0]), path.join(directory, removable));
      const unlink = fs.unlinkSync;
      try {
        fs.unlinkSync = file => {
          if (file === path.join(directory, blocked)) throw Object.assign(new Error('locked'), {code: 'EBUSY'});
          return unlink(file);
        };
        const warningJob = queue('run');
        await worker.processQueue();
        const result = worker.getStatus().jobs.find(j => j.id === warningJob);
        assert.equal(result.state, 'success');
        assert.deepEqual(result.warnings, ['backup.warnings.retentionIncomplete']);
        assert.equal(result.snapshotCount, 2);
        assert.ok(worker.getStatus().snapshots[profileId].some(item => item.filename === blocked));
        assert.equal(fs.existsSync(path.join(directory, removable)), false);
        assert.deepEqual(JSON.parse(fs.readFileSync(path.join(control, 'worker-status.json'))).jobs.find(j => j.id === warningJob).warnings, result.warnings);
      } finally {fs.unlinkSync = unlink;}
      fs.unlinkSync(path.join(directory, blocked));
      const verify = queue('check');
      const list = queue('snapshots');
      const restore = queue('prepare', {snapshotId: 'latest'});
      await worker.processQueue();
      assert.equal(worker.getStatus().jobs.find(j => j.id === verify).state, 'success');
      assert.equal(worker.getStatus().jobs.find(j => j.id === list).state, 'success');
      assert.equal(worker.getStatus().jobs.find(j => j.id === restore).state, 'success');
      assert.equal(
        inspectReadableZip(path.join(control, 'imports', restore, 'uploaded.zip'), null, zipPass).files,
        4
      );
      const prepared = queue('prepare', {snapshotId: 'latest'});
      await worker.processQueue();
      const ready = worker.getStatus().jobs.find(j => j.id === prepared);
      assert.equal(ready.state, 'success', ready.error);
      assert.equal(ready.importId, prepared);
      assert.equal(
        inspectReadableZip(path.join(control, 'imports', prepared, 'uploaded.zip'), null, zipPass).encrypted,
        true
      );

      assert.equal(fs.existsSync(path.join(control, 'staging', second)), false);
      assert.equal(fs.existsSync(path.join(control, 'profiles.json')), true);
      // Missing USB marker must fail instead of writing to an SD-card
      // directory.
      fs.rmSync(path.join(targets, 'usb/.whisky-backup-target'));
      const failed = queue('run');
      await worker.processQueue();
      assert.equal(worker.getStatus().jobs.find(j => j.id === failed).state, 'failed');
      assert.equal(worker.getStatus().jobs.find(j => j.id === failed).errorCode, 'backup.errors.mountMarkerMissing');
      assert.equal(
        Object.hasOwn(worker.getStatus().jobs.find(j => j.id === failed), 'error'),
        false,
        'worker must not persist raw German diagnostics or paths'
      );
    } finally {
      if (server) await new Promise(resolve => server.close(resolve));
      for (const [key, value] of Object.entries(original)) {
        if (value === undefined) delete process.env[key]; else process.env[key] = value;
      }
      fs.rmSync(root, {recursive: true, force: true});
    }
  }
);
