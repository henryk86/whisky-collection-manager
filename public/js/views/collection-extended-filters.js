import {CASK_GROUPS, OVERVIEW_FILTERS, normalizeOverviewFilters} from '../../../shared/collection-overview-filters.js';
import {countryId} from '../domain/countries.js';
import {overviewValues, overviewValueLabel} from '../domain/collection-extra-fields.js';
import {composeMarkup} from '../ui/render-plan.js';
import {loadTemplates} from '../ui/templates.js';
import {t} from '../i18n/index.js';
import {actionButton} from '../ui/buttons.js';
import {availableOverviewDistilleries} from '../domain/collection-overview.js';

const renderTemplate = await loadTemplates('collection/home.html');
const GROUP_ORDER = ['bourbon', 'sherry', 'port', 'wine', 'madeira', 'rum', 'virginOak', 'brandy', 'otherWhisky', 'beer', 'fortifiedWine', 'otherSpirit', 'other', 'unknown'];

/**
 * Resolves human-readable names, including translated cask groups.
 * @param {string} key Field identifier.
 * @param {string} value Stored filter value.
 * @param {!Object} state Current collection state.
 * @return {string} Display label.
 */
export function extendedFilterLabel(key, value, state) {
  if (key === 'caskGroups') return t(`flightPlan.caskAge.group.${value}`);
  return overviewValueLabel(key, value, state.collection || {}, state.warehouse);
}

/**
 * Resolves the selected values, including the legacy single-distillery preset.
 * @param {!Object} state Current collection state.
 * @param {string} key Filter identifier.
 * @return {string[]} Selected filter values.
 */
export function selectedOverviewValues(state, key) {
  const selected = state.overviewFilters?.[key] || (key === 'distilleries' && state.distillery && state.distillery !== 'all' ? [state.distillery] : []);
  return key === 'country' ? [...new Set(selected.map(countryId))] : selected;
}

/**
 * Builds a complete facet catalog independently of active filters. A mixed cask contributes
 * once to each recognized group, counted in the current overview unit.
 * @param {string} key Field identifier.
 * @param {!Object} state Current collection and overview mode.
 * @return {Map<string, number>} Counts by distinct value.
 */
export function extendedFilterOptions(key, state) {
  const counts = new Map();
  if (key === 'caskGroups') for (const group of GROUP_ORDER) counts.set(group, 0);
  const physical = OVERVIEW_FILTERS[key].panel === 'inventory';
  for (const bottling of state.collection?.bottlings || []) {
    const bottles = bottling.bottles || [];
    if (!physical) {
      const count = state.overviewMode === 'bottles' ? bottles.length : 1;
      if (!count) continue;
      for (const value of new Set(overviewValues(key, bottling, null, state.collection, state.warehouse))) counts.set(value, (counts.get(value) || 0) + count);
    } else if (state.overviewMode === 'bottles') {
      for (const bottle of bottles) for (const value of new Set(overviewValues(key, bottling, bottle, state.collection, state.warehouse))) counts.set(value, (counts.get(value) || 0) + 1);
    } else {
      const values = new Set(bottles.flatMap(bottle => overviewValues(key, bottling, bottle, state.collection, state.warehouse)));
      for (const value of values) counts.set(value, (counts.get(value) || 0) + 1);
    }
  }
  for (const value of selectedOverviewValues(state, key)) if (!counts.has(value)) counts.set(value, 0);
  return counts;
}

/**
 * Lists active extended criteria; individual OR selections can be removed separately.
 * @param {!Object} state Current collection state.
 * @return {Array<[string, string, string]>} Reset key, display text and category label.
 */
export function activeExtendedFilters(state) {
  return Object.entries(state.overviewFilters || {}).flatMap(([key, values]) => {
    const definition = OVERVIEW_FILTERS[key];
    if (!definition || !values.length) return [];
    const label = t(definition.label);
    if (['number', 'year', 'date'].includes(definition.kind)) {
      const [min, max] = values;
      return [[`overview:${key}`, `${label}: ${min || '–'} – ${max || '–'}`, label]];
    }
    return values.map((value, index) => [`overview:${key}:${index}`, `${label}: ${extendedFilterLabel(key, value, state)}`, label]);
  });
}

/**
 * Removes a single selected value or all values for a criterion, including dependent price range.
 * @param {!Object} state Current collection state.
 * @param {string} key Filter identifier.
 * @param {number=} index Optional index in the current selection.
 */
