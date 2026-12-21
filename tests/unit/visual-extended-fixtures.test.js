import test from 'node:test';
import assert from 'node:assert/strict';
import {captureFixture, captureCode, captureOrigin, supportsCapture, categoryFixtureAccepted, visualResponses} from '../../scripts/visual-extended-fixtures.js';

const fixture = {items: [{bottleId: 'one'}, {bottleId: 'two'}], active: {name: 'With photo'}, emptyActive: {name: 'Without photo'}, backupProfileId: 'profile', archiveName: 'archive.zip', dashboard: {profiles: [{id: 'profile'}]}};

test('pairing fixture has stable QR credentials, distinct device states and correct pending counts', () => {
  assert.equal(captureOrigin, 'http://wcm.visual.test');
  assert.equal(captureFixture('producer-waiting', fixture).connection.code, captureCode);
  const waiting = captureFixture('producer-waiting', fixture).snapshot;
  assert.equal(waiting.paired, false);
  assert.equal(waiting.device, null);
  const online = captureFixture('producer-online', fixture).snapshot;
  const offline = captureFixture('producer-offline', fixture).snapshot;
  assert.equal(online.device.online, true);
  assert.equal(offline.device.online, false);
  assert.equal(online.items.length, 2);
  assert.equal(captureFixture('receiver-waiting', fixture).snapshot.active, null);
  assert.equal(captureFixture('receiver-active', fixture).snapshot.active, fixture.active);
  assert.equal(captureFixture('receiver-empty', fixture).snapshot.active, fixture.emptyActive);
  assert.deepEqual(captureFixture('producer-online', fixture), captureFixture('producer-online', fixture));
});

test('fixture responses are limited to explicitly declared routes and isolated per capture target', () => {
  const status = visualResponses({captureState: 'producer-online'}, fixture);
  assert.equal(status.respond('/api/quick-capture/status', 'GET').body.pending, 2);
  assert.equal(status.respond('/api/quick-capture', 'POST'), null);
  assert.equal(status.respond('/api/bottlings', 'GET'), null);
  const upload = visualResponses({responseCase: 'photo-hold'}, fixture);
  assert.deepEqual(upload.respond('/api/bottles/one/photos', 'POST'), {hold: true});
  assert.equal(upload.respond('/api/bottles/one/photos', 'GET'), null);
  const manual = visualResponses({responseCase: 'backup-manual-hold'}, fixture);
  assert.equal(manual.respond('/api/backups', 'GET').body.passwordConfigured, true);
  assert.deepEqual(manual.respond('/api/export/zip/jobs', 'POST'), {hold: true});
  assert.equal(manual.respond('/api/export/zip/jobs', 'GET'), null);
  const prepare = visualResponses({responseCase: 'backup-prepare'}, fixture);
  assert.equal(prepare.respond('/api/backups/profile/prepare', 'POST').status, 202);
  assert.equal(prepare.respond('/api/backups', 'GET').body.jobs[0].id, 'visual-prepare');
  assert.notEqual(visualResponses({responseCase: 'backup-prepare'}, fixture).respond('/api/backups', 'GET').body.jobs[0].id, 'visual-prepare');
});

test('pairing capability probe accepts only exact known endpoint outcomes', async () => {
  const request = (status, errorCode) => async (url, options) => {
    assert.equal(url, 'http://localhost/api/quick-capture/status');
    assert.equal(options.headers['X-WCM-Capture'], '0'.repeat(32));
    return new Response(JSON.stringify({errorCode}), {status});
  };
  assert.equal(await supportsCapture('http://localhost', '/status', request(404, 'api.errors.apiEndpointNotFound')), false);
  assert.equal(await supportsCapture('http://localhost', '/status', request(404, 'api.errors.quickCaptureUnavailable')), true);
  await assert.rejects(supportsCapture('http://localhost', '/status', request(401, 'api.errors.apiEndpointNotFound')), /Unexpected visual capture probe/);
  await assert.rejects(supportsCapture('http://localhost', '/status', request(404, 'api.errors.unknown')), /Unexpected visual capture probe/);
});

test('visual categories are required on head but optional only for an older base endpoint', () => {
  const supported = {status: 200, data: {categories: []}};
  const absent = {status: 404, data: {errorCode: 'api.errors.apiEndpointNotFound'}};
  assert.equal(categoryFixtureAccepted(supported, false), true);
  assert.equal(categoryFixtureAccepted(supported, true), true);
  assert.equal(categoryFixtureAccepted(absent, true), false);
  assert.throws(() => categoryFixtureAccepted(absent, false), /Extended visual fixture/);
  assert.throws(() => categoryFixtureAccepted({status: 404, data: {errorCode: 'api.errors.customCategoryUnknown'}}, true), /Extended visual fixture/);
  assert.throws(() => categoryFixtureAccepted({status: 500, data: {error: 'broken'}}, true), /Extended visual fixture/);
});
