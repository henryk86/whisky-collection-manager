import {replaceContent} from './js/ui/dom-renderer.js';
import {t, initializeLanguage} from './js/i18n/index.js';
import {createResourceManager} from './js/resources/manager.js';
import {createRouteLoader} from './js/navigation/route-loader.js';
import {createActionLoader} from './js/events/action-loader.js';
import {createState} from './js/state.js';
import {pageFromSearch, overviewModeFromSearch} from './js/domain/pagination.js';
import {createSelectors} from './js/domain/selectors.js';
import {parseRoute} from './js/navigation/routes.js';
import {createNavigation} from './js/navigation/controller.js';
import {createThemeController} from './js/theme/controller.js';
import {createModal} from './js/ui/modal.js';
import {createShell} from './js/ui/shell.js';
import {toast, reportLoadFailure} from './js/ui/notifications.js';
import {runAction} from './js/ui/action-result.js';
import {bindEvents} from './js/events.js';
import {createAuthController} from './js/features/auth/controller.js';
import {loadTemplates} from './js/ui/templates.js';
import {lazyController} from './js/ui/lazy-controller.js';
import {installPhotoLoading} from './js/ui/photo-loading.js';

const renderTemplate = await loadTemplates('app.html');
await initializeLanguage();
const root = document.querySelector('#app');
installPhotoLoading(root);
const state = createState(parseRoute(location.search));
state.pageNumber = pageFromSearch(location.search);
// An explicit collection URL retains its shareable mode; a bare entry uses
// the personal preference. Canonicalize it before the first collection render.
if (state.page === 'home') {
  if (location.search) state.overviewMode = overviewModeFromSearch(location.search);
  else if (state.overviewMode === 'bottles') history.replaceState({whiskyRoute: true}, '', `/?mode=bottles${location.hash}`);
}
const selectors = createSelectors(state);
const theme = createThemeController();
const modal = createModal({
  state,
  /** Stops the active scanner and closes any file preview. */
  onClose: () => {scanner.current()?.stopScan(); filePreview.current()?.close();},
});
const filePreview = lazyController(async () => (await import('./js/features/file-preview.js')).createFilePreview({modal, state}));
const photoViewer = lazyController(async () => (await import('./js/ui/photo-viewer.js')).createPhotoViewer({state, showModal: modal.showModal}));
const navigation = createNavigation({state, render, closeModal: modal.closeModal});
const {navigate} = navigation;
const shell = createShell({root, state, applyTheme: theme.applyTheme, renderModal: modal.renderModal});
const viewOptions = {state, selectors, shell, navigate, refresh, ...modal};
const auth = createAuthController({root, state, render, refresh,
  /** Clears every private resource across the authentication boundary. */
  resetResources: resetSession,
  /** Transfers ownership before mounting authentication UI. */
  suspendView: () => {routes.cancelPending(); resources.suspendView();},
  /** Restores application ownership only after authentication has finished. */
  resumeView: () => {resources.resumeView();},
  applyTheme: theme.applyTheme, ...modal});

const home = lazyController(async () => (await import('./js/views/home.js')).createHomeView(viewOptions));
const detail = lazyController(async () => (await import('./js/views/detail.js')).createDetailView({...viewOptions, action}));
const tastings = lazyController(async () => (await import('./js/views/tastings.js')).createTastingsView(viewOptions));
const settingsView = lazyController(async () => {
  const [{createSettingsView}] = await Promise.all([import('./js/views/settings.js'), settings.load(), backup.load()]);
  const view = createSettingsView(state, auth);
  return () => {
    shell(view());
    void auth.ensureUsers().catch(reportLoadFailure);
  };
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
  return createMapView({state, shell, modal, settings: controller});
});
const photoEditor = lazyController(async () => (await import('./js/features/photo-editor/controller.js')).createPhotoEditor({state, ...modal, action}));
const backup = lazyController(async () => (await import('./js/features/backups/controller.js')).createBackupController({state, render, ...modal}));
const codeResolver = lazyController(async () => (await import('./js/features/scanner/resolve-code.js')).createCodeResolver({state, navigate, toast, ...modal,
  /** Discards snapshots after a fresh server-side inventory lookup. */
  invalidateResources: () => {resources.reset(false);},
}));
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
  const [{createExternalImport}, controller] = await Promise.all([import('./js/features/import/controller.js'), editors.load()]);
  return createExternalImport({state, navigate, ...modal, action, ...controller});
});

