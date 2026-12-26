import {knownCategory} from './custom-categories.js';

/**
 * Identifies saved capture defaults that no longer resolve in current catalogs.
 * Empty defaults do not reference other records; occupied shelves remain valid
 * references even when they are not currently available for new assignments.
 * @param {Object} profile Capture profile containing configured fields.
 * @param {{settings?: Object, distilleries?: Object[], rooms?: Object[]}} catalog Current collection and warehouse references.
 * @return {{key: string, value: string}[]} Unresolved defaults, preserving original identifiers for repair.
 */
export function captureProfileReferenceProblems(profile, catalog) {
  const distilleries = new Set((catalog.distilleries || []).map(item => item.id));
  const shelves = new Set((catalog.rooms || []).flatMap(room =>
    (room.furniture || []).flatMap(furniture => (furniture.shelves || []).map(shelf => shelf.id))));
  return (profile.fields || []).filter(field => typeof field?.defaultValue === 'string' && field.defaultValue &&
    (field.key === 'whiskyType' && !knownCategory(field.defaultValue, catalog.settings) ||
    field.key === 'distilleryId' && !distilleries.has(field.defaultValue) ||
    field.key === 'shelfId' && !shelves.has(field.defaultValue)))
    .map(field => ({key: field.key, value: field.defaultValue}));
}

/**
 * Detects category references in every account's stored profiles, including
 * malformed records kept for explicit repair. Never normalizes or deletes them.
 * @param {Record<string, unknown[]>} profilesByUser Complete account-scoped sidecar.
 * @param {Set<string>} removed Category IDs proposed for deletion.
 * @return {boolean} Whether a profile would retain a dangling category reference.
 */
export function captureProfilesUseCategories(profilesByUser, removed) {
  if (!removed.size) return false;
  return Object.values(profilesByUser).some(records => records.some(record => {
    if (!record || typeof record !== 'object' || Array.isArray(record)) return false;
    const fields = /** @type {{fields?: unknown}} */ (record).fields;
    return Array.isArray(fields) && fields.some(field =>
      field?.key === 'whiskyType' && removed.has(field.defaultValue));
  }));
}
