/** Declarative visual coverage: unique UI states, not every combination of data. */
import {scenarioApplies} from './visual-capture-pair.js';

const detail = '/?bottling={fullId}';
const tasting = `${detail}&tasting={tastingId}`;
const flight = '/?view=tasting-flight&flight={flightId}';
const settings = '/?view=settings';
const rooms = '/?view=warehouse&section=rooms&room={roomId}';
const shelves = '/?view=warehouse&section=shelves&room={roomId}';
const finder = '/?view=warehouse&section=find';
const tastingHome = '/?view=tastings';
const map = '/?view=map&focusBottling={fullId}';
const savedMenu = '#collection-saved-views > summary';
const table = '[data-display-view="table"]';
const split = '[data-split-toggle]';
const drawer = '#site-drawer:not([hidden])';
const plan = '[data-act="warehouse-plan-mode"][data-mode="2d"]';
/**
 * Locates the navigation control for a settings section.
 * @param {string} id Section identifier.
 * @return {string} CSS selector for its navigation control.
 */
const settingsTab = id => `[data-settings-section="${id}"]`;

/**
 * A visual scenario opens a real application route and operates its controls.
 * Actions are CSS selectors or explicit input, keyboard, file or hash steps. The ready selector
 * must be visible, not merely present in a hidden panel. `side` can explicitly
 * restrict a transitional scenario to base or head. `guardedDismissal` marks
 * scenarios that deliberately retain an unsaved draft. `baseFeature` permits an
 * explicitly verified absent feature on the base only, never on the candidate.
 * @param {string} name Stable screenshot prefix.
 * @param {string} route Route with optional fixture substitutions.
 * @param {string} ready Required visible element.
 * @param {!Object=} options Capture matrix, actions and setup requirements.
 * @return {!Object} Visual scenario definition.
 */
function view(name, route, ready, options = {}) {
  return {name, route, ready, ...options};
}

/**
 * Captures a settings tab after activating its existing navigation control.
 * @param {string} id Settings section identifier.
 * @param {!Object=} options Additional scenario configuration.
 * @return {!Object} Scenario definition.
 */
function settingsView(id, options = {}) {
  return view(`settings-${id}`, settings, `[data-settings-panel="${id}"]:not([hidden])`, {actions: [settingsTab(id)], ...options});
}

