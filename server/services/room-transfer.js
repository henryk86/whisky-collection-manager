/** Portable room layout transfer. Never imports collection records or photos.
 * All imports are planned against current data and committed in one warehouse
 * write.
 */
import crypto from 'node:crypto';
import {validateWarehouse} from '../storage/warehouse-store.js';
import {fail} from '../domain/errors.js';

const FORMAT = 'wcm-room-transfer';
const VERSION = 1;
/**
 * Generates an identifier for a transferred storage record.
 * @return {string} Random UUID.
 */
const id = () => crypto.randomUUID();
const furnitureKeys = [
  'name',
  'type',
  'x',
  'y',
  'width',
  'depth',
  'rotation',
  'elevation',
  'itemHeight',
  'leftSidePanel',
  'rightSidePanel',
  'backPanel',
  'doorLeaves',
  'glassFrame',
];
const shelfKeys = ['name', 'capacity', 'front', 'heightCm', 'doorLeaves',
  'glassFrame'];
/**
 * Copies permitted own properties for room-transfer serialization.
 * @param {Object} source Source record.
 * @param {string[]} keys Permitted property names.
 * @return {Object} Selected own fields.
 */
const pick = (source, keys) => Object.fromEntries(keys.filter(key => Object.hasOwn(source, key)).map(key => [key, source[key]]));

/**
 * Normalizes the key text for subsequent processing.
 *
 * @param {*} value Value to process.
 * @return {string} Trimmed, lowercase German matching key for a transferred name.
 */
const key = value => String(value || '').trim().toLocaleLowerCase('de');

/**
 * Resolves the original transferred-room identity rather than a newly generated local ID when available.
 * @param {Object} room Room with optional transfer source ID.
 * @return {string} Original source ID or the current room ID.
 */
const sourceId = room => room.transferSourceId || room.id;

/**
 * Validates the selected room IDs and expands the all-rooms selection.
 * @param {*} ids The all token or requested room ID array.
 * @param {string[]} allIds IDs available in the transfer.
 * @return {string[]} Validated requested IDs.
 */
function assertIds(ids, allIds) {
  if (ids === 'all') return allIds;
  if (!Array.isArray(ids) || !ids.length || ids.length > 200 || !ids.every(item => typeof item === 'string') || new Set(ids).size !== ids.length || ids.some(item => !allIds.includes(item))) {
    throw fail('Invalid room selection', 400, "api.errors.roomTransferInvalidRoomSelection");
  }
  return ids;
}

/**
 * Store portable properties only, not server-side collection metadata.
 *
 * @param {*} room Room model containing dimensions and furniture.
 * @return {!Object} Portable room layout without instance-specific collection metadata.
 */
function exportLayout(room) {
  return {
    id: sourceId(room), name: room.name, width: room.width, height: room.height,
    ...(room.groups ? {groups: room.groups.map(group => pick(group, ['id', 'name']))} : {}),
    furniture: room.furniture.map(f => ({
      id: f.id, ...pick(f, furnitureKeys), ...pick(f, ['groupId']),
      doorRanges: (f.doorRanges || []).map(range => pick(range, ['from', 'to', 'front', 'doorLeaves', 'glassFrame'])),
      shelves: f.shelves.map(s => ({id: s.id, ...pick(s, shelfKeys)})),
    })),
  };
}

/**
 * Builds an export of selected warehouse rooms with optional bottle assignments.
 *
 * @param {!Object} warehouse Warehouse model being processed.
 * @param {!Array<*>} ids Identifiers in their current order.
 * @param {boolean=} includeAssignments Whether the export includes physical-bottle assignments for the selected rooms.
 * @return {!Object} Transfer document containing the selected room data.
 */
export function createRoomExport(warehouse, ids, includeAssignments = false) {
  if (typeof includeAssignments !== 'boolean') throw fail('Invalid assignment option', 400, "api.errors.roomTransferInvalidAssignmentOption");
  const selected = new Set(assertIds(ids, warehouse.rooms.map(room => room.id)));
  const rooms = warehouse.rooms.filter(room => selected.has(room.id)).map(exportLayout);
  const shelfIds = new Set(warehouse.rooms.filter(room => selected.has(room.id)).flatMap(room => room.furniture.flatMap(f => f.shelves.map(s => s.id))));
  const bottles = new Map((warehouse.bottles || []).map(b => [b.id, b]));
  const assignments = includeAssignments ?
    Object.entries(warehouse.assignments || {}).filter(([bottleId, shelfId]) => shelfIds.has(shelfId) && bottles.has(bottleId))
      .map(([bottleId, shelfId]) => ({
        bottleId,
        shelfId,
        inventoryNumber: bottles.get(bottleId).number || null,
      })) : [];
  return {
    format: FORMAT,
    formatVersion: VERSION,
    exportedAt: new Date().toISOString(),
    includesAssignments: includeAssignments,
    rooms,
    assignments,
  };
}

