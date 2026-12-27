import {validCollectionNumber, validCollectionDate} from '../../shared/collection-field-rules.js';
import {knownCategory} from '../../shared/custom-categories.js';
import {isBottleStatus} from '../../shared/bottle-status.js';
import {BOTTLING_PROPERTIES, validBottlingProperty, distillationDatesOf, distillationYearsOf, validDistillationDate, validDistillationYear} from '../../shared/bottling-properties.js';
/**
 * Only explicitly writable fields reach the collection; IDs and photos cannot
 * be patched.
 */
import {fail} from './errors.js';
import {writableTags} from './tags.js';
import {requireField} from './validation.js';
import {normalizeBottlingReferences} from '../../shared/bottling-references.js';
const fields = [
  'name',
  'subtitle',
  'label',
  'bottledFor',
  'market',
  'distilleryIds',
  'distilleryId',
  'whiskyType',
  'brand',
  'compositionComplete',
  ...BOTTLING_PROPERTIES,
  'bottler',
  'ageYears',
  'releaseYear',
  'distillationYear',
  'distillationYears',
  'distillationDates',
  'bottlingYear',
  'distillationDate',
  'bottlingDate',
  'abv',
  'volumeMl',
  'caskType',
  'caskNumber',
  'limitedEditionCount',
  'country',
  'region',
  'whiskybaseUrl',
  'whiskybaseId',
  'description',
  'completionStatus',
  'tags',
];
const bottleFields = [
  'inventoryNumber',
  'bottleNumber',
  'volumeType',
  'volumeMl',
  'status',
  'purchaseDate',
  'purchasePrice',
  'currency',
  'merchant',
  'openedAt',
  'emptiedAt',
  'comment',
  'tags',
];
/**
 * Copies only the permitted own properties of an input record.
 * @param {Object} source Untrusted record.
 * @param {string[]} keys Allowed property names.
 * @return {Object} New record containing allowed fields.
 */
function filtered(source, keys) {
  const obj = {};
  for (const k of keys) {
    if (Object.hasOwn(source, k)) {
      obj[k] = source[k];
    }
  }
  return obj;
}

/**
 * Validates and canonicalizes newly written references, preserving explicit clears.
 * @param {!Object} fields Bottling record to validate and normalize in place.
 * @throws {import('./errors.js').HttpError} HTTP 400 for an invalid or conflicting reference.
 */
export function validateBottlingReferences(fields) {
  let normalized;
  try {normalized = normalizeBottlingReferences(fields);}
  catch {throw fail('Ungültige oder widersprüchliche Whiskybase-Referenz', 400, 'api.errors.invalidWhiskybaseReference');}
  for (const key of ['whiskybaseId', 'whiskybaseUrl']) {
    if (Object.hasOwn(fields, key)) fields[key] = normalized[key] ?? null;
  }
}

/**
 * Normalizes bottling for normalization.
 *
 * @param {*} input Input to process.
 * @param {!Object=} old Previously stored bottling fields retained unless explicitly replaced.
 * @param {Parameters<typeof writableTags>[1] & {settings?: {customCategories?: import('../../shared/types.js').Collection['settings']['customCategories']}}=} collection Tag spelling and configured categories.
 * @return {!Object} Normalized bottling fields merged with existing data where permitted.
 */
