import {replaceContent} from './js/ui/dom-renderer.js';
import {t, initializeLanguage} from './js/i18n/index.js';
import {request, requestCachedJson, takeMutationUpdates, takeUpdatedResource, clearResourceCache} from './js/api.js';
import {createState} from './js/state.js';
import {pageFromSearch, overviewModeFromSearch} from './js/domain/pagination.js';
import {createSelectors} from './js/domain/selectors.js';
import {parseRoute} from './js/navigation/routes.js';
import {createNavigation} from './js/navigation/controller.js';
import {createThemeController} from './js/theme/controller.js';
import {createModal} from './js/ui/modal.js';
import {createFilePreview} from './js/features/file-preview.js';
import {createPhotoViewer} from './js/ui/photo-viewer.js';
import {createShell} from './js/ui/shell.js';
import {toast} from './js/ui/notifications.js';
import {runAction} from './js/ui/action-result.js';
import {loadResources} from './js/ui/refresh-resources.js';
import {bindEvents} from './js/events.js';
import {createAuthController} from './js/features/auth/controller.js';
import {loadTemplates} from './js/ui/templates.js';
import {lazyController} from './js/ui/lazy-controller.js';
import {loadingState} from './js/ui/content.js';

const renderTemplate = await loadTemplates('app.html');
await initializeLanguage();
const root = document.querySelector('#app');
const state = createState(parseRoute(location.search));
state.pageNumber = pageFromSearch(location.search);
state.overviewMode = overviewModeFromSearch(location.search);
const selectors = createSelectors(state);
const theme = createThemeController();
const modal = createModal({
  state,
  /** Stops the active scanner and closes any file preview. */
  onClose: () => {scanner.current()?.stopScan(); filePreview.close();},
});
const filePreview = createFilePreview({modal, state});
const photoViewer = createPhotoViewer({state, showModal: modal.showModal});
const navigation = createNavigation({state, render, closeModal: modal.closeModal});
const {navigate} = navigation;
const shell = createShell({root, state, applyTheme: theme.applyTheme, renderModal: modal.renderModal});
const viewOptions = {state, selectors, shell, navigate, refresh, ...modal};
const auth = createAuthController({root, state, render, refresh, applyTheme: theme.applyTheme, ...modal});

const home = lazyController(async () => (await import('./js/views/home.js')).createHomeView(viewOptions));
const detail = lazyController(async () => (await import('./js/views/detail.js')).createDetailView({...viewOptions, action}));
const tastings = lazyController(async () => (await import('./js/views/tastings.js')).createTastingsView(viewOptions));
const settingsView = lazyController(async () => {
  const [{createSettingsView}] = await Promise.all([import('./js/views/settings.js'), settings.load(), backup.load()]);
  return createSettingsView(state, auth);
});
const help = lazyController(async () => (await import('./js/views/help.js')).helpView);
const analytics = lazyController(async () => (await import('./js/views/analytics.js')).createAnalyticsView({state, shell}));
const warehouse = lazyController(async () => (await import('./js/views/warehouse.js')).createWarehouseView({...viewOptions, modal}));
const settings = lazyController(async () => (await import('./js/features/settings-controller.js')).createSettingsController({
  state, action, navigate, ...modal,
  /**
   * Refreshes the map selection after coordinates change.
   * @param {string} id Updated distillery identifier.
   */
  onDistilleryLocationChanged: id => {if (state.page === 'map') map.current()?.centerOnUpdatedLocation(id);},
}));
const map = lazyController(async () => {
  const [{createMapView}, controller] = await Promise.all([import('./js/views/map.js'), settings.load()]);
  return createMapView({state, shell, navigate, settings: controller});
});
const photoEditor = lazyController(async () => (await import('./js/features/photo-editor/controller.js')).createPhotoEditor({state, ...modal, action}));
const backup = lazyController(async () => (await import('./js/features/backups/controller.js')).createBackupController({state, render, ...modal}));
const codeResolver = lazyController(async () => (await import('./js/features/scanner/resolve-code.js')).createCodeResolver({state, navigate, toast, ...modal}));
const scanner = lazyController(async () => {
  const [{createScanner}, resolveCode] = await Promise.all([import('./js/features/scanner/controller.js'), codeResolver.load()]);
  return createScanner({state, showModal: modal.showModal, resolveCode});
});
const editors = lazyController(async () => {
  const [{createEditors}, {createBottlingForm}, {createBottleForm}] = await Promise.all([
    import('./js/features/editor-controller.js'), import('./js/features/forms/bottling.js'), import('./js/features/forms/bottle.js'),
  ]);
  return createEditors({
    state, selectors, ...modal, navigate, action,
    bottlingForm: createBottlingForm({state, selectors}),
    bottleForm: createBottleForm({state, selectors}),
    /**
     * Reads the image token from the initialized external import.
     * @return {*} Staged external-import image token, if present.
     */
    getPendingImageToken: () => externalImport.current()?.getPendingImageToken(),
    /** Marks the staged import image as committed. */
    markImageAttached: () => {externalImport.current()?.markImageAttached();},
  });
});
const externalImport = lazyController(async () => {
  const [{createWhiskybase}, controller] = await Promise.all([import('./js/features/whiskybase/controller.js'), editors.load()]);
  return createWhiskybase({state, navigate, ...modal, action, ...controller});
});

