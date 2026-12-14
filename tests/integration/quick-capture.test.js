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

test('quick capture exposes the displayed bottle deletion validator and rejects stale photo removal', async () => {
  const ctx = await startTestServer();
  try {
    const {bottling, bottle} = (await api(ctx.base, '/api/bottlings', 'POST', {name: 'Capture delete', firstBottle: {inventoryNumber: 'DEL-1'}})).data;
    const producer = (await api(ctx.base, '/api/quick-capture/start', 'POST', {})).data;
    const receiver = (await api(ctx.base, '/api/quick-capture/join', 'POST', {code: producer.code})).data;
    assert.ok((await fetch(`${ctx.base}/api/quick-capture/items`, {
      method: 'POST', headers: {'Content-Type': 'application/json', 'X-WCM-Capture': producer.token},
      body: JSON.stringify({bottlingId: bottling.id, bottleId: bottle.id}),
    })).ok);
    const endpoint = `/api/bottles/${bottle.id}/photos`;
    const first = await api(ctx.base, endpoint, 'POST', {image});
    assert.equal(first.status, 201);
    const active = async () => (await (await fetch(`${ctx.base}/api/quick-capture`, {headers: {'X-WCM-Capture': receiver.token}})).json()).active.bottle;
    const before = await active();
    assert.match(before.deleteRevision, /^"[a-f0-9]{64}"$/);
    assert.equal(before.deleteRevision, (await api(ctx.base, `/api/bottlings/${bottling.id}`)).data.bottling.bottles[0].deleteRevision);
    const second = await api(ctx.base, endpoint, 'POST', {image});
    assert.equal(second.status, 201);
    const remove = revision => fetch(ctx.base + `${endpoint}/${first.data.id}`, {method: 'DELETE', headers: {'If-Match': revision}});
    assert.equal((await remove(before.deleteRevision)).status, 412);
    const current = await active();
    assert.deepEqual(current.photos.map(photo => photo.id), [first.data.id, second.data.id]);
    assert.notEqual(current.deleteRevision, before.deleteRevision);
    assert.equal((await remove(current.deleteRevision)).status, 200);
    assert.deepEqual((await active()).photos.map(photo => photo.id), [second.data.id]);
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

test('capture quotas isolate accounts, and authorized management revokes orphaned sessions without deleting collection data', async () => {
  const ctx = await startTestServer();
  try {
    const call = async (url, method = 'GET', body, cookie, token) => {
      const response = await fetch(ctx.base + url, {method, headers: {
        ...(body ? {'Content-Type': 'application/json'} : {}), ...(cookie ? {Cookie: cookie} : {}),
        ...(token ? {'X-WCM-Capture': token} : {}),
      }, ...(body ? {body: JSON.stringify(body)} : {})});
      return {status: response.status, data: await response.json(), cookie: response.headers.get('set-cookie')?.split(';')[0]};
    };
    const capture = '/api/quick-capture';
    const start = cookie => call(capture + '/start', 'POST', {}, cookie);

    const list = (cookie, token) => call(capture + '/sessions', 'GET', undefined, cookie, token);

    const end = (id, cookie) => call(capture + '/sessions/' + id, 'DELETE', undefined, cookie);
    const guest = [];
    for (let i = 0; i < 32; i++) {
      const result = await start();
      assert.equal(result.status, 201);
      guest.push(result.data);
    }
    assert.equal((await start()).status, 409);
    const guestList = await list(undefined, guest[0].token);
    assert.equal(guestList.data.length, 32);
    assert.equal(guestList.data.filter(row => row.current).length, 1);
    assert.ok(guestList.data.every(row => row.owner === null));
    const login = await call('/api/auth/login', 'POST', {username: 'admin', password: ctx.initialPassword});
    assert.equal((await list(login.cookie)).status, 403);
    const changed = await call('/api/auth/password', 'POST', {currentPassword: ctx.initialPassword, newPassword: 'CaptureManagementAdmin-2026'}, login.cookie);
    const admin = changed.cookie;
    assert.equal(changed.status, 200);
    const adminSession = await start(admin);
    assert.equal(adminSession.status, 201, 'full guest pool cannot block an account');
    const account = await call('/api/auth/users', 'POST', {username: 'collector', password: 'CaptureTemporary-2026'}, admin);
    assert.equal(account.status, 201);
    const userLogin = await call('/api/auth/login', 'POST', {username: 'collector', password: 'CaptureTemporary-2026'});
    const userChanged = await call('/api/auth/password', 'POST', {currentPassword: 'CaptureTemporary-2026', newPassword: 'CaptureCollector-2026'}, userLogin.cookie);
    assert.equal(userChanged.status, 200);
    const user = userChanged.cookie;
    const started = [];
    for (let i = 0; i < 4; i++) {
      const result = await start(user);
      assert.equal(result.status, 201);
      started.push(result.data);
    }
    assert.equal((await start(user)).status, 409);
    assert.equal((await start(admin)).status, 201, 'one account cannot exhaust another account quota');
    const userList = await list(user, started[0].token);
    assert.equal(userList.data.length, 4);
    assert.ok(userList.data.every(row => row.owner === 'collector'));
    const current = userList.data.find(row => row.current);
    assert.ok(current);
    const adminList = await list(admin, adminSession.data.token);
    assert.equal(adminList.data.length, 38);
    const adminId = adminList.data.find(row => row.current).id;
    assert.equal((await end(adminId, user)).status, 404);
    assert.equal((await end(current.id)).status, 404);
    assert.equal((await list()).data.length, 32);
    const disk = JSON.parse(fs.readFileSync(path.join(ctx.dir, '.wcm-quick-capture.json'), 'utf8'));
    for (const row of disk) for (const secret of [row.producer, row.receiver, row.code].filter(Boolean)) assert.ok(!JSON.stringify(adminList.data).includes(secret));
    for (const row of [...started, ...guest, adminSession.data]) for (const secret of [row.token, row.code]) assert.ok(!JSON.stringify(adminList.data).includes(secret));
    const paired = await call(capture + '/join', 'POST', {code: started[0].code, name: 'Test phone'}, user);
    assert.equal(paired.status, 200);
    const bottle = await call('/api/bottlings', 'POST', {name: 'Preserved bottle', firstBottle: {inventoryNumber: '0001'}}, user);
    assert.equal(bottle.status, 201);
    assert.equal((await call(capture + '/items', 'POST', {bottlingId: bottle.data.bottling.id, bottleId: bottle.data.bottle.id}, user, started[0].token)).status, 200);
    assert.equal((await call(`/api/bottles/${bottle.data.bottle.id}/photos`, 'POST', {image}, user)).status, 201);
    const queued = (await list(admin)).data.find(row => row.id === current.id);
    assert.equal(queued.pending, 1);
    assert.equal(queued.device.name, 'Test phone');
    assert.equal((await end(current.id, admin)).status, 200);
    for (const token of [started[0].token, paired.data.token]) assert.equal((await call(capture, 'GET', undefined, user, token)).status, 404);
    const detail = await call(`/api/bottlings/${bottle.data.bottling.id}`, 'GET', undefined, user);
    assert.equal(detail.data.bottling.bottles[0].photos.length, 1);
    assert.equal((await end(userList.data.find(row => !row.current).id, user)).status, 200);
    assert.equal((await start(user)).status, 201);
    // Legacy persisted sessions without a public ID remain usable and manageable across restart.
    const file = path.join(ctx.dir, '.wcm-quick-capture.json');
    await ctx.restart(() => {
      const data = JSON.parse(fs.readFileSync(file, 'utf8'));
      for (const row of data) delete row.id;
      fs.writeFileSync(file, JSON.stringify(data));
    });
    const legacy = await list(undefined, guest[0].token);
    assert.equal(legacy.data.length, 32);
    const legacyId = legacy.data.find(row => row.current).id;
    await ctx.restart();
    assert.equal((await list(undefined, guest[0].token)).data.find(row => row.current).id, legacyId);
    assert.equal((await end(legacyId)).status, 200);
    assert.equal((await start()).status, 201);
    const adminAgain = (await call('/api/auth/login', 'POST', {username: 'admin', password: 'CaptureManagementAdmin-2026'})).cookie;
    assert.equal((await call('/api/auth/config', 'PATCH', {required: true}, adminAgain)).status, 200);
    assert.equal((await list()).status, 401);
    assert.equal((await end(adminId)).status, 401);
    assert.equal((await call('/api/auth/users/' + account.data.id, 'DELETE', undefined, adminAgain)).status, 200);
    assert.ok((await list(adminAgain)).data.every(row => row.owner !== 'collector'));
    assert.ok(JSON.parse(fs.readFileSync(file, 'utf8')).every(row => row.owner !== account.data.id));
  } finally {await ctx.stop();}
});
