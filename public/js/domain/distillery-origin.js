import {bottlingDistilleryIds} from '../../../shared/bottling-distilleries.js';
import {countryLabel} from './countries.js';
export {bottlingDistilleryIds, countryLabel};

/**
 * Geographic origin is a property of the producing distilleries, never of a
 * bottler. Distilleries are the single source of truth; old bottling fields
 * are read only as a compatibility fallback if NO referenced distillery
 * supplies metadata.
 *
 * @param {*} value Input value to process.
 * @return {string} Trimmed string, or empty text for non-string values.
 */
const text = value => typeof value === 'string' ? value.trim() : '';



/**
 * Resolves geographic origins for all contributing distilleries.
 *
 * @param {!Object} bottling Bottling record being processed.
 * @param {Array<import('../../../shared/types.js').Distillery>|Map<string, import('../../../shared/types.js').Distillery>=} distilleries Distillery records or lookup indexed by ID.
 * @return {{countries: string[], regions: string[]}} Unique producing countries and regions.
 */
export function bottlingOrigins(bottling, distilleries = []) {
  const lookup = distilleries instanceof Map ? distilleries : new Map(distilleries.map(d => [d.id, d]));
  const countries = new Set(), regions = new Set();
  const ids = bottlingDistilleryIds(bottling);
  for (const id of ids) {
    const distillery = lookup.get(id);
    if (!distillery) continue;
    const country = countryLabel(distillery.country);
    const region = text(distillery.region);
    if (country) countries.add(country);
    if (region) regions.add(region);
  }
  // Backwards compatibility for old records without resolvable site metadata.
  // Once a site has a country, stale handwritten bottling origins cannot
  // override it.
  if (!countries.size) {
    if (text(bottling.country)) countries.add(countryLabel(bottling.country));
    if (!regions.size && text(bottling.region)) regions.add(text(bottling.region));
  }
  return {countries: [...countries], regions: [...regions]};
}

/**
 * Lists the distinct country names associated with a bottling.
 *
 * @param {!Object} bottling Bottling record being processed.
 * @param {*} distilleries Distillery catalog used to resolve the bottling's origin countries.
 * @return {!Array<*>} Distinct known country names attributed to the bottling.
 */
export function bottlingCountryNames(bottling, distilleries) {
  return bottlingOrigins(bottling, distilleries).countries;
}

/**
 * Prefers the names of known distilleries, otherwise displays the bottler without a prefix.
 *
 * @param {!Object} bottling Bottling with contributor IDs and optional bottler.
 * @param {*} distilleryNames Callback returning the display names of the bottling's distilleries.
 * @return {*} Trimmed origin label, or empty text when unknown.
 */
export function bottlingOriginLabel(bottling, distilleryNames) {
  const ids = bottlingDistilleryIds(bottling);
  const distilleries = ids.length ? String(distilleryNames(bottling) || '').trim() : '';
  if (distilleries) return distilleries;
  return typeof bottling.bottler === 'string' ? bottling.bottler.trim() : '';
}