let authorized = false;
let sequence = 0;
let pendingRoute = null;
const pendingFull = new Map();

/**
 * Identifies the route independently of data availability.
 * @return {string} Current route identity, including selected record.
 */
function routeKey() {return [state.page, state.selected, state.tastingId, state.flightId].join(':');}

/**
 * Selects the lazily initialized controller for the active route.
 * @return {ReturnType<typeof lazyController>} Feature required by the current page.
 */
function routeController() {
  switch (state.page) {
    case 'detail': return detail;
    case 'map': return map;
    case 'analytics': return analytics;
    case 'help': return help;
    case 'settings': return settingsView;
    case 'warehouse': return warehouse;
    case 'tastings-home': case 'tastings': case 'external-tastings': case 'tasting': case 'external-tasting': case 'tasting-flight': return tastings;
    default: return home;
  }
}

/**
 * Checks the data requirements before mounting the active view.
 * @return {boolean} Whether the current page has its required resource, not merely a partial collection.
 */
function hasRouteData() {
  if (state.page === 'detail') return state.detailResource?.bottling?.id === state.selected && state.detailStorageStatus !== 'loading';
  return routeResources().every(kind => Boolean(state[kind]));
}

/**
 * Flights with a plan display physical storage locations, including a retained
 * plan after the flight starts. Flights without a plan need no warehouse.
 * @param {?Object} collection Current or freshly validated collection.
 * @return {boolean} Whether the selected flight requires storage data.
 */
function flightNeedsWarehouse(collection) {
  return (collection?.tastingFlights || []).some(flight => flight.id === state.selected && (flight.phase === 'planned' || Boolean(flight.planItems?.length)));
}

/**
 * Selects independent resources needed by the active view, not its optional actions.
 * @return {string[]} Required state resource keys.
 */
function routeResources() {
  switch (state.page) {
    case 'help': return [];
    case 'map': return ['mapResource'];
    case 'settings': return ['settingsResource'];
    case 'warehouse': return ['warehouse'];
    case 'tasting-flight': return flightNeedsWarehouse(state.collection) ? ['collection', 'warehouse'] : ['collection'];
    case 'analytics': return state.selected === 'insurance' ? ['collection', 'warehouse'] : ['collection'];
    default: return ['collection'];
  }
}

/** Mounts the already initialized active page without asynchronous dependencies. */
function renderPage() {
  if (state.page === 'map') {map.current().render(); return;}
  map.current()?.destroy();
  switch (state.page) {
    case 'analytics': analytics.current()(); break;
    case 'help': shell(help.current()()); break;
    case 'warehouse': warehouse.current().render(); break;
    case 'tastings-home': tastings.current().home(); break;
    case 'tasting-flight': tastings.current().flight(); break;
    case 'tastings': case 'external-tastings': tastings.current().list(); break;
    case 'tasting': case 'external-tasting': tastings.current().editor(); break;
    case 'detail': detail.current()(); break;
    case 'settings': shell(settingsView.current()()); break;
    default: home.current()();
  }
}

/**
 * Shows a recoverable initialization failure; never replaces a login screen.
 * @param {Error} error Failed route or resource initialization.
 */
function showFailure(error) {
  if (root.querySelector('.auth-page')) return;
  replaceContent(root, renderTemplate('main', {message: error.message}));
  document.querySelector('#retry-connection').addEventListener('click', () => location.reload());
}

/**
 * Renders synchronously when ready; otherwise loads only the active route.
 * @return {Promise<void>|void} Completion of asynchronous navigation, when needed.
 */
function render() {
  if (!authorized) return;
  if (routeController().current() && hasRouteData()) {renderPage(); return;}
  const key = routeKey();
  const session = state.auth;
  if (pendingRoute?.key === key && pendingRoute.session === session) return pendingRoute.promise;
  map.current()?.destroy();
  shell(loadingState(t('ui.status.loadingPage')));
  const task = (hasRouteData() ? routeController().load().then(() => {
    if (authorized && state.auth === session && routeKey() === key && !root.querySelector('.auth-page')) renderPage();
  }) : refresh()).catch(error => {
    if (state.auth === session && routeKey() === key) showFailure(error);
  }).finally(() => {
    if (pendingRoute?.promise === task) pendingRoute = null;
  });
  pendingRoute = {key, session, promise: task};
  return task;
}

