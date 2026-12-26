import test from 'node:test';
import assert from 'node:assert/strict';
import {MAIN_PAGES} from '../../public/js/navigation/pages.js';
import {parseRoute} from '../../public/js/navigation/routes.js';
import {scenarios, scenariosForCheckout, captureMatrix, captureIds, expectsGuardedDismissal} from '../../scripts/visual-scenarios.js';

test('visual catalog has unique screenshot IDs and bounded capture matrices', () => {
  assert.equal(new Set(scenarios.map(scenario => scenario.name)).size, scenarios.length);
  const ids = captureIds();
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(scenarios.every(scenario => !Object.hasOwn(scenario, 'side') && !Object.hasOwn(scenario, 'baseReady')), 'No release-specific side or readiness flags in the active catalog');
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
  assert.equal(captureIds().filter(id => id.startsWith('modal-furniture__')).length, 4);
});

test('visual catalog explicitly covers drawer roles, page sections, menus and distinct dialogs', () => {
  const names = new Set(scenarios.map(scenario => scenario.name));
  for (const name of [
    'collection-empty', 'collection-bottles', 'collection-table', 'collection-bottles-table', 'bottling-full',
    'analytics', ...['inventory', 'origins', 'profile', 'finance', 'timeline', 'quality', 'insurance'].map(id => `analytics-${id}`),
    'settings', ...['distilleries', 'categories', 'tags', 'transfer', 'backups', 'backups-unlocked', 'users'].map(id => `settings-${id}`),
    'help', 'map', 'map-all', 'warehouse', 'warehouse-2d', 'warehouse-3d', 'warehouse-shelves', 'warehouse-find',
    'tasting-list', 'tasting-bottling-list', 'tasting-readonly', 'tasting-edit', 'tasting-external', 'tasting-external-edit',
    'tasting-flight', 'tasting-flight-edit', 'tasting-flight-planned',
    'menu-drawer-anonymous', 'menu-drawer-admin', 'menu-drawer-user', 'menu-saved-views', 'menu-table-columns',
    'menu-detail-bottling', 'menu-detail-bottle', 'menu-tasting-new', 'menu-flight-add', 'menu-warehouse-unassigned',
    'modal-new', 'modal-new-bottling', 'modal-category-create', 'modal-bottle-edit', 'modal-document', 'modal-photo', 'modal-photo-editor',
    'modal-photo-adjustments', 'modal-map-preview', 'modal-flight-expanded', 'modal-flight-help', 'modal-shelf-edit',
    'modal-shelf-contents', 'modal-warehouse-bottle', 'modal-backup-profile', 'modal-auth-role', 'modal-auth-reset', 'modal-auth-delete',
    'auth-login', 'auth-first-password', 'auth-password-change', 'connection-failed',
    'modal-extension-preview', 'modal-extension-existing',
    'modal-external-assign', 'modal-furniture-bulk-edit', 'modal-warehouse-photo', 'modal-backup-restore', 'modal-backup-delete',
  ]) assert.ok(names.has(name), name);
});

test('category scenarios exercise empty, populated and create/edit modal states', () => {
  const names = ['settings-categories', 'settings-categories-custom', 'modal-category-create', 'modal-category-edit'];
  for (const name of names) {
    const scenario = scenarios.find(item => item.name === name);
    assert.ok(scenario, name);
    assert.equal(captureIds([scenario]).length, 2, name);
  }
  assert.ok(scenarios.find(item => item.name === 'settings-categories').ready.includes('distillery-no-results'));
  assert.ok(scenarios.find(item => item.name === 'modal-category-edit').ready.includes('custom-category-form'));
  for (const name of ['settings-categories-custom', 'modal-category-edit']) {
    assert.deepEqual(scenarios.find(item => item.name === name).fixtureFeatures, ['custom-categories']);
  }
});

test('sample scenarios seed their data last and require the bottle/sample breakdown', () => {
  const samples = scenarios.filter(scenario => scenario.fixtureFeatures?.includes('collection-samples'));
  assert.deepEqual(samples.map(scenario => scenario.name), ['collection-samples', 'collection-samples-bottles']);
  assert.equal(captureIds(samples).length, 6);
  for (const scenario of samples) assert.match(scenario.ready, /\.stats \.stat small$/, scenario.name);
  // Samples seeded earlier would change every following collection capture.
  const after = scenarios.slice(scenarios.indexOf(samples.at(-1)) + 1);
  assert.ok(after.every(scenario => scenario.debug), 'only the separate debug server may follow');
});

