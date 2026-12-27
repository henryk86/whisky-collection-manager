import {BOTTLE_STATUS, BOTTLE_STATUS_DEFINITIONS, VOLUME_TYPE, isBottleStatus} from '../../../shared/bottle-status.js';
import {distillationYearsOf, validDistillationYear, validDistillationDate} from '../../../shared/bottling-properties.js';
import {displayedTastingRating, latestTasting}
  from '../../../shared/tasting-records.js';
/**
 * Pure analytics over the current collection. No storage writes, no
 * inferred market values.
 */
import {bottlingOrigins, bottlingDistilleryIds} from './distillery-origin.js';
import {COUNTRY, analyticsCountryId, countryId} from './countries.js';
import {readAnalyticsDate} from './analytics-period.js';
import {aggregateCasks} from './analytics-casks.js';

/** Analytics category identifiers, never localized display strings. */
export const ANALYTICS_CATEGORY = Object.freeze({
  UNKNOWN: 'unknown',
  NAS_UNKNOWN: 'nas_unknown',
  AGE_0_5: 'age_0_5',
  AGE_6_10: 'age_6_10',
  AGE_11_15: 'age_11_15',
  AGE_16_20: 'age_16_20',
  AGE_21_PLUS: 'age_21_plus',
  ABV_BELOW_40: 'abv_below_40',
  ABV_40_46: 'abv_40_46',
  ABV_46_50: 'abv_46_50',
  ABV_50_60: 'abv_50_60',
  ABV_ABOVE_60: 'abv_above_60',
  COMPLETE: 'complete',
  INCOMPLETE: 'incomplete',
  UNCLASSIFIED: 'unclassified',
  LINKED: 'linked',
  NOT_LINKED: 'not_linked',
  ORIGINAL: 'original',
  OTHER_BOTTLER: 'other_bottler',
  UNSPECIFIED: 'unspecified',
  UNKNOWN_MERCHANT: 'unknown_merchant',
  WITH_NOTES: 'with_notes',
  WITHOUT_NOTES: 'without_notes',
  AGE: 'age',
  ABV: 'abv',
  DISTILLATION_YEAR: 'distillation_year',
  BOTTLING_YEAR: 'bottling_year',
  ORIGIN: 'origin',
  SCOTCH_REGION: 'scotch_region',
  CASK_TYPE: 'cask_type',
  WHISKY_TYPE: 'whisky_type',
  DISTILLERY: 'distillery',
  PURCHASE_PRICE: 'purchase_price',
  PURCHASE_DATE: 'purchase_date',
  RATING: 'rating',
});
const CATEGORY = ANALYTICS_CATEGORY;
/** Stable fallback when a priced bottle has no currency code. */
export const UNKNOWN_CURRENCY = CATEGORY.UNKNOWN;
const CATEGORY_KEYS = Object.freeze({
  [CATEGORY.UNKNOWN]: 'analytics.category.unknown',
  [CATEGORY.NAS_UNKNOWN]: 'analytics.category.nasUnknown',
  [CATEGORY.AGE_0_5]: 'analytics.category.age0to5',
  [CATEGORY.AGE_6_10]: 'analytics.category.age6to10',
  [CATEGORY.AGE_11_15]: 'analytics.category.age11to15',
  [CATEGORY.AGE_16_20]: 'analytics.category.age16to20',
  [CATEGORY.AGE_21_PLUS]: 'analytics.category.age21plus',
  [CATEGORY.ABV_BELOW_40]: 'analytics.category.abvBelow40',
  [CATEGORY.ABV_40_46]: 'analytics.category.abv40to46',
  [CATEGORY.ABV_46_50]: 'analytics.category.abv46to50',
  [CATEGORY.ABV_50_60]: 'analytics.category.abv50to60',
  [CATEGORY.ABV_ABOVE_60]: 'analytics.category.abvAbove60',
  [CATEGORY.COMPLETE]: 'analytics.category.complete',
  [CATEGORY.INCOMPLETE]: 'analytics.category.incomplete',
  [CATEGORY.UNCLASSIFIED]: 'analytics.category.notClassified',
  [CATEGORY.LINKED]: 'analytics.category.linked',
  [CATEGORY.NOT_LINKED]: 'analytics.category.notLinked',
  [CATEGORY.ORIGINAL]: 'analytics.category.originalBottling',
  [CATEGORY.OTHER_BOTTLER]: 'analytics.category.otherBottler',
  [CATEGORY.UNSPECIFIED]: 'analytics.category.notSpecified',
  [CATEGORY.UNKNOWN_MERCHANT]: 'analytics.category.merchantUnknown',
  [CATEGORY.WITH_NOTES]: 'analytics.category.withNotes',
  [CATEGORY.WITHOUT_NOTES]: 'analytics.category.withoutNotes',
  [CATEGORY.AGE]: 'analytics.quality.missingAge',
  [CATEGORY.ABV]: 'analytics.quality.missingAbv',
  [CATEGORY.DISTILLATION_YEAR]: 'analytics.quality.missingDistillationYear',
  [CATEGORY.BOTTLING_YEAR]: 'analytics.quality.missingBottlingYear',
  [CATEGORY.ORIGIN]: 'analytics.quality.missingOrigin',
  [CATEGORY.SCOTCH_REGION]: 'analytics.quality.missingScotchRegion',
  [CATEGORY.CASK_TYPE]: 'analytics.quality.missingCask',
  [CATEGORY.WHISKY_TYPE]: 'analytics.quality.missingWhiskyType',
  [CATEGORY.DISTILLERY]: 'analytics.quality.missingDistillery',
  [CATEGORY.PURCHASE_PRICE]: 'analytics.quality.missingPurchasePrice',
  [CATEGORY.PURCHASE_DATE]: 'analytics.quality.missingPurchaseDate',
  [CATEGORY.RATING]: 'analytics.quality.missingRating',
  [BOTTLE_STATUS.CLOSED]: BOTTLE_STATUS_DEFINITIONS[BOTTLE_STATUS.CLOSED].key,
  [BOTTLE_STATUS.OPEN]: BOTTLE_STATUS_DEFINITIONS[BOTTLE_STATUS.OPEN].key,
  [BOTTLE_STATUS.EMPTY]: BOTTLE_STATUS_DEFINITIONS[BOTTLE_STATUS.EMPTY].key,
  [VOLUME_TYPE.STANDARD]: 'home.inventory.standardBottles',
  [VOLUME_TYPE.SAMPLE]: 'analytics.inventory.samples',
});