/**
 * Loads only the complete resources a particular action requires, sharing
 * concurrent requests and preventing publication into superseded sessions.
 * @param {string[]=} kinds Complete resource keys required by the action.
 * @return {Promise<void>} Completion of action preparation.
 */
async function ensureFullResources(kinds = ['collection']) {
  const session = state.auth;
  await Promise.all(kinds.map(kind => {
    if (state[kind]) return;
    const existing = pendingFull.get(kind);
    if (existing?.session === session) return existing.promise;
    const task = requestCachedJson(`/api/${kind}`).then(value => {
      if (authorized && state.auth === session) state[kind] = value;
    }).finally(() => {if (pendingFull.get(kind)?.promise === task) pendingFull.delete(kind);});
    pendingFull.set(kind, {session, promise: task});
    return task;
  }));
}

/**
 * Loads the direct-detail projection separately from storage. A failed or slow
 * warehouse request never delays the first render of the bottling itself.
 * @param {string} id Selected bottling ID.
 * @param {() => boolean} active Guard against stale route/session responses.
 * @param {Promise<*>} ready Page module and version initialization.
 * @return {Promise<void>} Completion of the primary detail render.
 */
async function refreshDetail(id, active, ready) {
  const changed = takeMutationUpdates();
  // Update or invalidate full resources without requiring them for detail.
  if (state.collection) state.collection = takeUpdatedResource('collection', changed);
  if (state.warehouse) state.warehouse = takeUpdatedResource('warehouse', changed);
  const endpoint = `/api/bottlings/${encodeURIComponent(id)}`;
  const storage = request(`${endpoint}/storage`).then(value => ({value, error: false}), () => ({value: null, error: true}));
  let resource;
  try {
    [resource] = await Promise.all([request(endpoint), ready]);
  } catch (error) {
    if (active() && error.status === 404) {await navigate('home', null, {replace: true}); return;}
    throw error;
  }
  if (!active()) return;
  state.detailResource = resource;
  state.detailStorage = null;
  state.detailStorageStatus = 'loading';
  renderPage();
  void storage.then(result => {
    if (!active()) return;
    state.detailStorage = result.value;
    state.detailStorageStatus = result.error ? 'error' : 'ready';
    if (!root.querySelector('.auth-page')) renderPage();
  });
}

/**
 * Refreshes the current resource scope after authorization or a mutation.
 * @param {string=} scope Mutation domain: all, collection or warehouse.
 * @return {Promise<void>} Completion of the primary page refresh.
 */
async function refresh(scope = 'all') {
  authorized = !state.auth?.user?.mustChangePassword && (!state.auth.required || Boolean(state.auth.user));
  if (!authorized) return;
  const session = state.auth;
  const key = routeKey();
  const generation = ++sequence;
  /**
   * Prevents a superseded refresh from rendering another route.
   * @return {boolean} True only for the current route, session and refresh generation.
   */
  const active = () => authorized && state.auth === session && sequence === generation && routeKey() === key;
  const ready = Promise.all([
    routeController().load(),
    state.version ? Promise.resolve({version: state.version}) : request('/api/version').catch(() => ({version: ''})),
  ]).then(([_, meta]) => {if (active()) state.version = meta.version;});
  // Partial projections are never installed as the complete collection.
  if (scope !== 'warehouse') {
    if (state.page !== 'map') state.mapResource = null;
    if (state.page !== 'settings') state.settingsResource = null;
    if (state.page !== 'detail') state.detailResource = null;
  }
  if (state.page === 'detail') return refreshDetail(state.selected, active, ready);
  const required = new Set(routeResources());
  // Preserve the resources used by already open forms and nested dialogs.
  if (state.modal) {
    if (state.collection) required.add('collection');
    if (state.warehouse) required.add('warehouse');
  }
  const resources = {collection: state.collection, warehouse: state.warehouse};
  const projections = [...required].filter(kind => kind === 'mapResource' || kind === 'settingsResource');
  const loaded = await Promise.allSettled([
    loadResources(resources, requestCachedJson, scope, [...required]),
    ready,
    ...projections.map(kind => request(kind === 'mapResource' ? '/api/collection/map' : '/api/collection/settings')),
  ]);
  if (!active()) return;
  // A cold flight URL does not reveal its phase. Resolve the collection
  // first, then load storage only if the freshly loaded flight includes a plan.
  if (state.page === 'tasting-flight' && loaded[0].status === 'fulfilled' &&
      flightNeedsWarehouse(resources.collection) && !resources.warehouse) {
    resources.warehouse = await requestCachedJson('/api/warehouse');
    if (!active()) return;
  }
  state.collection = resources.collection;
  state.warehouse = resources.warehouse;
  state.detailResource = null;
  state.detailStorage = null;
  state.detailStorageStatus = 'idle';
  for (const [index, kind] of projections.entries()) {
    const result = loaded[index + 2];
    if (result.status === 'fulfilled') state[kind] = result.value;
  }
  for (const result of loaded) if (result.status === 'rejected') throw result.reason;
  if (active()) {
    if (state.page === 'map' && root.querySelector('.map-layout')) map.current().refreshData();
    else renderPage();
  }
}

