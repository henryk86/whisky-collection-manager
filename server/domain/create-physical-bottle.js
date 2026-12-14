import {normalizeBottle} from './normalization.js';
import {markNumber} from './inventory.js';
import {now} from './collection.js';

/**
 * Appends a new physical bottle to its owner in an active collection mutation.
 * The caller resolves the owner, validates the creation identity and handles
 * retries before calling this function. No independent storage write is made.
 * @param {import('../../shared/types.js').Collection} collection Transaction working copy.
 * @param {import('../../shared/types.js').Bottling} bottling Owning release in that working copy.
 * @param {unknown} input Physical bottle input to normalize.
 * @param {string} id Validated new physical bottle identity.
 * @param {string=} timestamp Creation time, shared with the release for first bottles.
 * @return {import('../../shared/types.js').Bottle} Newly appended physical bottle.
 */
export function appendPhysicalBottle(collection, bottling, input, id, timestamp = now()) {
  const bottle = Object.assign(normalizeBottle(input, {}, collection), {
    id,
    photos: [],
    files: [],
    createdAt: timestamp,
    updatedAt: timestamp,
  });
  if (bottle.volumeType === 'standard' && bottle.volumeMl == null && bottling.volumeMl != null) {
    bottle.volumeMl = bottling.volumeMl;
  }
  markNumber(collection, bottle.inventoryNumber);
  bottling.bottles.push(bottle);
  return bottle;
}
