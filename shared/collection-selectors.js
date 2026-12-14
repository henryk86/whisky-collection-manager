/**
 * Reads distinct contributor IDs in stored order, preserving an explicit empty
 * modern list and falling back to the legacy single ID only when no list exists.
 * Invalid entries are ignored for read-side matching; write validation remains
 * responsible for rejecting malformed data and unknown catalog IDs.
 * @param {{distilleryIds?: unknown, distilleryId?: unknown}|null|undefined} bottling Release or partial tasting subject.
 * @return {string[]} Unique, nonblank string identifiers (a new array).
 */
export function bottlingDistilleryIds(bottling) {
  const ids = Array.isArray(bottling?.distilleryIds) ? bottling.distilleryIds : [bottling?.distilleryId];
  return [...new Set(ids.filter(id => typeof id === 'string' && id.trim().length > 0))];
}

/** @typedef {import('./types.js').Bottle} Bottle */
/** @typedef {import('./types.js').Bottling} Bottling */
/** @typedef {Pick<import('./types.js').Collection, 'bottlings'>} Inventory */
/** @typedef {{bottle: Bottle, bottling: Bottling}} BottleOwner */

/**
 * Flattens the physical inventory without copying or mutating stored records.
 * @param {Inventory} collection Collection with nested physical bottles.
 * @return {Bottle[]} Physical bottle references in collection order.
 */
export function allBottles(collection) {
  return collection.bottlings.flatMap(b => b.bottles || []);
}

/**
 * Locates the first matching bottle and its owner in collection order.
 * @param {Inventory} collection Collection with nested physical bottles.
 * @param {string} id Physical bottle identifier.
 * @return {BottleOwner|null} Matched references or null if absent.
 */
export function findBottle(collection, id) {
  for (const bottling of collection.bottlings) {
    const bottle = (bottling.bottles || []).find(b => b.id === id);
    if (bottle) return {bottling, bottle};
  }
  return null;
}