export function clearExtendedFilter(state, key, index) {
  if (!Object.hasOwn(OVERVIEW_FILTERS, key)) return;
  const filters = {...state.overviewFilters};
  if (index === undefined) delete filters[key];
  else {
    const values = (filters[key] || []).filter((_, i) => i !== index);
    if (values.length) filters[key] = values;
    else delete filters[key];
  }
  if (key === 'currency' && !filters.currency?.length) delete filters.purchasePrice;
  state.overviewFilters = normalizeOverviewFilters(filters);
}

/**
 * Updates a native range, text, dropdown or checkbox, preserving the previous valid filter on error.
 * @param {!Object} state Current collection state.
 * @param {HTMLInputElement|HTMLSelectElement} input Edited native control.
 * @return {boolean} Whether a recognized valid filter was changed.
 */
export function changeExtendedFilter(state, input) {
  const key = input.dataset.overviewFilter;
  if (!key || !Object.hasOwn(OVERVIEW_FILTERS, key)) return false;
  const definition = OVERVIEW_FILTERS[key];
  const filters = {...state.overviewFilters};
  const values = selectedOverviewValues(state, key);
  if (input.dataset.overviewBound) {
    const pair = values.length ? [...values] : ['', ''];
    pair[input.dataset.overviewBound === 'min' ? 0 : 1] = input.value;
    filters[key] = pair;
  } else if (definition.kind === 'choice' && 'checked' in input) {
    filters[key] = input.checked ? [...values, input.value] : values.filter(value => value !== input.value);
  } else filters[key] = input.value ? [input.value] : [];
  if (key === 'currency' && !input.value) delete filters.purchasePrice;
  try {
    input.setCustomValidity('');
    const normalized = normalizeOverviewFilters(filters);
    if (key === 'distilleries') {
      const selected = normalized.distilleries || [];
      state.distillery = selected.length === 1 ? selected[0] : 'all';
      if (selected.length <= 1) delete normalized.distilleries;
    }
    state.overviewFilters = normalized;
    return true;
  } catch {
    input.setCustomValidity(t('home.extended.invalidRange'));
    input.reportValidity();
    return false;
  }
}

/**
 * Prepares a checkbox item with an independent selected state and facet count.
 * @param {string} key Filter identifier.
 * @param {string} value Stored choice.
 * @param {number} count Matching overview units.
 * @param {!Object} state Current collection state.
 * @return {import('../ui/render-plan.js').RenderPlan} Native checkbox and visible label.
 */
function choice(key, value, count, state) {
  return renderTemplate('collectionCheckboxChoice', {
    choiceClass: 'collection-filter-choice-option',
    inputAttributes: {'data-overview-filter': key, value, checked: selectedOverviewValues(state, key).includes(value)},
    label: extendedFilterLabel(key, value, state), count, countAttributes: {},
  });
}

/**
 * Renders one extended criterion using native fields and the shared filter style.
 * @param {string} key Filter identifier.
 * @param {!Object} state Current collection state.
 * @param {string=} openKey Identifier of the currently open checkbox picker.
 * @return {import('../ui/render-plan.js').RenderPlan} Filter control.
 */
