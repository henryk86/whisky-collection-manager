import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {startTestServer, requestJson as api} from '../helpers/server.js';

// A valid, tiny original image is enough to verify the physical bottle association.
const image = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAYAAADED76LAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAEklEQVR4nGM40WP0Hx9mGBkKACGFoUGE0QVRAAAAAElFTkSuQmCC';

test('quick capture pairs devices, retains the exact FIFO bottle and survives a restart', async () => {
  const ctx = await startTestServer();
  try {
    const call = async (suffix = '', method = 'GET', body, token, cookie) => {
      const response = await fetch(`${ctx.base}/api/quick-capture${suffix}`, {
        method, headers: {...(body ? {'Content-Type': 'application/json'} : {}),
          ...(token ? {'X-WCM-Capture': token} : {}), ...(cookie ? {Cookie: cookie} : {})},
        ...(body ? {body: JSON.stringify(body)} : {}),
      });
      return {status: response.status, data: await response.json()};
    };
    const first = await api(ctx.base, '/api/bottlings', 'POST', {name: 'Same bottling', subtitle: 'Release subtitle', firstBottle: {inventoryNumber: '0001'}});
    assert.equal(first.status, 201);
    const bottlingId = first.data.bottling.id, a = first.data.bottle.id;
    const second = await api(ctx.base, '/api/bottles', 'POST', {bottlingId, inventoryNumber: '0002'});
    assert.equal(second.status, 201);
    const b = second.data.id;
    const started = await call('/start', 'POST', {});
    assert.equal(started.status, 201);
    const {token: producer, code} = started.data;
    assert.equal((await call()).status, 404);
    assert.equal((await call('/status')).status, 404);
    assert.deepEqual((await call('/status', 'GET', undefined, producer)).data,
      {role: 'producer', paired: false, device: null, pending: 0});
    assert.equal((await call('/join', 'POST', {code: '0000000000000000'})).status, 404);
    const joined = await call('/join', 'POST', {code, name: '  My iPhone  ', type: 'iphone', browser: 'Safari'});
    assert.equal(joined.status, 200);
    const receiver = joined.data.token;
    const status = (await call('', 'GET', undefined, producer)).data;
    assert.equal(status.device.name, 'My iPhone');
    assert.equal(status.device.type, 'iphone');
    assert.equal(status.device.browser, 'Safari');
    assert.equal(status.device.online, true);
    assert.ok(status.device.lastSeen > 0);
    assert.deepEqual((await call('/status', 'GET', undefined, producer)).data,
      {role: 'producer', paired: true, device: {name: 'My iPhone', type: 'iphone', online: true}, pending: 0});
    assert.deepEqual((await call('/status', 'GET', undefined, receiver)).data,
      {role: 'receiver', paired: true, device: {name: '', type: 'computer', online: true}, pending: 0});
    assert.equal((await call('/receiver', 'PATCH', {name: 'Not allowed'}, producer)).status, 404);
    assert.equal((await call('/receiver', 'PATCH', {name: 'Personal phone', type: 'iphone', browser: 'Safari'}, receiver)).status, 200);
    assert.equal((await call('', 'GET', undefined, producer)).data.device.name, 'Personal phone');
    const enqueue = bottleId => call('/items', 'POST', {bottlingId, bottleId}, producer);
    assert.equal((await call('/items', 'POST', {bottlingId, bottleId: a}, receiver)).status, 404);
    assert.equal((await enqueue('missing')).status, 404);
    assert.equal((await enqueue(a)).status, 200);
    assert.equal((await enqueue(a)).data.items.length, 1);
    assert.equal((await enqueue(b)).data.items.length, 2);
    assert.equal((await call('/status', 'GET', undefined, producer)).data.pending, 2);
    assert.equal((await call('/status', 'GET', undefined, receiver)).data.pending, 2);
    let next = await call('', 'GET', undefined, receiver);
    assert.equal(next.status, 200);
    assert.equal(next.data.active.bottle.id, a);
    assert.equal(next.data.active.bottle.inventoryNumber, '0001');
    assert.equal(next.data.active.name, 'Same bottling');
    assert.equal(next.data.active.subtitle, 'Release subtitle');
    assert.equal((await call('/complete', 'POST', {bottleId: b}, receiver)).status, 409);
    assert.equal((await call('/complete', 'POST', {bottleId: a}, producer)).status, 404);
    assert.equal((await call('', 'DELETE', undefined, receiver)).status, 404);
    assert.equal((await call('', 'GET', undefined, producer)).data.paired, true);
    assert.equal((await call('/receiver', 'DELETE', undefined, receiver)).status, 200);
    const disconnected = await call('', 'GET', undefined, producer);
    assert.equal(disconnected.data.paired, false);
    assert.equal(disconnected.data.device, null);
    assert.deepEqual((await call('/status', 'GET', undefined, producer)).data,
      {role: 'producer', paired: false, device: null, pending: 2});
    assert.equal((await call('/status', 'GET', undefined, receiver)).status, 404);
    assert.deepEqual(disconnected.data.items.map(item => item.bottleId), [a, b]);
    assert.equal((await call('', 'GET', undefined, receiver)).status, 404);
    assert.equal((await call('/complete', 'POST', {bottleId: a}, receiver)).status, 404);
    await ctx.restart();
    assert.equal((await call('', 'GET', undefined, producer)).data.paired, false);
    const rejoined = await call('/join', 'POST', {code, name: 'Personal phone', type: 'iphone', browser: 'Safari'});
    assert.equal(rejoined.status, 200);
    const replacement = rejoined.data.token;
    assert.equal((await call('/receiver', 'DELETE', undefined, receiver)).status, 404);
    assert.equal((await call('', 'GET', undefined, producer)).data.paired, true);
    assert.equal((await call('', 'GET', undefined, replacement)).data.active.bottle.id, a);
    const disk = fs.readFileSync(path.join(ctx.dir, '.wcm-quick-capture.json'), 'utf8');
    for (const secret of [producer, receiver, replacement, code]) assert.ok(!disk.includes(secret));
    await ctx.restart();
    // After a restart the receiver's status observes the producer as offline until its next heartbeat.
    assert.equal((await call('/status', 'GET', undefined, replacement)).data.device.online, false);
    await ctx.restart();
    const offline = (await call('', 'GET', undefined, producer)).data;
    assert.equal(offline.paired, true);
    assert.equal(offline.device.name, 'Personal phone');
    assert.equal(offline.device.online, false);
    assert.equal(offline.device.lastSeen, null);
    next = await call('', 'GET', undefined, replacement);
    assert.equal((await call('', 'GET', undefined, producer)).data.device.online, true);
    assert.equal(next.data.active.bottle.id, a);
    const photo = await api(ctx.base, `/api/bottles/${a}/photos`, 'POST', {image});
    assert.equal(photo.status, 201);
    next = await call('', 'GET', undefined, replacement);
    assert.equal(next.data.active.bottle.photos[0].id, photo.data.id);
    next = await call('/complete', 'POST', {bottleId: a}, replacement);
    assert.equal(next.status, 200);
    assert.equal(next.data.active.bottle.id, b);
    assert.deepEqual(next.data.active.bottle.photos, []);
    assert.equal(next.data.completed, 1);
    assert.equal((await call('/status', 'GET', undefined, producer)).data.pending, 1);
    assert.equal((await call('/status', 'GET', undefined, replacement)).data.device.online, true);
    assert.equal((await call('/complete', 'POST', {bottleId: a}, replacement)).data.active.bottle.id, b);
    assert.equal((await enqueue(a)).data.items.length, 1);
    assert.equal((await call('/complete', 'POST', {bottleId: b}, replacement)).data.active, null);
    assert.equal((await call('/receiver', 'DELETE', undefined, producer)).status, 200);
    assert.equal((await call('', 'GET', undefined, replacement)).status, 404);
    assert.equal((await call('', 'GET', undefined, producer)).data.paired, false);
    assert.equal((await call('', 'GET', undefined, producer)).data.completed, 2);
    assert.equal((await call('', 'DELETE', undefined, producer)).status, 200);
    assert.equal((await call('/status', 'GET', undefined, producer)).status, 404);
    assert.equal((await call('', 'GET', undefined, replacement)).status, 404);
    const detail = await api(ctx.base, `/api/bottlings/${bottlingId}`);
    assert.equal(detail.status, 200);
    assert.equal(detail.data.bottling.bottles.length, 2);
    assert.equal(detail.data.bottling.bottles.find(bottle => bottle.id === a).photos[0].id, photo.data.id);
  } finally {await ctx.stop();}
});

