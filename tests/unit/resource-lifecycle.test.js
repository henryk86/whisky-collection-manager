import test from 'node:test';
import assert from 'node:assert/strict';
import {clearResourceCache, requestCachedJson, request, resourceRevision, resourceDomainRevision} from '../../public/js/api.js';
import {createResourceManager} from '../../public/js/resources/manager.js';
import {createActionLoader} from '../../public/js/events/action-loader.js';
import {isOutdatedBuild} from '../../public/js/ui/resource-url.js';

const json = (value, etag) => new Response(JSON.stringify(value), {headers: {'content-type': 'application/json', ...(etag ? {etag} : {})}});

function mockFetch(t, mock) {
  const original = globalThis.fetch;
  clearResourceCache();
  globalThis.fetch = mock;
  t.after(() => {globalThis.fetch = original; clearResourceCache();});
}

test('session invalidation rejects a late response even when the transport ignores abort', async t => {
  let finishOld, calls = 0;
  mockFetch(t, (_url, options) => {
    calls++;
    if (calls === 1) return new Promise(resolve => {finishOld = resolve;});
    if (calls === 2) {assert.equal(options.headers['If-None-Match'], undefined); return json({id: 'new'}, '"new"');}
    assert.equal(options.headers['If-None-Match'], '"new"');
    return new Response(null, {status: 304});
  });
  const old = requestCachedJson('/api/collection');
  const rejected = assert.rejects(old, {name: 'AbortError'});
  clearResourceCache();
  assert.deepEqual(await requestCachedJson('/api/collection'), {id: 'new'});
  finishOld(json({id: 'old'}, '"old"'));
  await rejected;
  assert.deepEqual(await requestCachedJson('/api/collection'), {id: 'new'});
});

test('concurrent cache reads share one HTTP request but not mutable results', async t => {
  let finish, calls = 0;
  mockFetch(t, () => {calls++; return new Promise(resolve => {finish = resolve;});});
  const first = requestCachedJson('/api/warehouse');
  const second = requestCachedJson('/api/warehouse');
  assert.equal(calls, 1);
  finish(json({rooms: []}, '"rooms"'));
  const [a, b] = await Promise.all([first, second]);
  a.rooms.push('new room');
  assert.deepEqual(b.rooms, []);
});

test('committed mutation invalidates pending reads before a stale cache can be published', async t => {
  let finish;
  mockFetch(t, (_url, options) => options.method === 'PATCH'
    ? json({__wcmStateDelta: 1, updates: [], result: {ok: true}})
    : new Promise(resolve => {finish = resolve;}));
  const previous = resourceRevision();
  const read = requestCachedJson('/api/collection');
  const rejected = assert.rejects(read, {name: 'AbortError'});
  assert.deepEqual(await request('/api/bottlings/a', {method: 'PATCH'}), {ok: true});
  assert.ok(resourceRevision() > previous);
  finish(json({id: 'old'}, '"old"'));
  await rejected;
});

