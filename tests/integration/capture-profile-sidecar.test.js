import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {startTestServer, requestJson as api} from '../helpers/server.js';
import {parseCaptureProfileStore, classifyCaptureProfiles, captureProfileRestoreDamaged, MAX_CAPTURE_PROFILE_BYTES} from '../../server/storage/capture-profile-store.js';
import {validatePreview} from '../../server/storage/restore-validation.js';
import {writeReadableZip} from '../../shared/backup-zip.js';
import {CAPTURE_FIELDS} from '../../shared/capture-profiles.js';

const sample = {id: '11111111-1111-4111-8111-111111111111', name: 'Good', target: 'sample', queuePhotos: true,
  fields: [{key: 'name', required: true, remember: false, defaultValue: ''}]};
const invalid = {...sample, id: '22222222-2222-4222-8222-222222222222', name: 'Needs repair',
  fields: [{key: 'obsoleteField', required: true, remember: false, defaultValue: 'original-legacy-value'}]};

/**
 * PUT with a strong HTTP validator against the isolated test server.
 * @param {string} base Root URL.
 * @param {string} url API path.
 * @param {Object} body Submitted JSON.
 * @param {string} revision Current or intentionally stale validator.
 * @return {Promise<{status: number, data: Object}>} Status and decoded response.
 */
async function put(base, url, body, revision) {
  const response = await fetch(base + url, {method: 'PUT', headers: {
    'Content-Type': 'application/json', 'If-Match': revision,
  }, body: JSON.stringify(body)});
  return {status: response.status, data: await response.json()};
}

test('profile sidecar reads legacy and version-one envelopes without rewriting, rejecting unknown versions and unsafe structure', () => {
  assert.deepEqual(classifyCaptureProfiles([sample, invalid]).profiles, [sample]);
  assert.equal(classifyCaptureProfiles([sample, invalid]).invalidProfiles[0].index, 1);
  assert.match(classifyCaptureProfiles([sample, invalid]).invalidProfiles[0].source, /original-legacy-value/);
  for (const payload of [{guest: [sample]}, {schemaVersion: 1, profilesByUser: {guest: [sample]}}]) {
    assert.deepEqual(parseCaptureProfileStore(payload).profilesByUser.guest, [sample]);
  }
  assert.throws(() => parseCaptureProfileStore({schemaVersion: 2, profilesByUser: {guest: []}}), /Unsupported/);
  assert.throws(() => parseCaptureProfileStore({guest: {profiles: []}}), /Invalid/);
  assert.throws(() => parseCaptureProfileStore({guest: Array(21).fill(sample)}), /Invalid/);
  assert.throws(() => parseCaptureProfileStore({'../outside': [sample]}), /Invalid/);
});

test('profile restore preflight reports damaged sidecars without rejecting the collection; non-regular paths stay invalid', async () => {
  const ctx = await startTestServer();
  try {
    const filename = path.join(ctx.dir, 'data', 'capture-profiles.json');
    const intact = validatePreview(ctx.dir);
    assert.equal(Object.hasOwn(intact, 'captureProfilesDamaged'), false);
    for (const valid of [{guest: [sample]}, {schemaVersion: 1, profilesByUser: {guest: [sample]}}]) {
      fs.writeFileSync(filename, JSON.stringify(valid));
      assert.deepEqual(validatePreview(ctx.dir), intact);
    }
    for (const broken of ['{', JSON.stringify({guest: [sample, invalid]}),
      JSON.stringify({schemaVersion: 999, profilesByUser: {guest: []}})]) {
      fs.writeFileSync(filename, broken);
      assert.equal(captureProfileRestoreDamaged(filename), true);
      assert.deepEqual(validatePreview(ctx.dir), {...intact, captureProfilesDamaged: true});
      assert.equal(fs.readFileSync(filename, 'utf8'), broken, 'restore preview must leave original bytes unchanged');
    }
    fs.rmSync(filename);
    fs.mkdirSync(filename);
    assert.throws(() => validatePreview(ctx.dir), {status: 400, code: 'api.errors.invalidRestoreCaptureProfiles'});
  } finally {await ctx.stop();}
});

