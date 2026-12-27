import test from 'node:test';
import assert from 'node:assert/strict';
import {clearResourceCache, requestCachedJson, request, resourceRevision, resourceDomainRevision} from '../../public/js/api.js';
import {createResourceManager} from '../../public/js/resources/manager.js';
import {createActionLoader, registerDeferredActionGroups} from '../../public/js/events/action-loader.js';
import {isOutdatedBuild} from '../../public/js/ui/resource-url.js';
import {serverSnapshotCurrent} from '../../public/js/resources/server-revisions.js';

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

test('photo-editor actions use the receiver projection without requesting the full collection', async () => {
  const state = {page: 'quick-capture'};
  const calls = [];
  const loader = createActionLoader({state, controllers: {photoEditor: {load: async () => {calls.push('editor');}}}, ensureResources: async kinds => {calls.push(...kinds);}});
  registerDeferredActionGroups(loader, {photoEditor: {}});
  await loader.prepare('photo-editor-open');
  assert.deepEqual(calls, ['editor']);
  state.page = 'detail';
  await loader.prepare('photo-editor-open');
  assert.deepEqual(calls, ['editor', 'editor', 'collection']);
});

test('deferred action groups load only on exact dispatch and share one retained implementation', async () => {
  const calls = [];
  let release;
  const pending = new Promise(resolve => {release = resolve;});
  const loader = createActionLoader({state: {}, controllers: {feature: {load: async () => {calls.push('feature');}}}, ensureResources: async kinds => {calls.push(...kinds);}});
  const first = () => 'first';

  const second = () => 'second';
  loader.defer(['first-action', 'second-action'], async () => {
    calls.push('factory');
    await pending;
    return {'first-action': first, 'second-action': second};
  });
  loader.require(['second-action'], {features: ['feature'], resources: ['warehouse']});
  assert.equal(await loader.prepare('first-unregistered'), undefined);
  assert.deepEqual(calls, []);
  const a = loader.prepare('first-action');
  const b = loader.prepare('second-action');
  await Promise.resolve();
  assert.deepEqual(calls.sort(), ['factory', 'feature', 'warehouse']);
  release();
  assert.equal(await a, first);
  assert.equal(await b, second);
  assert.equal(await loader.prepare('first-action'), first);
  assert.equal(calls.filter(call => call === 'factory').length, 1);
});

test('deferred groups reject mismatched handlers and retry failed initialization', async () => {
  let attempts = 0;
  const loader = createActionLoader({state: {}, controllers: {}, ensureResources: async () => {}});
  loader.defer(['action'], async () => ++attempts === 1 ? {unregistered: () => {}} : {action: () => 42});
  assert.throws(() => loader.defer(['action'], async () => ({})), /Duplicate deferred action/);
  await assert.rejects(loader.prepare('action'), /does not match its registration/);
  assert.equal((await loader.prepare('action'))(), 42);
  assert.equal(attempts, 2);
});

test('all deferred feature action registrations match their real handler maps', async () => {
  const groups = [];
  registerDeferredActionGroups({defer: (names, factory, spec) => groups.push({names, factory, spec})}, {});
  assert.equal(groups.length, 7);
  assert.ok(groups.some(({names}) => names.length === 1 && names[0] === 'photo-work'), 'photo processing loads independently of other action groups');
  const registered = new Set();
  for (const {names, factory} of groups) {
    const handlers = await factory();
    assert.deepEqual([...names].sort(), Object.keys(handlers).sort());
    for (const name of names) {
      assert.equal(registered.has(name), false, name);
      assert.equal(typeof handlers[name], 'function');
      registered.add(name);
    }
  }
});

