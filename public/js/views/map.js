import {getBrowserStorage} from '../browser-storage.js';
import {createMapSidebarViewModel, createMapMissingModel, createMapDataModel, createMapBottlingPreviewModel} from './models/map.js';
import {composeMarkup} from '../ui/render-plan.js';
import {replaceContent, replaceElement} from '../ui/dom-renderer.js';
import {pageHeader} from '../ui/headers.js';
import {t, formatNumber} from '../i18n/index.js';
import {markerDiameter} from '../domain/distillery-map.js';
import {mapStockLabel} from '../features/map/stock-label.js';
import {
  editIcon, locationIcon, pagodaRoofIcon, closedDistilleryIcon, chevronLeftIcon,
  chevronRightIcon
, arrowRightIcon} from '../ui/action-icons.js';
import {createTileMap, mapCanvasHtml} from '../features/map/tile-map.js';
import {loadTemplates} from '../ui/templates.js';
import {request} from '../api.js';
import {serverSnapshotCurrent} from '../resources/server-revisions.js';
import {bottlePreviewLayout} from '../ui/bottle-preview.js';
import {actionButton} from '../ui/buttons.js';
import {loadingState, emptyState} from '../ui/content.js';
import {createViewportFullscreen} from '../ui/warehouse-fullscreen.js';

const renderTemplate = await loadTemplates('map/map.html');


const PAGE_LIMIT = 12;
const ALL_SITES_PREF = 'wcm-map-all-distilleries';
/**
 * Reads the persisted preference for showing all distilleries on the map.
 * @return {boolean} True if all distilleries should be shown; false when storage is unavailable.
 */
const readAllSitesPreference = () => {
  try {return getBrowserStorage()?.getItem(ALL_SITES_PREF) === '1';}
  catch {return false;}
};

/**
 * Produces the plural text used by the caller.
 *
 * @param {*} count Number of requested or available entries.
 * @param {*} one Localized singular noun used when the count is one.
 * @param {*} many Localized plural noun used for all other counts.
 * @return {string} Number followed by the singular label for one, otherwise the plural label.
 */
const plural = (count, one, many) => `${formatNumber(count)} ${count === 1 ? one : many}`;

/**
 * A compact legend explains the marker styles without duplicating the map's
 * interactive marker dimensions. Relative stock sizes stay distinguishable.
 *
 * @param {number} count Number of items to process.
 * @return {number} Legend marker diameter in CSS pixels.
 */
export const legendMarkerDiameter = count => Math.max(21, Math.round(markerDiameter(count) * 0.62));
const LEGEND_CLUSTER_DIAMETER = 27;
/**
 * Prepares map marker and stock-count legend.
 *
 * @param {boolean=} showAllDistilleries Whether the legend includes distilleries without any bottles.
 * @return {!import('../ui/render-plan.js').RenderPlan} Map marker and stock-count legend.
 */
export function mapLegendHtml(showAllDistilleries = false) {
  /**
   * Prepares legend marker demonstrating the size for a bottle count.
   *
   * @param {*} count Number of requested or available entries.
   * @param {string=} extraClass Optional CSS class for the map stock-legend example.
   * @return {!import('../ui/render-plan.js').RenderPlan} Legend marker demonstrating the size for a bottle count.
   */
  const stockExample = (count, extraClass = '') =>
    renderTemplate('mapStockVisual', {
      extraClass: extraClass,
      legendMarkerDiameter: legendMarkerDiameter(count),
      count: count,
    });
  const samples = composeMarkup([1, 10, 100].map(count =>
    renderTemplate('mapLegendItem', {
      plural: plural(count, t('map.statistics.countUnitSingular'), t('map.statistics.countUnitPlural')),
      stockExample: stockExample(count, 'map-legend-stock-icon'),
    })));
  const emptySites = showAllDistilleries ?
    renderTemplate('mapLegendSection', {
      pagodaRoofIcon: pagodaRoofIcon,
      closedDistilleryIcon: closedDistilleryIcon,
    }) : '';
  return renderTemplate('mapLegend', {
    stockExample: stockExample(1, 'map-legend-status-icon'),
    closedStockExample: stockExample(1, 'map-marker-closed map-legend-status-icon'),
    emptySites: emptySites,
    samples: samples,
    clusterDiameter: LEGEND_CLUSTER_DIAMETER,
  });
}

