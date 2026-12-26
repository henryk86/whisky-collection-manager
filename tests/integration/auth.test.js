import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fork, execFileSync} from 'node:child_process';
import {once} from 'node:events';
import {fileURLToPath} from 'node:url';
import {startTestServer, requestJson} from '../helpers/server.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

test(
  'optional login protects collection, images and API while only admin can manage accounts',
  async () => {
    const data = fs.mkdtempSync(path.join(os.tmpdir(), 'wcm-auth-'));
    let child;
    try {
      child = fork(path.join(root, 'tests/helpers/isolated-server.js'), [], {
        cwd: root,
        silent: true,
        env: {
          ...process.env,
          WHISKY_DATA_DIR: data,
          BACKUP_CONTROL_DIR: path.join(data, 'backup-control'),
          BACKUP_ADMIN_TOKEN: 'a'.repeat(64),
          BACKUP_ADMIN_TOKEN_FILE: '',
          HTTP_ENABLED: 'true',
          HTTPS_ENABLED: 'false',
        },
      });
      let output = '';
      child.stdout.on('data', chunk => {output += chunk.toString('utf8');});
      child.stderr.on('data', chunk => {output += chunk.toString('utf8');});
      const [ready] = await once(child, 'message');
      assert.equal(ready.type, 'test-server-ready', output);
      const base = `http://127.0.0.1:${ready.port}`;
      /**
       * Serializes call data to JSON.
       *
       * @param {*} url URL of the resource being processed.
       * @param {string=} method Value used by this operation.
       * @param {*} body Body content to validate or process.
       * @param {string=} cookie Value used by this operation.
       * @return {!Promise<*>} Promise for the asynchronous operation.
       */
      const call = async (url, method = 'GET', body, cookie = '', headers = {}) => {
        const response = await fetch(base + url, {
          method, headers: {
            ...headers,
            ...(cookie ? {Cookie: cookie} : {}),
            ...(body ? {'Content-Type': 'application/json'} : {}),
          }, ...(body ? {body: JSON.stringify(body)} : {}),
        });
        const value = response.headers.get('content-type')?.includes('json') ? await response.json() : await response.text();
        return {
          status: response.status,
          value,
          cookie: response.headers.get('set-cookie')?.split(';')[0],
        };
      };
      const seed = JSON.parse(fs.readFileSync(path.join(data, 'data/user.json'), 'utf8'));
      assert.equal(seed.loginRequired, false);
      assert.equal(seed.users.length, 1);
      assert.equal(seed.users[0].role, 'admin');
      assert.equal(seed.users[0].mustChangePassword, true);
      assert.equal(fs.statSync(path.join(data, 'data/user.json')).mode & 0o777, 0o600);
      const backupHeader = {'X-Backup-Admin-Token': 'a'.repeat(64)};
      assert.equal((await call('/api/collection')).status, 200);
      fs.mkdirSync(path.join(data, 'backup-control'), {recursive: true});
      assert.equal((await call('/api/backups', 'GET', undefined, '', backupHeader)).status, 200);
      assert.equal(
        (await call('/data/user.json')).status,
        404,
        'account database must not be served as a static resource'
      );
      assert.equal((await call('/api/auth/users')).status, 401);
      assert.equal((await call('/api/auth/login', 'POST', {username: 'admin', password: 'wrong'})).status, 401);
      const initialPassword = output.match(/initial password: ([A-Za-z0-9_-]+)/)?.[1];
      assert.ok(initialPassword, `Initial password was not emitted to operator log: ${output}`);
      assert.equal(JSON.stringify(seed).includes(initialPassword), false);
      const first = await call('/api/auth/login', 'POST', {username: 'admin', password: initialPassword});
      assert.equal(first.status, 200);
      assert.equal(first.value.user.mustChangePassword, true);
      assert.equal((await call('/api/auth/users', 'GET', undefined, first.cookie)).status, 403);
      const adminChanged = await call('/api/auth/password', 'POST', {
        currentPassword: initialPassword,
        newPassword: 'VerySecurePassword-Admin-2026',
      }, first.cookie);
      assert.equal(adminChanged.status, 200);
      assert.equal(adminChanged.value.user.mustChangePassword, false);
      assert.notEqual(adminChanged.cookie, first.cookie, 'password change rotates the session cookie');
      const adminCookie = adminChanged.cookie;
      assert.equal((await call('/api/auth/config', 'PATCH', {required: true}, adminCookie)).status, 200);
      assert.equal((await call('/api/collection')).status, 401);
      assert.equal((await call('/api/warehouse')).status, 401);
      assert.equal((await call('/api/export/csv')).status, 401);
      assert.equal((await call('/api/tasting-flights')).status, 401);
      assert.equal((await call('/api/external-tastings')).status, 401);
      assert.equal((await call('/api/settings/saved-views', 'PUT', {savedViews: []})).status, 401);
      assert.equal((await call('/api/map/find-distillery', 'POST', {})).status, 401);
      assert.equal((await call('/api/backups')).status, 401);
      assert.equal((await call('/api/backups', 'GET', undefined, '', backupHeader)).status, 401);
      assert.equal((await call('/api/backups', 'GET', undefined, adminCookie)).status, 401);
      assert.equal((await call('/api/backups', 'GET', undefined, adminCookie, backupHeader)).status, 200);
      assert.equal((await call('/api/backups/import-zip/test-archive')).status, 401);
      fs.writeFileSync(path.join(data, 'images', 'secret.png'), 'PRIVATE');
      assert.equal((await call('/images/secret.png')).status, 401);
      const png =
        'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/fG8AAAAASUVORK5CYII=';
      assert.equal(
        (await call('/api/import-image/stage', 'POST', {image: png})).status,
        401,
        'extension image uploads without a session must remain blocked'
      );
      const staged = await call('/api/import-image/stage', 'POST', {image: png}, adminCookie);
      assert.equal(staged.status, 201, 'same-origin image uploads with an authenticated session work');
      assert.match(staged.value.token, /^[0-9a-f-]{36}$/);
      assert.equal(
        (await call(`/api/import-image/stage/${staged.value.token}`)).status,
        401,
        'staged preview is not anonymously readable'
      );
      assert.equal(
        (await call(`/api/import-image/stage/${staged.value.token}`, 'GET', undefined, adminCookie)).status,
        200
      );
      assert.equal((await call('/api/version')).status, 200, 'healthcheck still works');
      assert.equal((await call('/index.html')).status, 200, 'login shell still loads');
      const listing = await call('/api/auth/users', 'GET', undefined, adminCookie);
      assert.equal(listing.status, 200);
      assert.equal(listing.value.users[0].passwordHash, undefined);
      const added = await call('/api/auth/users', 'POST', {username: 'collector', password: 'VerySecureTemp-2026'}, adminCookie);
      assert.equal(added.status, 201);
      assert.equal(added.value.role, 'user');
      assert.equal(added.value.mustChangePassword, true);
      const userLogin = await call('/api/auth/login', 'POST', {username: 'collector', password: 'VerySecureTemp-2026'});
      assert.equal(userLogin.status, 200);
      assert.equal((await call('/api/collection', 'GET', undefined, userLogin.cookie)).status, 403);
      const userChanged = await call('/api/auth/password', 'POST', {
        currentPassword: 'VerySecureTemp-2026',
        newPassword: 'CollectorPassword-2026',
      }, userLogin.cookie);
      assert.equal(userChanged.status, 200);
      const userCookie = userChanged.cookie;
      assert.equal((await call('/api/collection', 'GET', undefined, userCookie)).status, 200);
      const privatePhoto = await fetch(base + '/images/secret.png', {headers: {Cookie: userCookie}});
      assert.equal(privatePhoto.status, 200);
      assert.equal(privatePhoto.headers.get('cache-control'), 'private, no-cache');
      const imageETag = privatePhoto.headers.get('etag');
      await privatePhoto.arrayBuffer();
      const anonymousCache = await fetch(base + '/images/secret.png', {headers: {'If-None-Match': imageETag}});
      assert.equal(anonymousCache.status, 401, 'conditional requests still require authorization');
      assert.equal((await call('/api/auth/users', 'GET', undefined, userCookie)).status, 403);
      for (const [url, method] of [
        ['/api/backups', 'GET'], ['/api/backups', 'POST'], ['/api/backups/password', 'POST'],
        ['/api/backups/example', 'PUT'], ['/api/backups/example', 'DELETE'],
        ['/api/backups/example/run', 'POST'], ['/api/backups/example/files/whisky-backup-test.zip', 'GET'],
        ['/api/backups/import-zip/example', 'GET'], ['/api/backups/import-zip/example/unlock', 'POST'],
        ['/api/backups/import-zip/example/download', 'GET'], ['/api/backups/import-zip/example/apply', 'POST'],
        ['/api/export/zip', 'GET'],
      ]) {
        const result = await call(url, method, ['POST', 'PUT'].includes(method) ? {} : undefined, userCookie, backupHeader);
        assert.equal(result.status, 403, `${method} ${url}`);
        assert.equal(result.value.errorCode, 'api.errors.adminRequired', `${method} ${url}`);
      }
      assert.equal((await fetch(base + '/api/backups/import-zip', {method: 'POST', headers: {...backupHeader, Cookie: userCookie, 'Content-Type': 'application/zip'}, body: Buffer.from('not a ZIP')})).status, 403);
      assert.equal((await call('/api/auth/config', 'PATCH', {required: false}, userCookie)).status, 403);
      const reset = await call(`/api/auth/users/${added.value.id}/reset-password`, 'POST', {password: 'NewTempPassword-2026'}, adminCookie);
      assert.equal(reset.status, 200);
      assert.equal(
        (await call('/api/collection', 'GET', undefined, userCookie)).status,
        401,
        'reset invalidates existing sessions'
      );
      assert.equal((await call('/api/auth/logout', 'POST', undefined, adminCookie)).status, 200);
      assert.equal((await call('/api/collection', 'GET', undefined, adminCookie)).status, 401);
      const adminLogin = await call('/api/auth/login', 'POST', {username: 'admin', password: 'VerySecurePassword-Admin-2026'});
      assert.equal(adminLogin.status, 200);
      assert.equal((await call('/api/auth/config', 'PATCH', {required: false}, adminLogin.cookie)).status, 200);
      assert.equal((await call('/api/collection')).status, 200);
      assert.equal((await call('/api/backups', 'GET', undefined, '', backupHeader)).status, 200);
      assert.equal(
        (await call('/api/auth/users')).status,
        401,
        'management still protected when app login is optional'
      );
      const finalStore = fs.readFileSync(path.join(data, 'data/user.json'), 'utf8');
      for (const password of [
        initialPassword,
        'VerySecurePassword-Admin-2026',
        'CollectorPassword-2026',
        'NewTempPassword-2026',
      ]) {
        assert.equal(finalStore.includes(password), false, 'plaintext password in user.json');
      }
    } finally {
      if (child && child.exitCode === null) {child.kill(); await once(child, 'exit');}
      fs.rmSync(data, {recursive: true, force: true});
    }
  }
);

