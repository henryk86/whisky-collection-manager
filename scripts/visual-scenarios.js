/** Declarative visual coverage: unique UI states, not every combination of data. */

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
// A lazy warehouse action may finish after the next animation frame. Wait for
// the real 2D plan before another action can target controls replaced by it.
const planReady = '.warehouse-map-wrap svg.warehouse-floor';
const plan = ['[data-act="warehouse-plan-mode"][data-mode="2d"]', {waitFor: planReady}];
const sampleSearch = {fill: '#search', value: 'Visual sample'};
/**
 * Locates the bottle/sample breakdown once the search has left only the sample
 * fixtures. A missing breakdown fails the capture instead of hiding it.
 * @param {number} count Expected number of matching cards.
 * @return {string} CSS selector for the breakdown in the statistics tiles.
 */
const sampleTiles = count => `main:has(.whisky-card:nth-child(${count})):not(:has(.whisky-card:nth-child(${count + 1}))) .stats .stat small`;

/**
 * Locates the navigation control for a settings section.
 * @param {string} id Section identifier.
 * @return {string} CSS selector for its navigation control.
 */
const settingsTab = id => `[data-settings-section="${id}"]`;

/**
 * A visual scenario opens a real application route and operates its controls.
 * Actions are CSS selectors or explicit readiness, input, keyboard, file or hash steps. The ready selector
 * must be visible, not merely present in a hidden panel. Each checkout owns
 * its scenario definitions. `guardedDismissal` marks retained unsaved drafts;
 * `baseFeature` identifies capability probes, not exclusions from the plan.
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

const roomTransferAction = '[data-act="warehouse-rooms-transfer"]';
const roomTransferReady = '#modal-root #warehouse-room-transfer #warehouse-room-export-form';
const roomTransferSettings = {route: settings, ready: '[data-settings-panel="transfer"]:not([hidden])', actions: [settingsTab('transfer')]};

const capture = '/?view=quick-capture';
const multiDetail = '/?bottling={multiId}';
const mixedRooms = '/?view=warehouse&section=rooms&room={mixedRoomId}';
const mixedShelves = '/?view=warehouse&section=shelves&room={mixedRoomId}';
const unlock = [settingsTab('backups'), {fill: '#backup-admin-key', value: 'a'.repeat(64)}, '#backup-unlock-form button[type="submit"]'];
const phone = ['[data-act="quick-capture-switch-role"]'];
const manualPairing = [...phone, '.quick-capture-fallback summary'];
const planner = ['.tasting-flight-home [data-act="flight-plan-new"]'];
const generate = '[data-act="flight-plan-generate"]';
const restoreUpload = [...unlock, {file: '#backup-import-zip-form [name="archive"]', fixture: 'archive', name: 'Sicherung-2026-11-20.zip', mime: 'application/zip'}, '#backup-import-zip-form button[type="submit"]'];
const applyRestore = [...restoreUpload, {check: '#backup-apply-zip-form [name="acknowledge"]'}, '#backup-apply-zip-form button[type="submit"]'];
const photoUpload = {file: 'input[data-bottle-photos]', fixture: 'photo', name: 'Testfoto.png', mime: 'image/png'};
const captureButton = '.capture-header-button .capture-header-indicator';

// The additional fixture is seeded only after the legacy catalog has been captured.
// Each state uses the real renderer and controls; bounded dynamic inputs are supplied
// at the HTTP boundary by the visual fixture, not by inserting replacement markup.
const extendedScenarios = [
  view('quick-capture-laptop-setup', capture, '.quick-capture-laptop-setup', {baseFeature: 'quick-capture', matrix: 'primary'}),
  view('quick-capture-phone-setup', capture, '.quick-capture-phone-setup', {baseFeature: 'quick-capture', actions: phone}),
  view('quick-capture-phone-code', capture, '#quick-capture-join-form', {baseFeature: 'quick-capture', actions: [...manualPairing, {fill: '[name="captureDeviceName"]', value: 'Mein iPhone'}, {fill: '[name="captureCode"]', value: '0123456789abcdef'}], matrix: 'secondary'}),
  view('quick-capture-pairing-qr', capture, '.quick-capture-qr', {baseFeature: 'quick-capture', captureState: 'producer-waiting', matrix: 'primary'}),
  view('quick-capture-pairing-code', capture, '.quick-capture-pairing-copy details[open] dd', {baseFeature: 'quick-capture', captureState: 'producer-waiting', actions: ['.quick-capture-fallback summary'], matrix: 'secondary'}),
  view('quick-capture-paired', capture, '.quick-capture-device-status[data-availability="online"]', {baseFeature: 'quick-capture', captureState: 'producer-online'}),
  view('quick-capture-pending-list', capture, '.quick-capture-queue-item [data-act="open"][data-bottle-id]', {baseFeature: 'quick-capture', captureState: 'producer-online', matrix: 'secondary'}),
  view('quick-capture-completed-open', capture, '[data-reconcile-key="capture-completed-list"][open] [data-act="open"][data-bottle-id]', {baseFeature: 'quick-capture', captureState: 'producer-completed', actions: ['[data-reconcile-key="capture-completed-list"] > summary'], matrix: 'secondary'}),
  view('quick-capture-offline', capture, '.quick-capture-device-status[data-availability="offline"]', {baseFeature: 'quick-capture', captureState: 'producer-offline', matrix: 'secondary'}),
  view('quick-capture-phone-waiting', capture, '.quick-capture-page .empty-state', {baseFeature: 'quick-capture', captureState: 'receiver-waiting', matrix: 'primary'}),
  view('quick-capture-phone-active', capture, '.quick-capture-active [data-photo-tile]', {baseFeature: 'quick-capture', captureState: 'receiver-active'}),
  view('quick-capture-phone-settings', capture, '.quick-capture-page details[open] [name="captureDeviceName"]', {baseFeature: 'quick-capture', captureState: 'receiver-active', actions: ['.quick-capture-page details[data-reconcile-key="capture-device-settings"] > summary'], matrix: 'secondary'}),
  view('quick-capture-phone-upload-failed', capture, '[data-act="quick-capture-retry"]', {baseFeature: 'quick-capture', captureState: 'receiver-active', responseCase: 'photo-failure', actions: [photoUpload], matrix: 'secondary'}),
  view('modal-capture-retry', capture, '#modal-root [data-act="modal-confirm-accept"]', {baseFeature: 'quick-capture', captureState: 'receiver-active', responseCase: 'photo-failure', actions: [photoUpload, '[data-act="quick-capture-retry"]'], matrix: 'secondary'}),
  view('modal-capture-discard', capture, '#modal-root [data-act="modal-confirm-accept"]', {baseFeature: 'quick-capture', captureState: 'receiver-active', responseCase: 'photo-failure', actions: [photoUpload, '[data-act="quick-capture-discard"]'], matrix: 'secondary'}),
  view('modal-capture-finish-empty', capture, '#modal-root [data-act="modal-confirm-accept"]', {baseFeature: 'quick-capture', captureState: 'receiver-empty', actions: ['[data-act="quick-capture-finish"]'], matrix: 'secondary'}),
  view('modal-capture-disconnect', capture, '#modal-root [data-act="modal-confirm-accept"]', {baseFeature: 'quick-capture', captureState: 'producer-online', actions: ['[data-act="quick-capture-disconnect-receiver"]'], matrix: 'secondary'}),
  view('modal-capture-end', capture, '#modal-root [data-act="modal-confirm-accept"]', {baseFeature: 'quick-capture', captureState: 'producer-online', actions: ['[data-act="quick-capture-end"]'], matrix: 'secondary'}),
  view('modal-capture-scanner', capture, '#scan-error[data-status="error"]', {baseFeature: 'quick-capture', actions: [...phone, '[data-act="quick-capture-scan"]'], matrix: 'secondary'}),
  view('modal-capture-scanner-camera', capture, '#scan-reader video', {baseFeature: 'quick-capture', actions: [...phone, '[data-act="quick-capture-scan"]'], camera: true, matrix: 'secondary'}),
  view('modal-scan-camera', '/', '#scan-reader video', {actions: ['header [data-act="scan"]'], camera: true, matrix: 'secondary'}),
  view('capture-header-online', '/', `${captureButton}[data-availability="online"]`, {overlay: true, baseFeature: 'quick-capture-header', captureState: 'producer-online', matrix: 'responsive'}),
  view('capture-header-offline', '/', `${captureButton}[data-availability="offline"]`, {overlay: true, baseFeature: 'quick-capture-header', captureState: 'producer-offline', matrix: 'secondary'}),
  view('capture-header-waiting', '/', `${captureButton}[data-availability="waiting"]`, {overlay: true, baseFeature: 'quick-capture-header', captureState: 'producer-waiting', matrix: 'secondary'}),
  view('capture-header-long-name', '/', `${captureButton}[data-availability="online"]`, {overlay: true, baseFeature: 'quick-capture-header', captureState: 'producer-long', matrix: 'responsive'}),
  view('capture-header-receiver', '/', `${captureButton}[data-availability="online"]`, {overlay: true, baseFeature: 'quick-capture-header', captureState: 'receiver-active'}),
  view('modal-flight-proposal', tastingHome, '.flight-plan-proposal li', {actions: [...planner, {fill: '[data-flight-plan-count]', value: '3'}, generate], guardedDismissal: true}),
  view('modal-flight-no-candidates', tastingHome, '.flight-plan-preview .hint:not(:has(+ .flight-plan-proposal))', {actions: [...planner, '.flight-plan-advanced > summary', {fill: '[data-flight-plan-age-mode]', value: 'range'}, {fill: '[data-flight-plan-age-min]', value: '99'}, {fill: '[data-flight-plan-age-max]', value: '100'}, {check: '[name="flight-plan-strict"]'}, generate], guardedDismissal: true, matrix: 'secondary'}),
  view('modal-flight-filtered', '/', '.flight-plan-proposal li', {actions: [{fill: '#search', value: 'Visual flight'}, '[data-act="collection-flight-plan"]', {fill: '[data-flight-plan-count]', value: '3'}, generate], guardedDismissal: true, matrix: 'secondary'}),
  view('modal-flight-similar', tastingHome, '[data-flight-plan-focus-wrap]:not([hidden])', {actions: [...planner, {fill: '[data-flight-plan-style]', value: 'similar'}], guardedDismissal: true, matrix: 'secondary'}),
  view('tasting-flight-in-progress', '/?view=tasting-flight&flight={progressFlightId}', '[data-act="flight-plan-record"]'),
  view('tasting-flight-completed', '/?view=tasting-flight&flight={completedFlightId}', '.tasting-flight-members'),
  view('tasting-flight-unavailable', '/?view=tasting-flight&flight={missingFlightId}', '.flight-plan-members', {matrix: 'secondary'}),
  view('bottling-multiple-photos-bottles', multiDetail, '.bottle-entry:nth-child(2)', {}),
  view('modal-photo-multiple', multiDetail, '.photo-lightbox-count', {actions: ['.hero-photo-open', '[data-act="photo-next"]']}),
  view('modal-photo-zoom-pan', multiDetail, '[data-act="photo-zoom-reset"]:not(:disabled)', {actions: ['.hero-photo-open', '[data-act="photo-zoom-in"]', '[data-act="photo-zoom-in"]', '[data-act="photo-zoom-in"]'], panPhoto: true, matrix: 'secondary'}),
  view('modal-photo-mask', multiDetail, '[data-photo-editor-mask-tools]:not([hidden])', {actions: ['[data-act="photo-editor-open"]', '#photo-editor-tab-cutout'], matrix: 'primary'}),
  view('modal-photo-original', multiDetail, '[data-photo-editor-existing-cutout]', {actions: ['[data-act="photo-editor-open"]', '#photo-editor-tab-cutout', '[data-act="photo-editor-toggle-cutout"]'], matrix: 'secondary', guardedDismissal: true}),
  view('operation-photo-upload', multiDetail, 'dialog.operation-statuses[open] [data-stage="uploading"]', {actions: [photoUpload], responseCase: 'photo-hold', overlay: true, matrix: 'secondary'}),
  view('operation-backup-manual', settings, 'dialog.operation-statuses[open] [data-stage="preparing"]', {actions: [...unlock, '[data-act="backup-manual-download"]'], responseCase: 'backup-manual-hold', overlay: true, matrix: 'secondary'}),
  view('operation-backup-manual-minimized', settings, '.operation-toast-group .operation-toast[data-stage="preparing"]', {actions: [...unlock, '[data-act="backup-manual-download"]', '.operation-minimize'], responseCase: 'backup-manual-hold', overlay: true, matrix: 'secondary'}),
  view('settings-backup-history', settings, '.backup-job-list [role="listitem"]', {actions: unlock, responseCase: 'backup-history'}),
  view('settings-backup-password', settings, '#backup-password-previous', {actions: [...unlock, '.backup-encryption details summary'], responseCase: 'backup-history', matrix: 'secondary'}),
  view('modal-backup-cloud', settings, '[data-backup-cloud]:not([hidden])', {actions: [...unlock, '[data-act="backup-new"]', {fill: '#backup-profile-form [name="provider"]', value: 'dropbox'}], guardedDismissal: true, matrix: 'secondary'}),
  view('modal-backup-unlock-archive', settings, '#backup-unlock-zip-form', {actions: [...unlock, '[data-act="backup-restore"]', {check: '#backup-restore-form [name="acknowledge"]'}, '#backup-restore-form button[type="submit"]'], responseCase: 'backup-prepare', matrix: 'secondary'}),
  view('modal-backup-preview', settings, '#backup-apply-zip-form', {actions: restoreUpload, responseCase: 'restore-preview'}),
  view('operation-backup-restore-upload', settings, 'dialog.operation-statuses[open] [data-stage="uploading"]', {actions: restoreUpload, responseCase: 'restore-upload-hold', overlay: true, matrix: 'secondary'}),
  view('operation-backup-restore-apply', settings, 'dialog.operation-statuses[open] [data-stage="preparing"]', {actions: applyRestore, responseCase: 'restore-apply-hold', overlay: true, matrix: 'secondary'}),
  view('operation-backup-cleanup-pending', settings, 'dialog.operation-statuses[open] [data-act="backup-finish-restore"]', {actions: applyRestore, responseCase: 'restore-cleanup', overlay: true, matrix: 'secondary'}),
  view('operation-backup-restore-success', settings, 'dialog.operation-statuses[open] [data-act="backup-finish-restore"]', {actions: applyRestore, responseCase: 'restore-success', overlay: true, matrix: 'secondary'}),
  view('settings-backup-safety-empty', settings, '#backup-safety-copies .muted', {actions: unlock, matrix: 'secondary'}),
  view('settings-backup-safety-list', settings, '#backup-safety-copies [data-act="backup-safety-delete"]', {actions: unlock, responseCase: 'backup-safety', matrix: 'secondary'}),
  view('modal-backup-safety-delete', settings, '#modal-root [data-act="backup-safety-confirm-delete"]', {actions: [...unlock, '#backup-safety-copies [data-act="backup-safety-delete"]'], responseCase: 'backup-safety', matrix: 'secondary'}),
  view('settings-categories-custom', settings, '[data-settings-panel="categories"] [data-category-id]:not([hidden])', {actions: [settingsTab('categories')], fixtureFeatures: ['custom-categories'], matrix: 'secondary'}),
  view('modal-category-edit', settings, '#modal-root #custom-category-form[data-id]', {actions: [settingsTab('categories'), '[data-act="rename-category"]'], fixtureFeatures: ['custom-categories'], matrix: 'secondary'}),
  view('warehouse-mixed-2d', mixedRooms, planReady, {actions: plan}),
  view('warehouse-mixed-3d', mixedRooms, '.warehouse-three-canvas'),
  view('warehouse-mixed-shelves', mixedShelves, '.warehouse-wall-scroll'),
  view('warehouse-3d-fullscreen', mixedRooms, '.warehouse-three-expanded .warehouse-three-canvas', {actions: ['[data-camera-fullscreen]'], overlay: true, matrix: 'secondary'}),
  view('modal-warehouse-door-ranges', mixedShelves, '.warehouse-door-ranges .warehouse-door-range', {actions: ['.warehouse-wall-furniture-edit', '[data-act="warehouse-furniture-edit"]', '.warehouse-door-range-add'], guardedDismissal: true, discardParentModal: '.warehouse-furniture-manager', matrix: 'secondary'}),
  view('modal-warehouse-room-occupied', mixedRooms, '[data-act="warehouse-confirm-delete-unassign"]', {actions: [...plan, '[data-act="warehouse-room-delete"]'], matrix: 'secondary'}),
  view('modal-warehouse-bulk-delete', mixedShelves, '[data-act="warehouse-confirm-delete"]', {actions: ['[data-act="warehouse-furniture-bulk"]', '[data-act="warehouse-bulk-select-all"]', '[data-act="warehouse-bulk-delete"]'], parentModal: '.warehouse-furniture-bulk-manager', matrix: 'secondary'}),
  view('warehouse-empty', '/?view=warehouse', '.warehouse-cards:not(:has(.warehouse-room-card))', {responseCase: 'warehouse-empty', matrix: 'secondary'}),
  view('modal-import-while-editor', multiDetail, '[data-act="import-continue"]', {actions: ['[data-act="edit-bottling"]', {fill: '#bottling-form [name="name"]', value: 'Vorhandener Entwurf'}, {hash: {version: 2, source: 'external', fields: {name: 'Imported reference', abv: 46}}}], parentModal: '#bottling-form', guardedDismissal: true, matrix: 'secondary'}),
  view('modal-unsaved-changes', multiDetail, '[data-act="modal-choice"][data-choice="discard"]', {actions: ['[data-act="edit-bottling"]', {fill: '#bottling-form [name="name"]', value: 'Nicht gespeicherter Name'}, {press: '#bottling-form [name="name"]', key: 'Escape'}], parentModal: '#bottling-form', guardedDismissal: true, matrix: 'primary'}),
  view('modal-edit-conflict', multiDetail, '[data-edit-resolution] [data-edit-choice]', {actions: ['[data-act="edit-bottling"]', {fill: '#bottling-form [name="name"]', value: 'Lokaler Entwurf'}, {remoteEdit: true}, '#bottling-form button[type="submit"]'], guardedDismissal: true, matrix: 'secondary'}),
  view('collection-filter-no-results', '/', '.empty-state', {actions: [{fill: '#search', value: 'Kein Treffer 2026'}], matrix: 'secondary'}),
  view('collection-pagination', '/?page=2', '.pagination-topline', {matrix: 'secondary'}),
  view('toast-error', multiDetail, '.operation-toast.error', {actions: [photoUpload], responseCase: 'photo-failure', overlay: true, matrix: 'secondary'}),
  view('toast-follow-up', '/', '.toast-with-action .toast-action', {notification: 'follow-up', overlay: true, matrix: 'secondary'}),
].map(scenario => ({...scenario, extended: true}));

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
  settingsView('categories', {ready: '[data-settings-panel="categories"] .distillery-no-results:not([hidden])', matrix: 'secondary'}),
  settingsView('tags', {matrix: 'secondary'}),
  settingsView('transfer', {matrix: 'secondary'}),
  settingsView('backups', {matrix: 'secondary'}),
  view('settings-backups-unlocked', settings, '#backup-profile-form, #backup-password-form', {actions: [settingsTab('backups'), {fill: '#backup-admin-key', value: 'a'.repeat(64)}, '#backup-unlock-form button[type="submit"]'], matrix: 'secondary'}),
  view('help', '/?view=help', '.help-page'),
  view('help-en', '/?view=help&lang=en', '.help-page', {matrix: 'secondary'}),
  view('map', map, '.map-bottling-link'),
  view('map-all', '/?view=map', '.map-layout', {actions: ['#map-all-distilleries'], matrix: 'secondary'}),
  view('warehouse', '/?view=warehouse', '.warehouse-room-card'),
  view('warehouse-2d', rooms, planReady, {actions: plan}),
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
  view('modal-extension-preview', '/', '#import-panel [data-act="import-apply"]', {guardedDismissal: true, actions: [{hash: {version: 2, source: 'external', fields: {name: 'Imported reference', abv: 46}, distilleryName: 'Visual Islay Distillery'}}, '#import-panel [data-import-field="name"]'], matrix: 'secondary'}),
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
  view('modal-category-create', settings, '#modal-root #custom-category-form', {actions: [settingsTab('categories'), '[data-act="add-category"]'], matrix: 'secondary'}),
  view('modal-map-preview', map, '#modal-root .warehouse-bottle-preview', {actions: ['.map-bottling-link'], matrix: 'secondary'}),
  view('modal-flight', tastingHome, '#modal-root .flight-plan-form', {actions: ['.tasting-flight-home [data-act="flight-plan-new"]'], matrix: 'secondary'}),
  view('modal-flight-expanded', tastingHome, '#modal-root .flight-plan-form', {guardedDismissal: true, actions: ['.tasting-flight-home [data-act="flight-plan-new"]'], matrix: 'primary'}),
  view('modal-flight-help', tastingHome, '#modal-root .flight-plan-help', {guardedDismissal: true, actions: ['.tasting-flight-home [data-act="flight-plan-new"]', '#modal-root [data-act="flight-plan-help"]'], matrix: 'secondary'}),
  view('modal-flight-new', tastingHome, '#modal-root [data-flight-name]', {actions: ['[data-act="tasting-flight-new"]'], matrix: 'secondary'}),
  view('tasting-flight-edit', flight, '.tasting-flight-page [data-flight-name]', {actions: ['[data-act="tasting-flight-edit"]'], matrix: 'secondary'}),
  view('modal-room', '/?view=warehouse', '#warehouse-form', {actions: ['[data-act="warehouse-room-new"]'], matrix: 'secondary'}),
  view('modal-furniture', rooms, '#warehouse-form', {actions: [...plan, '[data-act="warehouse-furniture-new"]']}),
  view('modal-furniture-manage', rooms, '#modal-root .dialog', {actions: [...plan, '[data-act="warehouse-select-furniture"]', '[data-act="warehouse-furniture-manage"]'], matrix: 'secondary'}),
  view('modal-furniture-bulk', shelves, '.warehouse-furniture-bulk-manager', {actions: ['[data-act="warehouse-furniture-bulk"]'], matrix: 'secondary'}),
  view('modal-furniture-bulk-edit', shelves, '.warehouse-bulk-field', {actions: ['[data-act="warehouse-furniture-bulk"]', '[data-act="warehouse-toggle-furniture"]', '[data-act="warehouse-bulk-edit"]'], matrix: 'secondary'}),
  view('modal-warehouse-photo', shelves, '.warehouse-photo-lightbox img', {actions: ['.warehouse-wall-furniture-edit', '[data-act="warehouse-photo-open"]'], matrix: 'secondary'}),
  view('modal-shelf-edit', shelves, '#warehouse-form', {actions: ['.warehouse-wall-furniture-edit', '[data-act="warehouse-shelf-edit"]'], matrix: 'secondary'}),
  view('modal-shelf-contents', shelves, '.warehouse-shelf-detail-grid', {actions: [{press: '.warehouse-wall-bay[data-act="warehouse-shelf-view"]', key: 'Enter'}], matrix: 'secondary'}),
  view('modal-warehouse-bottle', shelves, '.warehouse-bottle-preview', {actions: ['.warehouse-wall-bottle [data-act="warehouse-bottle-select"]', '[data-act="warehouse-bottles-preview-selected"]'], matrix: 'secondary'}),
  view('modal-warehouse-assign', finder, '#warehouse-form', {actions: ['.warehouse-finder-card [data-act="warehouse-assign"]']}),
  view('modal-warehouse-transfer', roomTransferSettings.route, roomTransferReady, {actions: [...roomTransferSettings.actions, roomTransferAction], matrix: 'secondary', baseFeature: 'warehouse-room-transfer'}),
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
  ...extendedScenarios,
  view('cask-overview', '/?view=casks', '.cask-table-row', {matrix: 'primary'}),
  view('cask-detail', '/?view=casks&participation={caskId}', '.cask-position', {matrix: 'primary'}),
  view('cask-editor', '/?view=casks&participation={caskId}', '#cask-form', {actions: ['[data-mode="add-position"]'], matrix: 'secondary'}),
  view('cask-receive', '/?view=casks&participation={caskId}', '#cask-form', {actions: ['[data-mode="receive"]:not(:disabled)'], matrix: 'secondary'}),
  // Samples are seeded last on this server, so all captures above keep their
  // sample-free collection. The following debug server has its own data.
  view('collection-samples', '/', sampleTiles(2), {actions: [sampleSearch], fixtureFeatures: ['collection-samples'], matrix: 'primary'}),
  view('collection-samples-bottles', '/?mode=bottles', sampleTiles(4), {actions: [sampleSearch], fixtureFeatures: ['collection-samples'], matrix: 'secondary'}),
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
 * Validates and selects the scenarios declared by the actual target checkout.
 * Legacy "head" entries belong to that checkout now, irrespective of its
 * role in a later PR. Legacy "base" entries described its former predecessor
 * and were never part of its own capture set.
 * @param {!Array<!Object>=} catalog Target revision's scenario catalog.
 * @return {!Array<!Object>} Required scenarios, retaining their own route, actions, readiness and matrix.
 */
export function scenariosForCheckout(catalog = scenarios) {
  if (!Array.isArray(catalog) || !catalog.length) throw new Error('Missing or empty visual scenario catalog.');
  const names = new Set();
  for (const scenario of catalog) {
    if (!scenario || typeof scenario.name !== 'string' || !/^[a-z0-9-]+$/.test(scenario.name) || names.has(scenario.name) ||
        typeof scenario.route !== 'string' || typeof scenario.ready !== 'string' || !scenario.ready ||
        (scenario.actions !== undefined && !Array.isArray(scenario.actions))) {
      throw new Error('Invalid or duplicate visual scenario: ' + scenario?.name);
    }
    names.add(scenario.name);
  }
  const plan = catalog.filter(scenario => scenario.side !== 'base');
  if (!plan.length) throw new Error('Empty visual capture plan.');
  return plan;
}

/**
 * Returns the complete screenshot IDs expected for a checkout's own catalog.
 * @param {!Array<!Object>=} catalog Target revision's scenario catalog.
 * @return {string[]} Unique planned screenshot identifiers.
 */
export function captureIds(catalog = scenarios) {
  return scenariosForCheckout(catalog)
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
