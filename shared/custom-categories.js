import {WHISKY_TYPE_LABELS} from './bottle-status.js';

/** Maximum number of optional collection-local categories. */
export const MAX_CUSTOM_CATEGORIES = 100;

/**
 * Validates durable collection-local categories with stable generated IDs.
 * @param {unknown} entries Untrusted settings array.
 * @return {boolean} Whether all entries are well-formed and unambiguous.
 */
export function validCustomCategories(entries) {
  if (!Array.isArray(entries) || entries.length > MAX_CUSTOM_CATEGORIES) return false;
  const ids = new Set();
  const names = new Set(Object.values(WHISKY_TYPE_LABELS).map(name => name.toLocaleLowerCase('en')));
  for (const entry of entries) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry) ||
      Object.keys(entry).some(key => !['id', 'name'].includes(key)) ||
      typeof entry.id !== 'string' || !/^custom_[0-9a-f-]{36}$/.test(entry.id) ||
      typeof entry.name !== 'string' || entry.name !== entry.name.trim() ||
      entry.name.length < 2 || entry.name.length > 80 || /[\u0000-\u001f\u007f]/.test(entry.name) ||
      Object.hasOwn(WHISKY_TYPE_LABELS, entry.name)) return false;
    const name = entry.name.toLocaleLowerCase('en');
    if (ids.has(entry.id) || names.has(name)) return false;
    ids.add(entry.id);
    names.add(name);
  }
  return true;
}

/**
 * Resolves the canonical category table for one collection, retaining fixed order.
 * @param {?Object=} settings Current settings, or undefined for built-in categories.
 * @return {!Object<string, string>} Category IDs mapped to their visible labels.
 */
export function categoryLabels(settings = null) {
  return {
    ...WHISKY_TYPE_LABELS,
    ...Object.fromEntries((settings?.customCategories || []).map(entry => [entry.id, entry.name])),
  };
}

/**
 * Accepts a built-in or configured category identifier.
 * @param {unknown} value Candidate stored value.
 * @param {?Object=} settings Collection settings that define custom categories.
 * @return {boolean} Whether the category exists.
 */
export function knownCategory(value, settings = null) {
  return typeof value === 'string' && (Object.hasOwn(WHISKY_TYPE_LABELS, value) ||
    (settings?.customCategories || []).some(entry => entry.id === value));
}