test(
  'offline admin recovery sets a temporary password without clearing users or login requirement',
  async () => {
    const data = fs.mkdtempSync(path.join(os.tmpdir(), 'wcm-auth-reset-'));
    try {
      fs.mkdirSync(path.join(data, 'data'));
      const {scryptSync, randomBytes, randomUUID} = await import('node:crypto');
      const salt = randomBytes(16).toString('hex');
      const originalHash = scryptSync(
        'OriginalAdminPassword',
        Buffer.from(salt, 'hex'),
        64,
        {N: 131072, r: 8, p: 1, maxmem: 256 * 1024 * 1024}
      ).toString('hex');
      fs.writeFileSync(path.join(data, 'data/user.json'), JSON.stringify({
        schemaVersion: 1, loginRequired: true, users: [
          {
            id: randomUUID(),
            username: 'admin',
            role: 'admin',
            salt,
            passwordHash: originalHash,
            mustChangePassword: false,
          },
        ],
      }));
      const result = execFileSync(
        process.execPath,
        ['scripts/reset-admin-password.js'],
        {
          cwd: root,
          env: {...process.env, WHISKY_DATA_DIR: data},
          encoding: 'utf8',
        }
      );
      assert.match(result, /New initial password for admin: [A-Za-z0-9_-]+/);
      const after = JSON.parse(fs.readFileSync(path.join(data, 'data/user.json'), 'utf8'));
      assert.equal(after.loginRequired, true);
      assert.equal(after.users[0].username, 'admin');
      assert.equal(after.users[0].mustChangePassword, true);
      assert.notEqual(after.users[0].passwordHash, originalHash);
      const second = {...after.users[0], id: randomUUID(), username: 'second-admin', mustChangePassword: false};
      const collector = {...second, id: randomUUID(), username: 'collector', role: 'user'};
      const multiple = {...after, users: [after.users[0], second, collector]};
      const file = path.join(data, 'data/user.json');
      fs.writeFileSync(file, JSON.stringify(multiple));
      const before = fs.readFileSync(file, 'utf8');
      const run = (...args) => execFileSync(process.execPath, ['scripts/reset-admin-password.js', ...args], {
        cwd: root, env: {...process.env, WHISKY_DATA_DIR: data}, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
      });
      assert.throws(() => run(), error => error.status === 1 && /admin, second-admin/.test(error.stderr));
      for (const args of [['--user', 'collector'], ['--user', 'unknown'], ['--user'], ['--invalid'], ['--user', 'second-admin', 'extra']]) {
        assert.throws(() => run(...args), error => error.status === 1);
        assert.equal(fs.readFileSync(file, 'utf8'), before);
      }
      const targeted = run('--user', 'second-admin');
      const temporary = targeted.match(/New initial password for second-admin: ([A-Za-z0-9_-]+)/)?.[1];
      assert.ok(temporary);
      const recovered = JSON.parse(fs.readFileSync(file, 'utf8'));
      assert.equal(recovered.loginRequired, true);
      assert.deepEqual(recovered.users[0], multiple.users[0]);
      assert.deepEqual(recovered.users[2], collector);
      assert.equal(recovered.users[1].id, second.id);
      assert.equal(recovered.users[1].mustChangePassword, true);
      assert.notEqual(recovered.users[1].passwordHash, second.passwordHash);
      assert.equal(scryptSync(temporary, Buffer.from(recovered.users[1].salt, 'hex'), 64,
        {N: 131072, r: 8, p: 1, maxmem: 256 * 1024 * 1024}).toString('hex'), recovered.users[1].passwordHash);
    } finally {fs.rmSync(data, {recursive: true, force: true});}
  }
);


