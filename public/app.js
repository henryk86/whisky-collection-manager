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
import {createEditGuard, formParticipant, formSnapshot} from './js/ui/edit-guard.js';
import {createShell} from './js/ui/shell.js';
import {toast, reportLoadFailure, clearBackgroundOperations} from './js/ui/notifications.js';
import {runAction} from './js/ui/action-result.js';
import {bindEvents} from './js/events.js';
import {request} from './js/api.js';
import {loadTemplates} from './js/ui/templates.js';
import {lazyController} from './js/ui/lazy-controller.js';
import {installPhotoLoading} from './js/ui/photo-loading.js';
import {captureConnection} from './js/features/quick-capture-client.js';
import {createCaptureHeader} from './js/features/quick-capture-header.js';

const renderTemplate = await loadTemplates('app.html');
await initializeLanguage();
const root = document.querySelector('#app');
installPhotoLoading(root);
// Distinguish the subtle pointer field focus from the stronger keyboard focus
// without changing native focus or selection.
document.addEventListener('pointerdown', () => {
  document.documentElement.dataset.focusInput = 'pointer';
}, true);
document.addEventListener('keydown', event => {
  if (event.key === 'Tab' || ['ArrowUp', 'ArrowDown', 'Enter', ' '].includes(event.key) && event.target instanceof Element && event.target.matches('select, button, summary, input[type="checkbox"], input[type="radio"], input[type="range"]')) {
    delete document.documentElement.dataset.focusInput;
  }
}, true);
const state = createState(parseRoute(location.search));
state.pageNumber = pageFromSearch(location.search);
// An explicit collection URL retains its shareable mode; a bare entry uses
// the personal preference. Canonicalize it before the first collection render.
if (state.page === 'home') {
  if (location.search) state.overviewMode = overviewModeFromSearch(location.search);
  else if (state.overviewMode === 'bottles') history.replaceState({...history.state, whiskyRoute: true}, '', `/?mode=bottles${location.hash}`);
}
const selectors = createSelectors(state);
const theme = createThemeController();
const editGuard = createEditGuard({
  /**
   * Opens the shared application choice dialog after modal initialization.
   * @param {string} title Dialog heading.
   * @param {string} message Explanation.
   * @param {Array<{id: string, label: string, primary?: boolean}>} options Available decisions.
   * @return {Promise<string>} Selected decision.
   */
  choose: (title, message, options) => modal.choose(title, message, options),
});
const modal = createModal({
  state, editGuard,
  /** Stops the active scanner and closes any file preview. */
  onClose: () => {scanner.current()?.stopScan(); filePreview.current()?.close();},
});
const filePreview = lazyController(async () => (await import('./js/features/file-preview.js')).createFilePreview({modal, state}));
const photoViewer = lazyController(async () => (await import('./js/ui/photo-viewer.js')).createPhotoViewer({state, showModal: modal.showModal, registerCleanup: modal.registerCleanup}));
const navigation = createNavigation({state, render, closeModal: modal.closeModal, prepareLeave, needsLeave});
const {navigate} = navigation;
const renderShell = createShell({root, state, applyTheme: theme.applyTheme, renderModal: modal.renderModal});
const captureHeader = createCaptureHeader({root, state,
  /**
   * Delivers the shared polling response to the mounted capture editor, if initialized.
   * @param {import('./js/features/quick-capture-header.js').CapturePollResult} result Queue or polling error.
   */
  onQueue: result => {quickCapture.current()?.receivePoll(result);},
});

/**
 * Mounts or reconciles the shell and synchronizes its session-scoped capture status.
 * @param {import('./js/ui/render-plan.js').RenderContent} content Prepared active view.
 */
function shell(content) {
  renderShell(content);
  captureHeader.sync();
}
const viewOptions = {state, selectors, shell, navigate, refresh, editGuard, updateHistory: navigation.updateHistory, ...modal};
const authController = lazyController(async () => (await import('./js/features/auth/controller.js')).createAuthController({root, state, render, refresh,
  onSetupResume: consumeExtensionImport,
  /** Clears every private resource across the authentication boundary. */
  resetResources: resetSession,
  /** Transfers ownership before mounting authentication UI. */
  suspendView: () => {captureHeader.stop(); quickCapture.current()?.stop(); routes.cancelPending(); resources.suspendView();},
  /** Restores application ownership only after authentication has finished. */
  resumeView: () => {resources.resumeView();},
  applyTheme: theme.applyTheme, ...modal}));

/**
 * Validates access before loading private resources. The authentication UI is
 * needed only for a blocked session or an actual account interaction.
 * @return {Promise<boolean>} Whether application initialization may proceed.
 */
