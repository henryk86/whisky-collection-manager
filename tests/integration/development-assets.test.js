import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {startTestServer} from '../helpers/server.js';

test('development serves live browser resources without creating an immutable snapshot or reusing cached bytes', async t => {
  const ctx = await startTestServer({prepareAssets: true, liveAssets: true});
  t.after(() => ctx.stop());
  const cache = path.join(ctx.dir, '.wcm-build-cache');
  assert.equal(fs.existsSync(cache), false);
  const index = await fetch(ctx.base + '/');
  assert.equal(index.status, 200);
  assert.equal(index.headers.get('cache-control'), 'no-store');
  const html = await index.text();
  assert.match(html, /src="\/app\.js"/);
  assert.match(html, /href="\/style\.css"/);
  assert.doesNotMatch(html, /\/build\/[0-9a-f]{64}\//);
  const csp = index.headers.get('content-security-policy');
  for (const [, body] of html.replace(/\r\n?/g, '\n').matchAll(/<script\b(?![^>]*\bsrc\b)[^>]*>([\s\S]*?)<\/script>/gi)) {
    assert.ok(csp.includes(`'sha256-${crypto.createHash('sha256').update(body).digest('base64')}'`));
  }
  for (const url of ['/index.html', '/app.js', '/style.css', '/js/ui/templates.js', '/styles/tokens.css', '/templates/app.html', '/locales/de.json', '/locales/en.json', '/shared/photo-images.js']) {
    const response = await fetch(ctx.base + url, {headers: {'If-None-Match': '*', 'If-Modified-Since': 'Thu, 01 Jan 2099 00:00:00 GMT'}});
    assert.equal(response.status, 200, url);
    assert.equal(response.headers.get('cache-control'), 'no-store', url);
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff', url);
    await response.arrayBuffer();
  }
  assert.equal((await fetch(ctx.base + '/build/current')).status, 404);
  assert.equal((await fetch(ctx.base + '/build/' + 'a'.repeat(64) + '/public/app.js')).status, 404);
  assert.equal((await fetch(ctx.base + '/data/user.json')).status, 404);
  assert.equal((await fetch(ctx.base + '/shared/durable-files.js')).status, 404);
  // Use exclusively synthetic, uniquely named files outside captured build
  // directories; concurrent production tests never observe them in a snapshot.
  const dir = fs.mkdtempSync(path.join(process.cwd(), 'public', '.wcm-live-fixture-'));
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  const pid = ctx.child.pid;
  for (const [name, first, second] of [
    ['sample.css', 'p{margin:1px}', 'p{margin:2px}'],
    ['sample.js', 'export const x = 1;', 'export const x = 2;'],
    ['sample.html', '<p>One</p>', '<p>Two</p>'],
    ['sample.json', '{"text":"One"}', '{"text":"Two"}'],
  ]) {
    const file = path.join(dir, name);
    const url = `${ctx.base}/${path.basename(dir)}/${name}`;
    fs.writeFileSync(file, first);
    assert.equal(await (await fetch(url)).text(), first);
    const previous = fs.statSync(file);
    fs.writeFileSync(file, second);
    fs.utimesSync(file, previous.atime, previous.mtime);
    const response = await fetch(url, {headers: {'If-None-Match': '*'}});
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal(await response.text(), second);
  }
  assert.equal(ctx.child.pid, pid);
  assert.equal(fs.existsSync(cache), false);
});

test('development reloads keep authenticated sessions while private resources remain protected', async t => {
  const ctx = await startTestServer({liveAssets: true});
  t.after(() => ctx.stop());
  const call = (url, method, data, cookie) => fetch(ctx.base + url, {
    method, headers: {...(cookie ? {Cookie: cookie} : {}), ...(data ? {'Content-Type': 'application/json'} : {})},
    ...(data ? {body: JSON.stringify(data)} : {}),
  });
  const login = await call('/api/auth/login', 'POST', {username: 'admin', password: ctx.initialPassword});
  assert.equal(login.status, 200);
  const firstCookie = login.headers.get('set-cookie').split(';')[0];
  const changed = await call('/api/auth/password', 'POST', {currentPassword: ctx.initialPassword, newPassword: 'DevTestPassword-2026'}, firstCookie);
  assert.equal(changed.status, 200);
  const cookie = changed.headers.get('set-cookie').split(';')[0];
  assert.equal((await call('/api/auth/config', 'PATCH', {required: true}, cookie)).status, 200);
  assert.equal((await call('/api/collection', 'GET')).status, 401);
  fs.writeFileSync(path.join(ctx.dir, 'images', 'private.png'), 'synthetic private image');
  assert.equal((await call('/images/private.png', 'GET')).status, 401);
  assert.equal((await call('/api/auth/users', 'GET')).status, 401);
  for (let reload = 0; reload < 2; reload++) {
    assert.equal((await call('/', 'GET', undefined, cookie)).status, 200);
    const session = await call('/api/auth/session', 'GET', undefined, cookie);
    assert.equal(session.status, 200);
    assert.equal((await session.json()).user.role, 'admin');
    assert.equal((await call('/api/collection', 'GET', undefined, cookie)).status, 200);
  }
});