test('offline admin recovery rejects a store without administrators without modifying it', async () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'wcm-auth-reset-no-admin-'));
  try {
    fs.mkdirSync(path.join(data, 'data'));
    const file = path.join(data, 'data/user.json');
    const collector = {
      id: 'collector-id', username: 'collector', role: 'user', salt: 'a'.repeat(32),
      passwordHash: 'b'.repeat(128), mustChangePassword: false,
    };
    for (const users of [[], [collector]]) {
      const before = JSON.stringify({schemaVersion: 1, loginRequired: true, users});
      fs.writeFileSync(file, before);
      for (const args of [[], ['--user', 'collector']]) {
        assert.throws(() => execFileSync(process.execPath, ['scripts/reset-admin-password.js', ...args], {
          cwd: root, env: {...process.env, WHISKY_DATA_DIR: data}, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
        }), error => error.status === 1 && /no administrator account exists/.test(error.stderr) &&
          !/Multiple administrator accounts exist/.test(error.stderr) && !error.stdout);
        assert.equal(fs.readFileSync(file, 'utf8'), before);
      }
    }
  } finally {fs.rmSync(data, {recursive: true, force: true});}
});

test('concurrent failed HTTP logins reserve the last account slot before scrypt', async () => {
  const context = await startTestServer();
  try {
    const login = async () => {
      const response = await fetch(context.base + '/api/auth/login', {
        method: 'POST', headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({username: 'admin', password: 'wrong-password'}),
      });
      return {status: response.status, data: await response.json(), retryAfter: response.headers.get('retry-after')};
    };
    const initial = await Promise.all(Array.from({length: 4}, login));
    assert.deepEqual(initial.map(result => result.status), [401, 401, 401, 401]);
    const last = await Promise.all([login(), login()]);
    assert.deepEqual(last.map(result => result.status).sort(), [401, 429]);
    assert.equal(last.find(result => result.status === 401).retryAfter, null);
    assert.ok(Number(last.find(result => result.status === 429).retryAfter) >= 1);
    const blocked = await login();
    assert.equal(blocked.status, 429);
    assert.equal(blocked.data.errorCode, 'api.errors.tooManyAttempts');
    assert.ok(Number(blocked.retryAfter) >= 1 && Number(blocked.retryAfter) <= 60);
    assert.deepEqual(blocked.data.errorParams, {seconds: blocked.retryAfter});
    assert.match(blocked.data.error, new RegExp(`${blocked.retryAfter} s`));
    assert.equal((await fetch(context.base + '/api/version')).status, 200);
  } finally {await context.stop();}
});

