import {bottlingDistilleryIds} from '../../../shared/collection-selectors.js';
import {BOTTLE_STATUSES, BOTTLE_STATUS_DEFINITIONS, VOLUME_TYPE} from '../../../shared/bottle-status.js';
import {translationSearchTerms} from '../i18n/index.js';
import {BOTTLING_PROPERTIES, bottlingPropertyToken} from '../../../shared/bottling-properties.js';
/**
 * Presentation-only entries: one row per bottling or one row per physical
 * bottle.
 */
import {whiskyTypeName} from './labels.js';
import {displayedTastingRating, latestTasting, sortedTastings}
  from '../../../shared/tasting-records.js';
import {normalizeFlavorCriteria}
  from '../../../shared/collection-saved-views.js';

import {OVERVIEW_FILTERS} from '../../../shared/collection-overview-filters.js';
import {extraColumnValue, matchesOverviewFields, EXTRA_BOTTLING_COLUMNS, EXTRA_BOTTLE_COLUMNS} from './collection-extra-fields.js';

import {entryTags, matchesTags} from '../../../shared/collection-tags.js';

export const OVERVIEW_MODES = Object.freeze(['bottlings', 'bottles']);

/**
 * Offer only known distilleries referenced by at least one recorded bottling.
 *
 * @param {!Object} collection Collection data being processed.
 * @return {*} Known distilleries referenced by recorded bottlings.
 */
export function availableOverviewDistilleries(collection) {
  const usedIds = new Set((collection.bottlings || []).flatMap(bottlingDistilleryIds));
  return (collection.distilleries || []).filter(distillery => usedIds.has(distillery.id)).sort((left, right) => left.name.localeCompare(right.name, 'de'));
}

/**
 * Tests the requested physical bottle type, treating absent legacy types as standard bottles.
 *
 * @param {*} bottle Physical inventory record.
 * @param {*} volumeType Standard, sample, or all types.
 * @return {boolean} True if this bottle satisfies the type filter.
 */
function isMatchingBottleType(bottle, volumeType) {
  return volumeType === 'all' || (bottle.volumeType || 'standard') === volumeType;
}

/**
 * One rating range per Glencairn; the newest tasting is the sole source.
 *
 * @param {!Object} bottling Bottling record being processed.
 * @param {string=} filter Rating bucket from one to five, 'unrated', or 'all'.
 * @return {boolean} True if the latest tasting meets the selected rating criterion.
 */
export function matchesOverviewRating(bottling, filter = 'all') {
  if (filter === 'all') return true;
  const score = displayedTastingRating(bottling);
  if (filter === 'unrated') return score == null;
  const bucket = Number(filter);
  if (!Number.isInteger(bucket) || bucket < 1 || bucket > 5 || score == null || !Number.isFinite(Number(score))) return false;
  return Math.max(1, Math.ceil(Number(score) / 20)) === bucket;
}

/**
 * Collects searchable metadata from the release, including its resolved distillery names.
 *
 * @param {*} bottling Release whose metadata should be searched.
 * @param {*} distilleryNames Callback resolving the release's distillery names.
 * @param {?Object=} settings Optional category definitions.
 * @return {!Array<*>} Searchable field values, including absent metadata.
 */
function matchingBottlingText(bottling, distilleryNames, settings = null) {
  return [
    bottling.name,
    bottling.subtitle,
    bottling.label,
    bottling.bottledFor,
    bottling.market,
    bottling.fullName,
    distilleryNames(bottling),
    bottling.bottler,
    bottling.caskType,
    bottling.brand,
    whiskyTypeName(bottling, bottling.whiskyType || '', settings),
    ...(bottling.tags || []),
  ];
}

/**
 * Collects searchable physical inventory fields without changing their stored values.
 *
 * @param {*} bottle Physical inventory record.
 * @return {!Array<*>} Inventory identifier, localized type and status, volume, purchase date and merchant.
 */
function matchingBottleText(bottle) {
  return [
    bottle.inventoryNumber,
    bottle.bottleNumber,
    ...translationSearchTerms(bottle.volumeType === VOLUME_TYPE.SAMPLE ? 'forms.bottle.sampleBottle' : 'home.inventory.standardBottles'),
    ...translationSearchTerms(BOTTLE_STATUS_DEFINITIONS[bottle.status]?.key || 'analytics.category.unknown'),
    bottle.volumeMl,
    bottle.purchaseDate,
    bottle.merchant,
    ...(bottle.tags || []),
  ];
}

