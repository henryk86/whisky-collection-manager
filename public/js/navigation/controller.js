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
  browser = window, prepareLeave, needsLeave}) {
  let navigationSequence = 0;
  let historyIndex = 0;
  let traversal = null;

  /**
   * Reads the current viewport position of the shared overview navigation.
   * The navigation itself is the anchor, so no additional layout space is needed.
   *
   * @return {?number} Anchor position in viewport pixels, or null if absent.
   */
  function overviewAnchorY() {
    const anchor = browser.document?.querySelector('[data-navigation-anchor="collection-overview"]');
    return anchor ? anchor.getBoundingClientRect().top : null;
  }

  /**
   * Keeps the destination overview anchor at the position of the source anchor.
   * Uses a non-animated scroll immediately after the destination has rendered.
   * Other navigations continue to start at the page top.
   *
   * @param {?number} sourceY Source anchor's viewport position, if applicable.
   * @return {void} Updates the document scroll position.
   */
  function positionAfterNavigation(sourceY) {
    const destinationY = sourceY === null ? null : overviewAnchorY();
    if (destinationY === null) {
      browser.scrollTo({top: 0, left: 0, behavior: 'instant'});
      return;
    }
    const top = Math.max(0, (browser.scrollY || 0) + destinationY - sourceY);
    browser.scrollTo({top, left: 0, behavior: 'instant'});
  }

  /**
   * Continues a route transition only when the current editor authorized it.
   * @param {() => void|Promise<void>} next Deferred navigation.
   * @return {void|Promise<void>} Completion of authorized navigation.
   */
  function guarded(next) {
    const permission = prepareLeave?.();
    if (permission && typeof permission.then === 'function') return permission.then(ok => {if (ok) return next();});
    if (permission !== false) return next();
  }

  /**
   * Controls the controller state.
   *
   * @param {string} page Target application page.
   * @param {?string=} selected Selected record or section identifier for that page.
   * @param {{replace?: boolean, resetPagination?: boolean, highlightBottleId?: ?string, tastingId?: ?string, flightId?: ?string, mapFocusType?: string}=} options3 Navigation options; resetPagination applies only to a deliberate collection entry.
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
      flightId = null,
      mapFocusType = 'bottling'
    } = {}
  ) {
    if (traversal) return;
    return guarded(() => commitRoute(page, selected, {replace, resetPagination, highlightBottleId, tastingId, flightId, mapFocusType}));
  }

  /**
   * Applies an authorized route change and advances its same-document history index.
   * @param {string} page Target route.
   * @param {?string} selected Selected record.
   * @param {{replace: boolean, resetPagination: boolean, highlightBottleId: ?string, tastingId: ?string, flightId: ?string, mapFocusType: string}} options Navigation options.
   * @return {void|Promise<void>} Completion of the route render.
   */
  function commitRoute(page, selected, {replace, resetPagination, highlightBottleId, tastingId, flightId, mapFocusType}) {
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
        } : ['tasting', 'external-tasting'].includes(page) ? {tastingId, flightId} : page === 'map' ? {mapFocusType} : state.analyticsFilters
    );
    updateHistory(url, replace);
    if (state.modal) {
      closeModal(true);
    }
    const switchingOverviews = (state.page === 'home' && page === 'casks' && !selected) ||
      (state.page === 'casks' && !state.selected && page === 'home');
    const sourceY = switchingOverviews ? overviewAnchorY() : null;
    state.page = page;
    state.selected = selected;
    state.mapFocusType = page === 'map' ? mapFocusType : 'bottling';
    state.tastingId = ['tasting', 'external-tasting'].includes(page) ? tastingId : null;
    state.flightId = ['tasting', 'external-tasting'].includes(page) ? flightId : null;
    state.highlightBottleId = highlightBottleId;
    const sequence = ++navigationSequence;
    const rendered = render();
    if (rendered && typeof rendered.then === 'function') return rendered.then(() => {
      if (navigationSequence === sequence) positionAfterNavigation(sourceY);
    });
    positionAfterNavigation(sourceY);
  }

  /**
   * Writes collection pagination or route changes using the same history index.
   * @param {string} url Destination URL within the application.
   * @param {boolean=} replace Whether to replace rather than push the entry.
   */
  function updateHistory(url, replace = false) {
    if (browser.location.pathname + browser.location.search === url) return;
    if (!replace) historyIndex++;
    browser.history[replace ? 'replaceState' : 'pushState']({whiskyRoute: true, ...(prepareLeave ? {whiskyHistoryIndex: historyIndex} : {})}, '', url);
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
    state.mapFocusType = route.mapFocusType || 'bottling';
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
   * Restores the original history entry before asking about dirty editors, then
   * replays the requested traversal only after authorization. No synthetic
   * history entries are pushed when a traversal is rejected.
   * @param {PopStateEvent} event Browser history event.
   */
  function onPopState(event) {
    const target = event?.state?.whiskyHistoryIndex;
    if (traversal) {
      if (traversal.phase === 'restore' && target === historyIndex) {
        traversal.phase = 'decide';
        const requested = traversal;
        Promise.resolve(prepareLeave()).then(ok => {
          if (traversal !== requested) return;
          if (!ok) {traversal = null; return;}
          traversal.phase = 'replay';
          browser.history.go(requested.target - historyIndex);
        });
      } else if (traversal.phase === 'replay' && target === traversal.target) {
        historyIndex = target;
        traversal = null;
        restoreRoute();
      } else if (traversal.phase === 'decide' && Number.isInteger(target) && target !== historyIndex) {
        browser.history.go(historyIndex - target);
      }
      return;
    }
    if (prepareLeave && !Number.isInteger(target) && needsLeave?.()) return;
    if (needsLeave?.() && Number.isInteger(target) && target !== historyIndex) {
      traversal = {phase: 'restore', target};
      browser.history.go(historyIndex - target);
      return;
    }
    if (Number.isInteger(target)) historyIndex = target;
    restoreRoute();
  }

  /** Installs history handling and marks the existing entry for guarded traversal. */
  function listen() {
    if (prepareLeave) {
      historyIndex = browser.history.state?.whiskyHistoryIndex ?? 0;
      browser.history.replaceState({...browser.history.state, whiskyRoute: true, whiskyHistoryIndex: historyIndex}, '', browser.location.href);
    }
    browser.addEventListener('popstate', onPopState);
  }
  return {
    navigate, restoreRoute, listen, updateHistory,
  };
}