test('the first privileged request after external account-store replacement is rejected', async () => {
  const context = await startTestServer();
  try {
    const file = path.join(context.dir, 'data', 'user.json');
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    const {scryptSync, randomBytes} = await import('node:crypto');
    const password = 'KnownLocalTestPassword-2026';
    const salt = randomBytes(16).toString('hex');
    const passwordHash = scryptSync(password, Buffer.from(salt, 'hex'), 64,
      {N: 131072, r: 8, p: 1, maxmem: 256 * 1024 * 1024}).toString('hex');
    Object.assign(data.users[0], {salt, passwordHash, mustChangePassword: false});
    data.loginRequired = true;
    const replace = () => {
      const temporary = file + '.replacement';
      fs.writeFileSync(temporary, JSON.stringify(data), {mode: 0o600});
      fs.renameSync(temporary, file);
    };
    replace();
    const response = await fetch(context.base + '/api/auth/login', {
      method: 'POST', headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({username: 'admin', password}),
    });
    assert.equal(response.status, 200);
    const cookie = response.headers.get('set-cookie').split(';')[0];
    await response.json();
    const headers = {Cookie: cookie};
    assert.equal((await fetch(context.base + '/api/auth/users', {headers})).status, 200);
    // Replace with the same account identity, but different credentials. The
    // first subsequent request, not merely the second one, must fail closed.
    data.users[0].passwordHash = 'a'.repeat(128);
    replace();
    const denied = await fetch(context.base + '/api/auth/users', {headers});
    assert.equal(denied.status, 401);
    assert.equal((await denied.json()).errorCode, 'api.errors.loginRequired');
    assert.equal((await fetch(context.base + '/api/collection', {headers})).status, 401);
  } finally {await context.stop();}
});


