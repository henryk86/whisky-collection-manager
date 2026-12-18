import test from 'node:test';
import assert from 'node:assert/strict';
import {createNavigation} from '../../public/js/navigation/controller.js';
/**
 * Prepares the navigation.test state.
 *
 * @return {!Object} Structured result for the caller.
 */
function setup(renderPending) {
  const calls = [];
  const state = {
    page: 'home', selected: null, modal: null,
  };
  const browser = {
    location: {
      pathname: '/', search: '',
    },
    history: {},
    /**
     * Derives the scroll to result from the supplied values.
     *
     * @param {!Array<*>} args Arguments forwarded to the operation.
     * @return {number} Calculated numeric value.
     */
    scrollTo: (...args) => calls.push(['scroll', ...args]),
    /**
     * Updates the add event listener state for its caller.
     *
     * @param {*} event Event that triggered this operation.
     * @param {function(...*): *} callback Callback invoked by the operation.
     */
    addEventListener: (event, callback) => {
      browser[event] = callback;
    },
  };
  for (const method of ['pushState', 'replaceState']) {
    browser.history[method] = (data, title, url) => {
      calls.push([method, url]);
      const parsed = new URL(url, 'http://localhost');
      browser.location = {
        pathname: parsed.pathname, search: parsed.search,
      };
    };
  }
  const controller = createNavigation({
    state, browser,
    /**
     * Derives the render result from the supplied values.
     * @return {number} Calculated numeric value.
     */
    render: () => {calls.push(['render']); return renderPending?.();},
    /**
     * Performs the close modal lifecycle action.
     */
    closeModal: () => {
      state.modal = null;
      calls.push(['close']);
    },
  });
  return {
    state, browser, calls, ...controller,
  };
}
test(
  'scan navigation scrolls to the page top and preserves bottle highlighting',
  () => {
    const context = setup();
    context.navigate('detail', 'bottling-a', {highlightBottleId: 'bottle-a', });
    assert.equal(context.state.highlightBottleId, 'bottle-a');
    assert.deepEqual(
      context.calls,
      [
        ['pushState', '/?bottling=bottling-a'],
        ['render'],
        ['scroll', {top: 0, left: 0, behavior: 'instant'}],
      ]
    );
  }
);
test('same route does not add duplicate history entries', () => {
  const context = setup();
  context.navigate('settings');
  context.navigate('settings');
  assert.equal(context.calls.filter(call => call[0] === 'pushState').length, 1);
});
test(
  'popstate restores the route, closes dialogs and clears old highlights',
  () => {
    const context = setup();
    context.listen();
    context.state.modal = {};
    context.state.highlightBottleId = 'bottle-a';
    context.browser.location.search = '?bottling=bottling-b';
    context.browser.popstate();
    assert.equal(context.state.page, 'detail');
    assert.equal(context.state.selected, 'bottling-b');
    assert.equal(context.state.modal, null);
    assert.equal(context.state.highlightBottleId, null);
    assert.deepEqual(context.calls, [['close'], ['render']]);
  }
);

test(
  'navigation retains bottle overview across detail visits and restores mode and page with back/forward',
  () => {
    const context = setup();
    context.state.overviewMode = 'bottles';
    context.state.pageNumber = 3;
    context.navigate('home');
    assert.equal(context.calls[0][1], '/?mode=bottles&page=3');
    context.navigate('detail', 'bottling-a', {highlightBottleId: 'bottle-a'});
    assert.equal(context.state.highlightBottleId, 'bottle-a');
    context.navigate('home');
    assert.equal(context.browser.location.search, '?mode=bottles&page=3');
    context.listen();
    context.browser.location.search = '?mode=bottles&page=2';
    context.browser.popstate();
    assert.equal(context.state.overviewMode, 'bottles');
    assert.equal(context.state.pageNumber, 2);
    context.browser.location.search = '';
    context.browser.popstate();
    assert.equal(context.state.overviewMode, 'bottlings');
    assert.equal(context.state.pageNumber, 1);
  }
);


test('asynchronous navigation retains scroll until the current destination is ready', async () => {
  const pending = [];
  const context = setup(() => new Promise(resolve => pending.push(resolve)));
  const first = context.navigate('analytics', 'overview');
  assert.equal(context.calls.filter(call => call[0] === 'scroll').length, 0);
  const second = context.navigate('help');
  pending[0]();
  await first;
  assert.equal(context.calls.filter(call => call[0] === 'scroll').length, 0);
  pending[1]();
  await second;
  assert.deepEqual(context.calls.at(-1), ['scroll', {top: 0, left: 0, behavior: 'instant'}]);
  assert.equal(context.calls.filter(call => call[0] === 'scroll').length, 1);
});