/**
 * Validates bundle for room transfer.
 *
 * @param {*} bundle Untrusted room-transfer payload to validate before planning an import.
 * @return {*} Validated room-transfer document.
 */
function validateBundle(bundle) {
  if (!bundle || typeof bundle !== 'object' || Array.isArray(bundle) || bundle.format !== FORMAT || bundle.formatVersion !== VERSION ||
    !Array.isArray(bundle.rooms) || !bundle.rooms.length || bundle.rooms.length > 200 || !Array.isArray(bundle.assignments) ||
    bundle.assignments.length > 100000 ||
    typeof bundle.includesAssignments !== 'boolean') throw fail('Invalid or unsupported room transfer file', 400, "api.errors.roomTransferInvalidFile");
  const json = JSON.stringify(bundle);
  if (json.length > 12 * 1024 * 1024) throw fail('Room transfer file is too large', 413, "api.errors.roomTransferTooLarge");
  if (bundle.rooms.reduce((sum, r) => sum + (r.furniture?.length || 0), 0) > 5000 || bundle.rooms.reduce((sum, r) => sum + (r.furniture || []).reduce((n, f) => n + (f.shelves?.length || 0), 0), 0) > 20000) throw fail('Room transfer file exceeds the supported size', 413, "api.errors.roomTransferTooManyItems");
  // Validation also checks unique IDs, dimensions, furniture boundaries,
  // shelves, doors, etc.
  validateWarehouse({schemaVersion: 1, rooms: bundle.rooms, assignments: {}});
  const shelves = new Set(bundle.rooms.flatMap(r => r.furniture.flatMap(f => f.shelves.map(s => s.id))));
  const seen = new Set();
  for (const item of bundle.assignments) {
    if (!item || typeof item !== 'object' || typeof item.bottleId !== 'string' || item.bottleId.length > 120 ||
      !shelves.has(item.shelfId) || (item.inventoryNumber != null && (typeof item.inventoryNumber !== 'string' || item.inventoryNumber.length > 120)) ||
      seen.has(item.bottleId)) throw fail('Invalid bottle reference in room transfer file', 400, "api.errors.roomTransferInvalidBottle");
    seen.add(item.bottleId);
  }
  return bundle;
}

/**
 * Dry run and real import use this same calculation, avoiding divergent rules.
 *
 * @param {!Object} warehouse Warehouse model being processed.
 * @param {*} rawBundle Untrusted room-transfer JSON; validated before IDs and assignments are mapped.
 * @param {!Object=} options3 Destructured options for this operation.
 * @return {!Object} Proposed room additions, replacements, assignment transfers and import summary.
 */
