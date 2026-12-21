import {distillationYearsOf} from '../../../shared/bottling-properties.js';
import {classifyCask} from './cask-classification.js';
import {bottlingOrigins, bottlingDistilleryIds} from './distillery-origin.js';
import {categoryLabels} from './labels.js';
import {countryId, countryTranslationKey} from './countries.js';
import {t, formatNumber} from '../i18n/index.js';
import {storagePath} from './warehouse-storage-path.js';
import {propertyValueLabel} from './bottling-properties.js';
import {OVERVIEW_FILTERS} from '../../../shared/collection-overview-filters.js';

export const EXTRA_BOTTLING_COLUMNS = Object.freeze([
  {id: 'caskType', label: 'home.extended.caskType'},
  {id: 'whiskyType', label: 'forms.bottling.whiskyCategory'},
  {id: 'country', label: 'home.extended.country'},
  {id: 'region', label: 'home.extended.region'},
  {id: 'distillationYear', label: 'forms.bottling.distillationYears'},
  {id: 'bottlingYear', label: 'forms.bottling.bottlingYear'},
  {id: 'label', label: 'forms.bottling.label'},
  {id: 'bottledFor', label: 'forms.bottling.bottledFor'},
  {id: 'market', label: 'forms.bottling.market'},
  {id: 'coreRange', label: 'bottling.properties.coreRange.label'},
  {id: 'bottler', label: 'forms.bottling.bottler'},
  {id: 'caskNumber', label: 'forms.bottling.caskNumber'},
  {id: 'limitedEditionCount', label: 'home.extended.editionCount'},
  {id: 'whiskybaseId', label: 'forms.bottling.whiskybaseId'},
]);
export const EXTRA_BOTTLE_COLUMNS = Object.freeze([
  {id: 'year', label: 'home.filters.year'},
  {id: 'bottleNumber', label: 'forms.bottle.bottleNumber'},
  {id: 'storage', label: 'detail.fields.storageLocation'},
  {id: 'purchaseDate', label: 'forms.bottle.purchaseDate'},
  {id: 'merchant', label: 'forms.bottle.seller'},
  {id: 'openedAt', label: 'home.extended.openedAt'},
  {id: 'emptiedAt', label: 'home.extended.emptiedAt'},
]);

/**
 * Map a cask description to the coarse groups of the existing tasting classifier.
 * @param {string|null|undefined} description Original free-text cask description.
 * @return {string[]} Recognized groups, or unknown if none are recognized.
 */
export function overviewCaskGroups(description) {
  const groups = Object.keys(classifyCask(description || '').groups);
  return groups.length ? groups : ['unknown'];
}

/**
 * Read the raw values for one overview field, retaining multiple origins and cask groups.
 * @param {string} key Field identifier.
 * @param {!Object} bottling Release record.
 * @param {?Object} bottle Physical bottle, if applicable.
 * @param {!Object} collection Collection containing the distillery catalog.
 * @param {?Object=} warehouse Optional current warehouse snapshot.
 * @return {string[]} Known field values.
 */
export function overviewValues(key, bottling, bottle, collection, warehouse = null) {
  switch (key) {
    case 'distillationYear': return distillationYearsOf(bottling).map(String);
    case 'caskGroups': return overviewCaskGroups(bottling.caskType);
    case 'distilleries': return bottlingDistilleryIds(bottling);
    case 'country': return bottlingOrigins(bottling, collection.distilleries || []).countries;
    case 'region': return bottlingOrigins(bottling, collection.distilleries || []).regions;
    case 'storage': return warehouse && bottle ? [warehouse.assignments?.[bottle.id] || '__unassigned__'] : [];
    case 'currency': return bottle ? [String(bottle.currency || 'EUR').toUpperCase()] : [];
  }
  const value = ['bottleNumber', 'volumeMl', 'merchant', 'purchaseDate', 'purchasePrice', 'currency', 'openedAt', 'emptiedAt'].includes(key) ? bottle?.[key] : bottling[({age: 'ageYears', year: 'releaseYear'})[key] || key];
  return value == null || String(value).trim() === '' ? [] : [String(value).trim()];
}

/**
 * Resolve a stored filter token for display, without translating user-entered values.
 * @param {string} key Field identifier.
 * @param {string} value Stored token.
 * @param {!Object} collection Current collection.
 * @param {?Object=} warehouse Current warehouse snapshot.
 * @return {string} Human-readable value, except translated special values handled by the view.
 */
export function overviewValueLabel(key, value, collection, warehouse = null) {
  if (key === 'distilleries') return collection.distilleries?.find(item => item.id === value)?.name || value;
  if (key === 'storage') return storagePath(warehouse || {}, value)?.label || value;
  if (key === 'whiskyType') return categoryLabels(collection.settings)[value] || value;
  if (key === 'country') {
    const translationKey = countryTranslationKey(value);
    return translationKey ? t(translationKey) : value;
  }
  if (key === 'volumeMl') return `${formatNumber(Number(value))} ml`;
  if (key === 'coreRange') return propertyValueLabel(key, value === 'true' ? true : value === 'false' ? false : null);
  return value;
}

/**
 * Evaluate the selected filters for one record. All fields are AND-combined, choices OR-combined.
 * @param {!Object} filters Validated overview filters.
 * @param {boolean} physical True to evaluate only physical bottle fields.
 * @param {!Object} bottling Release record.
 * @param {?Object} bottle Physical bottle or null.
 * @param {!Object} collection Current collection.
 * @param {?Object=} warehouse Current warehouse snapshot.
 * @return {boolean} Whether all applicable criteria match.
 */
export function matchesOverviewFields(filters, physical, bottling, bottle, collection, warehouse = null) {
  return Object.entries(filters).every(([key, selected]) => {
    const definition = OVERVIEW_FILTERS[key];
    if (!definition || (definition.panel === 'inventory') !== physical || !selected.length) return true;
    const values = overviewValues(key, bottling, bottle, collection, warehouse);
    if (['number', 'year', 'date'].includes(definition.kind)) {
      const [min, max] = selected;
      return values.some(value => {
        const actual = definition.kind !== 'date' ? Number(value) : value;
        return (!min || actual >= (definition.kind !== 'date' ? Number(min) : min)) && (!max || actual <= (definition.kind !== 'date' ? Number(max) : max));
      });
    }
    return selected.some(value => values.includes(key === 'country' ? countryId(value) : value));
  });
}

/**
 * Resolve display and sort values of optional table columns.
 * @param {string} key Column identifier.
 * @param {!Object} bottling Release record.
 * @param {?Object} bottle Physical bottle or null.
 * @param {!Object} collection Current collection.
 * @param {?Object=} warehouse Current warehouse snapshot.
 * @return {string} Original cask description or resolved metadata, empty if unknown.
 */
export function extraColumnValue(key, bottling, bottle, collection, warehouse = null) {
  return overviewValues(key, bottling, bottle, collection, warehouse).map(value => overviewValueLabel(key, value, collection, warehouse)).join(', ');
}