test('role changes require administrator privileges, revoke sessions and protect the last active administrator', async () => {
  const context = await startTestServer();
  try {
    /**
     * Calls the real authentication API with an optional session cookie.
     * @param {string} url API path.
     * @param {string} method HTTP method.
     * @param {*} body JSON request body, or undefined.
     * @param {string=} cookie Session cookie.
     * @return {Promise<*>} HTTP result and session cookie.
     */
    const call = async (url, method, body, cookie = '') => {
      const response = await fetch(context.base + url, {
        method,
        headers: {...(cookie ? {Cookie: cookie} : {}), ...(body ? {'Content-Type': 'application/json'} : {})},
        ...(body ? {body: JSON.stringify(body)} : {}),
      });
      const setCookie = response.headers.get('set-cookie');
      return {status: response.status, data: await response.json(), cookie: setCookie?.split(';')[0], setCookie};
    };
    const first = await call('/api/auth/login', 'POST', {username: 'admin', password: context.initialPassword});
    assert.equal(first.status, 200);
    const adminId = first.data.user.id;
    const adminPath = `/api/auth/users/${adminId}/role`;
    assert.equal((await call(adminPath, 'PATCH', {role: 'user'}, first.cookie)).status, 403);
    const changed = await call('/api/auth/password', 'POST', {currentPassword: context.initialPassword, newPassword: 'RoleTestAdmin-2026'}, first.cookie);
    assert.equal(changed.status, 200);
    const admin = changed.cookie;
    // The administrative API is protected even when login is optional.
    assert.equal((await call(adminPath, 'PATCH', {role: 'user'})).status, 401);
    const blocked = await call(adminPath, 'PATCH', {role: 'user'}, admin);
    assert.equal(blocked.status, 409);
    assert.equal(blocked.data.errorCode, 'api.errors.lastActiveAdministrator');
    const invalid = await call(adminPath, 'PATCH', {role: 'owner'}, admin);
    assert.equal(invalid.status, 400);
    assert.equal(invalid.data.errorCode, 'api.errors.invalidUserRole');
    assert.equal((await call('/api/auth/users/nonexistent/role', 'PATCH', {role: 'admin'}, admin)).status, 404);
    const added = await call('/api/auth/users', 'POST', {username: 'collector', password: 'RoleTestTemporary-2026', role: 'admin'}, admin);
    assert.equal(added.status, 201);
    assert.equal(added.data.role, 'user', 'account creation does not grant administrator privileges');
    const userPath = `/api/auth/users/${added.data.id}/role`;
    const initialUser = await call('/api/auth/login', 'POST', {username: 'collector', password: 'RoleTestTemporary-2026'});
    assert.equal(initialUser.status, 200);
    const promotedPending = await call(userPath, 'PATCH', {role: 'admin'}, admin);
    assert.equal(promotedPending.status, 200);
    assert.equal(promotedPending.data.mustChangePassword, true);
    assert.equal((await call('/api/auth/session', 'GET', undefined, initialUser.cookie)).data.user, null);
    // A promoted temporary-password account cannot manage users and cannot be
    // used as the last active administrator for a self-demotion.
    assert.equal((await call(adminPath, 'PATCH', {role: 'user'}, admin)).status, 409);
    const pending = await call('/api/auth/login', 'POST', {username: 'collector', password: 'RoleTestTemporary-2026'});
    assert.equal(pending.data.canManageUsers, false);
    assert.equal((await call(adminPath, 'PATCH', {role: 'user'}, pending.cookie)).status, 403);
    const activated = await call('/api/auth/password', 'POST', {currentPassword: 'RoleTestTemporary-2026', newPassword: 'RoleTestCollector-2026'}, pending.cookie);
    assert.equal(activated.status, 200);
    assert.equal(activated.data.canManageUsers, true);
    assert.equal((await call('/api/auth/config', 'PATCH', {required: true}, admin)).status, 200);
    assert.equal((await call('/api/auth/users', 'GET', undefined, activated.cookie)).status, 200);
    const peer = await call('/api/auth/login', 'POST', {username: 'collector', password: 'RoleTestCollector-2026'});
    assert.equal(peer.status, 200);
    const noChange = await call(userPath, 'PATCH', {role: 'admin'}, admin);
    assert.equal(noChange.status, 200);
    assert.equal((await call('/api/auth/users', 'GET', undefined, peer.cookie)).status, 200, 'a no-op retains existing sessions');
    const file = path.join(context.dir, 'data', 'user.json');
    const before = JSON.parse(fs.readFileSync(file, 'utf8')).users.find(user => user.id === added.data.id);
    const demoted = await call(userPath, 'PATCH', {role: 'user'}, admin);
    assert.equal(demoted.status, 200);
    assert.equal(demoted.data.role, 'user');
    assert.equal(demoted.data.passwordHash, undefined);
    assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')).users.find(user => user.id === added.data.id), {...before, role: 'user'});
    for (const cookie of [activated.cookie, peer.cookie]) {
      assert.equal((await call('/api/collection', 'GET', undefined, cookie)).status, 401);
      assert.equal((await call(userPath, 'PATCH', {role: 'admin'}, cookie)).status, 401);
    }
    const standard = await call('/api/auth/login', 'POST', {username: 'collector', password: 'RoleTestCollector-2026'});
    assert.equal(standard.data.user.role, 'user');
    assert.equal((await call(userPath, 'PATCH', {role: 'admin'}, standard.cookie)).status, 403);
    assert.equal((await call('/api/collection', 'GET', undefined, standard.cookie)).status, 200);
    assert.equal((await call(userPath, 'PATCH', {role: 'admin'}, admin)).status, 200);
    assert.equal((await call('/api/collection', 'GET', undefined, standard.cookie)).status, 401, 'promotion revokes the existing standard-user session');
    const elevated = await call('/api/auth/login', 'POST', {username: 'collector', password: 'RoleTestCollector-2026'});
    assert.equal(elevated.data.canManageUsers, true);
    // Concurrent self-demotions may not remove the last administrator.
    const results = await Promise.all([
      call(adminPath, 'PATCH', {role: 'user'}, admin),
      call(userPath, 'PATCH', {role: 'user'}, elevated.cookie),
    ]);
    assert.deepEqual(results.map(result => result.status).sort(), [200, 409]);
    const successful = results.findIndex(result => result.status === 200);
    assert.match(results[successful].setCookie, /Max-Age=0/);
    const cookies = [admin, elevated.cookie];
    assert.equal((await call('/api/auth/users', 'GET', undefined, cookies[successful])).status, 401);
    assert.equal((await call('/api/auth/users', 'GET', undefined, cookies[1 - successful])).status, 200);
    const accounts = JSON.parse(fs.readFileSync(file, 'utf8')).users;
    assert.equal(accounts.filter(user => user.role === 'admin' && !user.mustChangePassword).length, 1);
  } finally {await context.stop();}
});


