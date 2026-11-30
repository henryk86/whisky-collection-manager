import assert from 'node:assert/strict';

// Two real accounts; setup is deliberately separate from browser sessions.
export async function accounts(base, initialPassword) {
  assert.ok(initialPassword, 'isolated server must provide its one-time password');
  async function call(url, method, data, cookie) {
    const response = await fetch(base + url, {method, headers: {...(cookie ? {Cookie: cookie} : {}), ...(data ? {'Content-Type': 'application/json'} : {})}, ...(data ? {body: JSON.stringify(data)} : {})});
    const result = await response.json();
    assert.equal(response.status, url === '/api/auth/users' ? 201 : 200, url);
    return {result, cookie: response.headers.get('set-cookie')?.split(';')[0]};
  }
  const adminPassword = 'Quality-Admin-2026-unique';
  const userPassword = 'Quality-Collector-2026-unique';
  const first = await call('/api/auth/login', 'POST', {username: 'admin', password: initialPassword});
  const admin = await call('/api/auth/password', 'POST', {currentPassword: initialPassword, newPassword: adminPassword}, first.cookie);
  const temp = 'Quality-Temporary-2026-unique';
  await call('/api/auth/users', 'POST', {username: 'collector', password: temp}, admin.cookie);
  const initialUser = await call('/api/auth/login', 'POST', {username: 'collector', password: temp});
  const collector = await call('/api/auth/password', 'POST', {currentPassword: temp, newPassword: userPassword}, initialUser.cookie);
  await call('/api/auth/config', 'PATCH', {required: true}, admin.cookie);
  return {admin: admin.cookie, collector: collector.cookie, adminPassword, userPassword};
}

export async function json(base, url, method = 'GET', body, headers = {}) {
  const response = await fetch(base + url, {method, headers: {...headers, ...(body ? {'Content-Type': 'application/json'} : {})}, ...(body ? {body: JSON.stringify(body)} : {})});
  return {status: response.status, data: await response.json()};
}

export async function warehouseFixture(call) {
  const room = await call('/api/warehouse/rooms', 'POST', {name: 'Quality room', width: 5, height: 4});
  assert.equal(room.status, 201);
  const cabinet = await call(`/api/warehouse/rooms/${room.data.id}/furniture`, 'POST', {name: 'Quality cabinet', type: 'regal', x: .2, y: .2, width: 1, depth: .5, rotation: 0, itemHeight: 2});
  assert.equal(cabinet.status, 201);
  const shelves = [];
  for (const name of ['Source', 'Destination', 'Alternative']) {
    const shelf = await call(`/api/warehouse/furniture/${cabinet.data.id}/shelves`, 'POST', {name, capacity: 2});
    assert.equal(shelf.status, 201);
    shelves.push(shelf.data);
  }
  return {room: room.data, cabinet: cabinet.data, shelves};
}

// Reproducible, dependency-free 32-bit generator; every failure identifies a seed.
export function seeded(seed) {
  let value = seed >>> 0;
  return max => {
    value = (Math.imul(value, 1664525) + 1013904223) >>> 0;
    return value % max;
  };
}
