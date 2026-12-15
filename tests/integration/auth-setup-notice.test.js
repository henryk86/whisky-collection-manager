import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {startTestServer} from '../helpers/server.js';

test('first-run activation persists before password change and survives server restart', async () => {
  const server = await startTestServer({initialSetupNotice: true});
  try {
    const password = server.initialPassword;
    assert.ok(password);
    const call = async (url, method = 'GET', body, cookie) => {
      const response = await fetch(server.base + url, {
        method,
        headers: {...(body ? {'Content-Type': 'application/json'} : {}), ...(cookie ? {Cookie: cookie} : {})},
        ...(body ? {body: JSON.stringify(body)} : {}),
      });
      return {status: response.status, data: await response.json(), cookie: response.headers.get('set-cookie')?.split(';')[0]};
    };
    const initial = await call('/api/auth/session');
    const setupNoticeId = initial.data.setupNoticeId;
    assert.ok(setupNoticeId);
    assert.equal(initial.data.required, false);
    const denied = await call('/api/auth/login', 'POST', {username: 'admin', password: 'wrong-password', setupNoticeId});
    assert.equal(denied.status, 401);
    assert.equal(denied.cookie, undefined);
    assert.equal((await call('/api/auth/session')).data.required, false);
    const activation = await call('/api/auth/login', 'POST', {username: 'admin', password, setupNoticeId});
    assert.equal(activation.status, 200);
    assert.equal(activation.data.required, true);
    assert.equal(activation.data.user.mustChangePassword, true);
    assert.equal(activation.data.canManageUsers, false);
    assert.ok(activation.cookie);
    const stale = await call('/api/auth/login', 'POST', {username: 'admin', password, setupNoticeId});
    assert.equal(stale.status, 409);
    assert.equal(stale.data.errorCode, 'api.errors.setupStateChanged');
    assert.equal(stale.cookie, undefined);
    const staleDismiss = await call('/api/auth/setup-dismiss', 'POST', {setupNoticeId, required: false});
    assert.equal(staleDismiss.status, 200);
    assert.equal(staleDismiss.data.required, true);
    assert.equal(staleDismiss.data.user, null);
    assert.equal((await call('/api/collection')).status, 401);
    assert.equal((await call('/api/collection', 'GET', undefined, activation.cookie)).status, 403);
    await server.restart();
    const restarted = await call('/api/auth/session', 'GET', undefined, activation.cookie);
    assert.equal(restarted.data.required, true);
    assert.equal(restarted.data.user, null);
    assert.equal(restarted.data.setupNoticeId, undefined);
    assert.equal((await call('/api/collection')).status, 401);
    const resumed = await call('/api/auth/login', 'POST', {username: 'admin', password});
    assert.equal(resumed.status, 200);
    assert.equal(resumed.data.user.mustChangePassword, true);
    const changed = await call('/api/auth/password', 'POST', {currentPassword: password, newPassword: 'Bourbon-Cask-2026!'}, resumed.cookie);
    assert.equal(changed.status, 200);
    assert.equal(changed.data.required, true);
    assert.equal(changed.data.user.mustChangePassword, false);
    assert.equal(changed.data.canManageUsers, true);
    assert.notEqual(changed.cookie, resumed.cookie);
    assert.equal((await call('/api/collection', 'GET', undefined, changed.cookie)).status, 200);
    const staleAfterChange = await call('/api/auth/login', 'POST', {username: 'admin', password, setupNoticeId});
    assert.equal(staleAfterChange.status, 409);
    assert.equal(staleAfterChange.cookie, undefined);
    assert.equal((await call('/api/collection', 'GET', undefined, resumed.cookie)).status, 401);
    assert.equal((await call('/api/collection')).status, 401);
  } finally {
    await server.stop();
  }
});


