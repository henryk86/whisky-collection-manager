import {t} from '../i18n/index.js';
import {parseRoute, routeUrl} from './routes.js';
import {homePageUrl, pageFromSearch, overviewModeFromSearch}
  from '../domain/pagination.js';
/**
 * History changes navigate to the page top; a scanned bottle is highlighted,
 * not focused.
 *
 * @param {!Object} options Optional configuration for the operation.
 * @return {!Object} Route navigation and history restoration operations.
 */
export function createNavigation({state, render, closeModal,
  browser = window}) {
  let navigationSequence = 0;
  /**
   * Controls the controller state.
   *
   * @param {string} page Target application page.
   * @param {?string=} selected Selected record or section identifier for that page.
   * @param {{replace?: boolean, resetPagination?: boolean, highlightBottleId?: ?string, tastingId?: ?string, flightId?: ?string}=} options3 Navigation options; resetPagination applies only to a deliberate collection entry.
   * @return {void|Promise<void>} Completion if the destination loads asynchronously.
   */
  function navigate(
    page,
    selected = null,
    {
      replace = false,
      resetPagination = false,
      highlightBottleId = null,
      tastingId = null,
      flightId = null
    } = {}
  ) {
    // A deliberate entry to the collection starts on page one. Contextual
    // return navigation keeps the current pagination and collection settings.
    if (page === 'home' && resetPagination) state.pageNumber = 1;
    const url = page === 'home' ? homePageUrl(state.pageNumber || 1, state.overviewMode) : routeUrl(
      page,
      selected,
      page === 'warehouse' ?
        {
          roomId: state.warehouseRoomId,
          furnitureId: state.warehouseFurnitureId,
        } : ['tasting', 'external-tasting'].includes(page) ? {tastingId, flightId} : state.analyticsFilters
    );
    if (browser.location.pathname + browser.location.search !== url) {
      browser.history[replace ? 'replaceState' : 'pushState']({whiskyRoute: true, }, '', url);
    }
    if (state.modal) {
      closeModal(true);
    }
    state.page = page;
    state.selected = selected;
    state.tastingId = ['tasting', 'external-tasting'].includes(page) ? tastingId : null;
    state.flightId = ['tasting', 'external-tasting'].includes(page) ? flightId : null;
    state.highlightBottleId = highlightBottleId;
    const sequence = ++navigationSequence;
    const rendered = render();
    if (rendered && typeof rendered.then === 'function') return rendered.then(() => {
      if (navigationSequence === sequence) browser.scrollTo({top: 0, left: 0, behavior: 'instant'});
    });
    browser.scrollTo({top: 0, left: 0, behavior: 'instant'});
  }

  /**
   * Restores the application route from the browser URL, closing any open modal first.
   */
  function restoreRoute() {
    navigationSequence++;
    if (state.modal) {
      closeModal(true);
    }
    const route = parseRoute(browser.location.search);
    state.page = route.page;
    state.selected = route.selected;
    state.tastingId = route.tastingId || null;
    state.flightId = route.flightId || null;
    if (route.page === 'analytics') state.analyticsFilters = route.filters;
    if (route.page === 'warehouse') {
      state.warehouseRoomId = route.roomId; state.warehouseFurnitureId = route.furnitureId;
    }
    if (route.page === 'home') {
      state.pageNumber = pageFromSearch(browser.location.search);
      state.overviewMode = overviewModeFromSearch(browser.location.search);
    }
    state.highlightBottleId = null;
    render();
  }

  /**
   * Installs event listeners for listen interactions.
   */
  function listen() {
    browser.addEventListener('popstate', restoreRoute);
  }
  return {
    navigate, restoreRoute, listen,
  };
}