/**
 * Loads feature controllers and full resources only for actions requiring them.
 * @param {string} act Delegated action name.
 * @return {Promise<void>} Completion before dispatching the original action.
 */
async function prepareAction(act) {
  const tasks = [];
  if (['new', 'new-bottling-direct', 'edit-bottling', 'edit-bottle', 'add-bottle'].includes(act)) tasks.push(editors.load(), ensureFullResources());
  if (act.startsWith('import-')) tasks.push(externalImport.load(), ensureFullResources());
  if (act.startsWith('photo-editor-')) tasks.push(photoEditor.load(), ensureFullResources());
  if ((act.startsWith('warehouse-') && state.page !== 'warehouse') || act === 'flight-plan-location') tasks.push(warehouse.load(), ensureFullResources(['warehouse']));
  if (act === 'collection-flight-plan') tasks.push(tastings.load(), ensureFullResources());
  if (act.startsWith('backup-') || (act === 'goto-settings-menu' && state.backupUnlocked)) tasks.push(backup.load());
  if (['find-distillery-location', 'apply-distillery-location', 'add-distillery', 'rename-distillery'].includes(act)) tasks.push(settings.load());
  if (['import', 'confirm-import'].includes(act)) tasks.push(settings.load());
  if (['scan', 'scan-into-bottle', 'submit-code'].includes(act)) tasks.push(scanner.load());
  if (['set-bottling-completion', 'edit-tags'].includes(act)) tasks.push(ensureFullResources());
  await Promise.all(tasks);
}

/**
 * Executes a user mutation and refreshes the active resource.
 * @param {Function} task Mutation callback.
 * @param {!Object=} options Resource refresh scope.
 * @return {Promise<*>} Action outcome, including post-commit refresh failure.
 */
async function action(task, {scope = 'all'} = {}) {
  return runAction(task, () => refresh(scope), error => toast(error.message, true), () => {
    setTimeout(() => toast(t('ui.errors.savedButRefreshFailed'), true), 0);
  });
}

/**
 * Loads the external import feature only when an extension actually sends data.
 * @return {Promise<void>} Completion of accepting the pending import fragment.
 */
async function consumeExtensionImport() {
  if (!authorized || !location.hash.startsWith('#wcm-import=')) return;
  const session = state.auth;
  await Promise.all([externalImport.load(), ensureFullResources()]);
  if (authorized && state.auth === session) externalImport.current().importFromExtension();
}

navigation.listen();
bindEvents(root, {
  state, render, action, navigate, prepareAction,
  editors: editors.methods, settings: settings.methods, backup: backup.methods,
  scanner: scanner.methods, externalImport: externalImport.methods, modal,
  photoViewer, photoEditor: photoEditor.methods, filePreview, theme,
  /**
   * Resolves a manually entered scanner code once the scanner is initialized.
   * @param {string} value Inventory number.
   * @param {boolean} assign Whether to fill the bottle form.
   * @return {Promise<void>} Lookup completion.
   */
  resolveCode: (value, assign) => codeResolver.current()(value, assign),
  warehouseView: warehouse.methods, detail: detail.methods, tastingsView: tastings.methods,
  home: home.methods, mapView: map.methods, auth,
  /**
   * Retries the failed detail storage lookup through normal refresh.
   * @return {Promise<void>} Completion of the primary refresh.
   */
  retryDetailStorage: () => refresh(),
});
window.addEventListener('hashchange', () => {void consumeExtensionImport().catch(error => toast(error.message, true));});
window.addEventListener('wcm:auth-required', () => {
  authorized = false;
  sequence++;
  state.collection = null; state.warehouse = null;
  state.mapResource = null; state.settingsResource = null;
  state.detailResource = null; state.detailStorage = null; state.detailStorageStatus = 'idle';
  clearResourceCache();
  auth.init().then(allowed => {if (allowed) return refresh();}).catch(() => {});
});
auth.init().then(allowed => {
  authorized = allowed;
  return allowed ? refresh().then(consumeExtensionImport) : null;
}).catch(showFailure);
