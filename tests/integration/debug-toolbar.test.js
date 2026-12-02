import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {startTestServer} from '../helpers/server.js';

test('debug routes and instrumentation are absent by default and in production with the flag set', async () => {
  for (const options of [{liveAssets: true}, {debugConfigured: true, production: true}, {debugConfigured: true}]) {
    const server = await startTestServer(options);
    try {
      assert.doesNotMatch(await (await fetch(server.base)).text(), /__wcm_debug/);
      for (const name of ['info', 'bootstrap.js', 'toolbar.css', 'server.js']) {
        const response = await fetch(`${server.base}/__wcm_debug/${name}`);
        assert.equal(response.status, 404, name);
      }
      assert.equal((await fetch(`${server.base}/api/version`)).headers.get('server-timing'), null);
    } finally {await server.stop();}
  }
});

test('local opt-in debug assets and info are allowlisted, isolated and do not bypass API authorization', async t => {
  const server = await startTestServer({debugToolbar: true, liveAssets: true});
  t.after(() => server.stop());
  const root = await fetch(server.base);
  const html = await root.text();
  assert.match(html, /src="\/__wcm_debug\/bootstrap\.js"/);
  assert.match(html, /href="\/__wcm_debug\/toolbar\.css"/);
  assert.ok(root.headers.get('content-security-policy'));
  const get = (suffix, init) => fetch(`${server.base}/__wcm_debug/${suffix}`, init);
  const info = await get('info');
  assert.equal(info.status, 200);
  assert.equal(info.headers.get('cache-control'), 'no-store');
  assert.equal(info.headers.get('access-control-allow-origin'), null);
  assert.equal(info.headers.get('cross-origin-resource-policy'), 'same-origin');
  const data = await info.json();
  assert.deepEqual(Object.keys(data).sort(), ['memory', 'mode', 'node', 'storage', 'version']);
  assert.equal(data.mode, 'development');
  assert.equal(data.node, process.version);
  assert.equal(data.storage, 'json');
  assert.equal(data.version, JSON.parse(readFileSync('package.json', 'utf8')).version);
  assert.deepEqual(Object.keys(data.memory).sort(), ['external', 'heapTotal', 'heapUsed', 'rss']);
  assert.ok(Object.values(data.memory).every(value => Number.isSafeInteger(value) && value >= 0));
  for (const name of ['bootstrap.js', 'metrics.js', 'network.js', 'panels.js', 'toolbar.js', 'toolbar.css']) assert.equal((await get(name)).status, 200, name);
  for (const name of ['server.js', 'info?token=private', 'unknown', '%2e%2e%2fpackage.json']) assert.equal((await get(name)).status, 404, name);
  for (const headers of [{origin: 'http://evil.example'}, {'sec-fetch-site': 'cross-site'}, {'x-forwarded-for': '127.0.0.1'}]) {
    assert.equal((await get('info', {headers})).status, 404);
    assert.doesNotMatch(await (await fetch(server.base, {headers})).text(), /__wcm_debug/);
  }
  assert.equal((await get('info', {method: 'POST'})).status, 404);
  assert.equal((await fetch(`${server.base}/api/auth/users`)).status, 401);
  for (const endpoint of ['version', 'unknown-secret']) {
    const response = await fetch(`${server.base}/api/${endpoint}`);
    assert.match(response.headers.get('server-timing') || '', /^wcm;dur=\d+(?:\.\d+)?$/);
  }
});

test('production and unconfigured middleware initialization fail closed; Docker excludes the debug launcher and assets', () => {
  for (const env of [{NODE_ENV: 'production', WCM_DEBUG_TOOLBAR: 'true'}, {NODE_ENV: 'development', WCM_DEBUG_TOOLBAR: 'false'}]) {
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', "import {createDevelopmentRequest} from './scripts/dev-debug/server.js'; createDevelopmentRequest();"], {env: {...process.env, ...env}, encoding: 'utf8'});
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /Debug toolbar is not enabled/);
  }
  const dockerignore = readFileSync('.dockerignore', 'utf8');
  assert.match(dockerignore, /^scripts\/dev-debug\/$/m);
  assert.match(dockerignore, /^scripts\/dev\.js$/m);
});
