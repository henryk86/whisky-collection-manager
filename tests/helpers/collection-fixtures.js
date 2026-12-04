import {read, change} from '../../server/storage/collection-store.js';
import {migrateCollectionToCurrent} from '../../server/storage/migrations.js';

/**
 * Removes read-only metadata from a submitted collection snapshot before migration and validation.
 * @param {*} source Test fixture snapshot; malformed shapes remain subject to validation.
 * @return {*} Canonical test snapshot.
 */
function canonicalCollectionInput(source) {
  const collection = structuredClone(source);
  if (Array.isArray(collection?.bottlings)) {
    for (const bottling of collection.bottlings) {
      if (bottling && typeof bottling === 'object') {
        delete bottling.fullName;
        delete bottling.editRevision;
        delete bottling.deleteRevision;
        if (Array.isArray(bottling.tastings)) for (const tasting of bottling.tastings) {
          if (tasting && typeof tasting === 'object') delete tasting.editRevision;
        }
        if (Array.isArray(bottling.bottles)) for (const bottle of bottling.bottles) {
          if (bottle && typeof bottle === 'object') {delete bottle.editRevision; delete bottle.deleteRevision;}
        }
      }
    }
  }
  if (Array.isArray(collection?.externalTastings)) {
    for (const record of collection.externalTastings) {
      if (record && typeof record === 'object') delete record.editRevision;
      if (record?.bottling && typeof record.bottling === 'object') delete record.bottling.fullName;
    }
  }
  for (const key of ['tastingFlights', 'distilleries']) {
    if (Array.isArray(collection?.[key])) for (const record of collection[key]) {
      if (record && typeof record === 'object') delete record.editRevision;
    }
  }
  if (collection?.settings && typeof collection.settings === 'object') delete collection.settings.editRevision;
  return collection;
}

/**
 * Loads a synthetic collection into an isolated test store.
 *
 * @param {*} input Input to process.
 * @return {!Promise<!Object>} Fixture setup result.
 */
async function replaceTestCollection(input) {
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
    ok: true,
  };
}

/** Test-only endpoints registered before the isolated server imports its dispatcher. */
export const collectionFixtureRoutes = [
  {method: 'GET', path: /^\/api\/test-fixtures\/collection$/, run: () => read()},
  {method: 'POST', path: /^\/api\/test-fixtures\/collection$/, run: (_, body) => replaceTestCollection(body)},
];
