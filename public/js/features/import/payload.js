import {BOTTLING_PROPERTIES, validBottlingProperty, distillationDatesOf, distillationYearsOf, validDistillationDate, validDistillationYear} from '../../../../shared/bottling-properties.js';
import {t} from '../../i18n/index.js';
import {normalizeBottlingReferences} from '../../domain/bottling-references.js';

/**
 * Source-independent bottling fields eligible for explicit review and import.
 */
const IMPORT_FIELDS = Object.freeze([
  'name',
  'subtitle',
  'label',
  'bottledFor',
  'market',
  'whiskyType',
  'brand',
  'bottler',
  'ageYears',
  'abv',
  'volumeMl',
  'distillationYear',
  'distillationYears',
  'distillationDates',
  'bottlingYear',
  'distillationDate',
  'bottlingDate',
  'releaseYear',
  'caskType',
  'caskNumber',
  ...BOTTLING_PROPERTIES,
  'limitedEditionCount',
  'region',
  'country',
  'whiskybaseId',
  'whiskybaseUrl',
]);

/**
 * Normalize an untrusted external payload. Optional bottling references are
 * ordinary metadata; no provider identity is required.
 *
 * @param {!Object} data Input data for the operation.
 * @return {!Object} Normalized import fields and staged-image information from the validated external payload.
 */
export function normalizeImportPayload(data) {
  if (!data || data.version !== 2 || data.source !== 'external' || !data.fields || typeof data.fields !== 'object' ||
    Array.isArray(data.fields)) {
    throw Error(t('imports.errors.invalidPayload'));
  }
  if (typeof data.fields.name !== 'string' || !data.fields.name.trim() || data.fields.name.length > 250) {
    throw Error(t('imports.errors.missingName'));
  }
  if (data.referenceId != null && (typeof data.referenceId !== 'string' || !data.referenceId.trim() || data.referenceId.length > 250)) {
    throw Error(t('imports.errors.invalidPayload'));
  }
  const referenceId = data.referenceId?.trim() || null;
  for (const key of BOTTLING_PROPERTIES) {
    if (!validBottlingProperty(data.fields[key])) throw Error(t('api.errors.invalidBottlingProperty'));
  }
  for (const key of ['label', 'bottledFor', 'market']) {
    const value = data.fields[key];
    if (value != null && (typeof value !== 'string' || value.length > 180)) throw Error(t('api.errors.invalidReleaseText'));
  }
  const allowed = new Set(IMPORT_FIELDS);
  const fields = Object.fromEntries(Object.entries(normalizeBottlingReferences(data.fields)).filter(([key, value]) =>
    allowed.has(key) && (value === null || typeof value === 'string' || typeof value === 'number' || (BOTTLING_PROPERTIES.includes(key) && typeof value === 'boolean'))));
  for (const {key, valid} of [{key: 'distillationYears', valid: validDistillationYear}, {key: 'distillationDates', valid: validDistillationDate}]) {
    if (data.fields[key] != null && (!Array.isArray(data.fields[key]) || data.fields[key].length > 100 || !data.fields[key].every(valid))) throw Error(t('api.errors.invalidDistillationPeriods'));
  }
  const years = distillationYearsOf(data.fields), dates = distillationDatesOf(data.fields);
  if (years.length > 100) throw Error(t('api.errors.invalidDistillationPeriods'));
  delete fields.distillationYear;
  delete fields.distillationDate;
  if (years.length) fields.distillationYears = years;
  if (dates.length) fields.distillationDates = dates;
  const token = data.imageToken;
  if (token != null && (typeof token !== 'string' || !/^[a-f0-9-]{36}$/i.test(token))) {
    throw Error(t('imports.errors.invalidImageToken'));
  }
  return {
    version: 2, source: 'external', referenceId,
    distilleryName: typeof data.distilleryName === 'string' ? data.distilleryName.slice(0, 1000) : null,
    imageToken: token || null, fields,
  };
}