function field(key, state, openKey = '') {
  const definition = OVERVIEW_FILTERS[key];
  const label = t(key === 'distilleries' ? 'analytics.filters.distillery' : definition.label);
  const values = selectedOverviewValues(state, key);
  if (['number', 'year', 'date'].includes(definition.kind)) {
    const currency = key === 'purchasePrice' ? selectedOverviewValues(state, 'currency')[0] : '';
    const disabled = key === 'purchasePrice' && !currency;
    const rangeLabel = currency ? `${label} (${currency})` : label;
    /**
     * Renders one end of the inclusive range.
     * @param {string} part Minimum or maximum bound.
     * @param {number} index Position of the bound in the stored pair.
     * @return {import('../ui/render-plan.js').RenderPlan} Native bound input.
     */
    const bound = (part, index) => renderTemplate('overviewFilterBound', {
      key, part, type: definition.kind === 'year' ? 'number' : definition.kind, value: values[index] || '', label: `${rangeLabel}: ${t(part === 'min' ? 'home.extended.from' : 'home.extended.to')}`,
      placeholder: t(part === 'min' ? 'home.extended.from' : 'home.extended.to'),
      restrictions: {...(definition.kind === 'year' ? {min: '1000', max: '9999', step: '1'} : definition.kind === 'number' ? {min: '0', step: 'any', ...(key === 'abv' ? {max: '100'} : {})} : {min: '0001-01-01', max: '9999-12-31'}), ...(disabled ? {disabled: true, 'aria-describedby': 'overview-price-currency-hint'} : {})},
    });
    if (definition.kind === 'date') return renderTemplate('overviewFilterDateRange', {
      minLabel: `${label} – ${t('home.extended.from')}`, min: bound('min', 0),
      maxLabel: `${label} – ${t('home.extended.to')}`, max: bound('max', 1),
    });
    return renderTemplate('overviewFilterRange', {label: rangeLabel, min: bound('min', 0), max: bound('max', 1), hint: disabled ? renderTemplate('overviewPriceCurrencyHint', {}) : ''});
  }
  const catalog = extendedFilterOptions(key, state);
  const ordered = key === 'caskGroups' ? GROUP_ORDER.filter(group => CASK_GROUPS.includes(group)).map(group => [group, catalog.get(group) || 0]) :
    key === 'distilleries' ? availableOverviewDistilleries(state.collection).map(item => [item.id, catalog.get(item.id) || 0]) :
      [...catalog].sort(([a], [b]) => extendedFilterLabel(key, a, state).localeCompare(extendedFilterLabel(key, b, state), undefined, {numeric: true}));
  if (definition.kind === 'currency') return renderTemplate('overviewFilterSelect', {
    key, label, options: composeMarkup(['', ...ordered.map(([value]) => value)].map(value => renderTemplate('propertyFilterOption', {value, label: value ? extendedFilterLabel(key, value, state) : t('home.extended.any'), selected: (value ? values.includes(value) : !values.length) ? {selected: true} : {}}))),
  });
  const summary = values.length ? t('home.extended.selected', {count: values.length}) : key === 'distilleries' ? t('home.filters.allDistilleries') : t('home.extended.any');
  return renderTemplate('overviewFilterMulti', {
    label,
    picker: renderTemplate('collectionCheckboxPicker', {
      pickerAttributes: {class: 'collection-filter-picker', 'data-overview-dropdown': key, name: 'collection-overview-picker'},
      openAttributes: openKey === key ? {open: true} : {},
      summaryAttributes: {'aria-label': `${t(definition.label)}: ${summary}`, ...(key === 'distilleries' ? {id: 'filter-distillery'} : {})},
      icon: '', summary, label,
      menuClass: 'collection-filter-picker-menu',
      choices: composeMarkup(ordered.map(([value, count]) => choice(key, value, count, state))),
      footer: key === 'caskGroups' ? actionButton({
        label: t('home.extended.clearSelection'), disabled: !values.length,
        className: 'collection-table-columns-reset', attributes: {'data-reset-collection-filter': 'overview:caskGroups'},
      }) : '',
    }),
  });
}

/**
 * Renders the distillery picker with the same checkbox disclosure as other facets.
 * @param {!Object} state Current collection state.
 * @param {string=} openKey Identifier of the open picker.
 * @return {import('../ui/render-plan.js').RenderPlan} Distillery filter.
 */
export function distilleryFilterContent(state, openKey = '') {
  return field('distilleries', state, openKey);
}

/**
 * Renders the coarse cask family picker and maturation criteria.
 * @param {!Object} state Current collection state.
 * @param {string=} openKey Identifier of the open picker.
 * @return {import('../ui/render-plan.js').RenderPlan} Cask and maturation panel.
 */
export function caskFilterContent(state, openKey = '') {
  return renderTemplate('overviewCaskPanel', {
    fields: composeMarkup(['caskGroups', 'age', 'distillationYear', 'bottlingYear'].map(key => field(key, state, openKey))),
  });
}

/**
 * Renders the additional filters belonging to one panel.
 * @param {string} panel Panel identifier.
 * @param {!Object} state Current collection state.
 * @param {string=} openKey Identifier of the open picker.
 * @return {import('../ui/render-plan.js').RenderPlan|string} Extra fields in consistent order.
 */
export function extendedPanelContent(panel, state, openKey = '') {
  return composeMarkup(Object.entries(OVERVIEW_FILTERS).filter(([key, definition]) => definition.panel === panel && key !== 'distilleries' && key !== 'caskGroups').map(([key]) => field(key, state, openKey)));
}
