import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import {once} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';
import {inspectReadableZip} from '../../shared/backup-zip.js';
import {writeDurableFile} from '../../shared/durable-files.js';

// Storage paths are resolved once per process; this unit test runs in its own test file.
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wcm-manual-backup-'));
const password = 'Test-only-backup-password-123';
const token = 'a'.repeat(64);
process.env.WHISKY_DATA_DIR = root;
process.env.BACKUP_CONTROL_DIR = path.join(root, 'control');
process.env.BACKUP_ADMIN_TOKEN = token;
fs.mkdirSync(process.env.BACKUP_CONTROL_DIR);
const passwordFile = path.join(process.env.BACKUP_CONTROL_DIR, 'backup-zip-password');
fs.writeFileSync(passwordFile, password + '\n', {mode: 0o600});
const {initialize} = await import('../../server/storage/collection-store.js');
const {initializeAuth} = await import('../../server/services/auth.js');
const {initWarehouse} = await import('../../server/storage/warehouse-store.js');
const {startManualBackup, manualBackupStatus, downloadManualBackup, cleanManualBackups} = await import('../../server/services/manual-backup.js');
const req = {headers: {'x-backup-admin-token': token}};

test('manual backup prepares off-thread, preserves published media, authorizes and cleans one-use downloads', async () => {
  initialize();
  initializeAuth();
  initWarehouse();
  const backups = path.join(root, 'backups');
  const orphan = path.join(backups, '.manual-backup-12345678-1234-1234-1234-123456789abc');
  fs.mkdirSync(orphan);
  const unrelated = path.join(backups, 'existing-backup.zip');
  fs.writeFileSync(unrelated, 'keep');
  cleanManualBackups();
  assert.equal(fs.existsSync(orphan), false);
  assert.equal(fs.readFileSync(unrelated, 'utf8'), 'keep');
  const image = path.join(root, 'images', 'photo.jpg');
  const document = path.join(root, 'documents', 'receipt.pdf');
  const before = Buffer.alloc(4 * 1024 * 1024, 37);
  writeDurableFile(image, before);
  writeDurableFile(document, 'original receipt');
  assert.throws(() => startManualBackup({headers: {}}), {status: 401});
  fs.unlinkSync(passwordFile);
  assert.throws(() => startManualBackup(req), {status: 409, code: 'api.errors.invalidBackupPassword'});
  fs.writeFileSync(passwordFile, password + '\n');
  const job = startManualBackup(req);
  assert.equal(job.state, 'preparing');
  assert.throws(() => startManualBackup(req), {status: 409, code: 'api.errors.manualBackupBusy'});
  assert.throws(() => manualBackupStatus({headers: {}}, job.id), {status: 401});
  assert.throws(() => manualBackupStatus(req, 'unknown'), {status: 404});
  // Atomic replacement and removal after snapshot creation must not change its contents.
  writeDurableFile(image, Buffer.from('new image'));
  fs.unlinkSync(document);
  const deadline = Date.now() + 15000;
  while (manualBackupStatus(req, job.id).state === 'preparing' && Date.now() < deadline) await delay(25);
  assert.equal(manualBackupStatus(req, job.id).state, 'ready');
  const staging = path.join(backups, `.manual-backup-${job.id}`);
  assert.equal(fs.existsSync(path.join(staging, 'snapshot')), false);
  const server = http.createServer((request, response) => {
    void downloadManualBackup(request, job.id, response).catch(error => {
      response.writeHead(error.status || 500); response.end();
    });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const url = `http://127.0.0.1:${server.address().port}/download`;
    assert.equal((await fetch(url)).status, 401);
    const response = await fetch(url, {headers: req.headers});
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-disposition'), /whisky-backup-.*\.zip/);
    const archive = path.join(root, 'download.zip');
    fs.writeFileSync(archive, Buffer.from(await response.arrayBuffer()));
    const extracted = path.join(root, 'extracted');
    fs.mkdirSync(extracted);
    assert.equal(inspectReadableZip(archive, extracted, password).encrypted, true);
    assert.deepEqual(fs.readFileSync(path.join(extracted, 'images', 'photo.jpg')), before);
    assert.equal(fs.readFileSync(path.join(extracted, 'documents', 'receipt.pdf'), 'utf8'), 'original receipt');
    assert.equal(fs.readFileSync(image, 'utf8'), 'new image');
    assert.equal(fs.existsSync(document), false);
    const cleanupDeadline = Date.now() + 2000;
    while (fs.existsSync(staging) && Date.now() < cleanupDeadline) await delay(10);
    assert.equal(fs.existsSync(staging), false);
    assert.equal((await fetch(url, {headers: req.headers})).status, 404);
  } finally {server.close(); await once(server, 'close');}
});

test.after(() => fs.rmSync(root, {recursive: true, force: true}));
