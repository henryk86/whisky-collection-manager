import test from 'node:test';
import assert from 'node:assert/strict';
import {captureFixture, captureCode, captureOrigin, supportsCapture, seedDeclaredVisualFixtures, visualFeatureFixtures, visualResponses} from '../../scripts/visual-extended-fixtures.js';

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
  const completed = captureFixture('producer-completed', fixture).snapshot;
  assert.equal(completed.items.length, 0);
  assert.deepEqual(completed.completedItems, fixture.items);
  assert.equal(completed.completed, 2);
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

test('visual fixtures are selected from the checkout catalog, not by base/head exceptions', async () => {
  const calls = [];
  const providers = {
    categories: async () => {calls.push('categories');},
    valuations: async () => {calls.push('valuations');},
  };
  const oldCatalog = [{name: 'collection'}];
  const newCatalog = [
    ...oldCatalog,
    {name: 'category-edit', fixtureFeatures: ['categories']},
    {name: 'category-list', fixtureFeatures: ['categories']},
    {name: 'valuation', fixtureFeatures: ['valuations']},
  ];
  await seedDeclaredVisualFixtures(oldCatalog, providers);
  assert.deepEqual(calls, [], 'new endpoints must not be requested by old BASE catalogs');
  const seeded = new Set();
  await seedDeclaredVisualFixtures(newCatalog, providers, seeded);
  await seedDeclaredVisualFixtures(newCatalog, providers, seeded);
  assert.deepEqual(calls, ['categories', 'valuations'], 'each required fixture runs exactly once per server');
  await seedDeclaredVisualFixtures(newCatalog, providers);
  assert.deepEqual(calls, ['categories', 'valuations', 'categories', 'valuations'], 'new server receives new fixtures');
  await assert.rejects(seedDeclaredVisualFixtures([{name: 'new-feature', fixtureFeatures: ['not-registered']}], providers), /No visual fixture provider registered/);
  await assert.rejects(seedDeclaredVisualFixtures([{name: 'broken', fixtureFeatures: ['categories']}], {categories: async () => {throw new Error('HTTP 404');}}), /Visual fixture categories failed: HTTP 404/);
  await assert.rejects(seedDeclaredVisualFixtures([{name: 'invalid', fixtureFeatures: ['']}], providers), /Invalid fixture feature/);
});

test('current categories provider requires the real API to succeed', async () => {
  assert.equal(typeof visualFeatureFixtures('http://localhost')['custom-categories'], 'function');
});