/**
 * All sort criteria use the underlying saved data, not formatted card labels.
 *
 * @param {*} entry Entry to include in the calculation.
 * @return {?Object} Mean purchase price and its currency, or null for missing or mixed-currency prices.
 */
export function purchasePrice(entry) {
  const bottles = entry.bottle ? [entry.bottle] : entry.bottling.bottles || [];
  const priced = bottles.filter(bottle => bottle.purchasePrice != null && bottle.purchasePrice !== '' && Number.isFinite(Number(bottle.purchasePrice)) &&
    Number(bottle.purchasePrice) >= 0);
  if (!priced.length) return null;
  // Without exchange rates, cross-currency averages would be misleading.
  const currency = String(priced[0].currency || 'EUR').toUpperCase();
  if (priced.some(bottle => String(bottle.currency || 'EUR').toUpperCase() !== currency)) return null;
  return {
    currency,
    value: priced.reduce((total, bottle) => total + Number(bottle.purchasePrice), 0) / priced.length,
  };
}

/**
 * Finds the most recent timestamp across the collection entries.
 *
 * @param {*} entry Entry to include in the calculation.
 * @return {*} Most recent update or creation timestamp, or null if none is available.
 */
export function latestUpdate(entry) {
  const times = [entry.bottling.updatedAt || entry.bottling.createdAt];
  if (entry.bottle) times.push(entry.bottle.updatedAt || entry.bottle.createdAt);
  else times.push(...(entry.bottling.bottles || []).map(bottle => bottle.updatedAt || bottle.createdAt));
  return times.filter(value => typeof value === 'string' && value.length).sort().at(-1) || null;
}

/**
 * Compares supplied values while keeping missing values last in either sort direction.
 *
 * @param {*} left First sortable value.
 * @param {*} right Second sortable value.
 * @param {boolean=} descending True for descending order of present values.
 * @return {number} Comparator result; negative sorts the first value earlier.
 */
function comparePresent(left, right, descending = false) {
  // Blank dates, missing prices and unrated tastings always belong at the end.
  if (left == null) return right == null ? 0 : 1;
  if (right == null) return -1;
  const difference = typeof left === 'number' ? left - right : String(left).localeCompare(String(right), 'de', {numeric: true});
  return descending ? -difference : difference;
}

/**
 * Converts a populated collection field to a finite sortable number.
 *
 * @param {*} value Candidate field value; blank or nullish means unknown.
 * @return {?number} Finite numeric value, or null when missing or invalid.
 */
