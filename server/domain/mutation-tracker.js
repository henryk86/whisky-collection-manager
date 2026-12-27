/** Per-request mutation data. AsyncLocalStorage prevents concurrent requests
 * from mixing patches and never exposes another client's collection. */
import {AsyncLocalStorage} from 'node:async_hooks';
import {resourceDelta} from '../../shared/resource-delta.js';
import {resourceStamp} from './resource-revisions.js';
import {editableRecord, editableWarehouse} from './edit-revision.js';
import {collectionInventory, editableBottlingMetadata, externalTastingMetadata} from './bottling-metadata.js';
/** @typedef {import('../../shared/types.js').Collection} Collection */
/** @typedef {{[K in 'bottlings'|'externalTastings'|'tastingFlights']?: {upsert: Collection[K]}}} InventoryChanges */
const storage = new AsyncLocalStorage();
/**
 * Runs a collection mutation while tracking affected resources.
 *
 * @param {*} task Operation executed with an isolated asynchronous mutation log.
 * @return {!Promise<!Object>} Task result and the resource updates recorded during its execution.
 */
export async function withMutationTracking(task) {
  const updates = [];
  const value = await storage.run(updates, task);
  return {value, updates};
}

/**
 * Compares canonical inventory first. Only the detached upserts need response
 * labels and validators, including those of nested bottles and tastings.
 * @param {import('../../shared/types.js').Collection} previous Committed baseline.
 * @param {import('../../shared/types.js').Collection} current New committed state.
 * @return {ReturnType<typeof resourceDelta>} Public changes for the browser cache.
 */
function collectionDelta(previous, current) {
  const delta = resourceDelta('collection', collectionInventory(previous), collectionInventory(current));
  const {arrays, values} = /** @type {{arrays: InventoryChanges, values: Pick<Collection, 'settings'>}} */ (delta);
  if (arrays.bottlings) arrays.bottlings.upsert = arrays.bottlings.upsert.map(editableBottlingMetadata);
  if (arrays.externalTastings) arrays.externalTastings.upsert = arrays.externalTastings.upsert.map(externalTastingMetadata);
  if (arrays.tastingFlights) arrays.tastingFlights.upsert = arrays.tastingFlights.upsert.map(editableRecord);
  if (values.settings) values.settings = editableRecord(values.settings);
  return delta;
}

/**
 * Records the domain resource modified by the current request.
 *
 * @param {string} kind Resource kind selecting the relevant schema.
 * @param {*} previous Resource snapshot before the mutation.
 * @param {*} current Current resource data to update.
 * @param {string} previousEtag Entity tag identifying the previous resource version.
 * @param {string} nextEtag Entity tag identifying the updated resource version.
 */
export function trackMutation(kind, previous, current, previousEtag, nextEtag) {
  const updates = storage.getStore();
  if (updates) updates.push({
    before: previousEtag, after: nextEtag, revision: resourceStamp(kind, nextEtag),
    delta: kind === 'collection' ? collectionDelta(previous, current) : resourceDelta(kind, editableWarehouse(previous), editableWarehouse(current)),
  });
}
