import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {startTestServer, requestJson as api} from '../helpers/server.js';
import {parseCaptureProfileStore, classifyCaptureProfiles, validateCaptureProfileRestore} from '../../server/storage/capture-profile-store.js';
import {validatePreview} from '../../server/storage/restore-validation.js';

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

test('profile restore preflight rejects malformed and unknown-field sidecars; legacy missing sidecar remains valid', async () => {
  const ctx = await startTestServer();
  try {
    const filename = path.join(ctx.dir, 'data', 'capture-profiles.json');
    assert.doesNotThrow(() => validatePreview(ctx.dir));
    fs.writeFileSync(filename, JSON.stringify({guest: [sample]}));
    assert.doesNotThrow(() => validatePreview(ctx.dir));
    fs.writeFileSync(filename, JSON.stringify({schemaVersion: 1, profilesByUser: {guest: [sample]}}));
    assert.doesNotThrow(() => validatePreview(ctx.dir));
    for (const broken of ['{', JSON.stringify({guest: [sample, invalid]}),
      JSON.stringify({schemaVersion: 999, profilesByUser: {guest: []}})]) {
      fs.writeFileSync(filename, broken);
      assert.throws(() => validateCaptureProfileRestore(filename));
      assert.throws(() => validatePreview(ctx.dir), {status: 400, code: 'api.errors.invalidRestoreCaptureProfiles'});
      assert.equal(fs.readFileSync(filename, 'utf8'), broken, 'restore preview must leave original bytes unchanged');
    }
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

test('unreadable sidecar blocks profile mutations without disabling standard capture or rewriting the damaged file', async () => {
  const ctx = await startTestServer();
  try {
    const filename = path.join(ctx.dir, 'data', 'capture-profiles.json');
    for (const original of ['{broken', JSON.stringify({schemaVersion: 50, profilesByUser: {guest: []}})]) {
      fs.writeFileSync(filename, original);
      const read = await api(ctx.base, '/api/quick-capture/profiles');
      assert.equal(read.status, 503);
      assert.equal(read.data.errorCode, 'api.errors.captureProfilesStorageInvalid');
      assert.equal((await api(ctx.base, '/api/quick-capture/profiles', 'PUT', {revision: 'any', profiles: []})).status, 503);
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
    assert.equal((await callAdmin(`/api/auth/users/${created.data.id}`, 'DELETE')).status, 500);
    assert.equal(fs.readFileSync(filename, 'utf8'), '{invalid');
    assert.equal((await callAdmin('/api/auth/users')).data.users.some(user => user.id === created.data.id), true);
    fs.writeFileSync(filename, before);
    assert.equal((await callAdmin(`/api/auth/users/${created.data.id}`, 'DELETE')).status, 200);
    const after = JSON.parse(fs.readFileSync(filename, 'utf8'));
    assert.deepEqual(after.profilesByUser.guest, [sample]);
    assert.equal(Object.hasOwn(after.profilesByUser, created.data.id), false);
  } finally {await ctx.stop();}
});
