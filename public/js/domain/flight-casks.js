import {CASK_DIMENSIONS} from './cask-classification.js';

// Keep the existing public flight API available to callers.
export {CASK_GROUPS, CASK_DIMENSIONS, CASK_PHASES, classifyCask, validCaskFilters, caskMatches} from './cask-classification.js';
export const CASK_MODES = Object.freeze(['auto', 'similar', 'variety', 'specific']);
export const AGE_MODES = Object.freeze(['auto', 'similar', 'variety', 'range']);

/**
 * Retains the strongest known weight instead of counting duplicate mentions.
 * @param {!Record<string, number>} map Accumulated weights.
 * @param {string} key Feature identifier.
 * @param {number} weight Relevance of the cask phase.
 */
const add = (map, key, weight) => {map[key] = Math.max(map[key] || 0, weight);};

/**
 * Computes weighted Jaccard distance for two known feature sets.
 * @param {!Record<string, number>} a First set.
 * @param {!Record<string, number>} b Second set.
 * @return {?number} Distance, or null when either set is unknown.
 */
function jaccard(a, b) {
  if (!Object.keys(a).length || !Object.keys(b).length) return null;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  let intersection = 0, union = 0;
  for (const key of keys) {
    intersection += Math.min(a[key] || 0, b[key] || 0);
    union += Math.max(a[key] || 0, b[key] || 0);
  }
  return union ? 1 - intersection / union : null;
}

/**
 * Collects known features for a group and dimension, counting each only once.
 * @param {!Object} profile Classified cask description.
 * @param {string} group Beverage family.
 * @param {string} dimension Feature dimension.
 * @return {!Record<string, number>} Weighted feature set.
 */
function featureWeights(profile, group, dimension) {
  /** @type {Record<string, number>} */
  const weights = {};
  for (const entry of profile.profiles) {
    if (entry.group !== group) continue;
    for (const value of entry.features[dimension] || [])
      add(weights, value, entry.weight);
  }
  return weights;
}

/**
 * Main categories dominate; comparable subtype dimensions refine the remaining
 * distance by at most 25%. Unknown dimensions do not create artificial variety.
 * @param {!Object} a First classification.
 * @param {!Object} b Second classification.
 * @return {{distance: ?number, detail: ?number}} Combined distance and the
 *     bounded subtype contribution (null without comparable details).
 */
export function caskComparison(a, b) {
  const family = jaccard(a?.groups || {}, b?.groups || {});
  if (family === null || family === 1) return {distance: family, detail: null};
  const details = [];
  for (const group of Object.keys(a.groups)) {
    if (!b.groups[group]) continue;
    for (const dimension of Object.keys(CASK_DIMENSIONS[group] || {})) {
      const distance = jaccard(featureWeights(a, group, dimension), featureWeights(b, group, dimension));
      if (distance !== null) details.push(distance);
    }
  }
  const detail = details.length ? (1 - family) * 0.25 * details.reduce((sum, value) => sum + value, 0) / details.length : null;
  return {distance: family + (detail ?? 0), detail};
}

/**
 * Measures the combined cask distance for selection and ordering.
 * @param {!Object} a First classification.
 * @param {!Object} b Second classification.
 * @return {?number} Distance 0..1 or null when unknown.
 */
export function caskDistance(a, b) {
  return caskComparison(a, b).distance;
}

/**
 * Computes bounded category coverage. Each bottle contributes at most one
 * unit spread across known casks, and each category is capped at one unit.
 * @param {!Array<!Object>} profiles Classified bottlings.
 * @param {!Set<string>=} excluded Categories already known from history.
 * @return {number} Weighted coverage, at most the number of bottlings.
 */
export function caskCoverage(profiles, excluded = new Set()) {
  const coverage = {};
  for (const profile of profiles) {
    const weights = Object.entries(profile.groups);
    const total = Math.max(1, weights.reduce((sum, [, weight]) => sum + weight, 0));
    for (const [group, weight] of weights) {
      if (excluded.has(group)) continue;
      coverage[group] = Math.min(1, (coverage[group] || 0) + weight / total);
    }
  }
  return Object.values(coverage).reduce((sum, weight) => sum + weight, 0);
}

/**
 * Parses age for flight casks.
 *
 * @param {*} value Input value to process.
 * @return {?number} Age in years between zero and 200, or null for missing or invalid input.
 */
export function readAge(value) {
  if (value === null || value === undefined || value === '') return null;
  const age = Number(value);
  return Number.isFinite(age) && age >= 0 && age <= 200 ? age : null;
}

/**
 * Measures the difference between two stated whisky ages.
 *
 * @param {*} a First value to compare.
 * @param {*} b Second value to compare.
 * @return {?number} Age difference normalized to the range zero through one, or null if either age is unknown.
 */
export const ageDistance = (a, b) => a === null || b === null ? null : Math.min(Math.abs(a - b) / 15, 1);

/**
 * Groups a whisky age into the flight-planning age bands.
 *
 * @param {*} age Age in years, or a value to validate.
 * @return {?string} Age-band identifier from 0–5 through 21+, or null for unknown age.
 */
export const ageClass = age => age === null ? null : age <= 5 ? '0-5' : age <= 10 ? '6-10' : age <= 15 ? '11-15' : age <= 20 ? '16-20' : '21+';

/**
 * Checks whether a whisky age falls within the chosen bounds.
 *
 * @param {*} age Age in years, or a value to validate.
 * @param {*} min Minimum permitted value.
 * @param {*} max Maximum permitted value.
 * @return {boolean} True for a known age within the optional inclusive bounds.
 */
export const ageMatches = (age, min, max) => age !== null && (min === null || age >= min) && (max === null || age <= max);