test('weak new passwords are rejected on change, creation and reset; legacy credentials still work', async () => {
  const context = await startTestServer();
  try {
    const call = async (url, body, cookie = '') => {
      const response = await fetch(context.base + url, {
        method: 'POST', headers: {'Content-Type': 'application/json', ...(cookie ? {Cookie: cookie} : {})},
        body: JSON.stringify(body),
      });
      return {status: response.status, data: await response.json(), cookie: response.headers.get('set-cookie')?.split(';')[0]};
    };
    const file = path.join(context.dir, 'data', 'user.json');
    // Simulate an existing credential from before the new-password policy.
    const legacy = 'password1234';
    const {scryptSync, randomBytes} = await import('node:crypto');
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    const salt = randomBytes(16).toString('hex');
    const passwordHash = scryptSync(legacy, Buffer.from(salt, 'hex'), 64,
      {N: 131072, r: 8, p: 1, maxmem: 256 * 1024 * 1024}).toString('hex');
    Object.assign(data.users[0], {salt, passwordHash, mustChangePassword: false});
    fs.writeFileSync(file, JSON.stringify(data));
    const login = await call('/api/auth/login', {username: 'admin', password: legacy});
    assert.equal(login.status, 200);
    const weakChange = await call('/api/auth/password', {currentPassword: legacy, newPassword: 'aaaaaaaaaaaa'}, login.cookie);
    assert.equal(weakChange.status, 400);
    assert.equal(weakChange.data.errorCode, 'api.errors.weakPassword');
    assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).users[0].passwordHash, passwordHash);
    const changed = await call('/api/auth/password', {currentPassword: legacy, newPassword: 'A quiet cask beside the sea'}, login.cookie);
    assert.equal(changed.status, 200);
    for (const password of ['aaaaaaaaaaaa', 'abcdabcdabcd', '123456789012', 'Password1234', 'PASSWORT1234', '            ']) {
      const response = await call('/api/auth/users', {username: 'collector', password}, changed.cookie);
      assert.equal(response.status, 400);
      assert.equal(response.data.errorCode, 'api.errors.weakPassword');
    }
    const user = await call('/api/auth/users', {username: 'collector', password: 'another long quiet phrase'}, changed.cookie);
    assert.equal(user.status, 201);
    const original = fs.readFileSync(file, 'utf8');
    const reset = await call(`/api/auth/users/${user.data.id}/reset-password`, {password: 'password1234'}, changed.cookie);
    assert.equal(reset.status, 400);
    assert.equal(reset.data.errorCode, 'api.errors.weakPassword');
    assert.equal(fs.readFileSync(file, 'utf8'), original);
  } finally {await context.stop();}
});
