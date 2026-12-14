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