export function normalizeBottling(input, old = {}, collection) {
  if (Object.hasOwn(input, 'volumeType')) {
    throw fail(
      'Der Flaschentyp gehört zu einer physischen Flasche, nicht zur Abfüllung',
      400,
      "api.errors.bottleTypeBelongsToAPhysicalBottleNotABottling"
    );
  }
  const value = {
    ...old, ...filtered(input, fields),
  };
  if (Object.hasOwn(input, 'tags')) value.tags = writableTags(input.tags, collection);
  value.name = requireField(value.name, 'name');
  for (const key of BOTTLING_PROPERTIES) {
    if (!validBottlingProperty(value[key])) throw fail('Ungültige Abfüllungseigenschaft', 400, 'api.errors.invalidBottlingProperty');
    value[key] = value[key] ?? null;
  }
  const referenceFields = ['whiskybaseId', 'whiskybaseUrl'];
  if (referenceFields.some(key => Object.hasOwn(input, key) && (input[key] ?? '') !== (old[key] ?? ''))) {
    validateBottlingReferences(value);
  }
  for (const key of ['label', 'bottledFor', 'market']) {
    if (!Object.hasOwn(value, key)) continue;
    if (value[key] != null && (typeof value[key] !== 'string' || value[key].length > 180)) {
      throw fail('Ungültige Abfüllungsangabe', 400, 'api.errors.invalidReleaseText');
    }
    value[key] = value[key]?.trim() || null;
  }
  if (Object.hasOwn(value, 'subtitle')) {
    if (value.subtitle != null && (typeof value.subtitle !== 'string' || value.subtitle.length > 180)) {
      throw fail('Ungültige Zusatzbezeichnung', 400, 'api.errors.invalidSubtitle');
    }
    value.subtitle = value.subtitle?.trim() || null;
  }
  if (Object.hasOwn(input, 'distilleryIds')) {
    if (!Array.isArray(input.distilleryIds)) {
      throw fail('Destillerien müssen eine Liste sein', 400, "api.errors.distilleriesMustBeAList");
    }
    value.distilleryIds = input.distilleryIds;
  }
  else if (Object.hasOwn(input, 'distilleryId')) {
    value.distilleryIds = input.distilleryId ? [input.distilleryId] : [];
  }
  else if (!Array.isArray(value.distilleryIds)) {
    value.distilleryIds = value.distilleryId ? [value.distilleryId] : [];
  }
  delete value.distilleryId;
  if (value.whiskyType === '') {
    value.whiskyType = null;
  }
  if (value.whiskyType != null && !knownCategory(value.whiskyType, collection?.settings)) {
    throw fail('Ungültige Whisky-Kategorie', 400, "api.errors.invalidWhiskyCategory");
  }
  if (value.brand === '') {
    value.brand = null;
  }
  if (value.compositionComplete == null) {
    value.compositionComplete = false;
  }
  if (typeof value.compositionComplete !== 'boolean') {
    throw fail('Ungültiger Zusammensetzungsstatus', 400, "api.errors.invalidCompositionStatus");
  }
  if (['single_malt', 'single_grain'].includes(value.whiskyType) && value.distilleryIds.length > 1) {
    throw fail(
      'Für Single Whisky darf maximal eine Destillerie gewählt werden',
      400,
      "api.errors.singleWhiskyMayHaveAtMostOneDistillery"
    );
  }
  for (const k of [
    'ageYears',
    'releaseYear',
    'distillationYear',
    'bottlingYear',
    'abv',
    'volumeMl',
    'limitedEditionCount',
  ]) {
    if (value[k] === '') {
      value[k] = null;
    }
    // Validate new writes rather than making an existing collection containing
    // previously accepted negative numbers unreadable or impossible to repair.
    if (!Object.hasOwn(input, k) || value[k] == null) continue;
    if (!validCollectionNumber(k === 'volumeMl' ? 'nominalVolumeMl' : k, value[k])) {
      throw fail(`Ungültige Zahl: ${k}`, 400, 'api.errors.invalidNumberField', {field: k});
    }
  }
  if (Object.hasOwn(input, 'bottlingDate') && value.bottlingDate != null && value.bottlingDate !== '' &&
    !validCollectionDate('bottlingDate', value.bottlingDate)) {
    throw fail('Ungültiges Abfülldatum', 400, 'api.errors.invalidDateField', {field: 'bottlingDate'});
  }
  for (const [dateField, yearField] of [
    ['bottlingDate', 'bottlingYear'],
  ]) {
    if (value[dateField] === '') {
      value[dateField] = null;
    }
    if (value[dateField]) {
      value[yearField] = Number(value[dateField].slice(0, 4));
    }
  }
  if (['distillationYears', 'distillationDates', 'distillationYear', 'distillationDate'].some(key => Object.hasOwn(input, key))) {
    for (const {plural, singular, valid} of [
      {plural: 'distillationYears', singular: 'distillationYear', valid: validDistillationYear},
      {plural: 'distillationDates', singular: 'distillationDate', valid: validDistillationDate},
    ]) {
      if (Object.hasOwn(input, plural)) {
        if (!Array.isArray(input[plural]) || input[plural].length > 100 || !input[plural].every(valid)) {
          throw fail('Ungültige Destillationsangaben', 400, 'api.errors.invalidDistillationPeriods');
        }
      } else if (Object.hasOwn(input, singular)) {
        const entry = input[singular];
        if (entry != null && entry !== '' && !valid(entry)) throw fail('Ungültige Destillationsangaben', 400, 'api.errors.invalidDistillationPeriods');
        // Legacy clients must not silently overwrite a multi-valued record.
        if ((old[plural]?.length || 0) > 1) throw fail('Mehrere Destillationsangaben vorhanden', 400, 'api.errors.invalidDistillationPeriods');
        value[plural] = entry == null || entry === '' ? [] : [entry];
      }
    }
    if (!Object.hasOwn(input, 'distillationYears') && !Object.hasOwn(input, 'distillationYear') && Object.hasOwn(input, 'distillationDate') && (distillationYearsOf(old).length <= 1) && input.distillationDate) {
      value.distillationYears = [];
    }
    value.distillationDates = distillationDatesOf(value);
    value.distillationYears = distillationYearsOf(value);
    if (value.distillationYears.length > 100 || value.distillationDates.length > 100) throw fail('Ungültige Destillationsangaben', 400, 'api.errors.invalidDistillationPeriods');
    value.distillationYear = value.distillationYears.length === 1 ? value.distillationYears[0] : null;
    value.distillationDate = value.distillationDates.length === 1 && value.distillationYears.length === 1 ? value.distillationDates[0] : null;
  }
  if ([
    'flavorProfile',
    'tastingNotes',
    'rating',
    'whiskyColor',
    'legacyTastings',
  ].some(key => Object.hasOwn(input, key)))
    throw fail(
      'Verkostungsdaten dürfen nur innerhalb einer Verkostung geändert werden',
      400,
      "api.errors.tastingDataRequiresTasting"
    );
  value.completionStatus = value.completionStatus === 'complete' ? 'complete' : 'incomplete';
  return value;
}

