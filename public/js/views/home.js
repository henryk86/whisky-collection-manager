import {OVERVIEW_FILTERS} from '../../../shared/collection-overview-filters.js';
import {EXTRA_BOTTLING_COLUMNS, EXTRA_BOTTLE_COLUMNS} from '../domain/collection-extra-fields.js';
import {caskFilterContent, extendedPanelContent, distilleryFilterContent, selectedOverviewValues, changeExtendedFilter, clearExtendedFilter} from './collection-extended-filters.js';
import {BOTTLING_PROPERTIES} from '../../../shared/bottling-properties.js';
import {propertyLabel, propertyOptions} from '../domain/bottling-properties.js';
import {tagList} from '../ui/tags.js';
import {entryTags, collectionTags, tagKey, TAG_LIMIT} from '../../../shared/collection-tags.js';
import {createSavedViewsController} from './collection-saved-views-controller.js';
import {createCollectionFlavorController} from './collection-flavor-controller.js';
import {statusText, inventoryBadges, collectionPhoto, collectionTableCell, collectionCardRating, pagerHtml} from './collection-presentation.js';
import {createCollectionViewModel, createCollectionEntryModels, createActiveCollectionFilters} from './models/home.js';
import {composeMarkup} from '../ui/render-plan.js';

import {actionButton} from '../ui/buttons.js';
import {positionCollectionPickers} from '../ui/collection-picker.js';
import {pageHeader, headingTitle} from '../ui/headers.js';

import {t} from '../i18n/index.js';
import {loadTemplates} from '../ui/templates.js';

const renderTemplate = await loadTemplates('collection/home.html');
import {newBottlingIcon, inventoryScanIcon, chevronLeftIcon, chevronRightIcon, arrowUpIcon, arrowDownIcon, arrowsUpDownIcon, closeIcon, collectionTableIcon, collectionCardsIcon, flightPlanIcon, tagIcon, bottlingTagIcon, bottleTagIcon, bottlingCharacteristicIcons} from '../ui/action-icons.js';
import {emptyState, panel as contentPanel} from '../ui/content.js';
import {bottleStatusLabels} from '../domain/labels.js';

import {paginate, homePageUrl} from '../domain/pagination.js';
import {savePageSizePreference} from '../domain/page-size-preference.js';
import {saveCollectionModePreference} from '../domain/collection-view-preference.js';

import {
  TABLE_COLUMNS, loadTableColumns, saveTableColumns, sortForColumn,
  normalizeTableColumns, DEFAULT_TABLE_COLUMNS
}
  from '../domain/collection-table-columns.js';

/**
 * Collection overview uses delegated root events; render does not bind
 * listeners.
 *
 * @param {!Object} options Optional configuration for the operation.
 * @return {!Object} Collection overview rendering, filtering, navigation and display-preference operations.
 */