// A full matrix is reserved for distinct page layouts and important controls.
// A secondary state still gets both themes and both form factors, but not
// their entire Cartesian product. Intermediate widths are covered selectively.
export const scenarios = [
  view('collection-empty', '/', '.empty-state'),
  view('bottling-partial', '/?bottling={partialId}', '.bottle-entry-facts', {matrix: 'secondary'}),
  view('bottling-full', detail, '.tasting-summary-notes'),
  view('bottling-long', '/?bottling={longId}', '.bottle-entry-facts', {matrix: 'secondary'}),
  view('collection-filters-closed', '/', '.collection-filter-primary', {matrix: 'responsive'}),
  view('collection-bottles', '/?mode=bottles', '.whisky-card'),
  view('collection-table', '/', '.collection-table-wrap tbody tr', {actions: [table]}),
  view('collection-bottles-table', '/?mode=bottles', '.collection-table-wrap tbody tr', {actions: [table], matrix: 'secondary'}),
  ...['general', 'flavor', 'tags', 'combined'].map(id => view(`collection-filters-${id}`, '/', `#collection-${id === 'combined' ? 'tag' : id === 'tags' ? 'tag' : id}-filter`, {matrix: id === 'combined' ? 'responsive' : 'secondary'})),
  view('menu-saved-views', '/', '#collection-saved-views[open] .collection-saved-item', {actions: [savedMenu, '[data-act="collection-view-apply"][data-id="visual-view"]', savedMenu]}),
  view('menu-table-columns', '/', '.collection-table-columns[open] summary', {actions: [table, '.collection-table-columns > summary']}),
  view('menu-detail-bottling', detail, '.ds-split-menu:not([hidden])', {actions: [split], matrix: 'secondary'}),
  view('menu-detail-bottle', detail, '.bottle-entry .ds-split-menu:not([hidden])', {actions: [`.bottle-entry ${split}`], matrix: 'secondary'}),
  view('menu-drawer-anonymous', '/', drawer, {actions: ['#menu-button'], matrix: 'secondary'}),
  view('analytics', '/?view=analysis', '.analytics-section-grid'),
  ...['inventory', 'origins', 'profile', 'finance', 'timeline', 'quality', 'insurance'].map(id => view(`analytics-${id}`, `/?view=analysis&section=${id}`, '.analytics-page', {matrix: 'secondary'})),
  view('settings', settings, '[data-settings-panel="general"]:not([hidden])'),
  view('settings-en', `${settings}&lang=en`, '.settings-page', {matrix: 'secondary'}),
  settingsView('distilleries', {actions: [settingsTab('distilleries'), {fill: '#distillery-search', value: 'Visual Islay'}], ready: '.distillery-row:not([hidden])'}),
  settingsView('tags', {matrix: 'secondary'}),
  settingsView('transfer', {matrix: 'secondary'}),
  settingsView('backups', {matrix: 'secondary'}),
  view('settings-backups-unlocked', settings, '#backup-profile-form, #backup-password-form', {actions: [settingsTab('backups'), {fill: '#backup-admin-key', value: 'a'.repeat(64)}, '#backup-unlock-form button[type="submit"]'], matrix: 'secondary'}),
  view('help', '/?view=help', '.help-page'),
  view('help-en', '/?view=help&lang=en', '.help-page', {matrix: 'secondary'}),
  view('map', map, '.map-bottling-link'),
  view('map-all', '/?view=map', '.map-layout', {actions: ['#map-all-distilleries'], matrix: 'secondary'}),
  view('warehouse', '/?view=warehouse', '.warehouse-room-card'),
  view('warehouse-2d', rooms, '.warehouse-map-wrap svg.warehouse-floor', {actions: [plan]}),
  view('warehouse-3d', rooms, '.warehouse-three-canvas', {matrix: 'primary'}),
  view('warehouse-shelves', shelves, '.warehouse-wall-scroll'),
  view('warehouse-find', finder, '.warehouse-finder-card'),
  view('menu-warehouse-unassigned', shelves, '.warehouse-unassigned-tray--embedded:not([hidden])', {actions: ['.warehouse-unassigned-toggle[aria-expanded="false"]'], matrix: 'secondary'}),
  view('tasting-list', tastingHome, '.tasting-home-page'),
  view('menu-tasting-new', tastingHome, '.tasting-create-chooser', {actions: ['[data-act="tastings-start-choice"]'], matrix: 'secondary'}),
  view('tasting-bottling-list', `${detail}&view=tastings`, '.tasting-list-section', {matrix: 'secondary'}),
  view('tasting-readonly', tasting, '.tasting-readonly-notes'),
  view('tasting-edit', tasting, '.tasting-edit-meta-panel', {actions: ['[data-act="tasting-edit-start"]']}),
  view('tasting-external', '/?externalTasting={externalId}', '[data-external-read]', {matrix: 'secondary'}),
  view('tasting-external-edit', '/?externalTasting={externalId}', '[data-external-edit]:not([hidden])', {actions: ['[data-act="tasting-external-edit"]'], matrix: 'secondary'}),
  view('tasting-flight', flight, '.tasting-flight-members'),
  view('tasting-flight-planned', '/?view=tasting-flight&flight={plannedId}', '.flight-plan-members'),
  view('menu-flight-add', flight, '[data-act="tasting-flight-attach"]', {actions: ['[data-act="tasting-flight-toggle-add"]'], matrix: 'secondary'}),
  view('modal-external-assign', '/?externalTasting={externalId}', '[data-act="tasting-external-assign-confirm"]', {actions: ['[data-act="tasting-external-assign"]'], matrix: 'secondary'}),
  view('modal-new', '/', '#new-bottle-choice-form', {actions: ['header [data-act="new"]'], matrix: 'secondary'}),
  view('modal-new-bottling', '/', '#bottling-form', {actions: ['header [data-act="new"]', '[data-act="new-bottling-direct"]']}),
  view('modal-extension-preview', '/', '#import-panel [data-act="import-apply"]', {guardedDismissal: true, actions: [{hash: {version: 2, source: 'external', fields: {name: 'Imported reference', abv: 46}, distilleryName: 'Visual Islay Distillery'}}], matrix: 'secondary'}),
  view('modal-extension-existing', detail, '[data-act="import-existing-edit"]', {actions: [{hash: {version: 2, source: 'external', fields: {name: 'Designsystem Test Bottle', whiskybaseId: '12345'}}}], matrix: 'secondary'}),
  view('modal-edit', detail, '#bottling-form', {actions: ['[data-act="edit-bottling"]'], matrix: 'secondary'}),
  view('modal-bottle-new', detail, '#bottle-form', {actions: ['[data-act="add-bottle"]']}),
  view('modal-bottle-edit', detail, '#bottle-form', {actions: ['[data-act="edit-bottle"]'], matrix: 'secondary'}),
  view('modal-confirm', detail, '#modal-root .ds-modal-footer', {actions: ['[data-act="delete-bottling"]'], matrix: 'secondary'}),
  view('modal-tags', detail, '[data-tag-editor]', {actions: [split, '[data-act="edit-tags"][data-kind="bottling"]']}),
  view('modal-tag-rename', settings, '[data-tag-rename]', {actions: [settingsTab('tags'), '[data-act="rename-tag"]'], matrix: 'secondary'}),
  view('modal-saved-view-save', '/', '[data-view-name]', {actions: [savedMenu, '[data-act="collection-view-save"]'], matrix: 'secondary'}),
  view('modal-saved-view-rename', '/', '[data-view-name]', {actions: [savedMenu, '[data-act="collection-view-apply"][data-id="visual-view"]', savedMenu, '[data-act="collection-view-rename"]'], matrix: 'secondary'}),
  view('modal-scan', '/', '#scan-error[data-status="error"]', {actions: ['header [data-act="scan"]'], matrix: 'secondary'}),
  view('modal-photo', detail, '#modal-root .photo-lightbox', {actions: ['.hero-photo-open']}),
  view('modal-document', detail, '.document-preview-stage img', {actions: ['[data-act="preview-file"]'], matrix: 'secondary'}),
  view('modal-photo-editor', detail, '.photo-editor-image canvas', {actions: ['[data-act="photo-editor-open"]']}),
  view('modal-photo-adjustments', detail, '#photo-editor-panel-adjustments:not([hidden])', {actions: ['[data-act="photo-editor-open"]', '#photo-editor-tab-adjustments'], matrix: 'secondary'}),
  view('modal-distillery', settings, '#distillery-form', {actions: [settingsTab('distilleries'), '[data-act="add-distillery"]'], matrix: 'secondary'}),
  view('modal-map-preview', map, '#modal-root .warehouse-bottle-preview', {actions: ['.map-bottling-link'], matrix: 'secondary'}),
  view('modal-flight', tastingHome, '#modal-root .flight-plan-form', {actions: ['.tasting-flight-home [data-act="flight-plan-new"]'], matrix: 'secondary'}),
  view('modal-flight-expanded', tastingHome, '#modal-root .flight-plan-form', {guardedDismissal: true, actions: ['.tasting-flight-home [data-act="flight-plan-new"]'], matrix: 'primary'}),
  view('modal-flight-help', tastingHome, '#modal-root .flight-plan-help', {guardedDismissal: true, actions: ['.tasting-flight-home [data-act="flight-plan-new"]', '#modal-root [data-act="flight-plan-help"]'], matrix: 'secondary'}),
  view('modal-flight-new', tastingHome, '#modal-root [data-flight-name]', {actions: ['[data-act="tasting-flight-new"]'], matrix: 'secondary'}),
  view('tasting-flight-edit', flight, '.tasting-flight-page [data-flight-name]', {actions: ['[data-act="tasting-flight-edit"]'], matrix: 'secondary'}),
  view('modal-room', '/?view=warehouse', '#warehouse-form', {actions: ['[data-act="warehouse-room-new"]'], matrix: 'secondary'}),
  view('modal-furniture', rooms, '#warehouse-form', {actions: [plan, '[data-act="warehouse-furniture-new"]']}),
  view('modal-furniture-manage', rooms, '#modal-root .dialog', {actions: [plan, '[data-act="warehouse-select-furniture"]', '[data-act="warehouse-furniture-manage"]'], matrix: 'secondary'}),
  view('modal-furniture-bulk', shelves, '.warehouse-furniture-bulk-manager', {actions: ['[data-act="warehouse-furniture-bulk"]'], matrix: 'secondary'}),
  view('modal-furniture-bulk-edit', shelves, '.warehouse-bulk-field', {actions: ['[data-act="warehouse-furniture-bulk"]', '[data-act="warehouse-toggle-furniture"]', '[data-act="warehouse-bulk-edit"]'], matrix: 'secondary'}),
  view('modal-warehouse-photo', shelves, '.warehouse-photo-lightbox img', {actions: ['.warehouse-wall-furniture-edit', '[data-act="warehouse-photo-open"]'], matrix: 'secondary'}),
  view('modal-shelf-edit', shelves, '#warehouse-form', {actions: ['.warehouse-wall-furniture-edit', '[data-act="warehouse-shelf-edit"]'], matrix: 'secondary'}),
  view('modal-shelf-contents', shelves, '.warehouse-shelf-detail-grid', {actions: [{press: '.warehouse-wall-bay[data-act="warehouse-shelf-view"]', key: 'Enter'}], matrix: 'secondary'}),
  view('modal-warehouse-bottle', shelves, '.warehouse-bottle-preview', {actions: ['.warehouse-wall-bottle [data-act="warehouse-bottle-select"]', '[data-act="warehouse-bottles-preview-selected"]'], matrix: 'secondary'}),
  view('modal-warehouse-assign', finder, '#warehouse-form', {actions: ['.warehouse-finder-card [data-act="warehouse-assign"]']}),
  view('modal-warehouse-transfer', rooms, '#modal-root .dialog', {actions: [plan, '[data-act="warehouse-rooms-transfer"]'], matrix: 'secondary'}),
  view('modal-backup-profile', settings, '#backup-profile-form', {actions: [settingsTab('backups'), {fill: '#backup-admin-key', value: 'a'.repeat(64)}, '#backup-unlock-form button[type="submit"]', '[data-act="backup-new"]'], matrix: 'secondary'}),
  view('modal-backup-restore', settings, '#backup-restore-form', {actions: [settingsTab('backups'), {fill: '#backup-admin-key', value: 'a'.repeat(64)}, '#backup-unlock-form button[type="submit"]', '[data-act="backup-restore"]'], matrix: 'secondary'}),
  view('modal-backup-delete', settings, '[data-act="backup-confirm-delete"]', {actions: [settingsTab('backups'), {fill: '#backup-admin-key', value: 'a'.repeat(64)}, '#backup-unlock-form button[type="submit"]', '[data-act="backup-delete"]'], matrix: 'secondary'}),
  view('connection-failed', '/', '#retry-connection', {matrix: 'secondary'}),
  // Auth scenarios run last against real isolated sessions. No cookies are
  // retained from earlier runs and no production credentials are involved.
  view('auth-login', '/', '#auth-login-form', {session: 'anonymous'}),
  view('auth-first-password', '/', '#auth-change-form', {session: 'temporary', matrix: 'secondary'}),
  view('menu-drawer-admin', '/', '#site-drawer:not([hidden]) .auth-drawer-actions', {actions: ['#menu-button'], session: 'admin', matrix: 'primary'}),
  view('menu-drawer-user', '/', '#site-drawer:not([hidden]) .auth-drawer-actions', {actions: ['#menu-button'], session: 'user', matrix: 'secondary'}),
  view('auth-password-change', '/', '#auth-change-form', {actions: ['#menu-button', '[data-act="auth-open-change"]'], session: 'admin', matrix: 'secondary'}),
  settingsView('users', {session: 'admin', ready: '.auth-user-row [data-act="auth-reset-user"]'}),
  view('modal-auth-reset', settings, '#auth-reset-form', {actions: [settingsTab('users'), '[data-act="auth-reset-user"]'], session: 'admin'}),
  view('modal-auth-role', settings, '#auth-role-form', {actions: [settingsTab('users'), '[data-act="auth-change-role"]:not(:disabled)'], session: 'admin', matrix: 'secondary', baseFeature: 'auth-user-role'}),
  view('modal-auth-delete', settings, '[data-act="auth-confirm-delete"]', {actions: [settingsTab('users'), '[data-act="auth-delete-user"]'], session: 'admin', matrix: 'secondary'}),
  view('modal-auth-required', settings, '[data-act="auth-confirm-required"]', {actions: [settingsTab('users'), '[data-act="auth-toggle-required"]'], session: 'admin', matrix: 'secondary'}),
  // Dev toolbar uses a separate opt-in server and a stable, sanitized snapshot.
  view('menu-debug-toolbar', '/', '#wcm-debug .wcm-debug-bar', {debug: true, baseFeature: 'debug-toolbar'}),
  view('menu-debug-api', '/', '#wcm-debug-detail:not([hidden])', {debug: true, baseFeature: 'debug-toolbar', actions: ['[data-debug-panel="api"]']}),
  ...['route', 'errors', 'cache', 'runtime'].map(id => view(`menu-debug-${id}`, '/', '#wcm-debug-detail:not([hidden])', {
    debug: true, baseFeature: 'debug-toolbar', actions: [`[data-debug-panel="${id}"]`], matrix: 'secondary'})),
  view('menu-debug-minimized', '/', '#wcm-debug[data-minimized="true"]', {debug: true, baseFeature: 'debug-toolbar', actions: ['.wcm-debug-minimize'], matrix: 'secondary'}),
];