function asNumber(value) {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

const STATUS_ORDER = Object.freeze(Object.fromEntries(BOTTLE_STATUSES.map((status, index) => [status, index])));

/**
 * Compares overview entries by the selected sort key using underlying collection values.
 *
 * @param {*} left First overview row.
 * @param {*} right Second overview row.
 * @param {*} sort Selected overview sort key.
 * @param {*} distilleryNames Callback resolving the release's distillery names.
 * @return {*} Comparator result for the configured sort key.
 */
function compareEntries(left, right, sort, distilleryNames) {
  const a = left.bottling;
  const b = right.bottling;
  switch (sort) {
    case 'tagsAsc':
    case 'tagsDesc': return comparePresent(entryTags(a, left.bottle).map(tag => tag.name).sort().join(' · ') || null, entryTags(b, right.bottle).map(tag => tag.name).sort().join(' · ') || null, sort === 'tagsDesc');
    case 'nameDesc': return (b.fullName ?? b.name).localeCompare(a.fullName ?? a.name, 'de');
    case 'inventoryAsc': return comparePresent(left.bottle?.inventoryNumber || null, right.bottle?.inventoryNumber || null);
    case 'inventoryDesc': return comparePresent(left.bottle?.inventoryNumber || null, right.bottle?.inventoryNumber || null, true);
    case 'ageAsc': return comparePresent(asNumber(a.ageYears), asNumber(b.ageYears));
    case 'abvAsc': return comparePresent(asNumber(a.abv), asNumber(b.abv));
    case 'abvDesc': return comparePresent(asNumber(a.abv), asNumber(b.abv), true);
    case 'yearAsc': return comparePresent(asNumber(a.releaseYear), asNumber(b.releaseYear));
    case 'stockAsc': return comparePresent(a.bottles?.length || 0, b.bottles?.length || 0);
    case 'stockDesc': return comparePresent(a.bottles?.length || 0, b.bottles?.length || 0, true);
    case 'completionAsc': return comparePresent(a.completionStatus, b.completionStatus);
    case 'completionDesc': return comparePresent(a.completionStatus, b.completionStatus, true);
    case 'statusAsc': return comparePresent(STATUS_ORDER[left.bottle?.status] ?? null, STATUS_ORDER[right.bottle?.status] ?? null);
    case 'statusDesc': return comparePresent(STATUS_ORDER[left.bottle?.status] ?? null, STATUS_ORDER[right.bottle?.status] ?? null, true);
    case 'volumeTypeAsc': return comparePresent(left.bottle?.volumeType || 'standard', right.bottle?.volumeType || 'standard');
    case 'volumeTypeDesc': return comparePresent(left.bottle?.volumeType || 'standard', right.bottle?.volumeType || 'standard', true);
    case 'volumeMlAsc': return comparePresent(asNumber(left.bottle?.volumeMl), asNumber(right.bottle?.volumeMl));
    case 'volumeMlDesc': return comparePresent(asNumber(left.bottle?.volumeMl), asNumber(right.bottle?.volumeMl), true);
    case 'distillery': return String(distilleryNames(a)).localeCompare(String(distilleryNames(b)), 'de');
    case 'distilleryDesc': return String(distilleryNames(b)).localeCompare(String(distilleryNames(a)), 'de');
    case 'priceAsc':
    case 'priceDesc': {
      const x = purchasePrice(left), y = purchasePrice(right);
      if (!x || !y) return comparePresent(x, y);
      // Group currencies instead of silently comparing different monetary
      // units.
      return comparePresent(x.currency, y.currency) || comparePresent(x.value, y.value, sort === 'priceDesc');
    }
    case 'scoreDesc': return comparePresent(displayedTastingRating(a), displayedTastingRating(b), true);
    case 'scoreAsc': return comparePresent(displayedTastingRating(a), displayedTastingRating(b));
    case 'updatedDesc': return comparePresent(latestUpdate(left), latestUpdate(right), true);
    case 'updatedAsc': return comparePresent(latestUpdate(left), latestUpdate(right));
    case 'tastedDesc': return comparePresent(latestTasting(a)?.tastedOn, latestTasting(b)?.tastedOn, true);
    case 'tastedAsc': return comparePresent(latestTasting(a)?.tastedOn, latestTasting(b)?.tastedOn);
    case 'newest': return comparePresent(left.bottle?.createdAt || a.createdAt, right.bottle?.createdAt || b.createdAt, true);
    case 'age': return comparePresent(asNumber(a.ageYears), asNumber(b.ageYears), true);
    case 'year': return comparePresent(asNumber(a.releaseYear), asNumber(b.releaseYear), true);
    default: return 0;
  }
}

/**
 * Criteria refer to the newest tasting only; missing axes are not equivalent
 * to zero.
 *
 * @param {!Object} bottling Bottling record being processed.
 * @param {!Array<*>=} criteria Flavor-axis ranges to match against the most recent available profile.
 * @param {boolean=} profileMissing Require the absence of a flavor profile.
 * @param {boolean=} profilePresent Require an existing flavor profile.
 * @return {boolean} True if the latest tasting matches the requested flavor-profile criteria and presence filter.
 */
export function matchesFlavorCriteria(bottling, criteria = [], profileMissing =
  false, profilePresent = false) {
  const profile = sortedTastings(bottling).find(item => item.flavorProfile)?.flavorProfile || null;
  if (profileMissing) return !profile;
  if (profilePresent && !profile) return false;
  const rules = normalizeFlavorCriteria(criteria);
  if (!rules.length) return true;
  return rules.every(({axis, min, max}) => typeof profile?.[axis] === 'number' && profile[axis] >= min && profile[axis] <= max);
}

/**
 * Filter before slicing, so each physical bottle counts as its own result.
 *
 * @param {!Object} collection Collection data being processed.
 * @param {!Object=} options2 Destructured options for this operation.
 * @return {!Array<!Object>} Filtered overview records before pagination, in the requested sort order.
 */
export function collectionOverviewEntries(collection, {
  mode = 'bottlings',
  search = '',
  status = 'all',
  completion = 'all',
  sort = 'name',
  distillery = 'all',
  volumeType = 'all',
  rating = 'all',
  properties = {},
  flavorCriteria = [],
  profileMissing = false,
  profilePresent = false,
  tags = [],
  tagMatch = 'all',
  tagScope = 'both',
  tagsMissing = false,
  overviewFilters = {},
  warehouse = null,
  distilleryNames = () => '',
} = {}) {
  const tokens = String(search).trim().toLocaleLowerCase('de').split(/\s+/).filter(Boolean);
  const entries = [];
  const physicalFilter = Object.keys(overviewFilters).some(key => OVERVIEW_FILTERS[key]?.panel === 'inventory');
  for (const bottling of collection.bottlings) {
    if (!matchesOverviewFields(overviewFilters, false, bottling, null, collection, warehouse)) continue;
    if (BOTTLING_PROPERTIES.some(key => properties[key] && properties[key] !== 'all' && properties[key] !== bottlingPropertyToken(bottling[key]))) continue;
    if (!matchesOverviewRating(bottling, rating) || !matchesFlavorCriteria(bottling, flavorCriteria, profileMissing, profilePresent)) continue;
    const distilleryIds = bottlingDistilleryIds(bottling);
    if (distillery !== 'all' && !distilleryIds.includes(distillery)) continue;
    if (completion !== 'all' && bottling.completionStatus !== completion) continue;
    const relatedBottles = bottling.bottles || [];
    const common = matchingBottlingText(bottling, distilleryNames, collection.settings);
    if (mode === 'bottles') {
      for (const bottle of relatedBottles) {
        if (status !== 'all' && bottle.status !== status) continue;
        if (!isMatchingBottleType(bottle, volumeType) || !matchesOverviewFields(overviewFilters, true, bottling, bottle, collection, warehouse)) continue;
        if (!matchesTags(bottling, bottle, tags, tagMatch, tagScope, tagsMissing)) continue;
        const text = [...common, ...matchingBottleText(bottle)].join(' ').toLocaleLowerCase('de');
        if (tokens.every(token => text.includes(token))) entries.push({bottling, bottle});
      }
    } else {
      const eligibleBottles = relatedBottles.filter(bottle =>
        (status === 'all' || bottle.status === status) && isMatchingBottleType(bottle, volumeType) && matchesOverviewFields(overviewFilters, true, bottling, bottle, collection, warehouse));
      if ((status !== 'all' || volumeType !== 'all' || physicalFilter) && !eligibleBottles.length) continue;
      const tagActive = tagsMissing || tags.length > 0;
      const candidates = eligibleBottles.length ? eligibleBottles : [null];
      if (tagsMissing && !candidates.every(bottle => matchesTags(bottling, bottle, tags, tagMatch, tagScope, true))) continue;
      const matchingBottles = tagActive && !tagsMissing ? eligibleBottles.filter(bottle => matchesTags(bottling, bottle, tags, tagMatch, tagScope, false)) : eligibleBottles;
      if (tagActive && !tagsMissing && !matchingBottles.length && (eligibleBottles.length || !matchesTags(bottling, null, tags, tagMatch, tagScope, false))) continue;
      const text = [...common, ...matchingBottles.flatMap(matchingBottleText)].join(' ').toLocaleLowerCase('de');
      if (tokens.every(token => text.includes(token))) entries.push({bottling, bottle: null});
    }
  }
  entries.sort((left, right) => {
    const field = [...EXTRA_BOTTLING_COLUMNS, ...EXTRA_BOTTLE_COLUMNS].find(column => sort === `${column.id}FieldAsc` || sort === `${column.id}FieldDesc`);
    const difference = field ? comparePresent(extraColumnValue(field.id, left.bottling, left.bottle, collection, warehouse) || null, extraColumnValue(field.id, right.bottling, right.bottle, collection, warehouse) || null, sort.endsWith('Desc')) : compareEntries(left, right, sort, distilleryNames);
    if (difference) return difference;
    const names = (left.bottling.fullName ?? left.bottling.name).localeCompare(right.bottling.fullName ?? right.bottling.name, 'de');
    if (names) return names;
    // Sorting equal bottlings by a stable bottle identifier makes repeat views
    // predictable.
    if (left.bottle && right.bottle) {
      const inventories = (left.bottle.inventoryNumber || '').localeCompare(right.bottle.inventoryNumber || '', 'de', {numeric: true});
      if (inventories) return inventories;
      return left.bottle.id.localeCompare(right.bottle.id);
    }
    return left.bottling.id.localeCompare(right.bottling.id);
  });
  return entries;
}
