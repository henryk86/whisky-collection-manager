import {BOTTLING_PROPERTIES} from './bottling-properties.js';
import {FLAVOR_AXES} from './flavor-profile.js';
import {normalizeTags} from './collection-tags.js';
import {normalizeOverviewFilters} from './collection-overview-filters.js';

/** @typedef {{axis: string, min: number, max: number}} FlavorCriterion */
/**
 * Collection filter and display state stored by a saved view.
 * @typedef {Object} SavedViewConfig
 * @property {{search: string, status: string, completion: string, distillery: string, rating: string, volumeType: string, flavorCriteria: FlavorCriterion[], profileMissing: boolean, profilePresent?: boolean, tags?: string[], tagMatch?: string, tagScope?: string, tagsMissing?: boolean, properties?: Record<string, string>, overviewFilters?: import('./collection-overview-filters.js').OverviewFilters}} filters
 * @property {{sort: string, view: 'cards'|'table', mode: 'bottlings'|'bottles', columns: {bottlings: string[], bottles: string[]}}} display
 */
/** @typedef {SavedViewConfig & {id: string, name: string}} SavedView */
export const VIEW_LIMIT = 40;
export const FLAVOR_CRITERIA_LIMIT = FLAVOR_AXES.length;
export const VIEW_FILTER_KEYS = Object.freeze([
  'search',
  'status',
  'completion',
  'distillery',
  'rating',
  'volumeType',
  'properties',
  'overviewFilters',
  'flavorCriteria',
  'profileMissing',
  'profilePresent',
  'tags',
  'tagMatch',
  'tagScope',
  'tagsMissing',
]);
export const VIEW_DISPLAY_KEYS = Object.freeze(['sort', 'view', 'mode', 'columns']);

/**
 * Validates unique sensory axes and their inclusive score ranges.
 *
 * @param {!Array<*>=} criteria Submitted axis ranges, with unique axes and integer bounds between zero and ten.
 * @return {FlavorCriterion[]} Validated criteria in their original order.
 */
export function normalizeFlavorCriteria(criteria = []) {
  if (!Array.isArray(criteria) || criteria.length > FLAVOR_CRITERIA_LIMIT) throw new Error('Invalid flavor criteria');
  const seen = new Set();
  return criteria.map(item => {
    if (!item || typeof item !== 'object' || Array.isArray(item) ||
      Object.keys(item).some(key => !['axis', 'min', 'max'].includes(key)) ||
      !FLAVOR_AXES.includes(item.axis) || seen.has(item.axis) ||
      !Number.isInteger(item.min) || !Number.isInteger(item.max) ||
      item.min < 0 || item.max > 10 || item.min > item.max)
      throw new Error('Invalid flavor criterion');
    seen.add(item.axis);
    return {axis: item.axis, min: item.min, max: item.max};
  });
}

/**
 * Validates saved collection presets and copies their nested column lists.
 *
 * @param {*} input Untrusted saved-view array.
 * @return {SavedView[]} Validated presets with normalized names and flavor criteria.
 */
export function normalizeSavedViews(input) {
  if (!Array.isArray(input) || input.length > VIEW_LIMIT) throw new Error('Invalid saved views');
  const ids = new Set();
  return input.map(item => {
    if (!item || typeof item !== 'object' || Array.isArray(item) ||
      Object.keys(item).some(key => !['id', 'name', 'filters', 'display'].includes(key)) ||
      typeof item.id !== 'string' || !/^[a-zA-Z0-9-]{1,100}$/.test(item.id) || ids.has(item.id) ||
      typeof item.name !== 'string' || !item.name.trim() || item.name.trim().length > 80 ||
      !item.filters || typeof item.filters !== 'object' ||
      Array.isArray(item.filters) ||
      Object.keys(item.filters).some(key => !VIEW_FILTER_KEYS.includes(key)) ||
      !item.display || typeof item.display !== 'object' ||
      Array.isArray(item.display) ||
      Object.keys(item.display).some(key => !VIEW_DISPLAY_KEYS.includes(key))) throw new Error('Invalid saved view');
    ids.add(item.id);
    const f = item.filters, d = item.display;
    for (const key of ['search', 'status', 'completion', 'distillery',
      'rating', 'volumeType']) {
      if (typeof f[key] !== 'string' || f[key].length > 300) throw new Error('Invalid saved filter');
    }
    if (f.properties !== undefined && (!f.properties || typeof f.properties !== 'object' || Array.isArray(f.properties) ||
      Object.entries(f.properties).some(([key, value]) => !BOTTLING_PROPERTIES.includes(key) || !['all', 'true', 'false', 'unknown'].includes(String(value)) || typeof value !== 'string'))) throw new Error('Invalid bottling property filter');
    if (typeof f.profileMissing !== 'boolean' || (f.profilePresent !== undefined && typeof f.profilePresent !== 'boolean') ||
      (f.profileMissing && f.profilePresent)) throw new Error('Invalid profile filter');
    if ((f.tagMatch !== undefined && !['all', 'any'].includes(f.tagMatch)) ||
        (f.tagScope !== undefined && !['both', 'bottling', 'bottle'].includes(f.tagScope)) ||
        (f.tagsMissing !== undefined && typeof f.tagsMissing !== 'boolean') ||
        (f.tagsMissing && f.tags?.length)) throw Error('Invalid tag filter');
    const tags = f.tags === undefined ? {} : {tags: normalizeTags(f.tags)};
    const properties = Object.fromEntries(BOTTLING_PROPERTIES.filter(key => f.properties?.[key] && f.properties[key] !== 'all').map(key => [key, f.properties[key]]));
    const filters = {...f};
    delete filters.properties;
    delete filters.overviewFilters;
    const overviewFilters = normalizeOverviewFilters(f.overviewFilters);
    if (Object.keys(overviewFilters).length) filters.overviewFilters = overviewFilters;
    if (Object.keys(properties).length) filters.properties = properties;
    if (typeof d.sort !== 'string' || d.sort.length > 80 || !['cards', 'table'].includes(d.view) ||
      !['bottlings', 'bottles'].includes(d.mode) || !d.columns ||
      typeof d.columns !== 'object' || Array.isArray(d.columns) ||
      Object.keys(d.columns).some(key => !['bottlings', 'bottles'].includes(key)) ||
      !['bottlings', 'bottles'].every(key =>
        Array.isArray(d.columns[key]) && d.columns[key].length <= 40 &&
        d.columns[key].every(column => typeof column === 'string' && column.length <= 40))) throw new Error('Invalid saved display');
    return {
      id: item.id,
      name: item.name.trim(),
      filters: {
        ...filters, ...tags, flavorCriteria: normalizeFlavorCriteria(f.flavorCriteria),
      },
      display: {
        ...d,
        columns: {
          bottlings: [...d.columns.bottlings], bottles: [...d.columns.bottles],
        },
      },
    };
  });
}