test('deliberate collection entry resets only pagination and avoids duplicate history', () => {
  const context = setup();
  const preferences = {
    overviewMode: 'bottles', search: 'Islay', status: 'open', distillery: 'all',
    tags: ['Favourite'], sort: 'name', view: 'table', pageSize: 12, activeSavedViewId: 'view-a',
  };
  Object.assign(context.state, preferences, {pageNumber: 7});
  context.navigate('home');
  context.navigate('detail', 'bottling-a');
  context.navigate('home');
  assert.equal(context.browser.location.search, '?mode=bottles&page=7');
  context.navigate('detail', 'bottling-b');
  context.navigate('home', null, {resetPagination: true});
  assert.equal(context.state.pageNumber, 1);
  assert.equal(context.browser.location.search, '?mode=bottles');
  for (const [key, value] of Object.entries(preferences)) assert.deepEqual(context.state[key], value, key);
  const historyCount = context.calls.filter(call => call[0] === 'pushState').length;
  context.navigate('home', null, {resetPagination: true});
  assert.equal(context.calls.filter(call => call[0] === 'pushState').length, historyCount);
  assert.deepEqual(context.calls.at(-1), ['scroll', {top: 0, left: 0, behavior: 'instant'}]);
  context.listen();
  context.browser.location.search = '?mode=bottles&page=7';
  context.browser.popstate();
  assert.equal(context.state.pageNumber, 7);
  context.browser.location.search = '?mode=bottles';
  context.browser.popstate();
  assert.equal(context.state.pageNumber, 1);
  for (const [key, value] of Object.entries(preferences)) assert.deepEqual(context.state[key], value, key);
});

test('guarded history restores and replays traversal without pushing synthetic entries', async () => {
  const state = {page: 'home', selected: null};
  const entries = [{url: '/', state: null}];
  let current = 0;
  let pop;
  let dirty = false;
  let decision;
  let pushes = 0;
  const browser = {
    location: new URL('http://localhost/'),
    history: {
      get state() {return entries[current].state;},
      replaceState(data, _title, url) {entries[current] = {state: data, url}; browser.location = new URL(url, 'http://localhost');},
      pushState(data, _title, url) {pushes++; entries.splice(++current, Infinity, {state: data, url}); browser.location = new URL(url, 'http://localhost');},
      go(delta) {current += delta; browser.location = new URL(entries[current].url, 'http://localhost'); queueMicrotask(() => pop({state: entries[current].state}));},
    },
    addEventListener(_type, callback) {pop = callback;},
    scrollTo() {},
  };
  const navigation = createNavigation({state, browser, render() {}, closeModal() {}, needsLeave: () => dirty,
    prepareLeave: () => dirty ? new Promise(resolve => {decision = resolve;}) : true});
  navigation.listen();
  navigation.navigate('settings');
  dirty = true;
  browser.history.go(-1);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(current, 1);
  assert.equal(state.page, 'settings');
  decision(false);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(current, 1);
  browser.history.go(-1);
  await new Promise(resolve => setImmediate(resolve));
  dirty = false;
  decision(true);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(current, 0);
  assert.equal(state.page, 'home');
  assert.equal(pushes, 1);
  browser.history.go(1);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(state.page, 'settings');
  assert.equal(pushes, 1);
});

test('overview anchor preserves the source viewport position without an animation', () => {
  const context = setup();
  const documentY = {home: 520, casks: 290};
  context.browser.scrollY = 330;
  context.browser.document = {
    querySelector(selector) {
      assert.equal(selector, '[data-navigation-anchor="collection-overview"]');
      return {getBoundingClientRect: () => ({top: documentY[context.state.page] - context.browser.scrollY})};
    },
  };
  const originalScroll = context.browser.scrollTo;
  context.browser.scrollTo = options => {
    originalScroll(options);
    context.browser.scrollY = options.top;
  };

  // Home anchor starts at viewport y=190; casks cannot scroll below zero.
  context.navigate('casks');
  assert.deepEqual(context.calls.at(-1), ['scroll', {top: 100, left: 0, behavior: 'instant'}]);
  assert.equal(documentY.casks - context.browser.scrollY, 190);
  context.navigate('home');
  assert.deepEqual(context.calls.at(-1), ['scroll', {top: 330, left: 0, behavior: 'instant'}]);
  assert.equal(documentY.home - context.browser.scrollY, 190);
  context.navigate('settings');
  assert.deepEqual(context.calls.at(-1), ['scroll', {top: 0, left: 0, behavior: 'instant'}]);
});

test('overview anchor respects the top scroll boundary', () => {
  const context = setup();
  context.browser.scrollY = 0;
  context.browser.document = {
    querySelector: () => ({getBoundingClientRect: () => ({top: context.state.page === 'home' ? 520 : 290})}),
  };
  context.navigate('casks');
  assert.deepEqual(context.calls.at(-1), ['scroll', {top: 0, left: 0, behavior: 'instant'}]);
});

test('overview anchor adjustment waits for asynchronous destination rendering', async () => {
  let finish;
  const context = setup(() => new Promise(resolve => {finish = resolve;}));
  context.browser.scrollY = 200;
  context.browser.document = {
    querySelector: () => ({getBoundingClientRect: () => ({top: context.state.page === 'home' ? 320 : 100})}),
  };
  const navigation = context.navigate('casks');
  assert.equal(context.calls.filter(call => call[0] === 'scroll').length, 0);
  finish();
  await navigation;
  assert.deepEqual(context.calls.at(-1), ['scroll', {top: 0, left: 0, behavior: 'instant'}]);
});