test('profile API isolates invalid records, preserves raw legacy data and supports explicit revision-guarded repair', async () => {
  const ctx = await startTestServer();
  try {
    const filename = path.join(ctx.dir, 'data', 'capture-profiles.json');
    const legacy = {guest: [sample, invalid]};
    fs.writeFileSync(filename, JSON.stringify(legacy));
    const first = await api(ctx.base, '/api/quick-capture/profiles');
    assert.equal(first.status, 200);
    assert.deepEqual(first.data.profiles, [sample]);
    assert.equal(first.data.invalidProfiles.length, 1);
    assert.equal(first.data.invalidProfiles[0].index, 1);
    assert.match(first.data.invalidProfiles[0].source, /obsoleteField/);
    const changed = {...sample, name: 'Good Updated'};
    const updated = await put(ctx.base, '/api/quick-capture/profiles', {profiles: [changed]}, first.data.editRevision);
    assert.equal(updated.status, 200);
    const disk = JSON.parse(fs.readFileSync(filename, 'utf8'));
    assert.equal(disk.schemaVersion, 1);
    assert.deepEqual(disk.profilesByUser.guest, [changed, invalid], 'invalid record is not discarded by an unrelated PUT');
    const corrected = {...invalid, fields: [{key: 'volumeMl', required: true, remember: false, defaultValue: '50'}]};
    const resource = '/api/quick-capture/profiles/repair';
    const stale = await put(ctx.base, resource, {index: 1, profile: corrected}, first.data.editRevision);
    assert.equal(stale.status, 412, 'repair requires the latest whole-account revision');
    assert.equal((await put(ctx.base, resource, {index: 0, profile: corrected}, updated.data.editRevision)).status, 400);
    assert.equal((await put(ctx.base, resource, {index: 1, profile: invalid}, updated.data.editRevision)).status, 400);
    const fixed = await put(ctx.base, resource, {index: 1, profile: corrected}, updated.data.editRevision);
    assert.equal(fixed.status, 200);
    assert.deepEqual(fixed.data.profiles, [changed, corrected]);
    assert.deepEqual(fixed.data.invalidProfiles, []);
    assert.deepEqual(JSON.parse(fs.readFileSync(filename, 'utf8')).profilesByUser.guest, [changed, corrected]);
    await ctx.restart();
    assert.deepEqual((await api(ctx.base, '/api/quick-capture/profiles')).data.profiles, [changed, corrected]);
  } finally {await ctx.stop();}
});

test('a backup with one damaged and one valid profile restores the collection and keeps the repairable record', async () => {
  const ctx = await startTestServer();
  try {
    const filename = path.join(ctx.dir, 'data', 'capture-profiles.json');
    const password = 'Restore-Profile-Password-2026';
    const headers = {'X-Backup-Admin-Token': process.env.BACKUP_ADMIN_TOKEN || 'a'.repeat(64)};
    assert.equal((await api(ctx.base, '/api/bottlings', 'POST', {name: 'Kept bottling', firstBottle: {}})).status, 201);
    const stored = JSON.stringify({schemaVersion: 1, profilesByUser: {guest: [sample, invalid]}});
    fs.writeFileSync(filename, stored);
    const archive = path.join(ctx.dir, 'profile-restore.zip');
    writeReadableZip(ctx.dir, archive, password);
    fs.writeFileSync(filename, JSON.stringify({schemaVersion: 1, profilesByUser: {guest: []}}));
    const upload = await fetch(ctx.base + '/api/backups/import-zip', {method: 'POST', body: fs.readFileSync(archive),
      headers: {...headers, 'Content-Type': 'application/zip', 'X-Backup-Zip-Password': encodeURIComponent(password)}});
    const preview = await upload.json();
    assert.equal(upload.status, 201, JSON.stringify(preview));
    assert.equal(preview.captureProfilesDamaged, true);
    const applied = await fetch(`${ctx.base}/api/backups/import-zip/${preview.id}/apply`, {method: 'POST',
      headers: {...headers, 'Content-Type': 'application/json'}, body: JSON.stringify({acknowledge: true, password})});
    const outcome = await applied.json();
    assert.equal(applied.status, 200, JSON.stringify(outcome));
    assert.equal(outcome.applied, true);
    assert.equal((await api(ctx.base, '/api/collection')).data.bottlings.some(item => item.name === 'Kept bottling'), true);
    const profiles = (await api(ctx.base, '/api/quick-capture/profiles')).data;
    assert.deepEqual(profiles.profiles, [sample]);
    assert.equal(profiles.invalidProfiles.length, 1);
    assert.equal(fs.readFileSync(filename, 'utf8'), stored, 'restored profile bytes remain unchanged');
  } finally {await ctx.stop();}
});