/**
 * Attaches the translation key only to a predefined category, not a user-entered name.
 * @param {string} name Stable category identifier.
 * @return {{name: string, labelKey: string}} Category identity and presentation key.
 */
const category = name => ({name, labelKey: CATEGORY_KEYS[name]});

/**
 * Tests whether a value is a finite JavaScript number.
 *
 * @param {*} v Value to inspect.
 * @return {boolean} True only for finite numbers.
 */
const isNumber = v => typeof v === 'number' && Number.isFinite(v);

/**
 * Extracts trimmed text, treating non-strings and whitespace as empty.
 *
 * @param {*} v Candidate value.
 * @return {string} Trimmed text or an empty string.
 */
const text = v => typeof v === 'string' && v.trim() ? v.trim() : '';

/** Finds the producing sites whose own metadata needs correction.
 * @param {*} bottling Release with contributing site IDs.
 * @param {Map<string, *>} sites Site lookup for the current collection.
 * @param {string} field Quality category.
 * @return {Array<*>} Missing countries or missing regions of Scottish sites.
 */
export function qualitySites(bottling, sites, field) {
  if (field !== CATEGORY.ORIGIN && field !== CATEGORY.SCOTCH_REGION) return [];
  return idsOf(bottling).map(id => sites.get(id)).filter(site => site && (field === CATEGORY.ORIGIN ?
    !text(site.country) : countryId(site.country) === COUNTRY.SCOTLAND && !text(site.region)));
}

