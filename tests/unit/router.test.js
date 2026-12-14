import test from 'node:test';
import assert from 'node:assert/strict';
import {parseRoute, routeUrl, replaceAnalyticsFilters} from '../../public/js/navigation/routes.js';
test('routing: home, settings, and detail URLs are reversible', () => {
  for (const [page, id] of [['home', null], ['settings', null], ['detail',
    'bottle-123-abcd']]) {
    const url = routeUrl(page, id);
    assert.deepEqual(parseRoute(new URL(url, 'http://localhost:3100').search), {
      page, selected: id,
    });
  }
});
test(
  'routing: invalid or unrelated query strings do not crash navigation',
  () => {
    assert.deepEqual(parseRoute('?bottling=%2F..%2Fsecret'), {
      page: 'home', selected: null,
    });
    assert.deepEqual(parseRoute('?xyz=1'), {
      page: 'home', selected: null,
    });
    assert.throws(() => routeUrl('detail', '../foo'));
  }
);
test(
  'routing: detail URL is stable across repeated navigation (no extra history entry needed)',
  () => {
    const url = routeUrl('detail', 'abc-123');
    assert.equal(url, routeUrl(parseRoute(new URL(url, 'http://localhost').search).page, 'abc-123'));
  }
);


test('analytics filters replace the current URL and preserve unrelated history metadata before rendering', () => {
  const state = {selected: 'origins', analyticsFilters: {country: 'all', status: 'open', volumeType: 'all', distillery: 'all'}};
  const calls = [];
  const browserHistory = {state: {whiskyHistoryIndex: 4, extra: true}, replaceState: (...args) => calls.push(args)};
  const filters = {...state.analyticsFilters, country: 'scotland'};
  replaceAnalyticsFilters(state, {...filters, country: 'Schottland'}, () => {
    assert.deepEqual(state.analyticsFilters, filters);
    assert.deepEqual(parseRoute(new URL(calls.at(-1)[2], 'http://localhost').search).filters, filters);
    calls.push('render');
  }, browserHistory);
  assert.deepEqual(calls, [[{whiskyHistoryIndex: 4, extra: true, whiskyRoute: true}, '', routeUrl('analytics', 'origins', filters)], 'render']);
  const reset = {country: 'all', status: 'all', volumeType: 'all', distillery: 'all'};
  replaceAnalyticsFilters(state, reset, () => calls.push('render'), browserHistory);
  assert.deepEqual(state.analyticsFilters, reset);
  assert.equal(calls.at(-2)[2], '/?view=analysis&section=origins');
});