test('first-run dismissal is installation-wide, idempotent and cannot change login settings', async () => {
  const server = await startTestServer({initialSetupNotice: true});
  try {
    const file = path.join(server.dir, 'data', 'user.json');
    const initial = JSON.parse(fs.readFileSync(file, 'utf8'));
    const setupNoticeId = initial.setupNoticeId;
    const call = async (url, body, headers = {}) => {
      const response = await fetch(server.base + url, body === undefined ? {} : {
        method: 'POST', headers: {'Content-Type': 'application/json', ...headers}, body: JSON.stringify(body),
      });
      return {status: response.status, data: await response.json()};
    };
    assert.ok(setupNoticeId);
    assert.equal((await call('/api/auth/session')).data.setupNoticeId, setupNoticeId);
    assert.equal((await call('/api/auth/setup-dismiss', {setupNoticeId}, {Origin: 'https://foreign.example'})).status, 403);
    for (const body of [{}, {setupNoticeId: 'stale-id'}, {setupNoticeId: true}]) {
      const result = await call('/api/auth/setup-dismiss', body);
      assert.equal(result.status, 200);
      assert.equal(result.data.setupNoticeId, setupNoticeId);
    }
    assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), initial);
    const expected = {required: false, user: null, canManageUsers: false};
    const results = await Promise.all([1, 2].map(() => call('/api/auth/setup-dismiss', {
      setupNoticeId, required: true, loginRequired: true, users: [],
    })));
    for (const result of results) assert.deepEqual(result, {status: 200, data: expected});
    delete initial.setupNoticeId;
    assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), initial);
    assert.deepEqual((await call('/api/auth/session')).data, expected);
    assert.equal((await call('/api/collection')).status, 200);
    const staleActivation = await call('/api/auth/login', {username: 'admin', password: server.initialPassword, setupNoticeId});
    assert.equal(staleActivation.status, 409);
    assert.equal(staleActivation.data.errorCode, 'api.errors.setupStateChanged');
    await server.restart();
    assert.deepEqual((await call('/api/auth/session')).data, expected);
    assert.deepEqual((await call('/api/auth/setup-dismiss', {setupNoticeId})).data, expected);
    assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), initial);
  } finally {
    await server.stop();
  }
});


test('setup conflicts preserve existing failures and cannot bypass an active login limit', async () => {
  const server = await startTestServer({initialSetupNotice: true});
  try {
    const call = async (url, body) => {
      const response = await fetch(server.base + url, body === undefined ? {} : {
        method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body),
      });
      return {status: response.status, data: await response.json(), cookie: response.headers.get('set-cookie'), retryAfter: response.headers.get('retry-after')};
    };
    const {setupNoticeId} = (await call('/api/auth/session')).data;
    const password = server.initialPassword;
    const login = body => call('/api/auth/login', {username: 'admin', password, ...body});
    const foreign = await login({setupNoticeId: '00000000-0000-4000-8000-000000000001'});
    assert.equal(foreign.status, 409);
    assert.equal(foreign.data.errorCode, 'api.errors.setupStateChanged');
    assert.equal(foreign.cookie, null);
    assert.equal((await login({setupNoticeId: 'malformed'})).status, 401);
    for (let index = 0; index < 3; index++) {
      assert.equal((await login({setupNoticeId, password: 'wrong-password'})).status, 401);
    }
    assert.equal((await call('/api/auth/setup-dismiss', {setupNoticeId})).status, 200);
    for (let index = 0; index < 6; index++) {
      const stale = await login({setupNoticeId});
      assert.equal(stale.status, 409);
      assert.equal(stale.data.errorCode, 'api.errors.setupStateChanged');
      assert.equal(stale.cookie, null);
    }
    assert.equal((await login({password: 'wrong-password'})).status, 401);
    for (const body of [{setupNoticeId}, {}]) {
      const locked = await login(body);
      assert.equal(locked.status, 429);
      assert.ok(Number(locked.retryAfter) > 0);
      assert.equal(locked.cookie, null);
    }
    assert.deepEqual((await call('/api/auth/session')).data, {required: false, user: null, canManageUsers: false});
  } finally {
    await server.stop();
  }
});
