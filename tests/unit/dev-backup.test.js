import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {spawnSync} from 'node:child_process';
import {prepareDevelopmentBackup} from '../../scripts/dev-backup.js';

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wcm-dev-backup-'));
  t.after(() => fs.rmSync(root, {recursive: true, force: true}));
  return root;
}

test('local development creates a persistent private administrator key without Docker', t => {
  const root = fixture(t);
  const first = {};
  const file = prepareDevelopmentBackup(root, first);
  assert.equal(first.BACKUP_CONTROL_DIR, path.join(root, 'backups', 'control'));
  assert.equal(file, path.join(first.BACKUP_CONTROL_DIR, 'backup-admin-token'));
  assert.equal(first.BACKUP_ADMIN_TOKEN_FILE, file);
  const key = fs.readFileSync(file, 'utf8');
  assert.match(key, /^[a-f0-9]{64}\n$/);
  if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  const second = {};
  assert.equal(prepareDevelopmentBackup(root, second), file);
  assert.equal(fs.readFileSync(file, 'utf8'), key);
  assert.equal(second.BACKUP_ADMIN_TOKEN_FILE, file);
});

test('development setup preserves explicit credentials and never provisions production', t => {
  const root = fixture(t);
  const production = {NODE_ENV: 'production'};
  assert.equal(prepareDevelopmentBackup(root, production), null);
  assert.deepEqual(fs.readdirSync(root), []);
  const explicit = {BACKUP_CONTROL_DIR: path.join(root, 'configured'), BACKUP_ADMIN_TOKEN: 'a'.repeat(32)};
  assert.equal(prepareDevelopmentBackup(root, explicit), null);
  assert.equal(explicit.BACKUP_ADMIN_TOKEN, 'a'.repeat(32));
  assert.equal(fs.existsSync(path.join(root, 'backups')), false);
  const filename = path.join(root, 'operator-token');
  fs.writeFileSync(filename, 'b'.repeat(32));
  explicit.BACKUP_ADMIN_TOKEN_FILE = filename;
  assert.equal(prepareDevelopmentBackup(root, explicit), filename);
  assert.equal(fs.readFileSync(filename, 'utf8'), 'b'.repeat(32));
  fs.writeFileSync(filename, 'short');
  assert.throws(() => prepareDevelopmentBackup(root, explicit), /at least 24/);
});

test('development backup configuration enables the real dashboard and password service without a worker', t => {
  const root = fixture(t);
  const env = {...process.env, WHISKY_DATA_DIR: root, NODE_ENV: 'development'};
  for (const key of Object.keys(env)) if (key.startsWith('BACKUP_')) delete env[key];
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import assert from 'node:assert/strict';
    import fs from 'node:fs';
    const {DATA_ROOT} = await import('./server/config.js');
    const {prepareDevelopmentBackup} = await import('./scripts/dev-backup.js');
    const file = prepareDevelopmentBackup(DATA_ROOT);
    const {initialize} = await import('./server/storage/collection-store.js');
    const {initializeAuth} = await import('./server/services/auth.js');
    const {getDashboard, setZipPassword} = await import('./server/services/backups.js');
    initialize(); initializeAuth();
    const req = {headers: {'x-backup-admin-token': fs.readFileSync(file, 'utf8').trim()}};
    assert.throws(() => getDashboard({headers: {}}), {status: 401});
    assert.equal(getDashboard(req).worker.online, false);
    assert.equal(getDashboard(req).passwordConfigured, false);
    setZipPassword(req, {password: 'local-test-password-123', confirm: 'local-test-password-123'});
    assert.equal(getDashboard(req).passwordConfigured, true);
  `], {env, encoding: 'utf8'});
  assert.equal(result.status, 0, result.stderr);
});

test('local token command reads the persistent key from the configured data directory', t => {
  const root = fixture(t);
  const data = path.join(root, 'custom-data');
  const env = {...process.env, NODE_ENV: 'development'};
  for (const key of Object.keys(env)) if (key.startsWith('BACKUP_') || key === 'WHISKY_DATA_DIR') delete env[key];
  fs.writeFileSync(path.join(root, '.env'), 'WHISKY_DATA_DIR=custom-data\n');
  const command = path.resolve('scripts/dev-backup-token.js');
  const run = overrides => spawnSync(process.execPath, [command], {cwd: root, env: {...env, ...overrides}, encoding: 'utf8'});
  const first = run({});
  assert.equal(first.status, 0, first.stderr);
  assert.match(first.stdout, /^[a-f0-9]{64}\r?\n$/);
  const file = path.join(data, 'backups', 'control', 'backup-admin-token');
  assert.equal(first.stdout.trim(), fs.readFileSync(file, 'utf8').trim());
  assert.equal(run({}).stdout, first.stdout);
  const explicit = 'e'.repeat(32);
  assert.equal(run({BACKUP_ADMIN_TOKEN: explicit}).stdout.trim(), explicit);
  const explicitFile = path.join(root, 'explicit-token');
  fs.writeFileSync(explicitFile, 'f'.repeat(32));
  assert.equal(run({BACKUP_ADMIN_TOKEN: explicit, BACKUP_ADMIN_TOKEN_FILE: explicitFile}).stdout.trim(), 'f'.repeat(32));
  const production = run({NODE_ENV: 'production'});
  assert.equal(production.status, 1);
  assert.equal(production.stdout, '');
});
