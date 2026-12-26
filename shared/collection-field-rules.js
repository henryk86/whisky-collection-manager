import {isBottleStatus} from './bottle-status.js';
import {validDistillationDate} from './bottling-properties.js';
import {catalogueId, catalogueUrlId} from './bottling-references.js';

/**
 * Numeric write constraints shared by ordinary collection editors, capture
 * profiles and server normalization. The UI minimum for positive volumes is
 * also the minimum for new writes: 0.000001 ml. Smaller historical positive
 * volumes remain readable and editable until explicitly changed.
 */
export const COLLECTION_NUMBER_RULES = Object.freeze({
  ageYears: Object.freeze({min: 0, step: 1, integer: true}),
  abv: Object.freeze({min: 0, max: 100, step: '0.01'}),
  nominalVolumeMl: Object.freeze({min: 0.000001, max: 100000, step: 'any', positive: true}),
  volumeMl: Object.freeze({min: 0.000001, max: 100000, step: 'any', positive: true}),
  releaseYear: Object.freeze({min: 1, max: 9999, step: 1, integer: true}),
  distillationYear: Object.freeze({min: 1, max: 9999, step: 1, integer: true}),
  bottlingYear: Object.freeze({min: 1, max: 9999, step: 1, integer: true}),
  limitedEditionCount: Object.freeze({min: 0, step: 1, integer: true}),
  purchasePrice: Object.freeze({min: 0, step: '0.01'}),
});

/**
 * Supplies the same HTML numeric attributes to all editing entry points.
 * @param {string} key Whitelisted field identifier.
 * @return {{type: string, min: number, max?: number, step: string|number}} Numeric native control attributes.
 */
export function numberInputOptions(key) {
  const rule = COLLECTION_NUMBER_RULES[key];
  if (!rule) throw new TypeError(`Unknown numeric field: ${key}`);
  return {type: 'number', min: rule.min, ...(rule.max === undefined ? {} : {max: rule.max}), step: rule.step};
}

/**
 * Validates a newly submitted numeric field; callers retain historical
 * collection values unless the field was explicitly changed.
 * @param {string} key Whitelisted numeric field identifier.
 * @param {unknown} value Candidate numeric value, not a coerced string.
 * @return {boolean} Whether the number satisfies the write contract.
 */
export function validCollectionNumber(key, value) {
  const rule = COLLECTION_NUMBER_RULES[key];
  if (!rule || typeof value !== 'number' || !Number.isFinite(value)) return false;
  if ((rule.positive && value <= 0) || value < rule.min ||
    (rule.max !== undefined && value > rule.max) || (rule.integer && !Number.isInteger(value))) return false;
  // Compare with the nearest two-decimal value. Scaling by 100 first would
  // amplify binary rounding and reject valid amounts above one million.
  if (rule.step === '0.01' && Math.abs(value - Number(value.toFixed(2))) > Math.max(1e-10, Number.EPSILON * Math.abs(value))) return false;
  return true;
}

/**
 * Rejects impossible calendar dates instead of accepting a matching ISO shape
 * that JavaScript would roll into a different month. Opening and emptying
 * retain the existing physical-bottle range of years 1600 through 2300.
 * @param {string} key Collection date field identifier.
 * @param {unknown} value Candidate ISO date.
 * @return {boolean} Whether the field can be written.
 */
export function validCollectionDate(key, value) {
  if (typeof value !== 'string' || !validDistillationDate(value)) return false;
  const year = Number(value.slice(0, 4));
  return !['openedAt', 'emptiedAt'].includes(key) || (year >= 1600 && year <= 2300);
}

/**
 * Checks a configured profile default or a live capture value without trusting
 * the native form. Fixed fields are not rendered as controls during capture.
 * Category, distillery and shelf existence is handled by the reference layer.
 * @param {{key: string, type: string}} field Capture field specification.
 * @param {unknown} value Submitted default or input token.
 * @return {boolean} Whether the field value satisfies its format and domain rule.
 */
export function validCaptureFieldValue(field, value) {
  if (typeof value !== 'string') return false;
  if (value === '') return true;
  if (field.type === 'number') {
    if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(value)) return false;
    return validCollectionNumber(field.key, Number(value));
  }
  if (field.type === 'date') return validCollectionDate(field.key, value);
  if (field.type === 'status') return isBottleStatus(value);
  if (field.type === 'property' || field.type === 'composition') return value === 'true' || value === 'false';
  if (field.type === 'completion') return value === 'complete' || value === 'incomplete';
  if (field.key === 'whiskybaseId') return catalogueId(value) !== null;
  if (field.key === 'whiskybaseUrl') return catalogueUrlId(value) !== null;
  return true;
}
