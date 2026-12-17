import test from 'node:test';
import assert from 'node:assert/strict';
import {MAIN_PAGES} from '../../public/js/navigation/pages.js';
import {parseRoute} from '../../public/js/navigation/routes.js';
import {scenarios, scenariosForSide, hasPlannedScenario, captureMatrix, captureIds, expectsGuardedDismissal, openBaseRoomTransfer} from '../../scripts/visual-scenarios.js';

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

test('2D room plan actions wait for the rendered plan before using its controls', () => {
  const switchTo2D = '[data-act="warehouse-plan-mode"][data-mode="2d"]';
  const waitForPlan = {waitFor: '.warehouse-map-wrap svg.warehouse-floor'};
  const planScenarios = scenarios.filter(scenario => scenario.actions?.includes(switchTo2D));
  assert.deepEqual(new Set(planScenarios.map(scenario => scenario.name)), new Set([
    'warehouse-mixed-2d', 'modal-warehouse-room-occupied', 'warehouse-2d', 'modal-furniture', 'modal-furniture-manage',
  ]));
  for (const scenario of planScenarios) {
    assert.deepEqual(scenario.actions.slice(0, 2), [switchTo2D, waitForPlan], scenario.name);
  }
  const furniture = planScenarios.find(scenario => scenario.name === 'modal-furniture');
  assert.equal(furniture.actions[2], '[data-act="warehouse-furniture-new"]');
  assert.equal(furniture.ready, '#warehouse-form');
  for (const base of [true, false]) {
    assert.equal(captureIds(base).filter(id => id.startsWith('modal-furniture__')).length, 4);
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
  assert.deepEqual(dirty, ['modal-extension-preview', 'modal-flight-expanded', 'modal-flight-help',
    'modal-flight-proposal', 'modal-flight-no-candidates', 'modal-flight-filtered', 'modal-flight-similar',
    'modal-photo-original', 'modal-backup-cloud', 'modal-warehouse-door-ranges', 'modal-import-while-editor',
    'modal-unsaved-changes', 'modal-edit-conflict']);
  for (const scenario of scenarios) {
    const expected = dirty.includes(scenario.name);
    assert.equal(expectsGuardedDismissal(scenario, false, true), expected, scenario.name);
    assert.equal(expectsGuardedDismissal(scenario, false, false), expected, scenario.name);
    assert.equal(expectsGuardedDismissal(scenario, true, true), expected, scenario.name);
    assert.equal(expectsGuardedDismissal(scenario, true, false), false, scenario.name);
  }
});


// A new navigation destination cannot be silently omitted from the visual suite.
// Route parsing uses the application's own router, not a second list of pages.
test('each main navigation destination has a candidate full-page capture', () => {
  const covered = new Set(scenarios.filter(scenario => scenario.side !== 'base' && !scenario.overlay && !/^(modal|menu|auth)-/.test(scenario.name) && !scenario.session && scenario.name !== 'connection-failed').map(scenario => parseRoute(new URL(scenario.route.replace(/\{\w+\}/g, 'visual-id'), 'https://visual.test').search).page));
  for (const page of MAIN_PAGES) assert.ok(covered.has(page.id), `Missing full-page visual scenario: ${page.id}`);
});

// These are distinct presentation contracts, not combinatorial variations of
// labels or values. When adding a comparable state, extend this contract.
const extendedCoverage = {
  pairing: ['quick-capture-laptop-setup', 'quick-capture-phone-setup', 'quick-capture-phone-code', 'quick-capture-pairing-qr', 'quick-capture-pairing-code', 'quick-capture-paired', 'quick-capture-offline', 'quick-capture-phone-waiting', 'quick-capture-phone-active', 'quick-capture-phone-settings', 'quick-capture-phone-upload-failed', 'modal-capture-retry', 'modal-capture-discard', 'modal-capture-finish-empty', 'modal-capture-disconnect', 'modal-capture-end', 'modal-capture-scanner', 'modal-capture-scanner-camera', 'capture-header-online', 'capture-header-offline', 'capture-header-waiting', 'capture-header-long-name', 'capture-header-receiver'],
  flights: ['modal-flight-proposal', 'modal-flight-no-candidates', 'modal-flight-filtered', 'modal-flight-similar', 'tasting-flight-in-progress', 'tasting-flight-completed', 'tasting-flight-unavailable'],
  photos: ['bottling-multiple-photos-bottles', 'modal-photo-multiple', 'modal-photo-zoom-pan', 'modal-photo-mask', 'modal-photo-original', 'operation-photo-upload'],
  backup: ['operation-backup-manual', 'operation-backup-manual-minimized', 'settings-backup-history', 'settings-backup-password', 'modal-backup-cloud', 'modal-backup-unlock-archive', 'modal-backup-preview', 'operation-backup-restore-upload', 'operation-backup-restore-apply', 'modal-backup-cleanup-pending'],
  warehouse: ['warehouse-mixed-2d', 'warehouse-mixed-3d', 'warehouse-mixed-shelves', 'warehouse-3d-fullscreen', 'modal-warehouse-door-ranges', 'modal-warehouse-room-occupied', 'modal-warehouse-bulk-delete', 'warehouse-empty'],
  common: ['modal-scan-camera', 'modal-import-while-editor', 'modal-unsaved-changes', 'modal-edit-conflict', 'collection-filter-no-results', 'collection-pagination', 'toast-error', 'toast-follow-up'],
};

test('distinct extended UI contracts are present on the candidate and explicitly classified', () => {
  const catalog = new Map(scenarios.filter(scenario => scenario.extended).map(scenario => [scenario.name, scenario]));
  for (const [group, names] of Object.entries(extendedCoverage)) {
    for (const name of names) {
      const scenario = catalog.get(name);
      assert.ok(scenario, `${group}: ${name}`);
      assert.notEqual(scenario.side, 'base', name);
      assert.ok(scenario.ready, name);
      if (name.startsWith('operation-') || name.startsWith('toast-') || name.startsWith('capture-header-') || name === 'warehouse-3d-fullscreen') assert.equal(scenario.overlay, true, name);
    }
  }
  assert.deepEqual(new Set(catalog.keys()), new Set(Object.values(extendedCoverage).flat()));
  for (const name of ['capture-header-online', 'capture-header-long-name']) assert.equal(captureMatrix(catalog.get(name)).length, 10);
  for (const name of ['operation-backup-manual', 'operation-backup-manual-minimized']) assert.equal(catalog.get(name).side, 'head');
  assert.equal(catalog.get('modal-scan-camera').camera, true);
  assert.equal(catalog.get('modal-capture-scanner-camera').camera, true);
});

test('refreshing the base capture plan retains scenarios with base-specific readiness selectors', () => {
  const initial = scenariosForSide(true);
  const refreshed = scenariosForSide(true);
  for (const name of ['operation-photo-upload', 'toast-error']) {
    const scenario = initial.find(item => item.name === name);
    const next = refreshed.find(item => item.name === name);
    assert.ok(scenario?.baseReady, name);
    assert.notEqual(scenario, next, name);
    assert.equal(scenario.ready, scenario.baseReady, name);
    assert.equal(next.ready, scenario.ready, name);
    assert.equal(hasPlannedScenario(refreshed, name), true, name);
    assert.deepEqual(captureIds(true).filter(id => id.startsWith(name + '__')), [
      name + '__390__dark', name + '__1440__light',
    ]);
  }
  assert.equal(hasPlannedScenario(refreshed, 'operation-backup-manual-minimized'), false);
  assert.equal(hasPlannedScenario(initial, 'quick-capture-laptop-setup'), true);
  assert.equal(hasPlannedScenario(scenariosForSide(true, ['quick-capture']), 'quick-capture-laptop-setup'), false);
  assert.equal(hasPlannedScenario(scenariosForSide(false, ['quick-capture']), 'quick-capture-laptop-setup'), true);
});

test('absent pairing capabilities exclude only associated base captures, never candidate captures', () => {
  for (const feature of ['quick-capture', 'quick-capture-header']) {
    const expected = scenarios.filter(scenario => scenario.baseFeature === feature).flatMap(scenario => captureMatrix(scenario).map(([width, theme]) => `${scenario.name}__${width}__${theme}`));
    const base = captureIds(true);
    assert.ok(expected.length > 0);
    assert.deepEqual(base.filter(id => !captureIds(true, [feature]).includes(id)), expected);
    assert.deepEqual(captureIds(false, [feature]), captureIds(false));
  }
});

const transferScenario = scenarios.find(scenario => scenario.name === 'modal-warehouse-transfer');
const transferAction = '[data-act="warehouse-rooms-transfer"]';
const settingsTransferRoute = '/?view=settings';
const legacyTransferRoute = '/?view=warehouse&section=rooms&room={roomId}';
const overviewTransferRoute = '/?view=warehouse';

test('candidate room-transfer capture requires the settings entry and the actual export form', () => {
  assert.equal(transferScenario.route, settingsTransferRoute);
  assert.deepEqual(transferScenario.actions, ['[data-settings-section="transfer"]', transferAction]);
  assert.equal(transferScenario.ready, '#modal-root #warehouse-room-transfer #warehouse-room-export-form');
  assert.deepEqual(captureIds(false, ['warehouse-room-transfer']), captureIds(false));
});

test('base room-transfer capture supports current, legacy and overview entry points with the same screenshot IDs', async () => {
  for (const [available, expectedProbes] of [
    [settingsTransferRoute, [settingsTransferRoute]],
    [legacyTransferRoute, [settingsTransferRoute, legacyTransferRoute]],
    [overviewTransferRoute, [settingsTransferRoute, legacyTransferRoute, overviewTransferRoute]],
  ]) {
    const probes = [];
    const opened = [];
    const entry = await openBaseRoomTransfer(async (entry, action) => {
      probes.push(entry.route);
      assert.equal(action, transferAction);
      assert.ok(entry.ready);
      return entry.route === available;
    }, async (action, ready) => {opened.push({action, ready});});
    assert.equal(entry, available);
    assert.deepEqual(probes, expectedProbes);
    assert.deepEqual(opened, [{action: transferAction, ready: transferScenario.ready}]);
  }
  const ids = ['modal-warehouse-transfer__390__dark', 'modal-warehouse-transfer__1440__light'];
  for (const base of [true, false]) assert.deepEqual(captureIds(base).filter(id => id.startsWith('modal-warehouse-transfer__')), ids);
});

test('only confirmed absence of every base entry permits skipping the room-transfer captures', async () => {
  const probes = [];
  assert.equal(await openBaseRoomTransfer(async entry => {probes.push(entry.route); return false;}, async () => {assert.fail('Absent action must not be opened');}), null);
  assert.deepEqual(probes, [settingsTransferRoute, legacyTransferRoute, overviewTransferRoute]);
  const base = captureIds(true);
  assert.deepEqual(base.filter(id => !captureIds(true, ['warehouse-room-transfer']).includes(id)), ['modal-warehouse-transfer__390__dark', 'modal-warehouse-transfer__1440__light']);
});

test('base room-transfer rendering and dialog failures are not swallowed or treated as absent', async () => {
  await assert.rejects(openBaseRoomTransfer(async () => {throw new Error('page failed');}, async () => {assert.fail('Unexpected open');}), /page failed/);
  const probes = [];
  await assert.rejects(openBaseRoomTransfer(async entry => {probes.push(entry.route); return true;}, async () => {throw new Error('dialog failed');}), /dialog failed/);
  assert.deepEqual(probes, [settingsTransferRoute]);
});