async function initializeAuth() {
  const session = await request('/api/auth/session');
  state.auth = session;
  const mode = session.user?.mustChangePassword ? 'change' :
    session.required && !session.user ? 'login' :
    typeof session.setupNoticeId === 'string' && session.setupNoticeId ? 'setup' : null;
  if (mode) {
    const controller = await authController.load();
    if (state.auth === session) controller.showInitial(mode);
    return false;
  }
  resources.resumeView();
  return true;
}

const auth = {
  /**
   * Loads the account UI before executing a delegated account action.
   * @param {HTMLElement|SVGElement} button Account action control.
   * @return {Promise<void>} Completion of the requested action.
   */
  async handleAction(button) {
    const session = state.auth;
    const controller = await authController.load();
    if (button.isConnected && state.auth === session) await controller.handleAction(button);
  },
  /**
   * Authentication forms are mounted only by an initialized controller.
   * @param {Event} event Form submission.
   * @return {boolean} Whether an authentication form handled the event.
   */
  handleSubmit: event => authController.current()?.handleSubmit(event) ?? false,
  /**
   * Refreshes the user list when the user management section is selected.
   * @return {Promise<void>} Completion of the list request.
   */
  async loadUsers() {if (state.auth?.canManageUsers) await (await authController.load()).loadUsers();},
  /**
   * Ensures the mounted account administration panel has current data.
   * @return {Promise<void>} Completion of any necessary request.
   */
  async ensureUsers() {await authController.current()?.ensureUsers();},
  /**
   * Renders user administration after its controller has been loaded.
   * @return {import('./js/ui/render-plan.js').RenderPlan|string} Account panel or empty text.
   */
  usersSection: () => authController.current()?.usersSection() ?? '',
};

const quickCapture = lazyController(async () => (await import('./js/features/quick-capture.js')).createQuickCaptureView({...viewOptions, modal, captureHeader}));
const home = lazyController(async () => {
  const [{createHomeView}, {bindCollectionPickers}] = await Promise.all([
    import('./js/views/home.js'), import('./js/ui/collection-picker.js'),
  ]);
  const view = createHomeView({...viewOptions,
    /**
     * Loads the warehouse resource for the optional collection table column.
     * @return {Promise<void>} Completion of resource loading.
     */
    ensureWarehouse: () => resources.ensureFullResources(['warehouse'])});
  bindCollectionPickers(root);
  return view;
});
const casks = lazyController(async () => (await import('./js/views/casks.js')).createCaskView({...viewOptions, action}));
const detail = lazyController(async () => (await import('./js/views/detail.js')).createDetailView({...viewOptions, action}));
const tastings = lazyController(async () => (await import('./js/views/tastings.js')).createTastingsView({...viewOptions, root}));
const settingsView = lazyController(async () => {
  const [{createSettingsView}] = await Promise.all([import('./js/views/settings.js'), settings.load(), backup.load(),
    state.auth?.canManageUsers ? authController.load() : null]);
  const view = createSettingsView(state, auth);
  return () => {
    shell(view());
    state.maintenance?.restore();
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
  return createMapView({state, shell, modal, settings: controller, navigate});
});
const photoEditor = lazyController(async () => (await import('./js/features/photo-editor/controller.js')).createPhotoEditor({state, ...modal, action, capture: quickCapture.methods}));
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
    state, selectors, ...modal, navigate, action, editGuard,
    openCaptureAssignment,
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
  return createExternalImport({state, navigate, ...modal, action, ...controller, prepareLeave, needsLeave});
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
  controllers: {home, detail, tastings, settingsView, help, analytics, warehouse, map, quickCapture, casks}});
const actionLoader = createActionLoader({state, ensureResources: resources.ensureFullResources,
  controllers: {editors, externalImport, photoEditor, photoViewer, filePreview, warehouse, tastings, backup, settings, scanner, quickCapture}});

/**
 * Shows a recoverable initialization failure; never replaces a login screen.
 * @param {Error & {code?: string}} error Failed route or resource initialization.
 */
function showFailure(error) {
  if (root.querySelector('.auth-page') || error.name === 'AbortError') return;
  routes.cancelPending();
  captureHeader.stop();
  if (error.code === 'WCM_BUILD_EXPIRED') {
    reportLoadFailure(error);
    replaceContent(root, renderTemplate('main', {message: t('ui.errors.applicationUpdated')}));
  } else replaceContent(root, renderTemplate('main', {message: error.message}));
  document.querySelector('#retry-connection').addEventListener('click', () => location.reload());
}

/** Closes suspended private dialogs and drops all resource snapshots on session transitions. */
function resetSession() {
  captureHeader.stop();
  quickCapture.current()?.reset();
  tastings.current()?.resetEditor();
  routes.cancelPending();
  if (state.modal) modal.closeModal(true);
  backup.current()?.lock(false);
  resources.reset();
  clearBackgroundOperations();
}

/**
 * Settings forms retain their original revision until they are explicitly
 * saved or discarded. Read the default controls, not transient input events.
 * @return {import('./js/ui/edit-guard.js').EditParticipant[]} Current page editors.
 */