test('capture credentials never replace application login or cross account boundaries', async () => {
  const ctx = await startTestServer();
  try {
    const call = async (url, method = 'GET', body, cookie, token) => {
      const response = await fetch(ctx.base + url, {method, headers: {
        ...(body ? {'Content-Type': 'application/json'} : {}), ...(cookie ? {Cookie: cookie} : {}),
        ...(token ? {'X-WCM-Capture': token} : {}),
      }, ...(body ? {body: JSON.stringify(body)} : {})});
      return {status: response.status, data: await response.json(), cookie: response.headers.get('set-cookie')?.split(';')[0]};
    };
    const guest = await call('/api/quick-capture/start', 'POST', {});
    assert.equal(guest.status, 201);
    const login = await call('/api/auth/login', 'POST', {username: 'admin', password: ctx.initialPassword});
    assert.equal(login.status, 200);
    assert.equal((await call('/api/quick-capture/start', 'POST', {}, login.cookie)).status, 403);
    const password = 'CaptureTest-StrongPassword-2026';
    const changed = await call('/api/auth/password', 'POST', {currentPassword: ctx.initialPassword, newPassword: password}, login.cookie);
    assert.equal(changed.status, 200);
    const cookie = changed.cookie;
    assert.equal((await call('/api/quick-capture/join', 'POST', {code: guest.data.code}, cookie)).status, 404);
    const producer = await call('/api/quick-capture/start', 'POST', {}, cookie);
    assert.equal(producer.status, 201);
    assert.equal((await call('/api/quick-capture/join', 'POST', {code: producer.data.code})).status, 404);
    assert.equal((await call('/api/auth/config', 'PATCH', {required: true}, cookie)).status, 200);
    assert.equal((await call('/api/quick-capture', 'GET', undefined, undefined, producer.data.token)).status, 401);
    assert.equal((await call('/api/quick-capture/status', 'GET', undefined, undefined, producer.data.token)).status, 401);
    assert.equal((await call('/api/quick-capture/status', 'GET', undefined, cookie, guest.data.token)).status, 404);
    const phone = await call('/api/auth/login', 'POST', {username: 'admin', password});
    assert.equal(phone.status, 200);
    const paired = await call('/api/quick-capture/join', 'POST', {code: producer.data.code}, phone.cookie);
    assert.equal(paired.status, 200);
    assert.equal((await call('/api/quick-capture', 'GET', undefined, phone.cookie, paired.data.token)).status, 200);
    const replacement = await call('/api/quick-capture/join', 'POST', {code: producer.data.code}, phone.cookie);
    assert.equal(replacement.status, 200);
    assert.equal((await call('/api/quick-capture', 'GET', undefined, phone.cookie, paired.data.token)).status, 404);
    assert.equal((await call('/api/quick-capture/status', 'GET', undefined, phone.cookie, paired.data.token)).status, 404);
  } finally {await ctx.stop();}
});
