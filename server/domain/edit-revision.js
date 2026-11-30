import crypto from 'node:crypto';
import {fail} from './errors.js';

// Child records and files are edited independently. Editing a bottle does not
// prevent editing its parent release; changing another release never conflicts.
const excluded = new Set(['bottles', 'tastings', 'photos', 'files', 'fullName', 'editRevision', 'updatedAt', 'createdAt', 'furniture', 'shelves']);

/**
 * Derives a strong validator of a record's editable metadata. Unlike a clock
 * timestamp this distinguishes two changes committed in the same millisecond.
 * @param {!Object} record Canonical persisted record.
 * @return {string} Quoted strong entity tag, independent of property order.
 */
export function editRevision(record) {
  const fields = Object.keys(record).filter(key => !excluded.has(key)).sort().map(key => [key, record[key]]);
  // Furniture range edits address shelves by position. Their membership and
  // order must not change unnoticed, even though shelf contents are independent.
  if (Array.isArray(record.shelves)) fields.push(['shelfOrder', record.shelves.map(shelf => shelf.id)]);
  return `"${crypto.createHash('sha256').update(JSON.stringify(fields)).digest('hex')}"`;
}

/**
 * Evaluates an optional If-Match inside the record's serialized mutation.
 * Old external API clients may omit the condition; browser editors always
 * capture a validator at form opening. Weak validators cannot match.
 * @param {!Object} record Current canonical record, read in the write queue.
 * @param {string=} expected If-Match header from the editing client.
 * @throws {import('./errors.js').HttpError} When the edited revision changed.
 */
export function requireEditRevision(record, expected) {
  if (expected === undefined) return;
  if (!expected.split(',').some(value => value.trim() === editRevision(record))) {
    throw fail('Record changed during editing', 412, 'api.errors.editConflict');
  }
}

/**
 * Projects an editing validator without mutating persisted data.
 * @template {object} T
 * @param {T} record Canonical record.
 * @return {T & {editRevision: string}} Response record.
 */
export function editableRecord(record) {
  return Object.assign({}, record, {editRevision: editRevision(record)});
}

/**
 * Projects room, furniture and compartment validators from the canonical layout.
 * @param {!Object} data Warehouse document.
 * @return {!Object} Layout with read-only editing validators.
 */
export function editableWarehouse(data) {
  return {...data, rooms: data.rooms.map(room => ({...editableRecord(room), furniture: room.furniture.map(furniture => ({...editableRecord(furniture), shelves: furniture.shelves.map(editableRecord)}))}))};
}
