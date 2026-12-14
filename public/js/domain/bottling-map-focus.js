import {bottlingDistilleryIds} from '../../../shared/bottling-distilleries.js';
export {bottlingDistilleryIds};

/**
 * Finds known distillery locations associated with a bottling.
 *
 * @param {!Object} bottling Bottling record being processed.
 * @param {*} located Known geographic sites available for selection.
 * @param {!Array<*>=} missing Referenced distilleries without coordinates, included alongside located sites.
 * @return {!Array<*>} Located or unresolved sites associated with the bottling's distilleries.
 */
export function matchingBottlingSites(bottling, located, missing = []) {
  const ids = new Set(bottlingDistilleryIds(bottling));
  return [...located, ...missing].filter(site => ids.has(site.id));
}