test('tasting actions dispatch through the real deferred group including both PDF export handlers', async () => {
  const navigations = [];
  const loader = createActionLoader({state: {}, controllers: {}, ensureResources: async () => {}});
  registerDeferredActionGroups(loader, {navigate: (...args) => navigations.push(args)}, false);
  const open = await loader.prepare('tasting-flight-open');
  open({dataset: {flightId: 'flight-1'}});
  assert.deepEqual(navigations, [['tasting-flight', 'flight-1']]);
  for (const name of ['tasting-flight-sheet', 'tasting-flight-sheet-export']) {
    const handler = await loader.prepare(name);
    assert.equal(typeof handler, 'function', name);
    assert.equal(await loader.prepare(name), handler, `${name} retains its loaded handler`);
  }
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

const stamped = (value, sequence, tag, incarnation = 'a') => new Response(JSON.stringify(value), {headers: {'content-type': 'application/json', 'etag': `W/"${tag}"`, 'x-wcm-collection-revision': `${incarnation}:${sequence}:W/"${tag}"`}});

test('a newer detail invalidates the previously valid collection used by an editor', async t => {
  let latest = false, collectionReads = 0;
  mockFetch(t, url => {
    const name = latest ? 'new' : 'old';
    if (url === '/api/collection') {collectionReads++; return stamped({bottlings: [{id: 'a', name}]}, latest ? 2 : 1, name);}
    if (url.endsWith('/storage')) return json({});
    return stamped({bottling: {id: 'a', name}}, latest ? 2 : 1, name);
  });
  const state = {auth: {required: false}, page: 'home', version: 'test'};
  const manager = createResourceManager({state, loadRoute: async () => {}, renderPage: () => {}, navigate: () => {}, isPageVisible: () => true});
  await manager.refresh();
  assert.equal(state.collection.bottlings[0].name, 'old');
  // Retain a full collection while viewing its independent detail projection.
  state.page = 'detail'; state.selected = 'a'; manager.supersedeRoute();
  latest = true;
  await manager.refresh();
  assert.equal(state.detailResource.bottling.name, 'new');
  await manager.ensureFullResources();
  assert.equal(state.collection.bottlings[0].name, 'new');
  assert.equal(collectionReads, 2);
});

test('a delayed older collection response cannot roll back a newer projection observation', async t => {
  let finish, reads = 0;
  mockFetch(t, url => {
    if (url === '/api/collection' && ++reads === 1) return new Promise(resolve => {finish = resolve;});
    if (url === '/api/collection') return stamped({bottlings: [{name: 'new'}]}, 2, 'new');
    return stamped({bottling: {name: 'new'}}, 2, 'new');
  });
  const state = {auth: {required: false}, page: 'home', version: 'test'};
  const manager = createResourceManager({state, loadRoute: async () => {}, renderPage: () => {}, navigate: () => {}, isPageVisible: () => true});
  const pending = manager.refresh();
  await request('/api/bottlings/a');
  finish(stamped({bottlings: [{name: 'old'}]}, 1, 'old'));
  await pending;
  assert.equal(state.collection.bottlings[0].name, 'new');
  assert.equal(reads, 2);
});

test('a suspended authentication view cannot be overwritten by a pending route', async t => {
  let finish, signal, renders = 0;
  mockFetch(t, (_url, options) => {
    if (!finish) {signal = options.signal; return new Promise(resolve => {finish = resolve;});}
    return stamped({settings: {marker: 'after cancel'}}, 2, 'new');
  });
  const state = {auth: {required: false}, page: 'settings', version: 'test'};
  const manager = createResourceManager({state, loadRoute: async () => {}, renderPage: () => {renders++;}, navigate: () => {}, isPageVisible: () => true});
  const pending = manager.refresh();
  manager.suspendView();
  assert.equal(manager.isAuthorized(), false);
  assert.equal(signal.aborted, true);
  finish(stamped({settings: {marker: 'late'}}, 1, 'old'));
  await pending;
  await manager.refresh();
  assert.equal(renders, 0);
  manager.resumeView();
  await manager.refresh();
  assert.equal(renders, 1);
  assert.equal(state.settingsResource.settings.marker, 'after cancel');
});


test('a server restart invalidates prior resources and a delayed response cannot reinstate the retired incarnation', async t => {
  let finish;
  mockFetch(t, url => {
    if (url === '/api/collection') return stamped({bottlings: [{name: 'before restart'}]}, 10, 'before', 'a');
    if (url.endsWith('/old')) return new Promise(resolve => {finish = resolve;});
    return stamped({bottling: {name: 'after restart'}}, 1, 'after', 'b');
  });
  const before = await requestCachedJson('/api/collection');
  assert.equal(serverSnapshotCurrent(before), true);
  const delayed = request('/api/bottlings/old');
  const after = await request('/api/bottlings/new');
  assert.equal(serverSnapshotCurrent(before), false);
  assert.equal(serverSnapshotCurrent(after), true);
  finish(stamped({bottling: {name: 'old'}}, 11, 'old', 'a'));
  assert.equal(serverSnapshotCurrent(await delayed), false);
  assert.equal(serverSnapshotCurrent(after), true);
});