/**
 * One logical site per distillery; nearby map markers cluster at small zoom
 * levels.
 *
 * @param {!Object} options Optional configuration for the operation.
 * @return {!Object} Map view rendering, site selection and interactive-map lifecycle operations.
 */
export function createMapView({state, shell, modal, settings, navigate}) {
  const fullscreen = typeof document !== 'undefined' && document.documentElement ? createViewportFullscreen(document, {
    buttonSelector: '[data-map-fullscreen]',
    expandedClass: 'map-fullscreen-expanded',
    rootClass: 'map-fullscreen-active',
    focusSelector: '.map-viewport',
    enterLabel: 'map.controls.fullscreen',
    exitLabel: 'map.controls.exitFullscreen',
  }) : null;
  let tileMap = null;
  let selectedId = null;
  let search = '';
  let page = 1;
  let missingFilter = '';
  let sites = [];
  let missing = [];
  let bottleTotal = 0;
  let showAllDistilleries = readAllSitesPreference();
  let relatedBottling = null;
  let relatedKind = 'bottling';
  let relatedSites = [];
  let priorFocusId = null;

  /**
   * Prepares locations associated with the focused bottling.
   * @return {import('../ui/render-plan.js').RenderPlan|string} Locations associated with the focused bottling (or scalar/empty text when no plan is needed).
   */
  function relatedSitesHtml() {
    if (!relatedBottling) return '';
    const entries = composeMarkup(relatedSites.map(site => site.location
      ? renderTemplate('mapRelatedSite', {
        id: site.id,
        name: site.name,
      })
      : renderTemplate('mapRelatedMissing', {
        name: site.name,
        id: site.id,
      })));
    return renderTemplate('mapRelatedBottling', {
      relatedGroupLabel: t(relatedKind === 'cask' ? 'map.cask.locations' : 'map.bottling.locations'),
      locationsFor: t("map.bottling.locationsFor", {name: relatedBottling.fullName ?? relatedBottling.name}),
      mapRelatedSites: entries ? renderTemplate('mapRelatedSites', {entries: entries, }) : renderTemplate('hint'),
    });
  }

  /**
   * Prepares selected distillery details with filtered and paginated bottlings.
   * @return {!import('../ui/render-plan.js').RenderPlan} Selected distillery details with filtered and paginated bottlings.
   */
  function sidebarHtml() {
    const {selected, totalPages, currentPage, entries} =
      createMapSidebarViewModel(sites, selectedId, search, page, PAGE_LIMIT);
    page = currentPage;
    return renderTemplate('sidebarHtml', {
      relatedSitesHtml: relatedSitesHtml(),
      disabledAttributes: sites.length ? {} : {"disabled": true},
      option: sites.length && !selectedId ? renderTemplate('sidebarHtmlOption') : '',
      siteOptions: sites.length ? composeMarkup(sites.map(site =>
        renderTemplate('sidebarHtmlOption2', {
          id: site.id,
          selectedAttributes: site.id === selectedId ? {"selected": true} : {},
          name: site.name,
          bottleCount: mapStockLabel(site.bottleCount, site.openEntitlements),
        }))) : renderTemplate('sidebarHtmlOption3'),
      mapSiteHeading: selected ?
        renderTemplate('mapSiteHeading', {
          name: selected.name,
          plural: plural(selected.bottlingCount, t('forms.bottling.title'), t('analytics.inventory.bottlings')) +
            (selected.caskPositions?.length ? ' · ' + t('cask.positionCount', {count: selected.caskPositions.length}) : ''),
          bottleCountLabel: mapStockLabel(selected.bottleCount, selected.openEntitlements),
          status: selected.status === 'closed' ? t("home.status.closed") :
            selected.status === 'reopened' ? t("map.status.reopened") :
              selected.status === 'active' ? t("map.status.active") : t("features.distilleries.unknownStatus"),
          approximate: selected.location?.approximate ? t("features.map.approximateLocation") : '',
          formField: (selected.bottlingCount || selected.caskPositions?.length) ?
            renderTemplate('formField', {
              search: search,
              bottlingsAtSite: t("map.bottling.bottlingsAtSite", {name: String(selected.name ?? '')}),
              length: entries.length ? composeMarkup(entries.map(({entry, facts}) =>
                entry.type === 'cask' ? renderTemplate('mapCaskLink', {
                  contractId: entry.contractId,
                  name: entry.name,
                  provider: entry.provider || entry.subtitle,
                  claim: entry.expected === null ? t('cask.unknownYield') :
                    t('cask.expectedCount', {count: entry.bottleCount}),
                }) : renderTemplate('mapBottlingLink', {
                  id: entry.id,
                  name: entry.name,
                  mapBottlingFacts: facts ? renderTemplate('mapBottlingFacts', {mapBottlingFacts: facts, }) : '',
                  plural: plural(entry.bottleCount, t("forms.bottle.title"), t("forms.bottle.plural")),
                }))) :
                renderTemplate('hint2'),
              mapListPager: totalPages > 1 ?
                renderTemplate('mapListPager', {
                  pageOf: t("map.pagination.pageOf", {page, total: totalPages}),
                  prevButton: actionButton({size: 'small', ariaLabel: t('map.pagination.previousBottlings'), icon: chevronLeftIcon, iconOnly: true, data: {'map-page': 'prev'}, disabled: page === 1}),
                  nextButton: actionButton({size: 'small', ariaLabel: t('map.pagination.moreBottlings'), icon: chevronRightIcon, iconOnly: true, data: {'map-page': 'next'}, disabled: page === totalPages}),
                }) : '',
            }) : renderTemplate('hint3'),
          mapFocusButton: actionButton({className: 'map-position-focus', title: t('map.actions.focusLocation'), ariaLabel: t('map.actions.focusLocationFor', {name: String(selected.name ?? '')}), icon: locationIcon, iconOnly: true, data: {'map-refocus': selected.id}}),
          mapEditButton: actionButton({className: 'map-position-edit', title: t('map.actions.correctLocation'), ariaLabel: t("map.actions.correctLocationFor", {name: String(selected.name ?? '')}), icon: editIcon, iconOnly: true, data: {'map-edit': selected.id}}),
        }) : renderTemplate('hint4'),
    });
  }

  /**
   * Prepares missing-location panel with search and result controls.
   * @return {!import('../ui/render-plan.js').RenderPlan} Missing-location panel with search and result controls.
   */
  function missingHtml() {
    const model = createMapMissingModel(missing, missingFilter);
    return renderTemplate('mapMissing', {
      openAttributes: !sites.length ? {"open": true} : {},
      unmappedCount: t("map.statistics.unmappedCount", {count: missing.length}),
      formField: missing.length > 6 ? renderTemplate('formField2', {missingFilter: missingFilter, }) : '',
      missingRows: missingRows(model),
    });
  }

  /**
   * Prepares rows of distilleries without coordinates, or a no-results message.
   *
   * @param {*} items Entries to process.
   * @return {import('../ui/render-plan.js').RenderPlan|string} Rows of distilleries without coordinates, or a no-results message (or scalar/empty text when no plan is needed).
   */
  function missingRows({items, more}) {
    return items.length ? composeMarkup(
      composeMarkup(items.map(site =>
        renderTemplate('mapMissingRow', {
          name: site.name,
          mapEditButton: actionButton({icon: locationIcon, label: t('map.actions.setLocation'), data: {'map-edit': site.id}}),
        }))),
      (more > 0 ? renderTemplate('hint5', {moreResults: t("map.search.moreResults", {count: more}), }) : '')
    ) : renderTemplate('hint6');
  }

  /**
   * Renders sidebar in the current view.
   *
   * @param {!Object=} options Options controlling the operation.
   */
  function renderSidebar({focusSearch = false} = {}) {
    const sidebar = document.getElementById('map-sidebar');
    if (!sidebar) return;
    replaceContent(sidebar, composeMarkup(sidebarHtml(), (missing.length > 0 ? missingHtml() : '')));
    if (focusSearch) {
      const field = /** @type {HTMLInputElement} */ (document.getElementById('map-bottling-search'));
      field?.focus();
      field?.setSelectionRange(field.value.length, field.value.length);
    }

  }

  /**
   * Selects a distillery and refreshes the map detail and selection indicators.
   *
   * @param {*} id Identifier of the affected record.
   * @param {boolean=} focusMap Whether to center the live map on the selected distillery.
   */
  function select(id, focusMap = false) {
    if (!sites.some(site => site.id === id)) return;
    selectedId = id;
    search = '';
    page = 1;
    renderSidebar();
    if (focusMap) tileMap?.focus(sites.find(site => site.id === id));
    else tileMap?.select(id);
  }

  /**
   * Rebuilds map site data and resolves the current and previous focus against it.
   */
  function syncSites() {
    ({sites, missing, relatedBottling, relatedKind, relatedSites, selectedId, priorFocusId, bottleTotal} = createMapDataModel(state, showAllDistilleries, selectedId, priorFocusId));
  }

  /**
   * Refreshes site metadata in the existing map to preserve camera and gesture state.
   */
  function refreshData() {
    // A saved distillery edit must not tear down the interactive map:
    // keeping the existing viewer preserves its exact camera, drag state,
    // selected marker and zoom, even when marker metadata changes.
    if (!tileMap || !document.getElementById('distillery-map')) {
      render();
      return;
    }
    syncSites();
    renderSidebar();
    tileMap.updateSites(sites, selectedId, showAllDistilleries);
    // Changing which distilleries are displayed must not refit the camera.
    const legend = document.querySelector('.map-legend');
    if (legend) replaceElement(legend, mapLegendHtml(showAllDistilleries));
    const emptyNotice = document.querySelector('.map-no-sites');
    if (sites.length) emptyNotice?.remove();
    else if (!emptyNotice) {
      const notice = document.createElement('div');
      notice.className = 'map-no-sites';
      notice.textContent = t('map.empty.noMappedDistilleries');
      document.querySelector('.map-stage')?.append(notice);
    }
    const summary = document.querySelector('.map-summary');
    const locatedCount = summary?.querySelector('[data-map-stat="located"] strong');
    const bottleCount = summary?.querySelector('[data-map-stat="bottles"] strong');
    if (locatedCount) locatedCount.textContent = formatNumber(sites.length);
    if (bottleCount) bottleCount.textContent = formatNumber(bottleTotal);
    let missingCount = /** @type {HTMLElement} */ (summary?.querySelector('[data-map-stat="missing"]'));
    if (!missing.length) missingCount?.remove();
    else {
      if (!missingCount) {
        missingCount = document.createElement('span');
        missingCount.dataset.mapStat = 'missing';
        const total = document.createElement('strong');
        missingCount.append(total, document.createTextNode(` ${t("map.filters.withoutLocation")}`));
        summary.insertBefore(missingCount, summary.querySelector('.map-all-toggle'));
      }
      missingCount.querySelector('strong').textContent = formatNumber(missing.length);
    }
  }

  /**
   * Renders the map state.
   *
   * @param {!Object=} options Optional configuration for the operation.
   */
  function render({preserveView = true} = {}) {
    const initialView = preserveView ? tileMap?.getView() : null;
    fullscreen?.bind(null);
    tileMap?.destroy(); tileMap = null;
    syncSites();
    shell(renderTemplate('render', {
      pageHeader: pageHeader({
        title: t('navigation.map'),
        eyebrow: t('map.page.eyebrow'),
        intro: t('map.page.description'),
        className: 'map-heading',
        copyClass: '',
      }),
      length: formatNumber(sites.length),
      bottleTotal: formatNumber(bottleTotal),
      span: missing.length > 0 ? renderTemplate('renderSpan', {length: formatNumber(missing.length), }) : '',
      checkedAttributes: showAllDistilleries ? {"checked": true} : {},
      mapCanvasHtml: mapCanvasHtml(),
      mapLegendHtml: mapLegendHtml(showAllDistilleries),
      mapNoSites: !sites.length ? renderTemplate('mapNoSites') : '',
    }));
    renderSidebar();
    tileMap = createTileMap(
      document.getElementById('distillery-map'),
      sites,
      id => select(id),
      selectedId,
      {
        showAllDistilleries,
        focusSiteIds: relatedSites.filter(site => site.location).map(site => site.id),
        initialView,
      }
    );
    fullscreen?.bind(/** @type {HTMLElement} */(document.getElementById('distillery-map')));
  }

  /**
   * Opens a read-only release preview without changing the map route or loading
   * the full collection. A dismissed dialog or changed session cannot receive
   * a late response.
   * @param {string} id Selected bottling identifier.
   * @return {Promise<void>} Completion of the preview request.
   */
  async function openBottlingPreview(id) {
    modal.showModal(t('map.bottling.detailsTitle'), loadingState(t('detail.documents.previewLoading')), false, false);
    const activeModal = state.modal;
    const session = state.auth;
    /**
     * Checks that the pending request still belongs to the visible preview.
     * @return {boolean} True if the current preview can be updated.
     */
    const active = () => state.page === 'map' && state.auth === session && state.modal === activeModal;
    try {
      const endpoint = `/api/bottlings/${encodeURIComponent(id)}`;
      let resource = await request(endpoint);
      if (!active()) return;
      if (!serverSnapshotCurrent(resource)) resource = await request(endpoint);
      if (!active()) return;
      if (!serverSnapshotCurrent(resource)) throw new Error(t('errors.api.resourceChanged'));
      const model = createMapBottlingPreviewModel(resource);
      modal.updateContent(bottlePreviewLayout({
        ...model,
        recordAttributes: {'data-bottling-id': id},
        actions: actionButton({icon: arrowRightIcon, label: t('tastings.openBottlingDetails'), action: 'open', variant: 'primary', data: {id}}),
      }));
    } catch (error) {
      if (active()) modal.updateContent(emptyState({description: error.message}));
    }
  }

  /**
   * Handles the click interaction.
   *
   * @param {*} target Target of the operation.
   */
  function handleClick(target) {
    if (target.dataset.mapRefocus) {
      const site = sites.find(entry => entry.id === selectedId && entry.id === target.dataset.mapRefocus);
      if (!site || !tileMap) return;
      tileMap.focus(site);
      // On narrow layouts the sidebar sits below the map. Reveal the focused
      // marker if the center of the map is outside the visible viewport.
      const viewport = document.querySelector('#distillery-map .map-viewport');
      if (viewport) {
        const rect = viewport.getBoundingClientRect();
        const center = rect.top + rect.height / 2;
        if (center < 0 || center > window.innerHeight) viewport.scrollIntoView({block: 'center', inline: 'nearest'});
      }
    } else if (target.dataset.mapFocus) select(target.dataset.mapFocus, true);
    else if (target.dataset.mapPage) {
      page += target.dataset.mapPage === 'next' ? 1 : -1;
      renderSidebar();
    } else if (target.dataset.mapBottling) void openBottlingPreview(target.dataset.mapBottling);
    else if (target.dataset.mapCask) void navigate('casks', target.dataset.mapCask);
    else if (target.dataset.mapEdit) settings.promptDistillery(target.dataset.mapEdit);
  }

  /**
   * Handles the change interaction.
   *
   * @param {*} target Target of the operation.
   */
  function handleChange(target) {
    if (target.id === 'map-site-select') select(target.value, true);
    else if (target.id === 'map-all-distilleries') {
      showAllDistilleries = target.checked;
      try {
        getBrowserStorage()?.setItem(ALL_SITES_PREF, showAllDistilleries ? '1' : '0');
      }
      catch { /* No persistent browser storage. */}
      refreshData();
    }
  }

  /**
   * Handles the input interaction.
   *
   * @param {*} target Target of the operation.
   */
  function handleInput(target) {
    if (target.id === 'map-bottling-search') {
      search = target.value;
      page = 1;
      renderSidebar({focusSearch: true});
    } else if (target.id === 'map-missing-search') {
      missingFilter = target.value;
      const panel = document.getElementById('map-missing-list');
      if (panel) replaceContent(panel, missingRows(createMapMissingModel(missing, missingFilter)));
    }
  }

  /**
   * Recenters the live map after a selected distillery's coordinates are updated.
   *
   * @param {*} id Identifier of the affected record.
   */
  function centerOnUpdatedLocation(id) {
    const site = sites.find(entry => entry.id === id && entry.location);
    if (!site || !tileMap) return;
    selectedId = id;
    search = '';
    page = 1;
    renderSidebar();
    // A saved location may be far away: pan to it, but do not change zoom.
    tileMap.centerOn(site);
  }

  /**
   * Disposes the current tile-map instance and clears its reference.
   */
  function destroy() {
    fullscreen?.bind(null);
    tileMap?.destroy(); tileMap = null;
  }
  return {
    render,
    refreshData,
    destroy,
    centerOnUpdatedLocation,
    handleClick,
    handleChange,
    handleInput,
  };
}