const resources = createResourceManager({state, navigate,
  /**
   * Loads the current page controller.
   * @return {Promise<*>} Current page controller.
   */
  loadRoute: () => routes.load(),
  /**
   * Renders the active page.
   * @param {boolean=} refreshData Whether the current view is refreshing.
   */
  renderPage: refreshData => {routes.renderPage(refreshData);},
  /**
   * Checks whether the application screen is visible.
   * @return {boolean} Whether the authentication screen is absent.
   */
  isPageVisible: () => !root.querySelector('.auth-page'),
});
const routes = createRouteLoader({state, root, shell, showFailure, resources,
  controllers: {home, detail, tastings, settingsView, help, analytics, warehouse, map}});
const actionLoader = createActionLoader({state, ensureResources: resources.ensureFullResources,
  controllers: {editors, externalImport, photoEditor, photoViewer, filePreview, warehouse, tastings, backup, settings, scanner}});

/**
 * Shows a recoverable initialization failure; never replaces a login screen.
 * @param {Error & {code?: string}} error Failed route or resource initialization.
 */
function showFailure(error) {
  if (root.querySelector('.auth-page') || error.name === 'AbortError') return;
  routes.cancelPending();
  if (error.code === 'WCM_BUILD_EXPIRED') {
    reportLoadFailure(error);
    replaceContent(root, renderTemplate('main', {message: t('ui.errors.applicationUpdated')}));
  } else replaceContent(root, renderTemplate('main', {message: error.message}));
  document.querySelector('#retry-connection').addEventListener('click', () => location.reload());
}

/** Closes suspended private dialogs and drops all resource snapshots on session transitions. */
function resetSession() {
  routes.cancelPending();
  if (state.modal) modal.closeModal(true);
  backup.current()?.lock(false);
  resources.reset();
  document.querySelector('.toast')?.remove();
}

/**
 * Mounts or asynchronously loads the selected route.
 * @return {Promise<void>|void} Navigation completion, when asynchronous.
 */
function render() {return routes.render();}

/**
 * Refreshes the active data scope after a mutation or authentication.
 * @param {string=} scope Domain affected by the mutation.
 * @return {Promise<void>} Primary resource refresh completion.
 */
function refresh(scope = 'all') {return resources.refresh(scope);}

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
  if (!resources.isAuthorized() || !location.hash.startsWith('#wcm-import=')) return;
  const session = state.auth;
  await Promise.all([externalImport.load(), resources.ensureFullResources()]);
  if (resources.isAuthorized() && state.auth === session) externalImport.current().importFromExtension();
}

navigation.listen();
bindEvents(root, {
  state, render, action, navigate, actionLoader,
  editors: editors.methods, settings: settings.methods, backup: backup.methods,
  scanner: scanner.methods, externalImport: externalImport.methods, modal,
  photoViewer: photoViewer.methods, photoEditor: photoEditor.methods, filePreview: filePreview.methods, theme,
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
window.addEventListener('hashchange', () => {void consumeExtensionImport().catch(reportLoadFailure);});
window.addEventListener('wcm:auth-required', () => {
  resetSession();
  root.replaceChildren();
  auth.init().then(allowed => {if (allowed) return refresh();}).catch(() => {});
});
auth.init().then(allowed => {
  return allowed ? refresh().then(consumeExtensionImport) : null;
}).catch(showFailure);
