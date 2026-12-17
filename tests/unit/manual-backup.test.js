import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import {randomUUID, randomBytes, scryptSync} from 'node:crypto';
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
const {initializeAuth, login, changeUserRole} = await import('../../server/services/auth.js');
const {initWarehouse} = await import('../../server/storage/warehouse-store.js');
const {cancelManualBackup, startManualBackup, manualBackupStatus, downloadManualBackup, cleanManualBackups, issueManualBackupTicket, downloadNativeManualBackup} = await import('../../server/services/manual-backup.js');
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
    const received = Buffer.from(await response.arrayBuffer());
    assert.equal(received.length, Number(response.headers.get('content-length')));
    assert.equal(response.headers.get('x-accel-buffering'), 'no');
    fs.writeFileSync(archive, received);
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

test('native backup transfer uses scoped tickets and resumes the verified archive after disconnect', async () => {
  const image = path.join(root, 'images', 'large.jpg');
  // More than the TCP send buffer, so a client closing after the first chunk
  // reliably interrupts the transfer instead of only closing a completed request.
  const original = Buffer.alloc(16 * 1024 * 1024, 39);
  writeDurableFile(image, original);
  const job = startManualBackup(req);
  const deadline = Date.now() + 15000;
  let progressSeen = false;
  while (manualBackupStatus(req, job.id).state === 'preparing' && Date.now() < deadline) {
    const progress = manualBackupStatus(req, job.id).progress;
    if (progress) {
      assert.ok(['encrypting', 'verifying'].includes(progress.phase));
      assert.ok(progress.processed >= 0 && progress.processed <= progress.total);
      progressSeen = true;
    }
    await delay(25);
  }
  assert.equal(manualBackupStatus(req, job.id).state, 'ready');
  assert.ok(progressSeen, 'worker reports real progress before completion');
  const staging = path.join(root, 'backups', `.manual-backup-${job.id}`);
  const file = path.join(staging, 'archive.zip');
  const expected = fs.readFileSync(file);
  assert.throws(() => issueManualBackupTicket({headers: {}}, job.id), {status: 401});
  const first = issueManualBackupTicket(req, job.id);
  assert.match(first.ticket, /^[a-f0-9]{64}$/);
  assert.notEqual(first.ticket, token);
  const server = http.createServer((request, response) => {
    void downloadNativeManualBackup(request, job.id, request.url.slice(1), response).catch(error => {
      if (response.headersSent || response.destroyed) response.destroy();
      else {response.writeHead(error.status || 500); response.end();}
    });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const url = `http://127.0.0.1:${server.address().port}/`;
    assert.equal((await fetch(url + '0'.repeat(64))).status, 404);
    let prefix;
    let etag;
    await new Promise((resolve, reject) => {
      const request = http.get(url + first.ticket, response => {
        assert.equal(response.statusCode, 200);
        etag = response.headers.etag;
        assert.equal(response.headers['accept-ranges'], 'bytes');
        response.once('data', chunk => {prefix = chunk; response.destroy(); resolve();});
        response.once('error', reject);
      });
      request.once('error', reject);
    });
    const retryDeadline = Date.now() + 5000;
    while (manualBackupStatus(req, job.id).state === 'downloading' && Date.now() < retryDeadline) await delay(10);
    assert.deepEqual(manualBackupStatus(req, job.id), {id: job.id, state: 'ready', interrupted: true});
    assert.deepEqual(fs.readFileSync(file), expected);
    assert.equal((await fetch(url + first.ticket)).status, 404, 'consumed ticket cannot be replayed');
    const invalid = await fetch(url + first.ticket, {headers: {range: `bytes=${expected.length}-`}});
    assert.equal(invalid.status, 416);
    assert.equal(invalid.headers.get('content-range'), `bytes */${expected.length}`);
    const mismatch = await fetch(url + first.ticket, {headers: {range: `bytes=${prefix.length}-`, 'if-range': '"different-archive"'}});
    assert.equal(mismatch.status, 416);
    // Even after the initial 60-second grant has expired the same URL can
    // resume its already redeemed archive, but not start a full download.
    const clock = Date.now;
    try {
      Date.now = () => clock() + 61000;
      const partial = await fetch(url + first.ticket, {headers: {range: `bytes=${prefix.length}-${prefix.length + 127}`, 'if-range': etag}});
      assert.equal(partial.status, 206);
      assert.equal(partial.headers.get('content-length'), '128');
      assert.equal(partial.headers.get('content-range'), `bytes ${prefix.length}-${prefix.length + 127}/${expected.length}`);
      assert.deepEqual(Buffer.from(await partial.arrayBuffer()), expected.subarray(prefix.length, prefix.length + 128));
    } finally {Date.now = clock;}
    while (manualBackupStatus(req, job.id).state === 'downloading') await delay(10);
    // A successful bounded range does not consume or delete the archive.
    assert.equal(manualBackupStatus(req, job.id).state, 'ready');
    // The interruption, not the most recent partial response, starts the fixed window.
    try {
      Date.now = () => clock() + 15 * 60 * 1000;
      assert.equal((await fetch(url + first.ticket, {headers: {range: 'bytes=1-'}})).status, 404);
    } finally {Date.now = clock;}
    const second = issueManualBackupTicket(req, job.id);
    assert.notEqual(second.ticket, first.ticket);
    // Expired tickets cannot be used even if the verified archive still exists.
    const actualNow = Date.now;
    try {
      Date.now = () => actualNow() + 61000;
      assert.equal((await fetch(url + second.ticket)).status, 404);
    } finally {Date.now = actualNow;}
    const fresh = issueManualBackupTicket(req, job.id);
    const response = await fetch(url + fresh.ticket);
    assert.equal(response.status, 200);
    assert.equal(Number(response.headers.get('content-length')), expected.length);
    assert.equal(response.headers.get('x-accel-buffering'), 'no');
    const received = Buffer.from(await response.arrayBuffer());
    assert.deepEqual(received, expected);
    const archive = path.join(root, 'native-download.zip');
    fs.writeFileSync(archive, received);
    assert.equal(inspectReadableZip(archive, null, password).encrypted, true);
    const completeDeadline = Date.now() + 2000;
    while (manualBackupStatus(req, job.id).state === 'downloading' && Date.now() < completeDeadline) await delay(10);
    assert.equal(manualBackupStatus(req, job.id).state, 'complete');
    assert.equal(fs.existsSync(staging), true, 'archive remains resumable after a server-side completed transfer');
    assert.equal((await fetch(url + fresh.ticket)).status, 404);
    assert.equal((await fetch(url + first.ticket, {headers: {range: 'bytes=1-'}})).status, 404, 'new ticket revokes prior resume capability');
    const resumed = await fetch(url + fresh.ticket, {headers: {range: `bytes=${prefix.length}-`, 'if-range': etag}});
    assert.equal(resumed.status, 206);
    assert.equal(resumed.headers.get('etag'), etag);
    const joined = Buffer.concat([prefix, Buffer.from(await resumed.arrayBuffer())]);
    assert.deepEqual(joined, expected, 'resumed bytes reconstruct the exact encrypted archive');
    while (manualBackupStatus(req, job.id).state === 'downloading') await delay(10);
    assert.throws(() => issueManualBackupTicket(req, job.id), {status: 409});
    // A successful late range must not move the initial transfer's deadline.
    const completedAt = Date.now();
    try {
      Date.now = () => completedAt + 14 * 60 * 1000;
      const late = await fetch(url + fresh.ticket, {headers: {range: 'bytes=1-'}});
      assert.equal(late.status, 206);
      assert.deepEqual(Buffer.from(await late.arrayBuffer()), expected.subarray(1));
      while (manualBackupStatus(req, job.id).state === 'downloading') await delay(10);
      Date.now = () => completedAt + 15 * 60 * 1000;
      assert.equal((await fetch(url + fresh.ticket, {headers: {range: 'bytes=1-'}})).status, 404);
    } finally {Date.now = clock;}
  } finally {server.close(); await once(server, 'close');}
});

test('a new manual backup after an interrupted download captures changed data and invalidates the old ticket', async () => {
  const image = path.join(root, 'images', 'fresh-snapshot.jpg');
  const unrelated = path.join(root, 'backups', 'existing-backup.zip');
  writeDurableFile(image, 'before interruption');
  const initialRequest = {headers: {...req.headers, 'x-wcm-backup-request-id': randomBytes(16).toString('hex')}};
  const job = startManualBackup(initialRequest);
  const deadline = Date.now() + 15000;
  while (manualBackupStatus(req, job.id).state === 'preparing' && Date.now() < deadline) await delay(25);
  assert.equal(manualBackupStatus(req, job.id).state, 'ready');
  const {ticket} = issueManualBackupTicket(req, job.id);
  const server = http.createServer((request, response) => {
    void downloadNativeManualBackup(request, job.id, ticket, response).catch(error => {
      if (response.headersSent || response.destroyed) response.destroy();
      else {response.writeHead(error.status || 500); response.end();}
    });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const url = `http://127.0.0.1:${server.address().port}/`;
    const partial = await fetch(url, {headers: {range: 'bytes=0-127'}});
    assert.equal(partial.status, 206);
    await partial.arrayBuffer();
    while (manualBackupStatus(req, job.id).state === 'downloading') await delay(10);
    assert.deepEqual(manualBackupStatus(req, job.id), {id: job.id, state: 'ready', interrupted: true});
    assert.deepEqual(startManualBackup(initialRequest), {id: job.id, state: 'ready'}, 'same start correlation remains idempotent');

    writeDurableFile(image, 'changed after interruption');
    const nextRequest = {headers: {...req.headers, 'x-wcm-backup-request-id': randomBytes(16).toString('hex')}};
    const next = startManualBackup(nextRequest);
    assert.notEqual(next.id, job.id);
    assert.equal(next.state, 'preparing');
    assert.equal(fs.existsSync(path.join(root, 'backups', `.manual-backup-${job.id}`)), false);
    assert.equal((await fetch(url, {headers: {range: 'bytes=128-'}})).status, 404);
    assert.equal(fs.readFileSync(unrelated, 'utf8'), 'keep');
    const nextDeadline = Date.now() + 15000;
    while (manualBackupStatus(req, next.id).state === 'preparing' && Date.now() < nextDeadline) await delay(25);
    assert.equal(manualBackupStatus(req, next.id).state, 'ready');
    const extracted = path.join(root, 'fresh-snapshot-extracted');
    fs.mkdirSync(extracted);
    inspectReadableZip(path.join(root, 'backups', `.manual-backup-${next.id}`, 'archive.zip'), extracted, password);
    assert.equal(fs.readFileSync(path.join(extracted, 'images', 'fresh-snapshot.jpg'), 'utf8'), 'changed after interruption');
    // Let subsequent tests start their own job, as after an abandoned handoff.
    issueManualBackupTicket(req, next.id);
  } finally {server.close(); await once(server, 'close');}
});

test('manual backup rejects an archive truncated after verification before sending download headers', async () => {
  const job = startManualBackup(req);
  const deadline = Date.now() + 15000;
  while (manualBackupStatus(req, job.id).state === 'preparing' && Date.now() < deadline) await delay(25);
  assert.equal(manualBackupStatus(req, job.id).state, 'ready');
  const staging = path.join(root, 'backups', `.manual-backup-${job.id}`);
  fs.truncateSync(path.join(staging, 'archive.zip'), 10);
  const {ticket} = issueManualBackupTicket(req, job.id);
  let headersSent = false;
  await assert.rejects(downloadNativeManualBackup({headers: {}}, job.id, ticket, {writeHead() {headersSent = true;}}), {code: 'ERR_FILE_LENGTH_MISMATCH'});
  assert.equal(headersSent, false);
  assert.equal(fs.existsSync(staging), false);
  assert.throws(() => manualBackupStatus(req, job.id), {status: 404});
});

test('native backup tickets are bound to the issuing administrator when login is required', async () => {
  const file = path.join(root, 'data', 'user.json');
  const original = fs.readFileSync(file, 'utf8');
  const data = JSON.parse(original);
  const password = 'ManualBackupAdmin-2026';
  const salt = randomBytes(16).toString('hex');
  const passwordHash = scryptSync(password, Buffer.from(salt, 'hex'), 64,
    {N: 131072, r: 8, p: 1, maxmem: 256 * 1024 * 1024}).toString('hex');
  const first = {...data.users[0], salt, passwordHash, mustChangePassword: false};
  const second = {...first, id: randomUUID(), username: 'second-admin'};
  writeDurableFile(file, JSON.stringify({...data, loginRequired: true, users: [first, second]}));
  try {
    const requests = [];
    for (const username of [first.username, second.username]) {
      let cookie;
      await login({headers: {}}, {username, password}, {setHeader(_name, values) {cookie = values.split(';')[0];}});
      requests.push({headers: {...req.headers, cookie}});
    }
    const [issuer, other] = requests;
    const job = startManualBackup(issuer);
    const deadline = Date.now() + 15000;
    while (manualBackupStatus(issuer, job.id).state === 'preparing' && Date.now() < deadline) await delay(25);
    assert.equal(manualBackupStatus(issuer, job.id).state, 'ready');
    const {ticket} = issueManualBackupTicket(issuer, job.id);
    await assert.rejects(downloadNativeManualBackup({headers: {}}, job.id, ticket, {}), {status: 401});
    await assert.rejects(downloadNativeManualBackup(other, job.id, ticket, {}), {status: 404});
    const server = http.createServer((request, response) => {
      void downloadNativeManualBackup(request, job.id, ticket, response).catch(error => {
        if (response.headersSent || response.destroyed) response.destroy();
        else {response.writeHead(error.status || 500); response.end();}
      });
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    try {
      const url = `http://127.0.0.1:${server.address().port}/`;
      const response = await fetch(url, {headers: {cookie: issuer.headers.cookie}});
      assert.equal(response.status, 200);
      await response.arrayBuffer();
      while (manualBackupStatus(issuer, job.id).state === 'downloading') await delay(10);
      const resume = {range: 'bytes=1-'};
      assert.equal((await fetch(url, {headers: {...resume, cookie: other.headers.cookie}})).status, 404);
      const allowed = await fetch(url, {headers: {...resume, cookie: issuer.headers.cookie}});
      assert.equal(allowed.status, 206);
      await allowed.arrayBuffer();
      while (manualBackupStatus(issuer, job.id).state === 'downloading') await delay(10);
      await changeUserRole(other, first.id, {role: 'user'}, {setHeader() {}});
      assert.equal((await fetch(url, {headers: {...resume, cookie: issuer.headers.cookie}})).status, 401);
      let cookie;
      await login({headers: {}}, {username: first.username, password}, {setHeader(_name, values) {cookie = values.split(';')[0];}});
      assert.equal((await fetch(url, {headers: {...resume, cookie}})).status, 403);
    } finally {server.close(); await once(server, 'close');}
  } finally {writeDurableFile(file, original);}
});

test('manual cancellation waits for worker termination and removes only its private archive', async () => {
  const job = startManualBackup(req);
  await assert.rejects(cancelManualBackup({headers: {}}, job.id), {status: 401});
  assert.equal((await cancelManualBackup(req, job.id)).state, 'cancelled');
  assert.equal(manualBackupStatus(req, job.id).state, 'cancelled');
  assert.equal(fs.existsSync(path.join(root, 'backups', `.manual-backup-${job.id}`)), false);
  assert.throws(() => issueManualBackupTicket(req, job.id), {status: 409});
  assert.equal(fs.readFileSync(path.join(root, 'backups', 'existing-backup.zip'), 'utf8'), 'keep');
  const next = startManualBackup(req);
  assert.notEqual(next.id, job.id);
  await cancelManualBackup(req, next.id);
});

test.after(() => fs.rmSync(root, {recursive: true, force: true}));
