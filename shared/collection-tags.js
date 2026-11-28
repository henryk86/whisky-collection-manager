/** Optional, directly stored user labels; no independently persisted catalog. */
export const TAG_LIMIT = 30;
export const TAG_NAME_LIMIT = 60;

/**
 * Produces a normalized identity independent of case and Unicode composition.
 * @param {string} name User-facing tag name.
 * @return {string} Stable comparison key.
 */
export function tagKey(name) {
  return name.trim().normalize('NFC').toLowerCase();
}

/**
 * Validates a tag name and removes surrounding whitespace.
 * @param {unknown} value Untrusted tag name.
 * @return {string} Clean display name.
 * @throws {Error} For empty, oversized or control-character-containing names.
 */
export function normalizeTagName(value) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > TAG_NAME_LIMIT || /[\u0000-\u001f\u007f]/.test(value)) throw Error('Invalid tag name');
  return value.trim().normalize('NFC');
}

/**
 * Validates and deduplicates one object's tag list, optionally reusing catalog spelling.
 * @param {unknown} value Untrusted array of tag names.
 * @param {Map<string,string>=} known Existing display names indexed by comparison key.
 * @return {string[]} Unique normalized display names in input order.
 * @throws {Error} For malformed lists or invalid names.
 */
export function normalizeTags(value, known = new Map()) {
  if (!Array.isArray(value) || value.length > TAG_LIMIT) throw Error('Invalid tag list');
  const seen = new Set();
  const tags = [];
  for (const item of value) {
    const name = normalizeTagName(item);
    const key = tagKey(name);
    if (seen.has(key)) continue;
    seen.add(key);
    tags.push(known.get(key) || name);
  }
  return tags;
}

/**
 * Derives a catalog including usage counts from the actual collection records.
 * @param {{bottlings: Array<{tags?: string[], bottles?: Array<{tags?: string[]}>}>}} collection Inventory data.
 * @return {Array<{name:string, bottlings:number, bottles:number}>} Unique labels, sorted alphabetically.
 */
export function collectionTags(collection) {
  /** @type {Map<string,{name:string,bottlings:number,bottles:number}>} */
  const result = new Map();
  /**
   * Counts labels once per record at the supplied level.
   * @param {string[]} names Labels of a single record.
   * @param {'bottlings'|'bottles'} kind Level owning the labels.
   */
  function count(names, kind) {
    const seen = new Set();
    for (const name of names) {
      const key = tagKey(name);
      if (seen.has(key)) continue;
      seen.add(key);
      if (!result.has(key)) result.set(key, {name, bottlings: 0, bottles: 0});
      result.get(key)[kind]++;
    }
  }
  for (const bottling of collection.bottlings) {
    count(bottling.tags || [], 'bottlings');
    for (const bottle of bottling.bottles || []) count(bottle.tags || [], 'bottles');
  }
  return [...result.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Combines release and physical tags without losing the origin of each label.
 * @param {{tags?: string[], bottles?: Array<{tags?:string[]}>}} bottling Release record.
 * @param {{tags?:string[]}|null=} bottle Specific physical record; null aggregates the release.
 * @return {Array<{name:string, bottling:boolean, bottle:boolean}>} Deduplicated display labels.
 */
export function entryTags(bottling, bottle = null) {
  /** @type {Map<string,{name:string,bottling:boolean,bottle:boolean}>} */
  const tags = new Map();
  for (const name of bottling.tags || []) tags.set(tagKey(name), {name, bottling: true, bottle: false});
  for (const record of bottle ? [bottle] : bottling.bottles || []) {
    for (const name of record.tags || []) {
      const key = tagKey(name);
      if (tags.has(key)) tags.get(key).bottle = true;
      else tags.set(key, {name, bottling: false, bottle: true});
    }
  }
  return [...tags.values()];
}

/**
 * Evaluates tag criteria against a release and at most one physical record.
 * @param {{tags?:string[]}} bottling Release record.
 * @param {{tags?:string[]}|null} bottle Physical record, or null for release-only matching.
 * @param {string[]} selected Requested labels.
 * @param {string} match All or any selected labels.
 * @param {string} scope Release, bottle or both levels.
 * @param {boolean} without Require an empty tag set in the chosen scope.
 * @return {boolean} Whether this candidate satisfies the tag filter.
 */
export function matchesTags(bottling, bottle, selected, match, scope, without) {
  const names = new Set([
    ...(scope === 'bottle' ? [] : bottling.tags || []),
    ...(scope === 'bottling' ? [] : bottle?.tags || []),
  ].map(tagKey));
  if (without) return names.size === 0;
  if (!selected.length) return true;
  return match === 'any' ? selected.some(name => names.has(tagKey(name))) : selected.every(name => names.has(tagKey(name)));
}