test('role and debug captures belong to the actual catalog and are all required', () => {
  const ids = captureIds();
  assert.ok(ids.includes('modal-auth-role__390__dark'));
  assert.ok(ids.includes('modal-auth-role__1440__light'));
  const debug = scenarios.filter(scenario => scenario.debug);
  assert.equal(debug.length, 7);
  assert.equal(ids.filter(id => id.startsWith('menu-debug-')).length, 18);
  const oldCatalog = scenarios.filter(scenario => !scenario.debug && scenario.name !== 'modal-auth-role');
  const oldIds = new Set(captureIds(oldCatalog));
  assert.deepEqual(ids.filter(id => !oldIds.has(id)), ids.filter(id => id.startsWith('modal-auth-role__') || id.startsWith('menu-debug-')));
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
  pairing: ['quick-capture-laptop-setup', 'quick-capture-phone-setup', 'quick-capture-phone-code', 'quick-capture-pairing-qr', 'quick-capture-pairing-code', 'quick-capture-paired', 'quick-capture-pending-list', 'quick-capture-completed-open', 'quick-capture-offline', 'quick-capture-phone-waiting', 'quick-capture-phone-active', 'quick-capture-phone-settings', 'quick-capture-phone-upload-failed', 'modal-capture-retry', 'modal-capture-discard', 'modal-capture-finish-empty', 'modal-capture-disconnect', 'modal-capture-end', 'modal-capture-scanner', 'modal-capture-scanner-camera', 'capture-header-online', 'capture-header-offline', 'capture-header-waiting', 'capture-header-long-name', 'capture-header-receiver'],
  flights: ['modal-flight-proposal', 'modal-flight-no-candidates', 'modal-flight-filtered', 'modal-flight-similar', 'tasting-flight-in-progress', 'tasting-flight-completed', 'tasting-flight-unavailable'],
  photos: ['bottling-multiple-photos-bottles', 'modal-photo-multiple', 'modal-photo-zoom-pan', 'modal-photo-mask', 'modal-photo-original', 'operation-photo-upload'],
  backup: ['operation-backup-manual', 'operation-backup-manual-minimized', 'settings-backup-history', 'settings-backup-password', 'modal-backup-cloud', 'modal-backup-unlock-archive', 'modal-backup-preview', 'operation-backup-restore-upload', 'operation-backup-restore-apply', 'operation-backup-cleanup-pending', 'operation-backup-restore-success', 'settings-backup-safety-empty', 'settings-backup-safety-list', 'modal-backup-safety-delete'],
  warehouse: ['warehouse-mixed-2d', 'warehouse-mixed-3d', 'warehouse-mixed-shelves', 'warehouse-3d-fullscreen', 'modal-warehouse-door-ranges', 'modal-warehouse-room-occupied', 'modal-warehouse-bulk-delete', 'warehouse-empty'],
  categories: ['settings-categories-custom', 'modal-category-edit'],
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
  for (const name of ['operation-backup-manual', 'operation-backup-manual-minimized']) assert.equal(captureIds().filter(id => id.startsWith(name + '__')).length, 2);
  assert.equal(catalog.get('modal-scan-camera').camera, true);
  assert.equal(catalog.get('modal-capture-scanner-camera').camera, true);
});

test('legacy head scenarios become ordinary shared captures in the next release', () => {
  const backup = scenarios.filter(scenario => ['operation-backup-manual', 'operation-backup-manual-minimized'].includes(scenario.name));
  const previousRelease = backup.map(scenario => ({...scenario, side: 'head'}));
  const oldIds = captureIds(previousRelease);
  assert.equal(oldIds.length, 4);
  assert.deepEqual(oldIds, captureIds(backup));
  assert.deepEqual(scenariosForCheckout(previousRelease), previousRelease);
});

test('each revision retains its own route, selectors, actions and capture dimensions', () => {
  const current = scenarios.find(scenario => scenario.name === 'modal-warehouse-transfer');
  const previous = {...current, route: '/?view=warehouse', ready: '.legacy-transfer', actions: ['.legacy-action'], matrix: 'primary', baseReady: '.older-predecessor'};
  assert.deepEqual(scenariosForCheckout([previous]), [previous]);
  assert.equal(current.route, '/?view=settings');
  assert.deepEqual(current.actions, ['[data-settings-section="transfer"]', '[data-act="warehouse-rooms-transfer"]']);
  assert.equal(current.ready, '#modal-root #warehouse-room-transfer #warehouse-room-export-form');
  assert.equal(captureIds([current]).length, 2);
  assert.equal(captureIds([previous]).length, 4);
});

test('adding and removing arbitrary future scenarios needs no release flags', () => {
  const shared = {name: 'shared-state', route: '/', ready: '.shared', matrix: 'secondary'};
  const removed = {...shared, name: 'removed-state'};
  const introduced = {...shared, name: 'future-state'};
  const formerPredecessor = {...shared, name: 'older-state', side: 'base'};
  const before = captureIds([shared, removed, formerPredecessor]);
  const after = captureIds([shared, introduced]);
  assert.deepEqual(before.filter(id => !after.includes(id)), ['removed-state__390__dark', 'removed-state__1440__light']);
  assert.deepEqual(after.filter(id => !before.includes(id)), ['future-state__390__dark', 'future-state__1440__light']);
  assert.equal(before.filter(id => after.includes(id)).length, 2);
});

test('empty, malformed or duplicate catalogs fail instead of hiding screenshots', () => {
  const valid = {name: 'valid-state', route: '/', ready: '.ready'};
  assert.throws(() => scenariosForCheckout([]), /empty visual scenario catalog/);
  assert.throws(() => scenariosForCheckout([valid, valid]), /duplicate visual scenario/);
  assert.throws(() => scenariosForCheckout([{...valid, ready: ''}]), /Invalid/);
  assert.throws(() => scenariosForCheckout([{...valid, side: 'base'}]), /Empty visual capture plan/);
});