/**
 * Accepts safe integer years within the supported reporting range.
 *
 * @param {*} v Candidate year.
 * @return {?number} Year from 1600 to 2300, or null.
 */
const usableYear = v => Number.isSafeInteger(v) && v >= 1600 && v <= 2300 ? v : null;

/**
 * Prefers a supported explicit year, falling back to the year of a full date.
 *
 * @param {*} v Candidate ISO calendar date.
 * @param {*} explicit Explicit reporting year to prefer.
 * @return {*} Reporting year from 1600 to 2300, or null.
 */
const yearOf = (v, explicit) => usableYear(explicit) ?? (/^\d{4}-\d{2}-\d{2}$/.test(v || '') ? usableYear(Number(v.slice(0, 4))) : null);

/**
 * Normalizes a bottling's currency code for analytics grouping.
 *
 * @param {!Object} b Bottling record with an optional currency code.
 * @return {string} Uppercase code or the unknown currency identifier.
 */
const currencyOf = b => text(b.currency).toUpperCase() || UNKNOWN_CURRENCY;
const idsOf = bottlingDistilleryIds;
/**
 * Excludes missing, negative, non-numeric and non-finite amounts from statistics.
 *
 * @param {*} v Candidate monetary amount or observation.
 * @return {*} Non-negative finite number, or null.
 */
const amount = v => isNumber(v) && v >= 0 ? v : null;

/**
 * Extracts a valid year-month key from an ISO-style date.
 *
 * @param {*} value Value to process.
 * @return {?string} YYYY-MM month key, or null if the value has no supported month.
 */
const dateMonth = value => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}(?:-\d{2})?(?:T.*)?$/.test(value)) return null;
  const month = Number(value.slice(5, 7));
  return month >= 1 && month <= 12 ? value.slice(0, 7) : null;
};

/**
 * Extracts and validates the calendar day of a date or timestamp.
 *
 * @param {*} value Candidate date or timestamp.
 * @return {string} Valid date portion, or empty text for an invalid calendar date.
 */
const dateDay = value => readAnalyticsDate(typeof value === 'string' ? value.slice(0, 10) : '');

/**
 * Aggregates input values for the sum calculation.
 *
 * @param {*} values Values to process.
 * @return {*} Combined value obtained from the entries.
 */
const sum = values => values.reduce((a, b) => a + b, 0);

/**
 * Calculates the arithmetic mean of the supplied numeric values.
 *
 * @param {number[]} values Valid numeric observations.
 * @return {?number} Mean, or null when no observations are available.
 */
const avg = values => values.length ? sum(values) / values.length : null;

/**
 * Selects and transforms the valid numbers records.
 *
 * @param {*} rows Input records to process.
 * @param {(...args: any[]) => any} getter Function selecting a value from a record.
 * @return {*} Finite numeric values extracted by the supplied getter.
 */
const validNumbers = (rows, getter) => rows.map(getter).filter(isNumber);

/**
 * Orders the grouped records using the configured comparison.
 *
 * @param {*} rows Input records to process.
 * @param {*} key Key used to select or group values.
 * @param {!Object=} options Options controlling the operation.
 * @return {!Array<*>} Resulting entries in their output order.
 */
const grouped = (rows, key, {classified = false} = {}) => {
  const counts = new Map();
  rows.forEach(row => {
    const name = text(key(row)) || null;
    counts.set(name, (counts.get(name) || 0) + 1);
  });
  return [...counts].map(([name, count]) => ({
    ...(classified || name === null ? category(name ?? CATEGORY.UNKNOWN) : {name}), count,
  })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'en'));
};

/**
 * Keeps the leading entries of a previously ranked sequence.
 *
 * @param {*} rows Records already ordered by rank.
 * @param {number=} limit Maximum number of entries to include.
 * @return {*} Leading entries in their original order.
 */
const rank = (rows, limit = 10) => rows.slice(0, limit);

/**
 * Summarizes the count, mean and extrema of numeric observations.
 *
 * @param {*} values Values to process.
 * @return {!Object} Count, arithmetic mean, minimum and maximum; empty extrema are null.
 */
