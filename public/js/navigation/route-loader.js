import {routeKey} from '../resources/definitions.js';
import {resourceRevision} from '../api.js';
import {loadingState} from '../ui/content.js';
import {t} from '../i18n/index.js';
import {lazyController} from '../ui/lazy-controller.js';

/**
 * Coordinates lazy route loading, transitions and rendering; resource ownership
 * stays with the resource manager.
 * @param {!Object} options Page controllers, shell and resource manager.
 * @return {!Object} Route render and module loading operations.
 */
export function createRouteLoader({state, root, shell, showFailure, resources, controllers}) {
  const {home, detail, tastings, settingsView, help, analytics, warehouse, map} = controllers;
  let pendingRoute = null;
  let observedKey = routeKey(state);
  let routeGeneration = 0;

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
   * Mounts the initialized page, retaining an existing map on data refresh.
   * @param {boolean=} refresh Whether this is an in-place data refresh.
   */
  function renderPage(refresh = false) {
    if (refresh && state.page === 'map' && root.querySelector('.map-layout')) {map.current().refreshData(); return;}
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
   * Renders synchronously when ready; otherwise loads only the active route.
   * @return {Promise<void>|void} Completion of asynchronous navigation, when needed.
   */
  function render() {
    if (!resources.isAuthorized()) return;
    const key = routeKey(state);
    if (key !== observedKey) {
      observedKey = key;
      routeGeneration++;
      pendingRoute = null;
      resources.supersedeRoute();
    }
    if (routeController().current() && resources.hasRouteData()) {renderPage(); return;}
    const session = state.auth;
    const generation = routeGeneration;
    const epoch = resourceRevision();
    if (pendingRoute?.key === key && pendingRoute.session === session && pendingRoute.epoch === epoch) return pendingRoute.promise;
    map.current()?.destroy();
    shell(loadingState(t('ui.status.loadingPage')));
    const task = (resources.hasRouteData() ? routeController().load().then(() => {
      if (resources.isAuthorized() && state.auth === session && routeGeneration === generation && resourceRevision() === epoch && routeKey(state) === key && !root.querySelector('.auth-page')) renderPage();
    }) : resources.refresh()).catch(error => {
      if (state.auth === session && routeGeneration === generation && resourceRevision() === epoch && routeKey(state) === key) showFailure(error);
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
  return {render, renderPage, load};
}
