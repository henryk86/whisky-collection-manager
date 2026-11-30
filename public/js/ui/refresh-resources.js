import {takeMutationUpdates, takeUpdatedResource} from '../api.js';
import {inheritRevisions, snapshotRevisions, serverSnapshotCurrent} from '../resources/server-revisions.js';
import {synchronizeWarehouseProjection}
  from '../../../shared/warehouse-bottle-projection.js';
/**
 * Refresh only resources required by the active route and affected by the
 * mutation. Unneeded snapshots are invalidated. The cache module retains
 * revalidation semantics for every resource actually requested.
 *
 * @param {!Object} state Current application state.
 * @param {*} getJson Asynchronous JSON request function used to fetch missing or invalidated resources.
 * @param {string=} scope Resource domain affected by the operation.
 * @param {string[]=} required State keys needed by the active route; other snapshots are invalidated when affected.
 * @param {Set<string>=} reusable Previously validated snapshots eligible for scoped reuse.
 * @return {!Promise<*>} Completion after loading the requested resources into application state.
 */
export async function loadResources(state, getJson, scope = 'all', required = ['collection', 'warehouse'], reusable = new Set(['collection', 'warehouse'])) {
  if (!['all', 'collection', 'warehouse'].includes(scope)) throw new Error(`Unknown refresh scope: ${scope}`);
  const affected = new Set();
  const changed = takeMutationUpdates(affected);
  if ((scope === 'warehouse' && affected.has('collection')) || (scope === 'collection' && affected.has('warehouse'))) scope = 'all';
  const patchedCollection = takeUpdatedResource('collection', changed);
  const patchedWarehouse = takeUpdatedResource('warehouse', changed);
  const needsCollection = required.includes('collection');
  const needsWarehouse = required.includes('warehouse');
  const collection = !needsCollection
    ? Promise.resolve(scope === 'warehouse' && reusable.has('collection') ? state.collection : patchedCollection)
    : scope === 'warehouse' && reusable.has('collection') && state.collection ? Promise.resolve(state.collection)
      : patchedCollection ? Promise.resolve(patchedCollection) : getJson('/api/collection');
  // A warehouse delta covers the warehouse store, not the collection-derived
  // bottle projection. Without a complete collection, revalidate its combined
  // HTTP revision even when a warehouse mutation supplied a usable store delta.
  const warehouse = !needsWarehouse ? Promise.resolve(null)
    : !needsCollection ? getJson('/api/warehouse')
      : scope === 'collection' && reusable.has('warehouse') && state.warehouse ? Promise.resolve(state.warehouse)
        : patchedWarehouse ? Promise.resolve(patchedWarehouse) : getJson('/api/warehouse');
  // Preserve resources that loaded successfully even when a different GET
  // fails. A committed POST may have supplied a valid collection delta:
  // dropping it would make navigation appear to lose the saved record.
  const [collectionResult, warehouseResult] = await Promise.allSettled([collection, warehouse]);
  if (collectionResult.status === 'fulfilled') state.collection = collectionResult.value;
  if (warehouseResult.status === 'fulfilled') state.warehouse = warehouseResult.value;
  if (needsCollection && (affected.has('collection') || (scope === 'collection' && Array.isArray(state.warehouse?.bottles))) && collectionResult.status === 'fulfilled' && state.warehouse) {
    state.warehouse = inheritRevisions(synchronizeWarehouseProjection(state.warehouse, state.collection), state.warehouse, {collection: snapshotRevisions(state.collection).collection});
  }
  if (collectionResult.status === 'fulfilled' && needsCollection && !serverSnapshotCurrent(state.collection)) state.collection = await getJson('/api/collection');
  if (warehouseResult.status === 'fulfilled' && needsWarehouse && !serverSnapshotCurrent(state.warehouse)) state.warehouse = await getJson('/api/warehouse');
  if (collectionResult.status === 'rejected') throw collectionResult.reason;
  if (warehouseResult.status === 'rejected') throw warehouseResult.reason;
  return state;
}
