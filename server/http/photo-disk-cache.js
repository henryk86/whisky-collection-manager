import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {ensurePrivateCacheDirectory} from '../storage/derived-cache.js';
import {imageSignatureMatches} from '../storage/photos.js';

const digestPattern = /^[a-f0-9]{64}$/;
/** @typedef {{size: number, used: number}} Entry */
/** @typedef {{identity?: string, evict?: boolean}} PutOptions */

/**
 * Private, disposable LRU cache for reproducible WebP derivatives. Content
 * digests identify blobs; bounded, atomic source-version references enable
 * a restart to find a derivative without reading its original. Background
 * writes reserve space for foreground requests and never evict their entries.
 * @param {string} directory Private cache directory.
 * @param {{maxBytes?: number, maxEntries?: number}=} limits Disk capacity limits.
 * @return {!Object} Bounded cache and source-version index operations.
 */
export function createPhotoDiskCache(directory, {maxBytes = 512 * 1024 * 1024, maxEntries = 8192} = {}) {
  /** @type {Map<string, Entry>} */
  const entries = new Map();
  /** @type {Map<string, {key: string, used: number}>} */
  const references = new Map();
  let total = 0;
  /** @type {Promise<void>|undefined} */
  let initialized;
  let writes = Promise.resolve();

  /**
   * Atomically publishes one cache-owned file. A partially written alias or
   * derivative is never visible to another request.
   * @param {string} file Destination within the private cache directory.
   * @param {Buffer|string} content Bytes or ASCII reference digest.
   * @return {Promise<void>} Completion of optional file publication.
   */
  async function publish(file, content) {
    const temporary = path.join(directory, `.tmp-${crypto.randomUUID()}`);
    try {
      await fs.writeFile(temporary, content, {flag: 'wx', mode: 0o600});
      await fs.rename(temporary, file);
    } finally {await fs.rm(temporary, {force: true});}
  }

  /**
   * Enforces the disk limits, deleting only owned cache files in LRU order.
   * @return {Promise<void>} Completion of bounded cache eviction.
   */
  async function prune() {
    while (entries.size > maxEntries || total > maxBytes) {
      const oldest = [...entries].reduce((a, b) => a[1].used <= b[1].used ? a : b);
      await fs.rm(path.join(directory, `${oldest[0]}.webp`), {force: true});
      entries.delete(oldest[0]);
      total -= oldest[1].size;
    }
    for (const [identity, entry] of references) {
      if (entries.has(entry.key)) continue;
      await fs.rm(path.join(directory, `${identity}.ref`), {force: true});
      references.delete(identity);
    }
    while (references.size > maxEntries) {
      const oldest = [...references].reduce((a, b) => a[1].used <= b[1].used ? a : b);
      await fs.rm(path.join(directory, `${oldest[0]}.ref`), {force: true});
      references.delete(oldest[0]);
    }
  }

  /**
   * Reads persisted LRU and source reference metadata once. Invalid reference
   * contents, symlinks and interrupted writes are not trusted as cache entries.
   * @return {Promise<void>} Cache initialization.
   */
  async function initialize() {
    ensurePrivateCacheDirectory(directory);
    for (const entry of await fs.readdir(directory, {withFileTypes: true})) {
      const file = path.join(directory, entry.name);
      if (entry.isFile() && /^\.tmp-[a-f0-9-]+$/.test(entry.name)) {await fs.rm(file, {force: true}); continue;}
      if (!entry.isFile() || !/^[a-f0-9]{64}\.(?:webp|ref)$/.test(entry.name)) continue;
      const stat = await fs.lstat(file);
      if (!stat.isFile()) continue;
      if (entry.name.endsWith('.webp')) {
        entries.set(entry.name.slice(0, -5), {size: stat.size, used: stat.mtimeMs});
        total += stat.size;
      } else {
        const key = stat.size === 64 ? await fs.readFile(file, 'ascii') : '';
        if (digestPattern.test(key)) references.set(entry.name.slice(0, -4), {key, used: stat.mtimeMs});
        else await fs.rm(file, {force: true});
      }
    }
    await prune();
  }

  /**
   * Starts cache initialization lazily, sharing it between readers and writers.
   * @return {Promise<void>} Completion of initialization.
   */
  function ready() {
    if (!initialized) initialized = initialize();
    return initialized;
  }

  /**
   * Reports whether prewarming has room, leaving at least 20 percent of the
   * byte and entry budgets for user requests. This is advisory; put checks
   * the quota again inside its serialized write.
   * @return {Promise<boolean>} True when a background miss may be generated.
   */
  async function hasWarmCapacity() {
    try {
      await ready();
      return total < maxBytes * .8 && entries.size < maxEntries * .8 && references.size < maxEntries * .8;
    } catch {return false;}
  }

  /**
   * Reads a derivative and persists its last-use timestamp for restart-safe eviction.
   * @param {string} key SHA-256 content/recipe key.
   * @param {boolean=} touch Whether to update foreground LRU order.
   * @return {Promise<Buffer|null>} Valid cached WebP or a cache miss.
   */
  async function get(key, touch = true) {
    if (!digestPattern.test(key)) return null;
    try {
      await ready();
      const entry = entries.get(key);
      if (!entry || entry.size > 12 * 1024 * 1024) return null;
      const file = path.join(directory, `${key}.webp`);
      const stat = await fs.lstat(file);
      if (!stat.isFile() || stat.size !== entry.size) return null;
      const bytes = await fs.readFile(file);
      if (!imageSignatureMatches('webp', bytes)) return null;
      if (touch) {
        entry.used = Date.now();
        await fs.utimes(file, new Date(), new Date()).catch(() => {});
      }
      return bytes;
    } catch {return null;}
  }

  /**
   * Uses a source-version alias to bypass original-image I/O and hashing.
   * @param {string} identity SHA-256 of source identity and conversion recipe.
   * @param {boolean=} touch Whether to update foreground LRU order.
   * @return {Promise<Buffer|null>} Previously generated derivative, if retained.
   */
  async function getByIdentity(identity, touch = true) {
    if (!digestPattern.test(identity)) return null;
    try {
      await ready();
      const entry = references.get(identity);
      if (!entry) return null;
      const bytes = await get(entry.key, touch);
      if (bytes && touch) {
        entry.used = Date.now();
        await fs.utimes(path.join(directory, `${identity}.ref`), new Date(), new Date()).catch(() => {});
      }
      return bytes;
    } catch {return null;}
  }

  /**
   * Stores a reference only to a currently retained blob. Called inside the
   * write queue so pruning cannot race its publication.
   * @param {string} identity Source version digest.
   * @param {string} key Existing derivative digest.
   * @param {boolean} evict Whether foreground LRU eviction is permitted.
   * @return {Promise<void>} Completion of reference publication.
   */
  async function writeReference(identity, key, evict) {
    if (!digestPattern.test(identity || '') || !entries.has(key)) return;
    if (!evict && !references.has(identity) && references.size + 1 > Math.floor(maxEntries * .8)) return;
    await publish(path.join(directory, `${identity}.ref`), key);
    references.set(identity, {key, used: Date.now()});
  }

  /**
   * Remembers a deduplicated derivative found by content hash.
   * @param {string} identity Source version digest.
   * @param {string} key Previously cached content digest.
   * @param {boolean=} evict Whether to allow reference eviction.
   * @return {Promise<void>} Completion of the optional index write.
   */
  async function remember(identity, key, evict = true) {
    const task = writes.then(async () => {
      await ready();
      await writeReference(identity, key, evict);
      await prune();
    });
    writes = task.catch(() => {});
    await writes;
  }

  /**
   * Atomically publishes a bounded derivative and optional source index.
   * Background writes never evict existing entries, including at the quota
   * boundary when a foreground conversion has just completed.
   * @param {string} key SHA-256 content/recipe key.
   * @param {Buffer} bytes Generated WebP bytes.
   * @param {PutOptions=} options Source identity and foreground eviction permission.
   * @return {Promise<void>} Completion of the optional disk-cache write.
   */
  async function put(key, bytes, {identity, evict = true} = {}) {
    if (!digestPattern.test(key) || bytes.length > Math.min(maxBytes, 12 * 1024 * 1024) || !imageSignatureMatches('webp', bytes)) return;
    const task = writes.then(async () => {
      await ready();
      const previous = entries.get(key);
      if (!evict && (total - (previous?.size || 0) + bytes.length > maxBytes * .8 || entries.size + (previous ? 0 : 1) > Math.floor(maxEntries * .8))) return;
      await publish(path.join(directory, `${key}.webp`), bytes);
      total -= previous?.size || 0;
      entries.set(key, {size: bytes.length, used: Date.now()});
      total += bytes.length;
      await writeReference(identity, key, evict);
      await prune();
    });
    writes = task.catch(() => {});
    await writes;
  }
  return {get, getByIdentity, remember, put, hasWarmCapacity};
}