test('detail refresh cannot publish a previous route storage response after revisiting the same ID', async t => {
  const storage = [], signals = [];
  mockFetch(t, (url, options) => {
    if (url.endsWith('/storage')) {signals.push(options.signal); return new Promise(resolve => storage.push(resolve));}
    assert.match(url, /^\/api\/bottlings\//);
    return json({bottling: {id: url.split('/').pop()}});
  });
  const state = {auth: {required: false}, page: 'detail', selected: 'a', version: 'test'};
  const manager = createResourceManager({state, loadRoute: async () => {}, renderPage: () => {}, navigate: () => {}, isPageVisible: () => true});
  await manager.refresh();
  assert.equal(state.detailStorageStatus, 'loading');
  assert.equal(manager.hasRouteData(), true);
  state.selected = 'b'; manager.supersedeRoute(); await manager.refresh();
  state.selected = 'a'; manager.supersedeRoute(); await manager.refresh();
  assert.equal(signals[0].aborted, true);
  assert.equal(signals[1].aborted, true);
  assert.equal(signals[2].aborted, false);
  storage[2](json({location: 'new'}));
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(state.detailStorage, {location: 'new'});
  storage[0](json({location: 'old'})); storage[1](json({location: 'other'}));
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(state.detailStorage, {location: 'new'});
  manager.reset();
  assert.equal(manager.isAuthorized(), false);
  assert.equal(state.detailResource, null);
  assert.equal(state.detailStorage, null);
});

test('action dependencies follow handler declarations rather than their name prefixes', async () => {
  const calls = [];
  const loader = createActionLoader({state: {}, controllers: {feature: {load: async () => {calls.push('feature');}}}, ensureResources: async kinds => {calls.push(...kinds);}});
  loader.declare({'renamed-action': () => {}}, {features: ['feature'], resources: ['warehouse']});
  await loader.prepare('warehouse-unregistered');
  assert.deepEqual(calls, []);
  await loader.prepare('renamed-action');
  assert.deepEqual(calls, ['feature', 'warehouse']);
});

test('replaced builds are identified only by a confirmed different build namespace', async () => {
  const old = `/build/${'a'.repeat(64)}/`;
  const current = `/build/${'b'.repeat(64)}/`;
  const moduleUrl = `https://example.test${old}public/js/ui/resource-url.js`;
  assert.equal(await isOutdatedBuild(async () => new Response(current), moduleUrl), true);
  assert.equal(await isOutdatedBuild(async () => new Response(old), moduleUrl), false);
  assert.equal(await isOutdatedBuild(async () => new Response('invalid'), moduleUrl), false);
  assert.equal(await isOutdatedBuild(async () => {throw Error('offline');}, moduleUrl), false);
});


test('domain invalidation includes dependent projections but preserves unrelated resources', async t => {
  mockFetch(t, () => json({__wcmStateDelta: 1, updates: [{delta: {kind: 'warehouse'}}], result: {ok: true}}));
  const collection = resourceDomainRevision('collection');
  const warehouse = resourceDomainRevision('warehouse');
  const storage = resourceDomainRevision('detailStorage');
  await request('/api/warehouse/assignments', {method: 'PATCH'});
  assert.equal(resourceDomainRevision('collection'), collection);
  assert.ok(resourceDomainRevision('warehouse') > warehouse);
  assert.ok(resourceDomainRevision('detailStorage') > storage);
});

test('concurrent route projections cannot publish pre-mutation data after a newer refresh', async t => {
  const pending = [];
  mockFetch(t, (url, options) => {
    if (options.method === 'PATCH') return json({__wcmStateDelta: 1, updates: [{delta: {kind: 'collection'}}], result: {ok: true}});
    assert.match(url, /^\/api\/collection\/(map|settings)$/);
    return new Promise(resolve => pending.push({url, resolve, signal: options.signal}));
  });
  const state = {auth: {required: false}, page: 'settings', version: 'test'};
  const rendered = [];
  const manager = createResourceManager({state, loadRoute: async () => {}, renderPage: () => {rendered.push(state.settingsResource);}, navigate: () => {}, isPageVisible: () => true});
  const oldSettings = manager.refresh();
  state.page = 'map';
  manager.supersedeRoute();
  const oldMap = manager.refresh();
  assert.equal(pending.length, 2);
  await request('/api/bottlings/a', {method: 'PATCH'});
  state.page = 'settings';
  manager.supersedeRoute();
  const current = manager.refresh();
  assert.equal(pending.length, 3);
  assert.equal(pending[0].signal.aborted, true);
  assert.equal(pending[1].signal.aborted, true);
  pending[2].resolve(json({settings: {marker: 'current'}}));
  await current;
  assert.equal(manager.hasRouteData(), true);
  pending[1].resolve(json({marker: 'stale map'}));
  pending[0].resolve(json({settings: {marker: 'stale settings'}}));
  await Promise.all([oldSettings, oldMap]);
  assert.deepEqual(state.settingsResource, {settings: {marker: 'current'}});
  assert.equal(state.mapResource, null);
  assert.deepEqual(rendered, [{settings: {marker: 'current'}}]);
});
