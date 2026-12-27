import {requireEditRevision, editableRecord} from '../domain/edit-revision.js';
import {change, readDistilleryRecord} from '../storage/collection-store.js';
import {requireField} from '../domain/validation.js';
import {uid} from '../domain/collection.js';
import {fail} from '../domain/errors.js';
/**
 * Accepts an absent coordinate pair or validates latitude and longitude bounds.
 * @param {Object} input Untrusted distillery location fields.
 * @return {{latitude: (?number), longitude: (?number)}} Validated coordinates or two nulls.
 */
function locationFromInput(input) {
  const lat = input.latitude, lon = input.longitude;
  if (lat == null && lon == null) return {latitude: null, longitude: null};
  if (typeof lat !== 'number' || !Number.isFinite(lat) || lat < -90 || lat > 90 || typeof lon !== 'number' || !Number.isFinite(lon) || lon < -180 ||
    lon > 180) {
    throw fail(
      'Breitengrad und Längengrad müssen gültige Zahlen sein',
      400,
      "api.errors.latitudeAndLongitudeMustBeValidNumbers"
    );
  }
  return {latitude: lat, longitude: lon};
}

/**
 * Normalizes the proposed distillery name and rejects a case-insensitive duplicate.
 * @param {import('../../shared/types.js').Collection} collection Current collection.
 * @param {*} value Proposed name.
 * @param {?string=} currentId Distillery ID excluded during rename.
 * @return {string} Trimmed unique distillery name.
 */
function uniqueName(collection, value, currentId = null) {
  const name = requireField(value, 'distilleryName');
  const duplicate = collection.distilleries.some(entry => entry.id !== currentId && entry.name.toLowerCase() === name.toLowerCase());
  if (duplicate) {
    throw fail('Destillerie existiert bereits', 409, "api.errors.distilleryAlreadyExists");
  }
  return name;
}

/**
 * Rejects unrecognized distillery operating statuses.
 *
 * @param {*} value Value to process.
 * @return {*} Whether the requested condition is met.
 */
function validStatus(value) {
  if (!['active', 'closed', 'reopened', 'unknown'].includes(value)) throw fail('Ungültiger Destilleriestatus', 400, "api.errors.invalidDistilleryStatus");
  return value;
}

/**
 * Validates an optional producing-country label received from the UI.
 *
 * @param {unknown} value User-provided country label.
 * @return {string} Trimmed country label; empty text denotes no assignment.
 */
function countryFromInput(value) {
  if (typeof value !== 'string' || value.length > 100 || /[\x00-\x1f]/.test(value)) {
    throw fail('Ungültiges Herkunftsland', 400, 'api.errors.invalidDistilleryCountry');
  }
  return value.trim();
}

/** Validates the optional whisky region without limiting it to a fixed catalogue.
 * @param {unknown} value Region supplied for this producing site.
 * @return {string} Trimmed name or an explicit blank to clear it.
 */
function regionFromInput(value) {
  if (typeof value !== 'string' || value.length > 100 || /[\x00-\x1f\x7f]/.test(value)) {
    throw fail('Invalid whisky region', 400, 'api.errors.invalidDistilleryRegion');
  }
  return value.trim();
}

/**
 * Creates a distillery with a unique name, validated status and normalized location.
 *
 * @param {*} input Input to process.
 * @return {!Promise<(!Object)>} Newly created distillery, including its unique ID.
 */
export function createDistillery(input) {
  return change(collection => {
    const distillery = {
      id: uid(),
      name: uniqueName(collection, input.name),
      status: validStatus(input.status || 'unknown'),
      ...(Object.hasOwn(input, 'country') ? {country: countryFromInput(input.country)} : {}),
      ...(Object.hasOwn(input, 'region') ? {region: regionFromInput(input.region)} : {}),
      ...locationFromInput(input),
    };
    collection.distilleries.push(distillery);
    return distillery;
  });
}

/**
 * Reads a single catalog entry with its current editing validator.
 * @param {string} id Distillery identifier.
 * @return {import('../../shared/types.js').Distillery} Current editable entry.
 */
export function getDistillery(id) {
  const record = readDistilleryRecord(id);
  if (!record) throw fail('Distillery not found', 404, 'api.errors.distilleryNotFound');
  return editableRecord(record);
}

/**
 * Updates the name, status and supplied location of an existing distillery.
 *
 * @param {string} id Identifier used to select the relevant record.
 * @param {*} input Input to process.
 * @param {string=} expected Optional validator captured when editing began.
 * @return {Promise<import('../../shared/types.js').Distillery>} Updated distillery after the collection change is persisted.
 */
export function updateDistillery(id, input, expected) {
  return change(collection => {
    const distillery = collection.distilleries.find(entry => entry.id === id);
    if (!distillery) {
      throw fail('Destillerie nicht gefunden', 404, "api.errors.distilleryNotFound");
    }
    requireEditRevision(distillery, expected);
    distillery.name = uniqueName(collection, input.name, id);
    if (Object.hasOwn(input, 'status')) distillery.status = validStatus(input.status);
    if (Object.hasOwn(input, 'country')) distillery.country = countryFromInput(input.country);
    if (Object.hasOwn(input, 'region')) distillery.region = regionFromInput(input.region);
    if (Object.hasOwn(input, 'latitude') || Object.hasOwn(input, 'longitude')) {
      Object.assign(distillery, locationFromInput(input));
    }
    return editableRecord(distillery);
  });
}
