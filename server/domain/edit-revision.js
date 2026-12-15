import crypto from 'node:crypto';
import {fail} from './errors.js';

// Child records and files are edited independently. Editing a bottle does not
// prevent editing its parent release; changing another release never conflicts.
const excluded = new Set(['bottles', 'tastings', 'photos', 'files', 'fullName', 'editRevision', 'deleteRevision', 'updatedAt', 'createdAt', 'furniture', 'shelves']);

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
 * Projects the room-local group definitions and membership for independent group edits.
 * @param {!Object} room Canonical room.
 * @return {!Object} Metadata covered by the group edit validator.
 */
export function furnitureGroupRevisionRecord(room) {
  return {groups: room.groups || [], members: room.furniture.map(item => [item.id, item.groupId || null])};
}

/**
 * Derives a deletion validator including child records and attachments.
 * @param {!Object} record Canonical record.
 * @param {*=} context Related state affected by deletion.
 * @return {string} Strong entity tag for destructive changes.
 */
export function deleteRevision(record, context = null) {
  const encoded = JSON.stringify([record, context], (_key, value) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
    return Object.fromEntries(Object.keys(value).filter(key => !['editRevision', 'deleteRevision', 'fullName'].includes(key)).sort().map(key => [key, value[key]]));
  });
  return `"${crypto.createHash('sha256').update(encoded).digest('hex')}"`;
}

/**
 * Guards a destructive write against the snapshot confirmed by the caller.
 * @param {!Object} record Current record.
 * @param {string=} expected Optional strong validator for legacy compatibility.
 * @param {*=} context Related state affected by deletion.
 */
export function requireDeleteRevision(record, expected, context = null) {
  if (expected !== undefined && expected !== deleteRevision(record, context)) throw fail('Record changed during editing', 412, 'api.errors.editConflict');
}

/**
 * Collects assignments to the subtree being removed, including stale references.
 * @param {!Object} record Room, furniture or shelf.
 * @param {!Object} data Warehouse document.
 * @return {!Object} Assignments affected by deletion.
 */
export function warehouseDeletionContext(record, data) {
  const ids = new Set(record.furniture ? record.furniture.flatMap(item => item.shelves.map(shelf => shelf.id)) : record.shelves ? record.shelves.map(shelf => shelf.id) : [record.id]);
  return Object.fromEntries(Object.entries(data.assignments).filter(([, id]) => ids.has(id)));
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
  const byShelf = new Map();
  for (const [bottle, shelf] of Object.entries(data.assignments)) {
    if (!byShelf.has(shelf)) byShelf.set(shelf, []);
    byShelf.get(shelf).push([bottle, shelf]);
  }
  /**
   * Projects one record using the indexed assignments of its subtree.
   * @param {!Object} record Canonical layout record.
   * @return {!Object} Response record with validators.
   */
  const project = record => {
    const ids = record.furniture ? record.furniture.flatMap(item => item.shelves.map(shelf => shelf.id)) : record.shelves ? record.shelves.map(shelf => shelf.id) : [record.id];
    const context = Object.fromEntries(ids.flatMap(id => byShelf.get(id) || []));
    return {...editableRecord(record), deleteRevision: deleteRevision(record, context)};
  };
  return {...data, rooms: data.rooms.map(room => ({...project(room), groupRevision: editRevision(furnitureGroupRevisionRecord(room)), furniture: room.furniture.map(furniture => ({...project(furniture), shelves: furniture.shelves.map(project)}))}))};
}
