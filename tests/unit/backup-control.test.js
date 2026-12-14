import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {readBackupControlJson, writeBackupControlJson} from '../../shared/backup-control.js';

test('backup control documents use the same durable JSON representation and missing-file fallback', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wcm-backup-control-'));
  try {
    const filename = 'profiles.json';
    const fallback = {version: 1, profiles: []};
    assert.equal(readBackupControlJson(null, filename, fallback), fallback);
    assert.equal(readBackupControlJson(root, filename, fallback), fallback);
    const first = {version: 1, profiles: [{id: 'first'}]};
    writeBackupControlJson(root, filename, first);
    assert.deepEqual(readBackupControlJson(root, filename, fallback), first);
    assert.equal(fs.readFileSync(path.join(root, filename), 'utf8'), JSON.stringify(first, null, 2) + '\n');
    writeBackupControlJson(root, filename, fallback);
    assert.deepEqual(readBackupControlJson(root, filename, null), fallback);
    assert.deepEqual(fs.readdirSync(root), [filename]);
    if (process.platform !== 'win32') assert.equal(fs.statSync(path.join(root, filename)).mode & 0o777, 0o600);
  } finally {fs.rmSync(root, {recursive: true, force: true});}
});

test('backup control parsing and filesystem errors must not be hidden by initial defaults', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wcm-backup-control-'));
  try {
    fs.writeFileSync(path.join(root, 'worker-status.json'), '{invalid');
    assert.throws(() => readBackupControlJson(root, 'worker-status.json', {}), SyntaxError);
    t.mock.method(fs, 'readFileSync', () => {throw Object.assign(Error('permission denied'), {code: 'EACCES'});});
    assert.throws(() => readBackupControlJson(root, 'worker-status.json', {}), {code: 'EACCES'});
  } finally {fs.rmSync(root, {recursive: true, force: true});}
});