export function createHomeView({
  state,
  selectors,
  shell,
  navigate,
  refresh,
  showModal,
  closeModal,
  confirm: confirmModal,
  updateHistory, registerEditor, ensureWarehouse
}) {
  const {bottles, coverPhoto} = selectors;
  let activeList = [];
  let activePageSize = 1;
  let filtersExpanded = false;
  let activeFilterPanel = 'general';
  let tagSearch = '';
  let storageRequest = null;
  let storageError = false;
  let storageSession = state.auth;
  const personalColumns = loadTableColumns();
  const columnSelection = {bottlings: [...personalColumns.bottlings], bottles: [...personalColumns.bottles]};
  const {openSaveView, saveCurrentView, updateCurrentView, renameCurrentView, confirmRenameView, deleteCurrentView, applySavedView, savedViewsMenuHtml} = createSavedViewsController({state, columnSelection, personalColumns, refresh, home, showModal, closeModal, confirmModal, updatePageUrl, registerEditor});
  const {flavorEditorHtml, addFlavorCriterion, removeFlavorCriterion, changeFlavorCriterion, changeFlavorStatus} = createCollectionFlavorController({state, applyFilters});

  /**
   * Synchronizes collection pagination and display mode with browser history.
   *
   * @param {boolean=} replace Replace the current history entry rather than creating a new one.
   */
  function updatePageUrl(replace = false) {
    const url = homePageUrl(state.pageNumber, state.overviewMode);
    if (location.pathname + location.search !== url) {
      if (updateHistory) updateHistory(url, replace);
      else history[replace ? 'replaceState' : 'pushState']({whiskyRoute: true}, '', url);
    }
  }

  /**
   * Clamps the requested page, updates the URL and scrolls the refreshed collection to its heading.
   *
   * @param {*} target Target of the operation.
   */
  function changePage(target) {
    const next = paginate(activeList, target, activePageSize).page;
    if (next === state.pageNumber) return;
    state.pageNumber = next;
    updatePageUrl();
    home();
    document.querySelector('.collection-heading')?.scrollIntoView({
      block: 'start', behavior: 'auto',
    });
  }

  /**
   * Uses the filtered collection's unique bottlings as candidates for a new tasting flight.
   */
  function planFromSelection() {
    state.flightCandidateIds = [...new Set(activeList.map(item => item.bottling.id))];
    navigate('tastings-home');
  }

  /**
   * Dispatches collection toolbar, pagination and column controls.
   *
   * @param {*} button Collection action control carrying its data-act and record identifiers.
   */
  function handleClick(button) {
    if (state.page !== 'home') return;
    if (button.dataset.act === 'toggle-collection-filters') {
      filtersExpanded = !filtersExpanded;
      activeFilterPanel = 'general';
      tagSearch = '';
      home();
      return;
    }
    if (button.dataset.act === 'toggle-collection-filter-panel') {
      const panel = button.dataset.filterPanel;
      if (!filtersExpanded || !['general', 'cask', 'inventory', 'flavor', 'tags'].includes(panel)) return;
      activeFilterPanel = panel;
      tagSearch = '';
      home();
      focusFilterTrigger(panel);
      return;
    }
    if (button.dataset.act === 'reset-all-collection-filters') {
      Object.assign(state, {search: '', properties: {}, overviewFilters: {}, status: 'all', completion: 'all', distillery: 'all', rating: 'all', volumeType: 'all', flavorCriteria: [], profilePresent: false, profileMissing: false, tags: [], tagMatch: 'all', tagScope: 'both', tagsMissing: false});
      tagSearch = '';
      applyFilters(button.closest?.('.collection-filter-section-bar') ? '.collection-filter-section-bar [data-act="reset-all-collection-filters"]' : '#search');
      return;
    }
    if (button.dataset.act === 'collection-storage-retry') {
      storageError = false;
      home();
      return;
    }
    if (button.dataset.act === 'collection-tag-choice') {
      const names = state.tags || [];
      const selected = names.some(name => tagKey(name) === tagKey(button.value));
      if (!selected && names.length >= TAG_LIMIT) return;
      state.tags = selected ? names.filter(name => tagKey(name) !== tagKey(button.value)) : [...names, button.value];
      state.tagsMissing = false;
      applyFilters();
      return;
    }
    if (button.dataset.act === 'collection-tag-without') {
      state.tagsMissing = !state.tagsMissing;
      if (state.tagsMissing) state.tags = [];
      applyFilters();
      return;
    }
    if (button.dataset.resetCollectionTag != null) {
      state.tags = (state.tags || []).filter(name => tagKey(name) !== tagKey(button.dataset.resetCollectionTag));
      applyFilters();
      return;
    }
    if (button.dataset.act === 'collection-sort-column') {
      const mode = state.overviewMode === 'bottles' ? 'bottles' : 'bottlings';
      const column = TABLE_COLUMNS[mode].find(item => item.id === button.dataset.column);
      if (!column?.asc || !column?.desc) return;
      state.sort = sortForColumn(column, state.sort);
      state.pageNumber = 1;
      updatePageUrl(true);
      home();
      return;
    }
    if (button.dataset.act === 'collection-columns-default') {
      const mode = state.overviewMode === 'bottles' ? 'bottles' : 'bottlings';
      columnSelection[mode] = [...DEFAULT_TABLE_COLUMNS[mode]];
      if (!state.activeSavedViewId) {
        personalColumns[mode] = [...columnSelection[mode]];
        saveTableColumns(personalColumns);
      }
      home();
      return;
    }
    if (button.dataset.resetCollectionFlavorAxis) {
      const axis = button.dataset.resetCollectionFlavorAxis;
      state.flavorCriteria = (state.flavorCriteria || []).filter(item => item.axis !== axis);
      applyFilters(); return;
    }
    if (button.dataset.resetCollectionFilter) {
      const key = button.dataset.resetCollectionFilter;
      if (key.startsWith('overview:')) {
        const [, field, index] = key.split(':');
        clearExtendedFilter(state, field, index === undefined ? undefined : Number(index));
        applyFilters();
        return;
      }
      if (![
        ...BOTTLING_PROPERTIES,
        'search',
        'status',
        'completion',
        'distillery',
        'rating',
        'volumeType',
        'flavor',
        'profileMissing',
        'profilePresent',
        'tags',
      ].includes(key)) return;
      if (key === 'search') state.search = '';
      else if (key === 'flavor') state.flavorCriteria = [];
      else if (key === 'profileMissing') state.profileMissing = false;
      else if (key === 'profilePresent') state.profilePresent = false;
      else if (key === 'tags') {state.tags = []; state.tagMatch = 'all'; state.tagScope = 'both'; state.tagsMissing = false;}
      else if (BOTTLING_PROPERTIES.includes(key)) {delete state.properties?.[key];}
      else state[key] = 'all';
      state.pageNumber = 1;
      updatePageUrl(true);
      home();
      return;
    }
    if (button.dataset.collectionMode) {
      if (state.overviewMode === button.dataset.collectionMode) return;
      state.overviewMode = button.dataset.collectionMode;
      if (!state.activeSavedViewId) {
        state.personalCollectionMode = state.overviewMode;
        saveCollectionModePreference(state.overviewMode);
      }
      state.pageNumber = 1;
      updatePageUrl();
      home();
    } else if (button.dataset.pageTo) changePage(Number(button.dataset.pageTo));
  }

  /**
   * Applies changes to collection filters, display preferences and column selection.
   *
   * @param {*} input Input to process.
   */
  function handleChange(input) {
    if (state.page !== 'home') return;
    if (input.dataset?.collectionColumn) {
      const mode = state.overviewMode === 'bottles' ? 'bottles' : 'bottlings';
      const id = input.dataset.collectionColumn;
      if (!TABLE_COLUMNS[mode].some(column => column.id === id)) return;
      const selected = new Set(columnSelection[mode]);
      if (input.checked) selected.add(id);
      else if (selected.size > 1) selected.delete(id);
      else {input.checked = true; return;} // Keep at least one visible column.
      columnSelection[mode] = normalizeTableColumns(mode, [...selected]);
      if (!state.activeSavedViewId) {
        personalColumns[mode] = [...columnSelection[mode]];
        saveTableColumns(personalColumns);
      }
      home();
      return;
    }
    if (input.dataset?.overviewFilter) {
      if (changeExtendedFilter(state, input)) applyFilters();
      return;
    }
    if (input.dataset?.flavorProfileStatus != null) {changeFlavorStatus(input.value); return;}
    if (input.id === 'collection-add-flavor-axis') {
      addFlavorCriterion(input.value);
      return;
    }
    if (input.dataset?.flavorAxis) {changeFlavorCriterion(input); return;}
    if (input.id === 'pagination-size') {
      state.pageSize = Number(input.value);
      savePageSizePreference(state.pageSize);
    } else {
      const property = input.id.slice('filter-'.length);
      if (BOTTLING_PROPERTIES.includes(property)) {
        state.properties ||= {};
        if (input.value === 'all') delete state.properties[property];
        else if (['true', 'false', 'unknown'].includes(input.value)) state.properties[property] = input.value;
        applyFilters(); return;
      }
      const field = {
        'filter-status': 'status',
        'filter-completion': 'completion',
        'filter-sort': 'sort',
        'filter-volume-type': 'volumeType',
        'filter-rating': 'rating',
        'filter-tag-match': 'tagMatch',
        'filter-tag-scope': 'tagScope',
      }[input.id];
      if (!field) return;
      state[field] = input.value;
    }
    state.pageNumber = 1;
    updatePageUrl(true);
    home();
    if (input.id === 'pagination-size') document.querySelector('.collection-heading')?.scrollIntoView({
      block: 'start',
      behavior: 'auto',
    });
  }

  /**
   * Handles the input interaction.
   *
   * @param {*} input Input element or value to inspect.
   */
  function handleInput(input) {
    if (state.page !== 'home') return;
    if (input.id === 'filter-tag-search') {
      tagSearch = input.value;
      home();
      return;
    }
    if (input.id !== 'search') return;
    state.search = input.value;
    state.pageNumber = 1;
    updatePageUrl(true);
    const cursor = input.selectionStart;
    home();
    const node = /** @type {HTMLInputElement} */ (document.getElementById('search'));
    if (node) {node.focus(); node.setSelectionRange(cursor, cursor);}
  }

  /**
   * Applies a live filter change, resets pagination and optionally restores focus.
   * @param {string=} focusSelector Control to focus after rendering.
   */
  function applyFilters(focusSelector) {
    state.pageNumber = 1;
    updatePageUrl(true);
    home();
    if (focusSelector) /** @type {HTMLElement|null} */ (document.querySelector(focusSelector))?.focus();
  }

  /**
   * Focuses the trigger for the specified inline panel.
   * @param {string} panel Panel identifier.
   */
  function focusFilterTrigger(panel) {
    /** @type {HTMLElement|null} */ (document.querySelector(`[data-act="toggle-collection-filter-panel"][data-filter-panel="${panel}"]`))?.focus();
  }

  /**
   * Closes the open filter panel without changing active criteria.
   * @return {boolean} Whether a panel was closed.
   */
  function closeFilterPanel() {
    if (!filtersExpanded) return false;
    filtersExpanded = false;
    activeFilterPanel = 'general';
    tagSearch = '';
    home();
    /** @type {HTMLElement|null} */ (document.querySelector('[data-act="toggle-collection-filters"]'))?.focus();
    return true;
  }

  /**
   * Renders the common trigger for an extended filter.
   * @param {string} panel Panel identifier.
   * @param {string} title Localized filter title.
   * @param {number} count Active criterion count.
   * @return {import('../ui/render-plan.js').RenderPlan} Filter trigger.
   */
  function filterPanelToggle(panel, title, count) {
    return renderTemplate('collectionFilterPanelToggle', {
      panel, id: `collection-${panel === 'tags' ? 'tag' : panel}-filter`,
      expanded: activeFilterPanel === panel, label: title + (count ? ` (${count})` : ''),
    });
  }

  /**
   * Wraps each extended filter in the same inline panel layout and actions.
   * @param {string} panel Panel identifier.
   * @param {string} title Localized filter title.
   * @param {import('../ui/render-plan.js').RenderContent} content Filter-specific controls.
   * @return {import('../ui/render-plan.js').RenderPlan} Shared panel markup.
   */
  function filterPanel(panel, title, content) {
    return renderTemplate('collectionFilterPanel', {
      id: `collection-${panel === 'tags' ? 'tag' : panel}-filter`, title,
      hidden: activeFilterPanel === panel ? {} : {hidden: true}, content,
    });
  }

  /**
   * Builds the inline tag filter using the same collection state as other filters.
   * @param {import('../../../shared/types.js').Collection} collection Current inventory.
   * @return {import('../ui/render-plan.js').RenderPlan} Inline filter controls.
   */
  function tagFilterPanel(collection) {
    const selected = new Set((state.tags || []).map(tagKey));
    const catalog = new Map(filtersExpanded && activeFilterPanel === 'tags' ? collectionTags(collection).map(item => [tagKey(item.name), item.name]) : []);
    // A saved view may still contain a tag whose last assignment was removed.
    for (const name of state.tags || []) if (!catalog.has(tagKey(name))) catalog.set(tagKey(name), name);
    const names = [...catalog.values()].filter(name => tagKey(name).includes(tagKey(tagSearch)));
    return renderTemplate('collectionTagFilterPanel', {
      all: {selected: state.tagMatch !== 'any'}, any: {selected: state.tagMatch === 'any'},
      both: {selected: !state.tagScope || state.tagScope === 'both'}, bottling: {selected: state.tagScope === 'bottling'}, bottle: {selected: state.tagScope === 'bottle'},
      without: String(!!state.tagsMissing), search: tagSearch,
      choices: names.length ? composeMarkup(names.map(name => renderTemplate('collectionTagFilterChoice', {
        name, pressed: String(selected.has(tagKey(name))),
        disabled: {disabled: selected.size >= TAG_LIMIT && !selected.has(tagKey(name))},
      }))) : renderTemplate('collectionTagFilterEmpty', {message: t(catalog.size ? 'tags.noMatches' : 'tags.noneAvailable')}),
    });
  }

  /**
   * Loads warehouse data only when the optional storage column is visible.
   * The resource manager guards publication across navigation and sessions.
   */
  function requestStorage() {
    if (storageSession !== state.auth) {
      storageSession = state.auth;
      storageError = false;
      storageRequest = null;
    }
    if (!ensureWarehouse || !state.collectionStorageRequired || state.warehouse || storageRequest || storageError) return;
    const session = state.auth;
    const request = ensureWarehouse();
    storageRequest = request;
    void request.catch(error => {if (storageRequest === request && error.name !== 'AbortError') storageError = true;}).finally(() => {
      if (storageRequest !== request) return;
      storageRequest = null;
      if (state.page === 'home' && state.auth === session && state.collection && (state.warehouse || storageError)) home();
    });
  }

  /**
   * Selects and transforms the home records.
   */
  function home() {
    state.collectionStorageRequired = state.overviewMode === 'bottles' && ((state.view === 'table' && columnSelection.bottles.includes('storage')) || ['storageFieldAsc', 'storageFieldDesc'].includes(state.sort));
    requestStorage();
    const {collection, physical, total, open, closed, establishedYear, mode,
      selectedColumns, label, distilleries, distillery, list, pageSize,
      pageData} = createCollectionViewModel(state, selectors, columnSelection);
    state.distillery = distillery;
    // Native details are reconciled on refresh. Use the actual DOM state,
    // including synchronous outside-click closure before a view update.
    const columnPickerOpen = typeof document !== 'undefined' && Boolean(/** @type {HTMLDetailsElement|null} */ (document.querySelector('.collection-table-columns'))?.open);
    // Keep the current filter disclosure open while editing, but never reopen
    // a picker from a different panel.
    const openKey = filtersExpanded && typeof document !== 'undefined' ? /** @type {HTMLElement|null} */ (document.querySelector('[data-overview-dropdown][open]'))?.dataset.overviewDropdown : '';
    const openOverviewPicker = OVERVIEW_FILTERS[openKey]?.panel === activeFilterPanel ? openKey : '';
    if (state.pageNumber !== pageData.page) {
      state.pageNumber = pageData.page;
      history.replaceState({...history.state, whiskyRoute: true}, '', homePageUrl(pageData.page, mode));
    }
    const visibleList = createCollectionEntryModels(pageData.items, selectors, collection, state.warehouse);
    activeList = list;
    activePageSize = pageSize;
    const cards = composeMarkup(visibleList.map(({bottling, bottle, physicalBottles, origin, facts, characteristics, inventoryLabel, bottleAccessibleName, photo}) => {
      return renderTemplate('open', {
        id: bottling.id,
        dataBottleIdAttributes: bottle ? {'data-bottle-id': bottle.id, 'aria-label': bottleAccessibleName} : {},
        img: collectionPhoto(photo, bottling.fullName ?? bottling.name),
        collectionCardInventory: inventoryLabel ? renderTemplate('collectionCardInventory', {inventoryLabel, icon: tagIcon}) : '',
        collectionCardRating: collectionCardRating(bottling, bottle?.id),
        cardKicker: origin ? renderTemplate('cardKicker', {origin: origin, }) : '',
        headingTitle: headingTitle({title: bottling.name, subtitle: bottling.subtitle || ''}),
        cardFacts: facts || characteristics.length ? renderTemplate('cardFacts', {
          facts,
          characteristics: characteristics.length ? renderTemplate('cardCharacteristics', {
            separator: facts ? renderTemplate('cardCharacteristicsSeparator') : '',
            icons: composeMarkup(characteristics.map(({key, label}) => renderTemplate('cardCharacteristic', {
              key, label, icon: bottlingCharacteristicIcons[key],
            }))),
          }) : '',
        }) : '',
        badge: bottle ? renderTemplate('badge3', {
          status: bottle.status || '',
          statusText: statusText(bottle.status),
          badge: bottle.volumeType === 'sample' ? renderTemplate('badge4') : '',
        }) :
          inventoryBadges(physicalBottles),
        tags: tagList(entryTags(bottling, bottle), 3),
        incompleteBadge: bottling.completionStatus === 'incomplete' ? renderTemplate('badge5') : '',
      });
    }));
    const rows = composeMarkup(visibleList.map(({bottling, bottle, table, bottleAccessibleName, photo}) => {
      const attrs = {
        class: 'clickable', tabindex: '0', 'data-act': 'open', 'data-id': bottling.id,
        'data-bottle-id': bottle?.id,
        'aria-label': bottleAccessibleName,
      };
      const cells = composeMarkup(
        renderTemplate('collectionTablePhotoCell', {img: collectionPhoto(photo, bottling.fullName ?? bottling.name)}),
        selectedColumns.map(column => collectionTableCell(column.id, table))
      );
      return renderTemplate('tr', {
        attrs: attrs,
        cells: cells,
      });
    }));
    const tableHead = composeMarkup(selectedColumns.map(column => {
      if (!column.asc || !column.desc) return renderTemplate('thStatic', {id: column.id, title: t(column.label)});
      const active = state.sort === column.asc || state.sort === column.desc;
      const descending = state.sort === column.desc;
      const title = t(column.label);
      return renderTemplate('th', {
        ariaSortAttributes: active ? {"aria-sort": descending ? 'descending' : 'ascending'} : {},
        sortClass: active ? ' is-active' : '',
        id: column.id,
        sortBy: t('home.table.sortBy', {name: title}),
        title: title,
        sortDirectionIcon: active ? (descending ? arrowDownIcon : arrowUpIcon) : arrowsUpDownIcon,
      });
    }));
    const columnPicker = renderTemplate('collectionTableTools', {
      picker: renderTemplate('collectionCheckboxPicker', {
        pickerAttributes: {class: 'collection-table-columns'},
        openAttributes: columnPickerOpen ? {open: true} : {},
        summaryAttributes: {'aria-label': t('home.table.selectColumns')},
        icon: renderTemplate('collectionColumnsIcon'), summary: t('home.table.columns'),
        menuClass: 'collection-table-columns-menu', label: t('home.table.selectColumns'),
        choices: composeMarkup(TABLE_COLUMNS[mode].map(column => renderTemplate('collectionCheckboxChoice', {
          choiceClass: 'collection-table-column-choice',
          inputAttributes: {'data-collection-column': column.id, checked: columnSelection[mode].includes(column.id)},
          label: t(column.label), count: '', countAttributes: {hidden: true},
        }))),
        footer: actionButton({
          label: t('home.table.resetColumns'), action: 'collection-columns-default', className: 'collection-table-columns-reset',
        }),
      }),
    });
    // The original description stays verbatim. CSS keeps the whole copy on
    // one line on desktop and permits natural wrapping on small screens.
    const heroCopy = t('home.hero.description');
    shell(renderTemplate('collectionHero', {
      heroCopy: heroCopy,
      establishedYear: establishedYear ? ` · EST. ${establishedYear}` : '',
      pageHeader: pageHeader({
        title: t("home.collection.title"),
        eyebrow: t("home.hero.archiveEyebrow"),
        intro: t("home.hero.everyBottlingHasStory"),
        className: 'collection-heading',
        copyClass: '',
        actions:
          renderTemplate('collectionHeadingActions', {
            savedViews: savedViewsMenuHtml(),
            modeToggle: renderTemplate('collectionModeToggle', {
              bottlingsIcon: bottlingTagIcon,
              ariaPressed: mode === 'bottlings',
              length: collection.bottlings.length,
              bottlesIcon: bottleTagIcon,
              bottlesModePressed: mode === 'bottles',
              total: total,
            }),
          }),
      }),
      content: composeMarkup([
        [t("analytics.inventory.bottlings"), collection.bottlings.length],
        [t("home.inventory.totalStock"), total],
        [t("home.status.closed"), closed],
        [t("analytics.inventory.openedStatus"), open],
      ].map(([label, value]) => contentPanel({
        className: 'stat',
        content: renderTemplate('contentSpan', {
          label: label,
          value: value,
        }),
      }))),
      activeFilterSummary: (() => {
        const active = createActiveCollectionFilters(state, distilleries);
        /**
         * Counts selected extra criteria in a filter panel.
         * @param {string} panel Panel identifier.
         * @return {number} Number of active criteria.
         */
        const panelCount = panel => active.filter(([key]) => key.startsWith('overview:') && OVERVIEW_FILTERS[key.split(':')[1]]?.panel === panel).length;
        const generalCount = active.filter(([key]) => ['completion', 'distillery', 'rating', ...BOTTLING_PROPERTIES].includes(key)).length + panelCount('general');
        const inventoryCount = active.filter(([key]) => ['status', 'volumeType'].includes(key)).length + panelCount('inventory');
        const caskCount = panelCount('cask');
        const flavorCount = (state.flavorCriteria || []).length + Number(!!(state.profileMissing || state.profilePresent));
        const tagCount = state.tagsMissing ? 1 : (state.tags || []).length;
        const filterCount = generalCount + caskCount + inventoryCount + flavorCount + tagCount;
        return renderTemplate('toolbar', {
          generalHidden: activeFilterPanel === 'general' ? {} : {hidden: true},
          generalFilterButton: filterPanelToggle('general', t('home.filters.general'), generalCount),
          caskFilterButton: filterPanelToggle('cask', t('home.extended.caskPanel'), caskCount),
          inventoryFilterButton: filterPanelToggle('inventory', t('home.extended.inventoryPanel'), inventoryCount),
          caskFilterPanel: filterPanel('cask', t('home.extended.caskPanel'), filtersExpanded && activeFilterPanel === 'cask' ? caskFilterContent(state, openOverviewPicker) : composeMarkup()),
          inventoryHidden: activeFilterPanel === 'inventory' ? {} : {hidden: true},
          extendedGeneral: filtersExpanded && activeFilterPanel === 'general' ? extendedPanelContent('general', state, openOverviewPicker) : '',
          extendedInventory: filtersExpanded && activeFilterPanel === 'inventory' ? extendedPanelContent('inventory', state, openOverviewPicker) : '',
          distilleryFilter: distilleryFilterContent(state, openOverviewPicker),
          filtersExpanded: filtersExpanded,
          filters: t('home.filters.filters'),
          search: state.search,
          entries: composeMarkup(Object.entries(bottleStatusLabels).map(([k]) =>
            renderTemplate('homeOption2', {
              k: k,
              selectedAttributes: state.status === k ? {"selected": true} : {},
              statusText: statusText(k),
            }))),
          incompleteAttributes: state.completion === 'incomplete' ? {"selected": true} : {},
          completeAttributes: state.completion === 'complete' ? {"selected": true} : {},
          allAttributes: state.rating === 'all' ? {"selected": true} : {},
          ratingOptions: composeMarkup([1, 2, 3, 4, 5].map(level =>
            renderTemplate('homeOption4', {
              level: level,
              selectedAttributes: state.rating === String(level) ? {"selected": true} : {},
              ratingRange: t(
                'home.filters.ratingRange',
                {
                  from: level === 1 ? '0' : `${(level - 1) * 20},1`,
                  to: level * 20,
                }
              ),
            }))),
          unratedAttributes: state.rating === 'unrated' ? {"selected": true} : {},
          propertyFilters: composeMarkup(BOTTLING_PROPERTIES.map(key => renderTemplate('propertyFilter', {
            id: `filter-${key}`, label: propertyLabel(key),
            options: composeMarkup([['all', t('bottling.properties.all')], ...propertyOptions(key).map(([value, label]) => [value || 'unknown', label])].map(([value, label]) => renderTemplate('propertyFilterOption', {
              value, label, selected: (state.properties?.[key] || 'all') === value ? {selected: true} : {},
            }))),
          }))),
          allVolumesSelected: state.volumeType === 'all' ? {"selected": true} : {},
          standardAttributes: state.volumeType === 'standard' ? {"selected": true} : {},
          sampleAttributes: state.volumeType === 'sample' ? {"selected": true} : {},
          flavorFilterButton: filterPanelToggle('flavor', t('home.filters.flavorSection'), flavorCount),
          tagFilterButton: filterPanelToggle('tags', t('tags.title'), tagCount),
          flavorFilterPanel: filterPanel('flavor', t('collection.flavor.title'), flavorEditorHtml()),
          tagFilterPanel: filterPanel('tags', t('tags.title'), tagFilterPanel(collection)),
          collectionFilterActive: active.length ? renderTemplate(
            'collectionFilterActive',
            {
              active: composeMarkup(active.map(([key, value,
                label]) =>
                renderTemplate('collectionFilterChip', {
                  dataResetCollectionFlavorAxisAttributes: key.startsWith('flavor-axis:') ? {"data-reset-collection-flavor-axis": key.slice(12)} : key.startsWith('tag:') ? {"data-reset-collection-tag": key.slice(4)} : {"data-reset-collection-filter": key},
                  removeFilter: t('home.filters.removeFilter', {name: `${label}: ${value}`, }),
                  value: value,
                  closeIcon: closeIcon,
                }))),
              resetAllCollectionFiltersButton: actionButton({action: 'reset-all-collection-filters', variant: 'text', className: 'collection-filter-panel-reset', label: t('home.filters.resetAll')}),
            }
          ) : '',
          toggleCollectionFiltersButton: actionButton({action: 'toggle-collection-filters', className: 'collection-filter-toggle', trustedContent: renderTemplate('toolbar-toggleCollectionFiltersButton-content', {filterButtonLabel: t('home.filters.filters'), filterButtonCount: filterCount ? ` (${filterCount})` : ''}), attributes: {'aria-expanded': filtersExpanded, 'aria-controls': 'collection-filter-extra'}}),
          collectionFlightPlanButton: actionButton({action: 'collection-flight-plan', className: 'collection-flight-plan', icon: flightPlanIcon, label: t('collection.results.planFlight'), wrapLabel: true, disabled: !(list.length)}),
          resetAllCollectionFiltersButton: actionButton({action: 'reset-all-collection-filters', variant: 'text', className: 'collection-filter-panel-reset', title: t('home.filters.resetAll'), trustedContent: renderTemplate('toolbar-resetAllCollectionFiltersButton-content')}),
        });
      })(),
      count: t(list.length === (mode === 'bottles' ? total : collection.bottlings.length) ? 'collection.results.count' : 'home.extended.filteredCount', {count: list.length, total: mode === 'bottles' ? total : collection.bottlings.length, label}),
      view: state.view === 'table' ? columnPicker : '',
      storageStatus: state.collectionStorageRequired && !state.warehouse ? renderTemplate('overviewStorageStatus', {
        message: t(storageError ? 'home.extended.storageError' : 'home.extended.storageLoading'),
        retry: storageError ? actionButton({action: 'collection-storage-retry', label: t('ui.errors.retry')}) : '',
      }) : '',
      displayControls: renderTemplate('collectionDisplayControls', {
        options: composeMarkup([
            ['name', 'home.sort.nameAscending'],
            ['nameDesc', 'home.sort.nameDescending'],
            ['inventoryAsc', 'home.sort.inventoryAscending'],
            ['inventoryDesc', 'home.sort.inventoryDescending'],
            ['distillery', 'home.sort.distilleryAscending'],
            ['distilleryDesc', 'home.sort.distilleryDescending'],
            [
              'priceAsc',
              mode === 'bottles' ? 'home.sort.priceAscending' : 'home.sort.averagePriceAscending',
            ],
            [
              'priceDesc',
              mode === 'bottles' ? 'home.sort.priceDescending' : 'home.sort.averagePriceDescending',
            ],
            ['scoreDesc', 'home.sort.scoreDescending'],
            ['scoreAsc', 'home.sort.scoreAscending'],
            ['updatedDesc', 'home.sort.updatedDescending'],
            ['updatedAsc', 'home.sort.updatedAscending'],
            ['tagsAsc', 'tags.sortAsc'],
            ['tagsDesc', 'tags.sortDesc'],
            ['tastedDesc', 'home.sort.tastedDescending'],
            ['tastedAsc', 'home.sort.tastedAscending'],
            ['newest', 'home.sort.newestFirst'],
            ['age', 'home.sort.ageDescending'],
            ['ageAsc', 'home.sort.ageAscending'],
            ['abvAsc', 'home.sort.abvAscending'],
            ['abvDesc', 'home.sort.abvDescending'],
            ['year', 'home.sort.yearDescending'],
            ['yearAsc', 'home.sort.yearAscending'],
            ['stockAsc', 'home.sort.stockAscending'],
            ['stockDesc', 'home.sort.stockDescending'],
            ['completionAsc', 'home.sort.completionAscending'],
            ['completionDesc', 'home.sort.completionDescending'],
            ['statusAsc', 'home.sort.statusAscending'],
            ['statusDesc', 'home.sort.statusDescending'],
            ['volumeTypeAsc', 'home.sort.typeAscending'],
            ['volumeTypeDesc', 'home.sort.typeDescending'],
            ['volumeMlAsc', 'home.sort.sizeAscending'],
            ['volumeMlDesc', 'home.sort.sizeDescending'],
          ].map(([value, key]) => renderTemplate('homeOption', {
            value: value,
            selectedAttributes: state.sort === value ? {"selected": true} : {},
            t: t(key),
          })).concat([...EXTRA_BOTTLING_COLUMNS, ...(mode === 'bottles' ? EXTRA_BOTTLE_COLUMNS : [])].flatMap(column => ['Asc', 'Desc'].map(direction => renderTemplate('homeOption', {
            value: `${column.id}Field${direction}`,
            selectedAttributes: state.sort === `${column.id}Field${direction}` ? {selected: true} : {},
            t: t(direction === 'Asc' ? 'home.extended.sortAsc' : 'home.extended.sortDesc', {name: t(column.label)}),
          }))))),
        cardsPressed: state.view !== 'table',
        tablePressed: state.view === 'table',
        cardsIcon: collectionCardsIcon,
        tableIcon: collectionTableIcon,
      }),
      paginationTopline: pageData.pageCount > 1 ? renderTemplate(
        'paginationTopline',
        {
          rangeSummary: t("home.pagination.rangeSummary", {from: pageData.from, to: pageData.to, total: pageData.total, label}),
          pageOf: t("home.pagination.pageOf", {page: pageData.page, total: pageData.pageCount}),
          previousPageButton: actionButton({ariaLabel: t('home.pagination.previousPageLabel'), icon: chevronLeftIcon, iconOnly: true, data: {'page-to': Math.max(1, pageData.page - 1)}, disabled: pageData.page === 1}),
          nextPageButton: actionButton({ariaLabel: t('home.pagination.nextPageLabel'), icon: chevronRightIcon, iconOnly: true, data: {'page-to': Math.min(pageData.pageCount, pageData.page + 1)}, disabled: pageData.page === pageData.pageCount}),
        }
      ) : '',
      resultsContent: list.length ? (state.view === 'cards' ?
        renderTemplate('grid', {cards: cards, }) :
        renderTemplate('tableWrap', {
          tableHead: tableHead,
          rows: rows,
        })) : emptyState({
          variant: 'collection',
          title: list.length === 0 && mode === 'bottles' && !physical.length && collection.bottlings.length ?
            t("home.empty.noPhysicalBottles") : collection.bottlings.length ? t("home.empty.noMatchingEntries") : t("home.empty.noBottles"),
          description: mode === 'bottles' && !physical.length && collection.bottlings.length ?
            t("home.empty.addBottleToExistingHint") : collection.bottlings.length ? t("home.filters.changeFiltersHint") : t("home.empty.getStartedHint"),
          actions: collection.bottlings.length ? '' :
            actionButton({
              label: t("collection.actions.newBottle"),
              action: 'new',
              variant: 'primary',
            }),
        }),
      total: pageData.total ? pagerHtml(pageData, state.pageSize, mode) : '',
      newButton: actionButton({action: 'new', variant: 'primary', ariaLabel: t('collection.actions.newBottle'), icon: newBottlingIcon, label: t('collection.actions.newBottle'), wrapLabel: true}),
      scanButton: actionButton({action: 'scan', className: 'hero-secondary', ariaLabel: t('collection.actions.scanInventory'), icon: inventoryScanIcon, label: t('collection.actions.scanInventory'), wrapLabel: true}),
    }));

    // DOM reconciliation preserves form nodes to avoid scroll/focus jumps.
    // Native SELECT/INPUT properties can retain a stale user-edited value
    // even after their option attributes were reconciled (e.g. a saved
    // view restored "all" after an earlier "open" selection).
    for (const [id, value] of Object.entries({
      'search': state.search,
      'filter-sort': state.sort,
      'filter-status': state.status,
      'filter-completion': state.completion,
      'filter-rating': state.rating,
      ...Object.fromEntries(BOTTLING_PROPERTIES.map(key => [`filter-${key}`, state.properties?.[key] || 'all'])),
      'filter-volume-type': state.volumeType,
      'filter-tag-match': state.tagMatch || 'all',
      'filter-tag-scope': state.tagScope || 'both',
      'filter-tag-search': tagSearch,
    })) {
      const field = /** @type {HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement} */ (typeof document !== 'undefined' ? document.getElementById?.(id) : null);
      if (field && field.value !== String(value)) field.value = String(value);
    }

    // Preserve saved-view and live filter values even when native form nodes are reused.
    if (typeof document !== 'undefined') {
      for (const field of /** @type {Iterable<HTMLInputElement|HTMLSelectElement>} */ (document.querySelectorAll?.('[data-overview-filter]') || [])) {
        const values = selectedOverviewValues(state, field.dataset.overviewFilter);
        if (field instanceof HTMLInputElement && field.type === 'checkbox') field.checked = values.includes(field.value);
        else if (field.dataset.overviewBound) field.value = values[field.dataset.overviewBound === 'min' ? 0 : 1] || '';
        else field.value = values[0] || '';
        field.setCustomValidity('');
      }
      const status = state.profileMissing ? 'without' : state.profilePresent ? 'with' : 'all';
      for (const field of /** @type {Iterable<HTMLInputElement>} */ (document.querySelectorAll?.('[data-flavor-profile-status]') || [])) field.checked = field.value === status;
      for (const field of /** @type {Iterable<HTMLInputElement>} */ (document.querySelectorAll?.('[data-flavor-axis]') || [])) {
        const criterion = (state.flavorCriteria || []).find(item => item.axis === field.dataset.flavorAxis);
        if (criterion) field.value = String(criterion[field.dataset.flavorPart]);
      }
      const addAxis = /** @type {HTMLSelectElement|null} */ (document.getElementById?.('collection-add-flavor-axis'));
      if (addAxis) addAxis.value = '';
      positionCollectionPickers(document);
    }
  }

  home.handleClick = handleClick;
  home.handleChange = handleChange;
  home.handleInput = handleInput;
  home.openSaveView = openSaveView;
  home.saveCurrentView = saveCurrentView;
  home.updateCurrentView = updateCurrentView;
  home.renameCurrentView = renameCurrentView;
  home.confirmRenameView = confirmRenameView;
  home.deleteCurrentView = deleteCurrentView;
  home.closeFilterPanel = closeFilterPanel;
  home.changeFlavorStatus = changeFlavorStatus;
  home.applySavedView = applySavedView;
  home.removeFlavorCriterion = removeFlavorCriterion;
  home.planFromSelection = planFromSelection;
  return home;
}

export {collectionCardRating} from './collection-presentation.js';