/**
 * Returns intentional width/theme pairs instead of a blanket cross product.
 * @param {!Object} scenario Visual scenario definition.
 * @return {Array<[number, string]>} Capture dimensions and themes.
 */
export function captureMatrix(scenario) {
  if (scenario.matrix === 'secondary') return [[390, 'dark'], [1440, 'light']];
  const widths = scenario.matrix === 'responsive' ? [320, 390, 768, 1024, 1440] : [390, 1440];
  return widths.flatMap(width => [/** @type {[number, string]} */ ([width, 'light']), /** @type {[number, string]} */ ([width, 'dark'])]);
}

/**
 * Selects scenarios for the comparison side. Only independently verified
 * missing base features may exclude their explicitly associated scenarios.
 * @param {boolean=} comparisonBase Whether the base checkout is selected.
 * @param {string[]=} unavailableBaseFeatures Feature identifiers absent from the base API.
 * @return {!Array<!Object>} Required scenarios for this checkout.
 */
export function scenariosForSide(comparisonBase = false, unavailableBaseFeatures = []) {
  return scenarios.filter(scenario => scenarioApplies(scenario.side, comparisonBase) &&
    (!comparisonBase || !unavailableBaseFeatures.includes(scenario.baseFeature)));
}

/**
 * Returns the complete screenshot IDs expected for one comparison side.
 * @param {boolean=} comparisonBase Whether the base checkout is selected.
 * @param {string[]=} unavailableBaseFeatures Feature identifiers absent from the base API.
 * @return {string[]} Unique planned screenshot identifiers.
 */
export function captureIds(comparisonBase = false, unavailableBaseFeatures = []) {
  return scenariosForSide(comparisonBase, unavailableBaseFeatures)
    .flatMap(scenario => captureMatrix(scenario).map(([width, theme]) => `${scenario.name}__${width}__${theme}`));
}

/**
 * A declared dirty scenario must exercise the leave dialog on the candidate.
 * Only a comparison base that predates the shared edit guard uses its old
 * direct Escape contract; a missing guard on the candidate is a regression.
 * @param {{guardedDismissal?: boolean}} scenario Visual scenario definition.
 * @param {boolean} comparisonBase Whether the target is the comparison base.
 * @param {boolean} guardAvailable Whether the target checkout contains the shared edit guard.
 * @return {boolean} Whether Escape must request confirmation before discarding the draft.
 */
export function expectsGuardedDismissal(scenario, comparisonBase, guardAvailable) {
  return Boolean(scenario.guardedDismissal && (!comparisonBase || guardAvailable));
}