test('a profile write is confirmed only if the complete sidecar stays readable for every account', async () => {
  const ctx = await startTestServer();
  try {
    const filename = path.join(ctx.dir, 'data', 'capture-profiles.json');
    const resource = '/api/quick-capture/profiles';
    const full = index => ({...sample, id: crypto.randomUUID(), name: `Profile ${index}`,
      fields: CAPTURE_FIELDS.map(field => ({key: field.key, required: false, remember: false, defaultValue: ''}))});
    const set = Array.from({length: 20}, (_, index) => full(index));
    // Three accounts at the documented profile limit exceed the former 256 KiB read limit.
    fs.writeFileSync(filename, JSON.stringify({schemaVersion: 1, profilesByUser: {account_a: set, account_b: set}}, null, 2));
    const first = await api(ctx.base, resource);
    const saved = await put(ctx.base, resource, {profiles: set}, first.data.editRevision);
    assert.equal(saved.status, 200);
    assert.ok(fs.statSync(filename).size > 256 * 1024);
    assert.equal((await api(ctx.base, resource)).data.profiles.length, 20);

    const envelope = JSON.parse(fs.readFileSync(filename, 'utf8'));
    envelope.profilesByUser.guest = [];
    envelope.profilesByUser.account_c = [{padding: ''}];
    const free = MAX_CAPTURE_PROFILE_BYTES - Buffer.byteLength(JSON.stringify(envelope, null, 2)) - 1000;
    envelope.profilesByUser.account_c = [{padding: 'x'.repeat(free)}];
    fs.writeFileSync(filename, JSON.stringify(envelope, null, 2));
    const before = fs.readFileSync(filename);
    const current = await api(ctx.base, resource);
    assert.equal(current.status, 200);
    const rejected = await put(ctx.base, resource, {profiles: set}, current.data.editRevision);
    assert.equal(rejected.status, 413);
    assert.equal(rejected.data.errorCode, 'api.errors.captureProfilesTooLarge');
    assert.deepEqual(fs.readFileSync(filename), before);
    assert.equal((await api(ctx.base, resource)).status, 200, 'a rejected write never locks existing profiles');
  } finally {await ctx.stop();}
});

test('unreadable sidecar blocks profile mutations without disabling standard capture or rewriting the damaged file', async () => {
  const ctx = await startTestServer();
  try {
    const filename = path.join(ctx.dir, 'data', 'capture-profiles.json');
    assert.equal((await api(ctx.base, '/api/settings/categories', 'PUT', {categories: [{name: 'Vodka'}]})).status, 200);
    for (const original of ['{broken', JSON.stringify({schemaVersion: 50, profilesByUser: {guest: []}})]) {
      fs.writeFileSync(filename, original);
      const read = await api(ctx.base, '/api/quick-capture/profiles');
      assert.equal(read.status, 503);
      assert.equal(read.data.errorCode, 'api.errors.captureProfilesStorageInvalid');
      assert.equal((await api(ctx.base, '/api/quick-capture/profiles', 'PUT', {revision: 'any', profiles: []})).status, 503);
      const removal = await api(ctx.base, '/api/settings/categories', 'PUT', {categories: []});
      assert.equal(removal.status, 503);
      assert.equal(removal.data.errorCode, 'api.errors.captureProfilesStorageInvalid');
      assert.equal(fs.readFileSync(filename, 'utf8'), original);
      assert.equal((await api(ctx.base, '/api/quick-capture/start', 'POST', {})).status, 201);
    }
  } finally {await ctx.stop();}
});

test('account removal cleans only its profile entries, rejects corrupt sidecar cleanup without removing the account', async () => {
  const ctx = await startTestServer();
  try {
    const filename = path.join(ctx.dir, 'data', 'capture-profiles.json');
    // Use real cookie headers for the admin-only account lifecycle.
    const session = await fetch(ctx.base + '/api/auth/login', {method: 'POST', headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({username: 'admin', password: ctx.initialPassword})});
    const initialCookie = session.headers.get('set-cookie').split(';')[0];
    const changed = await fetch(ctx.base + '/api/auth/password', {method: 'POST', headers: {
      'Content-Type': 'application/json', Cookie: initialCookie},
    body: JSON.stringify({currentPassword: ctx.initialPassword, newPassword: 'Capture-Admin-Password-2026'})});
    assert.equal(changed.status, 200);
    const adminCookie = changed.headers.get('set-cookie')?.split(';')[0] || initialCookie;
    const callAdmin = async (url, method = 'GET', body) => {
      const response = await fetch(ctx.base + url, {method, headers: {
        'Content-Type': 'application/json', Cookie: adminCookie}, ...(body ? {body: JSON.stringify(body)} : {})});
      return {status: response.status, data: await response.json()};
    };
    const created = await callAdmin('/api/auth/users', 'POST', {username: 'collector', password: 'Collector-Temporary-2026'});
    assert.equal(created.status, 201);
    fs.writeFileSync(filename, JSON.stringify({schemaVersion: 1, profilesByUser: {
      guest: [sample], [created.data.id]: [invalid],
    }}));
    const before = fs.readFileSync(filename, 'utf8');
    fs.writeFileSync(filename, '{invalid');
    assert.equal((await callAdmin(`/api/auth/users/${created.data.id}`, 'DELETE')).status, 503);
    assert.equal(fs.readFileSync(filename, 'utf8'), '{invalid');
    assert.equal((await callAdmin('/api/auth/users')).data.users.some(user => user.id === created.data.id), true);
    fs.writeFileSync(filename, before);
    assert.equal((await callAdmin(`/api/auth/users/${created.data.id}`, 'DELETE')).status, 200);
    const after = JSON.parse(fs.readFileSync(filename, 'utf8'));
    assert.deepEqual(after.profilesByUser.guest, [sample]);
    assert.equal(Object.hasOwn(after.profilesByUser, created.data.id), false);
  } finally {await ctx.stop();}
});