export function planRoomImport(
  warehouse,
  rawBundle,
  {includeAssignments = true, conflictPolicy = 'skip'} = {}
) {
  const bundle = validateBundle(rawBundle);
  if (typeof includeAssignments !== 'boolean' || !['skip', 'replace'].includes(conflictPolicy)) throw fail('Invalid room import options', 400, "api.errors.roomTransferInvalidOptions");
  const existing = warehouse.rooms || [];
  const roomActions = [];
  const plannedNames = new Set(existing.map(r => key(r.name)));
  const destinationIds = new Set(existing.flatMap(room => [room.id, ...(room.groups || []).map(group => group.id), ...room.furniture.flatMap(f => [f.id, ...f.shelves.map(s => s.id)]),]));
  const remap = new Map();
  let skippedRooms = 0, replacedRooms = 0, blockedRooms = 0;
  const toAdd = [], toReplace = [];
  for (const source of bundle.rooms) {
    const match = existing.find(room => sourceId(room) === source.id || room.id === source.id) || existing.find(room => key(room.name) === key(source.name));
    if (match && conflictPolicy === 'skip') {
      skippedRooms++; roomActions.push({
        name: source.name,
        action: 'skip',
      }); continue;
    }
    if (!match && plannedNames.has(key(source.name))) {
      skippedRooms++;
      roomActions.push({name: source.name, action: 'skip'}); continue;
    }
    if (match && Object.values(warehouse.assignments || {}).some(shelfId =>
      match.furniture.some(f => f.shelves.some(s => s.id === shelfId)))) {
      blockedRooms++; roomActions.push({name: source.name, action: 'blocked'});
      continue;
    }
    /**
     * Allocates an unused UUID and reserves it in the destination ID set.
     * @return {string} Newly reserved identifier.
     */
    const makeId = () => {
      let fresh; do {
        fresh = id();
      } while (destinationIds.has(fresh)); destinationIds.add(fresh);
      return fresh;
    };
    const groups = (source.groups || []).map(group => ({id: makeId(), name: group.name}));
    const groupIds = new Map((source.groups || []).map((group, index) => [group.id, groups[index].id]));
    const target = {
      id: match ? match.id : makeId(), transferSourceId: source.id,
      ...(source.groups ? {groups} : {}),
      name: source.name, width: source.width, height: source.height,
      furniture: source.furniture.map(f => ({
        id: makeId(), ...pick(f, furnitureKeys), ...(f.groupId ? {groupId: groupIds.get(f.groupId)} : {}),
        doorRanges: (f.doorRanges || []).map(range => pick(range, ['from', 'to', 'front', 'doorLeaves', 'glassFrame'])),
        shelves: f.shelves.map(s => {
          const newShelf = {id: makeId(), ...pick(s, shelfKeys)}; remap.set(s.id, newShelf.id); return newShelf;
        }),
      })),
    };
    if (match) {
      toReplace.push(target); replacedRooms++; roomActions.push({
        name: source.name, action: 'replace',
      });
    }
    else {
      toAdd.push(target); plannedNames.add(key(source.name));
      roomActions.push({name: source.name, action: 'add'});
    }
  }
  const matchingIds = new Map((warehouse.bottles || []).map(b => [b.id, b]));
  const matchingInventory = new Map();
  for (const b of warehouse.bottles || []) if (key(b.number)) matchingInventory.set(key(b.number), [...(matchingInventory.get(key(b.number)) || []), b]);
  const transfers = [];
  const selectedBottles = new Set();
  const newOccupancy = new Map();
  const capacities = new Map([...toAdd, ...toReplace].flatMap(r => r.furniture.flatMap(f => f.shelves.map(s => [s.id, s.capacity]))));
  const assignmentStats = {
    inFile: bundle.assignments.length,
    assigned: 0,
    unmatched: 0,
    ambiguous: 0,
    alreadyAssigned: 0,
    capacityExceeded: 0,
    skippedRoom: 0,
  };
  if (includeAssignments && bundle.includesAssignments) for (const link of bundle.assignments) {
    const shelfId = remap.get(link.shelfId);
    if (!shelfId) {assignmentStats.skippedRoom++; continue;}
    let bottle = matchingIds.get(link.bottleId);
    if (!bottle && key(link.inventoryNumber)) {
      const matches = matchingInventory.get(key(link.inventoryNumber)) || [];
      if (matches.length > 1) {assignmentStats.ambiguous++; continue;}
      bottle = matches[0];
    }
    if (!bottle) {assignmentStats.unmatched++; continue;}
    if (selectedBottles.has(bottle.id) || warehouse.assignments?.[bottle.id]) {
      assignmentStats.alreadyAssigned++;
      continue;
    }
    const nextCount = (newOccupancy.get(shelfId) || 0) + 1;
    const limit = capacities.get(shelfId);
    if (limit !== null && nextCount > limit) {assignmentStats.capacityExceeded++; continue;}
    selectedBottles.add(bottle.id); newOccupancy.set(shelfId, nextCount);
    transfers.push([bottle.id, shelfId]); assignmentStats.assigned++;
  }
  return {
    summary: {
      roomsInFile: bundle.rooms.length,
      createdRooms: toAdd.length,
      replacedRooms,
      skippedRooms,
      blockedRooms,
      ...assignmentStats,
      roomActions,
      assignmentsRequested: includeAssignments && bundle.includesAssignments,
    },
    toAdd, toReplace, transfers,
  };
}
