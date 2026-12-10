/** Stable coarse groups used by tasting planning and collection filters. */
export const CASK_GROUPS = Object.freeze(['bourbon', 'sherry', 'port', 'madeira', 'wine', 'fortifiedWine', 'rum', 'otherWhisky', 'brandy', 'otherSpirit', 'beer', 'virginOak', 'other', 'unknown']);

/** Filter descriptors shared with persisted view validation. */
export const OVERVIEW_FILTERS = Object.freeze({
  distilleries: {panel: 'general', kind: 'choice', label: 'home.filters.filterDistillery'},
  label: {panel: 'general', kind: 'choice', label: 'forms.bottling.label'},
  bottledFor: {panel: 'general', kind: 'choice', label: 'forms.bottling.bottledFor'},
  market: {panel: 'general', kind: 'choice', label: 'forms.bottling.market'},
  bottler: {panel: 'general', kind: 'choice', label: 'forms.bottling.bottler'},
  whiskyType: {panel: 'general', kind: 'choice', label: 'forms.bottling.whiskyCategory'},
  country: {panel: 'general', kind: 'choice', label: 'home.extended.country'},
  region: {panel: 'general', kind: 'choice', label: 'home.extended.region'},
  abv: {panel: 'general', kind: 'number', label: 'forms.bottling.abv'},
  caskGroups: {panel: 'cask', kind: 'choice', label: 'home.extended.caskGroups'},
  age: {panel: 'cask', kind: 'number', label: 'home.extended.age'},
  distillationYear: {panel: 'cask', kind: 'year', label: 'forms.bottling.distillationYears'},
  bottlingYear: {panel: 'cask', kind: 'year', label: 'forms.bottling.bottlingYear'},
  volumeMl: {panel: 'inventory', kind: 'choice', label: 'forms.bottle.size'},
  merchant: {panel: 'inventory', kind: 'choice', label: 'forms.bottle.seller'},
  purchaseDate: {panel: 'inventory', kind: 'date', label: 'forms.bottle.purchaseDate'},
  currency: {panel: 'inventory', kind: 'currency', label: 'forms.bottle.currency'},
  purchasePrice: {panel: 'inventory', kind: 'number', label: 'home.extended.purchasePrice'},
});

/** @typedef {Record<string, string[]>} OverviewFilters */

/**
 * Validate and canonicalize optional collection filters. Empty values and the retired releaseYear filter are omitted.
 * @param {unknown=} input Untrusted filters from a saved view or live editor.
 * @return {OverviewFilters} Validated filter values; range entries are [minimum, maximum].
 * @throws {Error} Invalid field, value, range or currency constraint.
 */
export function normalizeOverviewFilters(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Invalid overview filters');
  /** @type {OverviewFilters} */
  const result = {};
  for (const [key, values] of Object.entries(input)) {
    if (key === 'releaseYear') continue;
    if (!Object.hasOwn(OVERVIEW_FILTERS, key) || !Array.isArray(values) || values.length > 200 ||
      values.some(value => typeof value !== 'string' || value.length > 500)) throw new Error('Invalid overview filter');
    const kind = OVERVIEW_FILTERS[key].kind;
    if (kind === 'number' || kind === 'year' || kind === 'date') {
      if (values.length !== 2) throw new Error('Invalid overview range');
      if (values.some(value => value && (kind === 'year' ? !/^\d{4}$/.test(value) : kind === 'number' ? !/^\d+(?:\.\d+)?$/.test(value) || !Number.isFinite(Number(value)) || (key === 'abv' && Number(value) > 100) : !/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0, 10) !== value))) throw new Error('Invalid overview bound');
      if (values[0] && values[1] && (kind !== 'date' ? Number(values[0]) > Number(values[1]) : values[0] > values[1])) throw new Error('Invalid overview range order');
      if (values.some(Boolean)) result[key] = [...values];
    } else {
      if (kind === 'currency' && values.length > 1) throw new Error('Invalid overview selection');
      if (key === 'caskGroups' && values.some(value => !CASK_GROUPS.includes(value))) throw new Error('Invalid cask group');
      const selected = [...new Set(values.map(value => value.trim()).filter(Boolean))].sort();
      if (selected.length) result[key] = selected;
    }
  }
  if (result.purchasePrice && !result.currency?.length) throw new Error('Purchase price requires a currency');
  return result;
}