function pageEditors() {
  if (state.page === 'quick-capture' && quickCapture.current()) return [quickCapture.current().activeEditor()];
  const tasting = tastings.current()?.activeEditor();
  if (tasting) return [tasting];
  if (state.page !== 'settings') return [];
  return [...document.querySelectorAll('#collection-settings-form, #photo-automation-form')].map(element => {
    const form = /** @type {HTMLFormElement} */ (element);
    const original = /** @type {HTMLFormElement} */ (form.cloneNode(true));
    original.reset();
    const participant = formParticipant(form, formSnapshot(original), f => modal.runFormSave(f, true), () => modal.pendingFormSave(form));
    return {...participant,
      /**
       * Uses the settings editor's retained baseline only during local editing.
       * @return {boolean} Whether the settings form differs from that baseline.
       */
      isDirty: () => form.dataset.editDirty === 'true' && formSnapshot(form) !== formSnapshot(original),
      /** Resets local controls and releases the retained edit revision. */
      discard: () => {form.reset(); delete form.dataset.editDirty;}};
  });
}

/**
 * Detects unsaved or still-persisting editors before route traversal.
 * @return {boolean} Whether navigation requires authorization.
 */
function needsLeave() {
  return editGuard.isLeaving() || modal.hasUnsavedEdits() || pageEditors().some(editor => editor.pending?.() || editor.isDirty());
}

/**
 * Resolves every current edit before committing the route. Modal parents are
 * restored before their save handlers run; page drafts are checked afterward.
 * @return {boolean|Promise<boolean>} True if navigation may proceed.
 */
function prepareLeave() {
  if (editGuard.isLeaving()) return false;
  /**
   * Checks page editors in order, preserving synchronous clean navigation.
   * @param {import('./js/ui/edit-guard.js').EditParticipant[]} editors Active participants.
   * @return {boolean|Promise<boolean>} Permission to leave all editors.
   */
  function leavePages(editors) {
    if (!editors.length) {tastings.current()?.resetEditor(); return true;}
    const [editor, ...rest] = editors;
    const permission = editGuard.authorize(editor);
    if (typeof permission === 'boolean') return permission && leavePages(rest);
    return permission.then(ok => ok ? leavePages(rest) : false);
  }
  const permission = modal.dismissForNavigation();
  if (typeof permission === 'boolean') return permission && leavePages(pageEditors());
  return permission.then(ok => ok ? leavePages(pageEditors()) : false);
}

/**
 * Opens the existing warehouse assignment dialog immediately after an opted-in creation.
 * @param {string} bottleId Newly committed physical bottle.
 * @return {Promise<void>} Completion of fresh warehouse preparation.
 */
async function openCaptureAssignment(bottleId) {
  const session = state.auth;
  if (captureConnection(session)?.role !== 'producer') return;
  const page = state.page, selected = state.selected;
  try {
    await Promise.all([warehouse.load(), resources.ensureFullResources(['warehouse'])]);
    if (state.auth !== session || state.page !== page || state.selected !== selected || state.modal || captureConnection(session)?.role !== 'producer') return;
    if (state.warehouse?.rooms?.length) warehouse.current().openForm('assign', bottleId);
  } catch (error) {toast(error.message, true);}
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
async function action(task, {scope = 'all', onError = error => toast(error.message, true)} = {}) {
  return runAction(task, () => refresh(scope), onError, () => {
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
window.addEventListener('beforeunload', event => {
  if (!needsLeave()) return;
  event.preventDefault();
  event.returnValue = '';
});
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
  home: home.methods, mapView: map.methods, auth, quickCapture: quickCapture.methods, casks: casks.methods,
  /**
   * Retries the failed detail storage lookup through normal refresh.
   * @return {Promise<void>} Completion of the primary refresh.
   */
  retryDetailStorage: () => refresh(),
});
window.addEventListener('hashchange', () => {void consumeExtensionImport().catch(reportLoadFailure);});
window.addEventListener('wcm:auth-required', () => {
  // The committed restore has invalidated the old session, but its mandatory
  // confirmation must remain visible until the administrator acknowledges it.
  if (document.querySelector('dialog[data-restore-confirmation][open]')) return;
  resetSession();
  root.replaceChildren();
  initializeAuth().then(allowed => {if (allowed) return refresh();}).catch(() => {});
});
initializeAuth().then(async allowed => {
  if (!allowed) return null;
  // Do not load backup-specific code on unrelated cold startups.
  let pending;
  try {pending = window.sessionStorage.getItem('wcm:manual-backup');} catch {}
  if (pending) {
    const {readManualBackupRecovery} = await import('./js/features/backups/manual-recovery.js');
    if (readManualBackupRecovery(state.auth?.user?.id ?? null)) toast(t('backups.export.reconnectHint'));
  }
  return refresh().then(consumeExtensionImport);
}).catch(showFailure);
