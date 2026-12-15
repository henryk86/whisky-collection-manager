import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import {inspectReadableZip} from '../../shared/backup-zip.js';

const password = 'Remote-Testpasswort-2026-256!';
const oldName = 'whisky-backup-2020-01-01T00-00-00-000-deadbeef.zip';

// A filesystem-backed Rclone double exercises the actual worker queue, spawn,
// status, profile and restore contracts. It deliberately rejects Restic syntax.
const fakeRclone = `#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const [operation, ...args] = process.argv.slice(2);
const root = process.env.WCM_FAKE_REMOTE;
function location(name) {
  if (name.startsWith('rclone:')) throw new Error('unexpected Restic prefix');
  return name.startsWith('testremote:') ? path.join(root, name.slice('testremote:'.length)) : name;
}
function info(file) {
  const size = fs.statSync(file).size;
  return {Name: path.basename(file), Size: size, IsDir: false, Hashes: {'SHA-256': crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')}};
}
if (operation === 'copyto') {
  const dest = location(args[1]);
  fs.mkdirSync(path.dirname(dest), {recursive: true});
  fs.copyFileSync(location(args[0]), dest);
} else if (operation === 'moveto') {
  if (process.env.WCM_FAKE_FAIL_MOVE === '1') {
    fs.writeFileSync(location(args[1]), 'incomplete');
    process.exit(1);
  }
  fs.renameSync(location(args[0]), location(args[1]));
} else if (operation === 'lsjson') {
  const file = location(args.at(-1));
  console.log(JSON.stringify(args.includes('--stat') ? info(file) : fs.readdirSync(file).filter(name => fs.statSync(path.join(file, name)).isFile()).map(name => info(path.join(file, name)))));
} else if (operation === 'cat') {
  process.stdout.write(fs.readFileSync(location(args[0])).subarray(0, Number(args[2])));
} else if (operation === 'deletefile') {
  fs.unlinkSync(location(args[0]));
} else throw new Error('unexpected Rclone operation');
`;

function write(root, relative, contents, mode = 0o600) {
  const file = path.join(root, relative);
  fs.mkdirSync(path.dirname(file), {recursive: true});
  fs.writeFileSync(file, contents, {mode});
  return file;
}

test('remote worker publishes confirmed archives, blocks direct unmarked restores and never prunes after failed publication', {skip: process.platform === 'win32'}, async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wcm-remote-worker-'));
  const control = path.join(root, 'control');
  const remote = path.join(root, 'remote');
  const id = crypto.randomUUID();
  const profile = {id, provider: 'dropbox', remote: 'testremote', targetPath: 'backups', format: 'zip', enabled: false, retention: {daily: 1}};
  const token = 'a'.repeat(64);
  write(control, 'profiles.json', JSON.stringify({version: 1, profiles: [profile]}));
  write(control, 'backup-zip-password', password);
  write(root, 'token', token);
  write(root, 'bin/rclone', fakeRclone, 0o700);
  write(remote, `backups/${oldName}`, 'old unmarked archive');
  const overrides = {BACKUP_CONTROL_DIR: control, BACKUP_WORKER_TOKEN_FILE: path.join(root, 'token'), WCM_FAKE_REMOTE: remote,
    PATH: `${path.join(root, 'bin')}${path.delimiter}${process.env.PATH}`, WCM_FAKE_FAIL_MOVE: '0', APP_INTERNAL_URL: ''};
  const originals = Object.fromEntries(Object.keys(overrides).map(key => [key, process.env[key]]));
  const server = http.createServer((req, res) => {
    if (req.headers['x-backup-worker-token'] !== token) {res.writeHead(403); res.end(); return;}
    write(control, `staging/${req.url.split('/').at(-1)}/data/collection.json`, '{"schemaVersion":12}');
    res.end('{}');
  });
  try {
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    overrides.APP_INTERNAL_URL = `http://127.0.0.1:${server.address().port}`;
    Object.assign(process.env, overrides);
    const {createWorker} = await import('../../worker/backup-worker.js?remote-integration');
    const worker = createWorker();
    const queue = async (type, extras = {}) => {
      const job = {id: crypto.randomUUID(), profileId: id, type, ...extras};
      write(control, `jobs/${job.id}.json`, JSON.stringify(job));
      await worker.processQueue();
      return worker.getStatus().jobs.find(item => item.id === job.id);
    };
    const first = await queue('run');
    assert.equal(first.state, 'success', JSON.stringify(first));
    assert.equal(first.snapshotCount, 1);
    assert.ok(fs.existsSync(path.join(remote, 'backups', first.filename + '.complete.json')));
    assert.ok(fs.existsSync(path.join(remote, 'backups', oldName)));
    assert.equal((await queue('prepare', {snapshotId: oldName})).errorCode, 'backup.errors.snapshotNotFound');
    const prepared = await queue('prepare', {snapshotId: first.filename});
    assert.equal(prepared.state, 'success');
    assert.ok(inspectReadableZip(path.join(control, 'imports', prepared.importId, 'uploaded.zip'), null, password).encrypted);
    process.env.WCM_FAKE_FAIL_MOVE = '1';
    assert.equal((await queue('run')).state, 'failed');
    assert.ok(fs.existsSync(path.join(remote, 'backups', first.filename)));
    assert.ok(fs.existsSync(path.join(remote, 'backups', first.filename + '.complete.json')));
    assert.equal((await queue('snapshots')).state, 'success');
    assert.equal(worker.getStatus().snapshots[id].length, 1);
    process.env.WCM_FAKE_FAIL_MOVE = '0';
    const next = await queue('run');
    assert.equal(next.state, 'success');
    assert.equal(next.snapshotCount, 1);
    assert.equal(fs.existsSync(path.join(remote, 'backups', first.filename)), false);
    assert.equal(fs.existsSync(path.join(remote, 'backups', first.filename + '.complete.json')), false);
    assert.ok(fs.existsSync(path.join(remote, 'backups', oldName)));
  } finally {
    await new Promise(resolve => server.close(resolve));
    for (const [key, value] of Object.entries(originals)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
    fs.rmSync(root, {recursive: true, force: true});
  }
});