const stats = values => ({
  count: values.length,
  avg: avg(values),
  min: values.length ? Math.min(...values) : null,
  max: values.length ? Math.max(...values) : null,
});

/**
 * Counts records by valid calendar month and orders the groups chronologically.
 *
 * @param {*} rows Records to group.
 * @param {*} dateSelector Callback selecting the record date.
 * @return {!Array<*>} Monthly groups with their name and count.
 */
const byDate = (rows, dateSelector) => grouped(rows.filter(row => dateMonth(dateSelector(row))), row => dateMonth(dateSelector(row))).sort((a, b) => a.name.localeCompare(b.name));

/**
 * Counts records by valid calendar day and orders the groups chronologically.
 *
 * @param {*} rows Records to group.
 * @param {*} dateSelector Callback selecting the record date.
 * @return {!Array<*>} Daily groups with their name and count.
 */
const byDay = (rows, dateSelector) => grouped(rows.filter(row => dateDay(dateSelector(row))), row => dateDay(dateSelector(row))).sort((a, b) => a.name.localeCompare(b.name));

/**
 * Returns matching bottlings AND actual matching physical bottles. Bottle
 * filters must match the same bottle.
 *
 * @param {!Object} collection Collection data being processed.
 * @param {!Object=} filters Filters restricting the input records.
 * @return {!Object} Matching bottlings and matching physical bottles, with filters applied to the same bottle.
 */
export function filterAnalyticsCollection(collection, filters = {}) {
  const distillery = filters.distillery || 'all';
  const country = analyticsCountryId(filters.country);
  const volumeType = filters.volumeType || 'all';
  const status = filters.status || 'all';
  const distilleryLookup = new Map((collection.distilleries || []).map(d => [d.id, d]));
  const bottlings = [];
  const bottleEntries = [];
  for (const bottling of collection.bottlings || []) {
    if (distillery !== 'all' && !idsOf(bottling).includes(distillery)) continue;
    const origin = bottlingOrigins(bottling, distilleryLookup);
    if (country !== 'all' && !(origin.countries.length ? origin.countries : [COUNTRY.UNKNOWN]).includes(country)) continue;
    const matching = (bottling.bottles || []).filter(bottle =>
      (volumeType === 'all' || (bottle.volumeType || VOLUME_TYPE.STANDARD) === volumeType)
      && (status === 'all' || bottle.status === status));
    if ((volumeType !== 'all' || status !== 'all') && !matching.length) continue;
    bottlings.push(bottling);
    matching.forEach(bottle => bottleEntries.push({bottling, bottle}));
  }
  return {
    bottlings,
    bottleEntries,
    bottles: bottleEntries.map(entry => entry.bottle),
  };
}

/**
 * Collects the available distillery, country and bottle filters.
 *
 * @param {!Object} collection Collection data being processed.
 * @return {!Object} Available distilleries, countries, volumes and bottle-status choices.
 */
export function analyticsFilterOptions(collection) {
  const used = new Set((collection.bottlings || []).flatMap(idsOf));
  const lookup = new Map((collection.distilleries || []).map(d => [d.id, d]));
  return {
    distilleries: (collection.distilleries || []).filter(d => used.has(d.id)).map(d => ({id: d.id, name: d.name})).sort((a, b) => a.name.localeCompare(b.name, 'de')),
    countries: [...new Set((collection.bottlings || []).flatMap(b => {
      const origin = bottlingOrigins(b, lookup);
      return origin.countries.length ? origin.countries : [COUNTRY.UNKNOWN];
    }))].sort((a, b) => a.localeCompare(b, 'de')),
  };
}

/**
 * Calculates inventory, acquisition and tasting statistics from matching
 * records.
 *
 * @param {!Object} collection Collection data being processed.
 * @param {!Object=} filters Filters restricting the input records.
 * @return {!Object} Aggregated inventory, acquisition, origin, flavor and tasting statistics.
 */
