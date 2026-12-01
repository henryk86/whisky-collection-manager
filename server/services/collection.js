import {editableRecord} from '../domain/edit-revision.js';
import {fail} from '../domain/errors.js';
import {bottlingMetadata, editableBottlingMetadata, collectionMetadata, canonicalCollectionInput} from '../domain/bottling-metadata.js';
import {read, change, readBottlingProjection, readSettingsProjection, readMapProjection, readInventoryLookup} from '../storage/collection-store.js';
import {migrateCollectionToCurrent} from '../storage/migrations.js';
import {suggestNumber} from '../domain/inventory.js';
/**
 * Retrieves collection for collection.
 *
 * @return {import('../../shared/types.js').Collection} Current validated collection snapshot.
 */
export function getCollection() {
  return collectionMetadata(read());
}

/**
 * Returns the isolated release and its referenced distilleries, never a partial full-collection response.
 * @param {string} id Bottling identifier.
 * @return {!Object} Detail projection including upload preferences.
 */
export function getBottlingDetail(id) {
  const projection = readBottlingProjection(id);
  if (!projection) throw fail('Abfüllung nicht gefunden', 404, 'api.errors.bottlingNotFound');
  return {...projection, bottling: editableBottlingMetadata(projection.bottling)};
}

/**
 * Retrieves next inventory number for collection.
 *
 * @return {!Object} Next available inventory number in the number property.
 */
export function getNextInventoryNumber() {
  return {number: suggestNumber(read()), };
}

/**
 * Explicit full replacement. Reserved inventory numbers survive imports and
 * deletions.
 *
 * @param {*} input Input to process.
 * @return {!Promise<!Object>} Import confirmation and resulting collection statistics.
 */
export async function importCollection(input) {
  const migrated = migrateCollectionToCurrent(canonicalCollectionInput(input)).collection;
  // Like ZIP restore, a complete snapshot may contain historical references.
  // Preserve them as data; new record edits and link rendering enforce the URL policy.
  await change(collection => {
    migrated.reservedInventoryNumbers = [...new Set([...migrated.reservedInventoryNumbers, ...collection.reservedInventoryNumbers,])];
    for (const key of Object.keys(collection)) {
      delete collection[key];
    }
    Object.assign(collection, migrated);
  });
  return {
    ok: true, inventoryConflicts: [],
  };
}

/**
 * Returns settings, distillery catalog and tag usage counts.
 * @return {!Object} Settings-page resource.
 */
export function getSettingsProjection() {
  const projection = readSettingsProjection();
  return {...projection, settings: editableRecord(projection.settings || {})};
}

/**
 * Returns the map-specific geographic projection with derived release labels.
 * @return {!Object} Map-page resource, not a complete collection.
 */
export function getMapProjection() {
  const projection = readMapProjection();
  return {...projection, bottlings: projection.bottlings.map(bottlingMetadata)};
}

/**
 * Resolves a scanned inventory number to navigation identifiers only.
 * @param {string} number Exact inventory number.
 * @return {{match: {bottlingId:string,bottleId:string}|null}} Lookup response.
 */
export function getInventoryLookup(number) {return {match: readInventoryLookup(number.trim())};}
