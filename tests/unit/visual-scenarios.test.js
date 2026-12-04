import test from 'node:test';
import assert from 'node:assert/strict';
import {scenarios, captureMatrix, captureIds, expectsGuardedDismissal} from '../../scripts/visual-scenarios.js';

test('visual catalog has unique screenshot IDs and bounded capture matrices', () => {
  assert.equal(new Set(scenarios.map(scenario => scenario.name)).size, scenarios.length);
  for (const comparisonBase of [true, false]) {
    const ids = captureIds(comparisonBase);
    assert.equal(new Set(ids).size, ids.length);
  }
  for (const scenario of scenarios) {
    const matrix = captureMatrix(scenario);
    assert.ok(matrix.length >= 2 && matrix.length <= 10, scenario.name);
    assert.deepEqual(new Set(matrix.map(([, theme]) => theme)), new Set(['light', 'dark']), scenario.name);
    assert.ok(matrix.some(([width]) => width <= 390) && matrix.some(([width]) => width === 1440), scenario.name);
    if (scenario.matrix === 'secondary') assert.equal(matrix.length, 2, scenario.name);
    if (scenario.matrix !== 'responsive') assert.ok(matrix.length <= 4, scenario.name);
  }
});

test('visual catalog explicitly covers drawer roles, page sections, menus and distinct dialogs', () => {
  const names = new Set(scenarios.map(scenario => scenario.name));
  for (const name of [
    'collection-empty', 'collection-bottles', 'collection-table', 'collection-bottles-table', 'bottling-full',
    'analytics', ...['inventory', 'origins', 'profile', 'finance', 'timeline', 'quality', 'insurance'].map(id => `analytics-${id}`),
    'settings', ...['distilleries', 'tags', 'transfer', 'backups', 'backups-unlocked', 'users'].map(id => `settings-${id}`),
    'help', 'map', 'map-all', 'warehouse', 'warehouse-2d', 'warehouse-3d', 'warehouse-shelves', 'warehouse-find',
    'tasting-list', 'tasting-bottling-list', 'tasting-readonly', 'tasting-edit', 'tasting-external', 'tasting-external-edit',
    'tasting-flight', 'tasting-flight-edit', 'tasting-flight-planned',
    'menu-drawer-anonymous', 'menu-drawer-admin', 'menu-drawer-user', 'menu-saved-views', 'menu-table-columns',
    'menu-detail-bottling', 'menu-detail-bottle', 'menu-tasting-new', 'menu-flight-add', 'menu-warehouse-unassigned',
    'modal-new', 'modal-new-bottling', 'modal-bottle-edit', 'modal-document', 'modal-photo', 'modal-photo-editor',
    'modal-photo-adjustments', 'modal-map-preview', 'modal-flight-expanded', 'modal-flight-help', 'modal-shelf-edit',
    'modal-shelf-contents', 'modal-warehouse-bottle', 'modal-backup-profile', 'modal-auth-role', 'modal-auth-reset', 'modal-auth-delete',
    'auth-login', 'auth-first-password', 'auth-password-change', 'connection-failed',
    'modal-extension-preview', 'modal-extension-existing',
    'modal-external-assign', 'modal-furniture-bulk-edit', 'modal-warehouse-photo', 'modal-backup-restore', 'modal-backup-delete',
  ]) assert.ok(names.has(name), name);
});

test('verified absent role API removes only two base captures; candidate and supported base retain both', () => {
  const absent = ['auth-user-role'];
  const base = captureIds(true);
  const unsupported = captureIds(true, absent);
  const head = captureIds(false);
  assert.deepEqual(base.filter(id => !unsupported.includes(id)), ['modal-auth-role__390__dark', 'modal-auth-role__1440__light']);
  assert.deepEqual(captureIds(false, absent), head);
  assert.deepEqual(captureIds(true, ['unknown-feature']), base);
  assert.ok(head.includes('modal-auth-role__390__dark'));
  assert.ok(head.includes('modal-auth-role__1440__light'));
});

test('all debug panels have both themes and only an independently absent base feature excludes them', () => {
  const debug = scenarios.filter(scenario => scenario.debug);
  assert.equal(debug.length, 7);
  assert.ok(debug.every(scenario => scenario.baseFeature === 'debug-toolbar'));
  const expected = captureIds().filter(id => id.startsWith('menu-debug-'));
  assert.equal(expected.length, 18);
  assert.deepEqual(captureIds(true).filter(id => !captureIds(true, ['debug-toolbar']).includes(id)), expected);
  assert.deepEqual(captureIds(false, ['debug-toolbar']), captureIds(false));
});


test('dirty visual scenarios require explicit discard on the candidate and guarded base', () => {
  const dirty = scenarios.filter(scenario => scenario.guardedDismissal).map(scenario => scenario.name);
  assert.deepEqual(dirty, ['modal-extension-preview', 'modal-flight-expanded', 'modal-flight-help']);
  for (const scenario of scenarios) {
    const expected = dirty.includes(scenario.name);
    assert.equal(expectsGuardedDismissal(scenario, false, true), expected, scenario.name);
    assert.equal(expectsGuardedDismissal(scenario, false, false), expected, scenario.name);
    assert.equal(expectsGuardedDismissal(scenario, true, true), expected, scenario.name);
    assert.equal(expectsGuardedDismissal(scenario, true, false), false, scenario.name);
  }
});