export function analyzeCollection(collection, filters = {}) {
  const {bottlings, bottleEntries, bottles} = filterAnalyticsCollection(collection, filters);
  const distilleryNames = new Map((collection.distilleries || []).map(d => [d.id, d.name]));
  const distilleryLookup = new Map((collection.distilleries || []).map(d => [d.id, d]));
  /**
   * Resolves the known regions and countries of a bottling using the current distillery lookup.
   *
   * @param {*} b Bottling to resolve.
   * @return {*} Distinct regions and countries of known contributors.
   */
  const originFor = b => bottlingOrigins(b, distilleryLookup);
  const distilleryCounts = new Map();
  const bottlingPhysicalCounts = new Map();
  for (const {bottling} of bottleEntries) bottlingPhysicalCounts.set(bottling, (bottlingPhysicalCounts.get(bottling) || 0) + 1);
  for (const bottling of bottlings) for (const id of idsOf(bottling)) {
    const c = distilleryCounts.get(id) || {
      id,
      ...(distilleryNames.get(id) ? {name: distilleryNames.get(id)} : category(CATEGORY.UNKNOWN)),
      bottlings: 0,
      bottles: 0,
      costs: new Map(),
      ratings: [],
    };
    c.bottlings++;
    c.bottles += bottlingPhysicalCounts.get(bottling) || 0;
    distilleryCounts.set(id, c);
  }
  const distilleries = [...distilleryCounts.values()];
  for (const {bottling, bottle} of bottleEntries) {
    for (const id of idsOf(bottling)) {
      const c = distilleryCounts.get(id);
      if (!c) continue;
      if (amount(bottle.purchasePrice) != null && (filters.financeIncludeOpen !== false || bottle.status !== BOTTLE_STATUS.OPEN)) {
        const currency = currencyOf(bottle);
        c.costs.set(currency, (c.costs.get(currency) || 0) + bottle.purchasePrice);
      }
    }
  }
  for (const bottling of bottlings) if (isNumber(displayedTastingRating(bottling))) {
    for (const id of idsOf(bottling)) distilleryCounts.get(id)?.ratings.push(displayedTastingRating(bottling));
  }
  /**
   * Orders or compares distilleries values.
   *
   * @param {*} field Field definition or input value to handle.
   * @return {!Array<*>} Resulting entries in their output order.
   */
  const sortDistilleries = field => [...distilleries].sort((a, b) => b[field] - a[field] || a.name.localeCompare(b.name, 'de'));
  const status = grouped(bottles, b => isBottleStatus(b.status) ? b.status : CATEGORY.UNKNOWN, {classified: true});
  // Elapsed calendar days for actually empty physical bottles only; exclude
  // incomplete and impossible dates instead of assuming today as the end date.
  const consumptionFrom = readAnalyticsDate(filters.consumptionStartDate || '');
  const consumptionTo = readAnalyticsDate(filters.consumptionEndDate || '');
  const consumptionDays = bottles.filter(b => b.status === BOTTLE_STATUS.EMPTY).flatMap(b => {
    const opened = dateDay(b.openedAt), emptied = dateDay(b.emptiedAt);
    if (!opened || !emptied || emptied < opened || (consumptionFrom && emptied < consumptionFrom) || (consumptionTo && emptied > consumptionTo)) return [];
    return [(Date.parse(`${emptied}T00:00:00Z`) - Date.parse(`${opened}T00:00:00Z`)) / 86400000];
  });
  const volumeTypes = grouped(bottles, b => b.volumeType === VOLUME_TYPE.SAMPLE ? VOLUME_TYPE.SAMPLE : VOLUME_TYPE.STANDARD, {classified: true});
  const knownVolumes = validNumbers(bottles, b => b.volumeMl > 0 ? b.volumeMl : null);
  const age = validNumbers(bottlings, b => b.ageYears);
  const abv = validNumbers(bottlings, b => b.abv);
  const ageClasses = grouped(
    bottlings,
    b => !isNumber(b.ageYears) ? CATEGORY.NAS_UNKNOWN :
      b.ageYears <= 5 ? CATEGORY.AGE_0_5 : b.ageYears <= 10 ? CATEGORY.AGE_6_10 : b.ageYears <= 15 ? CATEGORY.AGE_11_15 : b.ageYears <= 20 ? CATEGORY.AGE_16_20 : CATEGORY.AGE_21_PLUS,
    {classified: true}
  );
  const abvClasses = grouped(bottlings, b => !isNumber(b.abv) ? CATEGORY.UNKNOWN :
    b.abv < 40 ? CATEGORY.ABV_BELOW_40 : b.abv <= 46 ? CATEGORY.ABV_40_46 : b.abv <= 50 ? CATEGORY.ABV_46_50 : b.abv <= 60 ? CATEGORY.ABV_50_60 : CATEGORY.ABV_ABOVE_60, {classified: true});
  const distillationYears = grouped(bottlings, b => distillationYearsOf(b).filter(usableYear).join(', '));
  const bottlingYears = grouped(bottlings, b => String(yearOf(b.bottlingDate, b.bottlingYear) || ''));
  const edition = bottlings.filter(b => isNumber(b.limitedEditionCount) && b.limitedEditionCount > 0).map(b => ({id: b.id, name: b.fullName ?? b.name, value: b.limitedEditionCount}))
    .sort((a, b) => a.value - b.value);
  const financeEntries = filters.financeIncludeOpen === false ? bottleEntries.filter(({bottle}) => bottle.status !== BOTTLE_STATUS.OPEN) : bottleEntries;
  const priceEntries = financeEntries.filter(({bottle}) => amount(bottle.purchasePrice) != null);
  const byCurrency = new Map();
  for (const entry of priceEntries) {
    const currency = currencyOf(entry.bottle);
    if (!byCurrency.has(currency)) byCurrency.set(currency, []);
    byCurrency.get(currency).push(entry);
  }
  const financials = [...byCurrency].map(([currency, entries]) => {
    const prices = entries.map(e => e.bottle.purchasePrice);
    const withVolumes = entries.filter(e => isNumber(e.bottle.volumeMl) && e.bottle.volumeMl > 0);
    const litreVolume = sum(withVolumes.map(e => e.bottle.volumeMl)) / 1000;
    return {
      currency, count: entries.length, total: sum(prices), ...stats(prices),
      litrePrice: litreVolume ? sum(withVolumes.map(e => e.bottle.purchasePrice)) / litreVolume : null,
      withVolumeCount: withVolumes.length,
    };
  }).sort((a, b) => a.currency.localeCompare(b.currency));
  const mostExpensive = [...byCurrency].flatMap(([currency, entries]) =>
    rank(entries.map(({bottling, bottle}) => ({
      id: bottling.id, bottleId: bottle.id,
      name: bottling.fullName ?? bottling.name, price: bottle.purchasePrice, currency,
    }))
      .sort((a, b) => b.price - a.price))); // Top ten per currency; never compare currencies directly.
  const costsByDistillery = distilleries.flatMap(d => [...d.costs].map(([currency, total]) => ({
    id: d.id, name: d.name, ...(d.labelKey ? {labelKey: d.labelKey} : {}), currency, total,
  }))).sort((a, b) => a.currency.localeCompare(b.currency) || b.total - a.total);
  const costMonthly = [...byCurrency].flatMap(([currency, entries]) =>
    byDate(entries, e => e.bottle.purchaseDate).map(row => ({
      ...row,
      currency,
      total: sum(entries.filter(e => dateMonth(e.bottle.purchaseDate) === row.name).map(e => e.bottle.purchasePrice)),
    })));
  const costDaily = [...byCurrency].flatMap(([currency, entries]) =>
    byDay(entries, e => e.bottle.purchaseDate).map(row => ({
      ...row,
      currency,
      total: sum(entries.filter(e => dateDay(e.bottle.purchaseDate) === row.name).map(e => e.bottle.purchasePrice)),
    })));
  const merchants = [...byCurrency].flatMap(([currency, entries]) => {
    const map = new Map();
    entries.forEach(({bottle}) => {
      const name = text(bottle.merchant) || null;
      const row = map.get(name) || {...(name === null ? category(CATEGORY.UNKNOWN_MERCHANT) : {name}), currency, count: 0, total: 0};
      row.count++; row.total += bottle.purchasePrice;
      map.set(name, row);
    });
    return [...map.values()];
  }).sort((a, b) => a.currency.localeCompare(b.currency) || b.count - a.count);
  const ratings = bottlings.filter(b =>
    isNumber(displayedTastingRating(b)) && displayedTastingRating(b) >= 0 && displayedTastingRating(b) <= 100);
  const rated = ratings.map(displayedTastingRating);
  const bestRated = rank(ratings.map(b => ({id: b.id, name: b.fullName ?? b.name, rating: displayedTastingRating(b)})).sort((a, b) => b.rating - a.rating));
  const distilleryRatings = distilleries.filter(d => d.ratings.length).map(d => ({
    id: d.id, name: d.name, ...(d.labelKey ? {labelKey: d.labelKey} : {}), count: d.ratings.length, avg: avg(d.ratings),
  }))
    .sort((a, b) => b.avg - a.avg || b.count - a.count);
  const notesCount = bottlings.filter(b => ['nose', 'palate', 'finish'].some(key => text(latestTasting(b)?.tastingNotes?.[key]))).length;
  /** @type {Array<[string, (record: *) => boolean]>} */
  const missingField = [
    [CATEGORY.AGE, b => isNumber(b.ageYears)],
    [CATEGORY.ABV, b => isNumber(b.abv)],
    [
      CATEGORY.DISTILLATION_YEAR,
      b => distillationYearsOf(b).length > 0,
    ],
    [CATEGORY.BOTTLING_YEAR, b => validDistillationYear(b.bottlingYear) || validDistillationDate(b.bottlingDate)],
    [CATEGORY.ORIGIN, b => originFor(b).countries.length > 0 && !qualitySites(b, distilleryLookup, CATEGORY.ORIGIN).length],
    [
      CATEGORY.SCOTCH_REGION,
      b => !qualitySites(b, distilleryLookup, CATEGORY.SCOTCH_REGION).length,
    ],
    [CATEGORY.CASK_TYPE, b => !!text(b.caskType)],
    [CATEGORY.WHISKY_TYPE, b => !!text(b.whiskyType)],
    [CATEGORY.DISTILLERY, b => idsOf(b).length > 0],
  ];
  const missing = missingField.map(([name, has]) => ({
    ...category(name), count: bottlings.filter(b => !has(b)).length,
    ids: bottlings.filter(b => !has(b)).map(b => b.id),
  })).sort((a, b) => b.count - a.count);
  /** @type {Array<[string, (record: *) => boolean]>} */
  const purchaseChecks = [[CATEGORY.PURCHASE_PRICE, b => amount(b.purchasePrice) != null], [CATEGORY.PURCHASE_DATE, b => !!dateMonth(b.purchaseDate)],];
  const missingPurchase = purchaseChecks.map(([name, has]) => ({
    ...category(name), count: bottles.filter(b => !has(b)).length,
    ids: bottleEntries.filter(entry => !has(entry.bottle)).map(entry =>
      ({id: entry.bottling.id, bottleId: entry.bottle.id})),
  }));
  missingPurchase.push({
    ...category(CATEGORY.RATING),
    count: bottlings.filter(b => !isNumber(displayedTastingRating(b))).length,
    ids: bottlings.filter(b => !isNumber(displayedTastingRating(b))).map(b => b.id),
  });
  const complete = bottlings.filter(b => b.completionStatus === CATEGORY.COMPLETE).length;
  const incomplete = bottlings.filter(b => b.completionStatus === CATEGORY.INCOMPLETE).length;
  const baseConnected = bottlings.filter(b => !!text(b.whiskybaseUrl) || !!text(b.whiskybaseId)).length;
  const originalVsExternal = grouped(bottlings, b => {
    const bottler = text(b.bottler);
    if (!bottler) return CATEGORY.UNSPECIFIED;
    /**
     * Transforms the normalized text with the required substitutions.
     *
     * @param {*} name Environment variable or setting name.
     * @return {string} Unicode-normalized lowercase lookup key with collapsed whitespace.
     */
    const normalized = name => text(name).normalize('NFKC').toLowerCase().replace(/\s+/g, ' ');
    if ([
      'distillery bottling',
      'original bottling',
      'originalabfüllung',
      'originalabfuellung',
    ].includes(normalized(bottler))
      || idsOf(b).some(id => normalized(bottler) === normalized(distilleryNames.get(id)))) return CATEGORY.ORIGINAL;
    return CATEGORY.OTHER_BOTTLER;
  }, {classified: true});
  const volumeKnown = knownVolumes.length;
  return {
    scope: {
      bottlings: bottlings.length,
      bottles: bottles.length,
      distilleries: distilleries.length,
      volumeLitres: sum(knownVolumes) / 1000,
      knownVolumes: volumeKnown,
    },
    inventory: {status, volumeTypes},
    consumption: stats(consumptionDays),
    provenance: {
      byDistilleryBottles: rank(sortDistilleries('bottles')),
      byDistilleryBottlings: rank(sortDistilleries('bottlings')),
      byCountry: grouped(bottleEntries.flatMap(e => {
        const names = originFor(e.bottling).countries;
        return (names.length ? names : [COUNTRY.UNKNOWN]).map(name => ({name}));
      }), e => e.name),
      byRegion: grouped(bottleEntries.flatMap(e => {
        const names = originFor(e.bottling).regions;
        return (names.length ? names : [null]).map(name => ({name}));
      }), e => e.name),
      byType: grouped(bottleEntries, e => e.bottling.whiskyType || ''),
      byBottler: originalVsExternal,
    },
    profile: {
      ageClasses,
      age: stats(age),
      abvClasses,
      abv: stats(abv),
      distillationYears,
      bottlingYears,
      casks: aggregateCasks(bottlings, filters.caskPhase),
      caskBottlingCount: bottlings.length,
      edition,
    },
    finance: {
      prices: financials,
      priceCoverage: priceEntries.length,
      byDistillery: costsByDistillery,
      costMonthly,
      costDaily,
      mostExpensive,
      merchants,
    },
    timeline: {
      registered: byDate(bottleEntries, e => e.bottle.createdAt),
      bought: byDate(bottleEntries, e => e.bottle.purchaseDate),
      opened: byDate(bottleEntries, e => e.bottle.openedAt),
      emptied: byDate(bottleEntries.filter(e => e.bottle.status === BOTTLE_STATUS.EMPTY), e => e.bottle.emptiedAt),
      registeredDaily: byDay(bottleEntries, e => e.bottle.createdAt),
      boughtDaily: byDay(bottleEntries, e => e.bottle.purchaseDate),
      openedDaily: byDay(bottleEntries, e => e.bottle.openedAt),
      emptiedDaily: byDay(bottleEntries.filter(e => e.bottle.status === BOTTLE_STATUS.EMPTY), e => e.bottle.emptiedAt),
    },
    tasting: {
      rating: stats(rated), histogram: grouped(ratings, b =>
        displayedTastingRating(b) === 100 ? '100' :
          `${Math.floor(displayedTastingRating(b) / 10) * 10}–${Math.floor(displayedTastingRating(b) / 10) * 10 + 9}`),
      bestRated, byDistillery: distilleryRatings,
      notes: [{...category(CATEGORY.WITH_NOTES), count: notesCount}, {...category(CATEGORY.WITHOUT_NOTES), count: bottlings.length - notesCount},],
    },
    quality: {
      completion: [
        {...category(CATEGORY.COMPLETE), count: complete},
        {...category(CATEGORY.INCOMPLETE), count: incomplete},
        {
          ...category(CATEGORY.UNCLASSIFIED),
          count: bottlings.length - complete - incomplete,
        },
      ],
      missing, whiskybase: [{...category(CATEGORY.LINKED), count: baseConnected},
      {...category(CATEGORY.NOT_LINKED), count: bottlings.length - baseConnected}],
      missingPurchase,
    },
  };
}