/**
 * Normalizes bottle for normalization.
 *
 * @param {*} input Input to process.
 * @param {!Object=} old Previously stored physical bottle fields retained unless explicitly replaced.
 * @param {Parameters<typeof writableTags>[1]=} collection Inventory labels for tag spelling.
 * @return {!Object} Normalized physical-bottle fields merged with existing data where permitted.
 */
export function normalizeBottle(input, old = {}, collection) {
  if (Object.hasOwn(input, 'labelCode')) {
    throw fail(
      'Nur Inventarnummer verwenden; separates Feld Etikettencode wurde entfernt. Bitte Anwendung aktualisieren.',
      400,
      "api.errors.useInventoryNumberOnlyTheSeparateLabelCodeFieldHasBeenRemovedPleaseUpdateTheApplication"
    );
  }
  const val = {
    ...old, ...filtered(input, bottleFields),
  };
  if (Object.hasOwn(input, 'tags')) val.tags = writableTags(input.tags, collection);
  // Sensory observations are owned by the bottling, including for legacy PATCH
  // callers.
  delete val.rating;
  delete val.tastingNotes;
  if (Object.hasOwn(input, 'status') && !isBottleStatus(input.status)) {
    throw fail('Ungültiger Flaschenstatus', 400, 'api.errors.invalidBottleStatus');
  }
  val.status = isBottleStatus(val.status) ? val.status : 'closed';
  if (val.volumeType != null && !['sample', 'standard'].includes(val.volumeType)) {
    throw fail('Ungültiger Flaschentyp', 400, "api.errors.invalidBottleType");
  }
  val.volumeType = val.volumeType || 'standard';
  if (val.volumeMl === '' || val.volumeMl === undefined) val.volumeMl = null;
  if (val.volumeMl != null) {
    if (Object.hasOwn(input, 'volumeMl') && !validCollectionNumber('volumeMl', Number(val.volumeMl))) {
      throw fail('Ungültige Flaschengröße (ml)', 400, "api.errors.invalidBottleSizeMl");
    }
    val.volumeMl = Number(val.volumeMl);
  }
  if (Object.hasOwn(val, 'bottleNumber')) {
    if (val.bottleNumber != null && (typeof val.bottleNumber !== 'string' || val.bottleNumber.length > 180)) {
      throw fail('Ungültige Flaschennummer', 400, 'api.errors.invalidBottleNumber');
    }
    val.bottleNumber = val.bottleNumber?.trim() || null;
  }
  val.inventoryNumber = String(val.inventoryNumber ?? '').trim();
  delete val.labelType;
  if (val.emptiedAt === '') val.emptiedAt = null;
  if (val.purchasePrice === '') {
    val.purchasePrice = null;
  }
  if (Object.hasOwn(input, 'purchasePrice') && val.purchasePrice != null && !validCollectionNumber('purchasePrice', Number(val.purchasePrice))) {
    throw fail('Ungültiger Kaufpreis', 400, "api.errors.invalidPurchasePrice");
  }
  for (const key of ['purchaseDate', 'openedAt', 'emptiedAt']) {
    if (Object.hasOwn(input, key) && val[key] != null && val[key] !== '' &&
      !validCollectionDate(key, val[key])) {
      throw fail(`Ungültiges Datum: ${key}`, 400, 'api.errors.invalidDateField', {field: key});
    }
  }
  return val;
}
