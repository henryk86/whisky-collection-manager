import test from 'node:test';
import assert from 'node:assert/strict';
import {createMetrics, routeLabel} from '../../scripts/dev-debug/metrics.js';
import {apiLabel, serverDuration} from '../../scripts/dev-debug/network.js';
import {allowsDevelopmentRequest} from '../../scripts/dev-debug/server.js';

test('debug metrics separate render, navigation, headers, server and transfer timing', () => {
  let now = 0;
  const model = createMetrics(() => now);
  model.setRoute('detail');
  now = 15;
  const initial = model.beginRender('detail');
  now = 25; initial(true);
  assert.equal(model.snapshot().initialMs, 25);
  assert.equal(model.snapshot().renderMs, 10);
  model.startRoute('analytics', 'finance');
  const stale = model.beginRender('analytics', 'finance');
  now = 35; model.startRoute('home'); stale(true);
  now = 45; const render = model.beginRender('home');
  now = 50; render(true);
  assert.equal(model.snapshot().routeMs, 15);
  assert.equal(model.snapshot().renders, 2);
  const done = model.beginRequest('GET', '/api/collection');
  now = 80; done(304, 10); done(500, 20);
  model.resource('/api/collection', 650, false, 50);
  const fail = model.beginRequest('GET', '/api/(other)');
  now = 90; fail(404, 5);
  const cancelled = model.beginRequest('GET', '/api/version');
  now = 110; cancelled(null, null, true);
  model.beginRequest('GET', '/api/collection');
  const snapshot = model.snapshot();
  assert.deepEqual(snapshot.api, {total: 4, pending: 1, failed: 1, slow: 1, cancelled: 1, headerMs: 60, serverMs: 15, serverCount: 2, transfers: 1, transferMs: 650});
  assert.equal(snapshot.requests[0].transferMs, 650);
});

test('debug histories are bounded and omit arbitrary identifiers and error names', () => {
  const model = createMetrics(() => 10);
  for (let i = 0; i < 120; i++) model.beginRequest('GET', '/api/version')(200, null);
  for (let i = 0; i < 60; i++) model.error('console.warn', 'private-secret');
  model.error('exception', 'TypeError', 42);
  model.cache('reused', 4); model.cache('shared'); model.cache('invalidated', 0);
  model.resource(null, 5, true);
  model.cache('private-secret', 23);
  model.startRoute('private-secret', 'private-secret');
  const data = model.snapshot();
  assert.equal(data.requests.length, 100);
  assert.equal(data.api.total, 120);
  assert.equal(data.errors.length, 50);
  assert.equal(data.warningCount, 60);
  assert.equal(data.errorCount, 1);
  assert.equal(data.errors.at(-1).name, 'TypeError');
  assert.deepEqual(data.cache, {reused: 1, shared: 1, invalidated: 1, entries: 0, delta: 0, resourceCount: 1, zeroTransfer: 1});
  assert.ok(!JSON.stringify(data).includes('private-secret'));
  assert.equal(routeLabel('detail').route, '/?bottling=:id');
  assert.equal(apiLabel('/api/auth/users/private-secret/role'), '/api/auth/users/:id/role');
  assert.equal(apiLabel('/api/private-secret'), '/api/(other)');
  assert.equal(serverDuration('wcm;dur=12.34'), 12.34);
  assert.equal(serverDuration('wcm;dur=1;desc="private-secret"'), null);
});

test('debug trust boundary requires loopback peer and local unforwarded same-origin host', () => {
  const url = new URL('http://127.0.0.1:8123/__wcm_debug/info');
  const request = (headers = {}, remoteAddress = '127.0.0.1') => ({socket: {remoteAddress}, headers: {host: url.host, ...headers}});
  assert.ok(allowsDevelopmentRequest(request(), url));
  assert.ok(allowsDevelopmentRequest(request({origin: url.origin, 'sec-fetch-site': 'same-origin'}), url));
  const secure = {socket: {remoteAddress: '127.0.0.1', encrypted: true}, headers: {host: 'localhost:443', origin: 'https://localhost'}};
  assert.ok(allowsDevelopmentRequest(secure, new URL('https://localhost/__wcm_debug/info')));
  assert.equal(allowsDevelopmentRequest(secure, new URL('http://localhost:443/__wcm_debug/info')), false);
  assert.equal(allowsDevelopmentRequest(request({}, '192.168.1.20'), url), false);
  for (const headers of [{host: 'evil.example'}, {host: 'localhost:8123'}, {'x-forwarded-for': '127.0.0.1'}, {forwarded: 'for=127.0.0.1'}, {origin: 'http://evil.example'}, {'sec-fetch-site': 'cross-site'}, {'sec-fetch-site': 'same-site'}]) {
    assert.equal(allowsDevelopmentRequest(request(headers), url), false, JSON.stringify(headers));
  }
});
