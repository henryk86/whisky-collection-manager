import {collectionTags, normalizeTags, normalizeTagName, tagKey} from '../../shared/collection-tags.js';
import {fail} from './errors.js';

/**
 * Validates submitted labels using the latest serialized collection state.
 * @param {unknown} value Submitted label list.
 * @param {Parameters<typeof collectionTags>[0]|{tagCatalog: () => ReturnType<typeof collectionTags>}=} collection Current inventory for canonical spelling.
 * @return {string[]} Validated unique labels.
 */
export function writableTags(value, collection) {
  try {
    if (!collection) return normalizeTags(value);
    const catalog = 'bottlings' in collection ? collectionTags(collection) : collection.tagCatalog();
    const known = new Map(catalog.map(item => [tagKey(item.name), item.name]));
    return normalizeTags(value, known);
  } catch {
    throw fail('Ungültige Tags', 400, 'api.errors.invalidTags');
  }
}

/**
 * Validates optional stored labels, without introducing new fields into older snapshots.
 * @param {unknown} value Stored tag list or undefined for legacy records.
 */
export function validateStoredTags(value) {
  if (value === undefined) return;
  const normalized = writableTags(value);
  if (JSON.stringify(value) !== JSON.stringify(normalized)) throw fail('Ungültige Tags', 400, 'api.errors.invalidTags');
}

/**
 * Replaces or removes a label throughout inventory and saved views in one collection mutation.
 * @param {import('../../shared/types.js').Collection} collection Private transaction snapshot.
 * @param {unknown} oldValue Original tag name.
 * @param {unknown} newValue Replacement tag name, or null for deletion.
 * @param {string} timestamp Update time for changed inventory records.
 * @return {{name:string|null,bottlings:number,bottles:number}} Canonical replacement and affected counts.
 */
export function replaceCollectionTag(collection, oldValue, newValue, timestamp) {
  let oldName, newName;
  try {
    oldName = normalizeTagName(oldValue);
    newName = newValue === null ? null : normalizeTagName(newValue);
  } catch {
    throw fail('Ungültige Tags', 400, 'api.errors.invalidTags');
  }
  const key = tagKey(oldName);
  const catalog = collectionTags(collection);
  const existing = catalog.find(item => tagKey(item.name) === key);
  if (!existing) throw fail('Tag nicht gefunden', 404, 'api.errors.tagNotFound');
  if (newName !== null && tagKey(newName) !== key) newName = catalog.find(item => tagKey(item.name) === tagKey(newName))?.name || newName;
  /**
   * Replaces matching labels, retaining order and deduplicating merged tags.
   * @param {string[]} tags Previous labels.
   * @return {string[]} Updated labels.
   */
  function replace(tags) {
    return normalizeTags(tags.flatMap(name => tagKey(name) !== key ? [name] : newName === null ? [] : [newName]));
  }
  for (const bottling of collection.bottlings) {
    for (const record of [bottling, ...bottling.bottles]) {
      if (!record.tags?.some(name => tagKey(name) === key)) continue;
      record.tags = replace(record.tags);
      record.updatedAt = timestamp;
    }
  }
  for (const view of collection.settings?.savedViews || []) {
    if (view.filters.tags) view.filters.tags = replace(view.filters.tags);
  }
  return {name: newName, bottlings: existing.bottlings, bottles: existing.bottles};
}
