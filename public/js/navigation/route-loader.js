import {routeKey} from '../resources/definitions.js';
import {resourceRevision} from '../api.js';
import {loadingState} from '../ui/content.js';
import {t} from '../i18n/index.js';
import {lazyController} from '../ui/lazy-controller.js';
import {acquireInert} from '../ui/inert-lock.js';

const diagnostics = Reflect.get(globalThis, '__wcmDevelopmentDiagnostics');

/**
 * Coordinates lazy route loading, transitions and rendering; resource ownership
 * stays with the resource manager.
 * @param {!Object} options Page controllers, shell and resource manager.
 * @return {!Object} Route render and module loading operations.
 */
export function createRouteLoader({state, root, shell, showFailure, resources, controllers}) {
  const {home, detail, tastings, settingsView, help, analytics, warehouse, map, quickCapture, casks} = controllers;
  let pendingRoute = null;
  let observedKey = routeKey(state);
  let routeGeneration = 0;
  let displayedKey = null;
  let pendingView = null;
  diagnostics?.setRoute(state.page, ['analytics', 'warehouse'].includes(state.page) ? state.selected : undefined);

  /**
   * Keeps the mounted page visible while its replacement is being prepared.
   * Stale page controls must not act on the already selected target route.
   */
  function beginPending() {
    if (pendingView) return;
    const main = root.querySelector(':scope > main');
    if (!main) {
      shell(loadingState(t('ui.status.loadingPage')));
      return;
    }
    const indicator = /** @type {HTMLElement|null} */ (root.querySelector('.ds-route-progress'));
    const controls = /** @type {!HTMLButtonElement[]} */ ([...root.querySelectorAll('.site-header button[data-act="scan"], .site-header button[data-act="new"]')]);
    const disabled = controls.map(control => control.disabled);
    const releaseMain = acquireInert(/** @type {HTMLElement} */ (main));
    main.setAttribute('aria-busy', 'true');
    controls.forEach(control => {control.disabled = true;});
    const timer = setTimeout(() => {if (indicator?.isConnected) indicator.hidden = false;}, 180);
    pendingView = {main, indicator, controls, disabled, timer, releaseMain};
  }

  /** Restores controls and removes progress without an intermediate paint. */
  function finishPending() {
    if (!pendingView) return;
    const {main, indicator, controls, disabled, timer, releaseMain} = pendingView;
    pendingView = null;
    clearTimeout(timer);
    releaseMain();
    main.removeAttribute('aria-busy');
    controls.forEach((control, index) => {control.disabled = disabled[index];});
    if (indicator) indicator.hidden = true;
  }

  /** Discards pending UI work on authentication changes or a load failure. */
  function cancelPending() {
    quickCapture?.current()?.stop();
    routeGeneration++;
    pendingRoute = null;
    displayedKey = null;
    finishPending();
  }

  /**
   * Selects the lazily initialized controller for the active route.
   * @return {ReturnType<typeof lazyController>} Feature required by the current page.
   */
  function routeController() {
    switch (state.page) {
      case 'casks': return casks;
      case 'quick-capture': return quickCapture;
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
   * Mounts the initialized page, retaining an existing map on data refresh.
   * @param {boolean=} refresh Whether this is an in-place data refresh.
   */
  function renderPage(refresh = false) {
    if (!resources.isAuthorized()) return;
    if (!diagnostics) {renderCurrentPage(refresh); return;}
    const complete = diagnostics.beginRender(state.page, ['analytics', 'warehouse'].includes(state.page) ? state.selected : undefined);
    let success = false;
    try {renderCurrentPage(refresh); success = true;}
    finally {complete(success);}
  }

  /**
   * Performs the actual synchronous page mount, excluding asynchronous images and GPU work.
   * @param {boolean} refresh Whether the current data is being refreshed.
   */
  function renderCurrentPage(refresh) {
    const key = routeKey(state);
    const sameRoute = key === displayedKey;
    displayedKey = key;
    finishPending();
    if (state.page !== 'quick-capture') quickCapture?.current()?.stop();
    if (refresh && sameRoute && state.page === 'map' && root.querySelector('.map-layout')) {map.current().refreshData(); return;}
    if (state.page === 'map') {map.current().render(); return;}
    map.current()?.destroy();
    switch (state.page) {
      case 'casks': casks.current().render(); break;
      case 'quick-capture': quickCapture.current().render(); break;
      case 'analytics': analytics.current()(); break;
      case 'help': shell(help.current()()); break;
      case 'warehouse': warehouse.current().render(); break;
      case 'tastings-home': tastings.current().home(); break;
      case 'tasting-flight': tastings.current().flight(); break;
      case 'tastings': case 'external-tastings': tastings.current().list(); break;
      case 'tasting': case 'external-tasting': tastings.current().editor(); break;
      case 'detail': detail.current()(); break;
      case 'settings': settingsView.current()(); break;
      default: home.current()();
    }
  }

  /**
   * Renders synchronously when ready; otherwise loads only the active route.
   * @return {Promise<void>|void} Completion of asynchronous navigation, when needed.
   */
  function render() {
    if (!resources.isAuthorized()) return;
    const key = routeKey(state);
    if (key !== observedKey) {
      if (state.page !== 'quick-capture') quickCapture?.current()?.stop();
      observedKey = key;
      diagnostics?.startRoute(state.page, ['analytics', 'warehouse'].includes(state.page) ? state.selected : undefined);
      routeGeneration++;
      pendingRoute = null;
      resources.supersedeRoute();
    }
    if (routeController().current() && resources.hasRouteData()) {renderPage(); return;}
    const session = state.auth;
    const generation = routeGeneration;
    const epoch = resourceRevision();
    if (pendingRoute?.key === key && pendingRoute.session === session && pendingRoute.epoch === epoch) return pendingRoute.promise;
    beginPending();
    const task = (resources.hasRouteData() ? routeController().load().then(() => {
      if (resources.isAuthorized() && state.auth === session && routeGeneration === generation && resourceRevision() === epoch && routeKey(state) === key && !root.querySelector('.auth-page')) renderPage();
    }) : resources.refresh()).catch(error => {
      if (state.auth === session && routeGeneration === generation && resourceRevision() === epoch && routeKey(state) === key) {finishPending(); showFailure(error);}
    }).finally(() => {
      if (pendingRoute?.promise === task) pendingRoute = null;
    });
    pendingRoute = {key, session, epoch, promise: task};
    return task;
  }

  /**
   * Loads the controller for the current route.
   * @return {Promise<*>} Initialized controller.
   */
  function load() {return routeController().load();}
  return {render, renderPage, load, cancelPending};
}
