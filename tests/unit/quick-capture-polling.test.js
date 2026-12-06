import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

// Exercise the real authorization gate AND the service's account lookup with a controlled clock.
// A successful heartbeat in either layer must not renew the application login.
test('quick capture heartbeats authenticate without extending inactivity; explicit mutations still renew it', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wcm-capture-poll-'));
  t.after(() => fs.rmSync(root, {recursive: true, force: true}));
  process.env.WHISKY_DATA_DIR = root;
  const account = {id: 'admin-id', username: 'admin', role: 'admin', mustChangePassword: false,
    salt: '0'.repeat(32), passwordHash: '1'.repeat(128)};
  const userFile = path.join(root, 'data', 'user.json');
  fs.mkdirSync(path.dirname(userFile));
  fs.writeFileSync(userFile, JSON.stringify({schemaVersion: 1, loginRequired: true, users: [account]}));
  t.mock.method(crypto, 'scrypt', (...args) => args.at(-1)(null, Buffer.from(account.passwordHash, 'hex')));
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const auth = await import('../../server/services/auth.js');
  const capture = await import('../../server/services/quick-capture.js');
  const collection = await import('../../server/storage/collection-store.js');
  const {createBottling} = await import('../../server/services/bottlings.js');
  auth.initializeAuth();
  collection.initialize();
  const hour = 3600000;
  async function login() {
    const request = {method: 'POST', headers: {}, socket: {remoteAddress: '127.0.0.1'}};
    await auth.login(request, {username: 'admin', password: 'valid-password'}, {
      setHeader: (_name, value) => {request.headers.cookie = value.split(';')[0];},
    });
    return request;
  }

  function poll(request, suffix = '/status') {
    request.method = 'GET';
    auth.authorizeRequest(request, new URL(`http://localhost/api/quick-capture${suffix}`));
    return suffix ? capture.readCaptureStatus(request) : capture.readCapture(request);
  }
  const producer = await login();
  const started = capture.startCapture(producer);
  producer.headers['x-wcm-capture'] = started.token;
  const receiver = await login();
  receiver.headers['x-wcm-capture'] = capture.joinCapture(receiver, started.code).token;
  const initial = now;
  for (const offset of [hour, 2 * hour - 1]) {
    now = initial + offset;
    assert.equal(poll(producer).paired, true);
    assert.equal(poll(receiver, '').device.online, true, 'full queue is also a peer heartbeat');
    assert.equal(poll(producer, '').device.online, true);
    assert.equal(poll(receiver).paired, true);
  }
  now = initial + 2 * hour;
  for (const request of [producer, receiver]) {
    assert.throws(() => poll(request), {status: 401});
    assert.throws(() => poll(request, ''), {status: 401});
  }
  const fresh = await login();
  fresh.headers['x-wcm-capture'] = started.token;
  const created = await createBottling({name: 'Polling fixture', firstBottle: {inventoryNumber: '0001'}});
  now += 2 * hour - 1;
  fresh.method = 'POST';
  auth.authorizeRequest(fresh, new URL('http://localhost/api/quick-capture/items'));
  capture.enqueueCapture(fresh, {bottlingId: created.bottling.id, bottleId: created.bottle.id});
  now += 2 * hour - 1;
  assert.equal(poll(fresh).pending, 1, 'a real queue mutation renews the idle deadline');
  now++;
  assert.throws(() => poll(fresh), {status: 401});

  // In optional-login installations the gate itself does not look up a session;
  // the service must still avoid touching the login timestamp.
  fs.writeFileSync(userFile, JSON.stringify({schemaVersion: 1, loginRequired: false, users: [account]}));
  const optional = await login();
  optional.headers['x-wcm-capture'] = started.token;
  now += 2 * hour - 1;
  assert.equal(poll(optional).pending, 1);
  assert.equal(poll(optional, '').items.length, 1);
  now++;
  assert.throws(() => poll(optional), {status: 404}, 'expired account must not inherit its capture session as guest');

  // Interactive activity still cannot extend the original absolute lifetime.
  fs.writeFileSync(userFile, JSON.stringify({schemaVersion: 1, loginRequired: true, users: [account]}));
  const absolute = await login();
  absolute.headers['x-wcm-capture'] = started.token;
  for (let i = 0; i < 11; i++) {
    now += hour;
    absolute.method = 'POST';
    auth.authorizeRequest(absolute, new URL('http://localhost/api/quick-capture/items'));
    capture.enqueueCapture(absolute, {bottlingId: created.bottling.id, bottleId: created.bottle.id});
  }
  now += hour;
  assert.throws(() => poll(absolute), {status: 401}, 'absolute expiry remains twelve hours');
});
