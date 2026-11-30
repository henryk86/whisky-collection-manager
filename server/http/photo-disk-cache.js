import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {ensurePrivateCacheDirectory} from '../storage/derived-cache.js';
import {imageSignatureMatches} from '../storage/photos.js';

/**
 * Private, disposable LRU cache for reproducible WebP derivatives. The caller
 * supplies a content-addressed key; source images are never modified. Writes
 * are serialized and atomically published; disk failures are optional-cache failures.
 * @param {string} directory Private cache directory.
 * @param {{maxBytes?: number, maxEntries?: number}=} limits Disk capacity limits.
 * @return {{get: (key: string) => Promise<Buffer|null>, put: (key: string, bytes: Buffer) => Promise<void>}} Cache operations.
 */
export function createPhotoDiskCache(directory, {maxBytes = 512 * 1024 * 1024, maxEntries = 8192} = {}) {
  /** @type {Map<string, {size: number, used: number}>} */
  const entries = new Map();
  let total = 0;
  /** @type {Promise<void>|undefined} */
  let initialized;
  let writes = Promise.resolve();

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
  }

  /**
   * Reads persisted LRU metadata once and discards interrupted cache writes.
   * @return {Promise<void>} Cache initialization.
   */
  async function initialize() {
    ensurePrivateCacheDirectory(directory);
    for (const entry of await fs.readdir(directory, {withFileTypes: true})) {
      const file = path.join(directory, entry.name);
      if (entry.isFile() && /^\.tmp-[a-f0-9-]+$/.test(entry.name)) {await fs.rm(file, {force: true}); continue;}
      if (!entry.isFile() || !/^[a-f0-9]{64}\.webp$/.test(entry.name)) continue;
      const stat = await fs.lstat(file);
      entries.set(entry.name.slice(0, -5), {size: stat.size, used: stat.mtimeMs});
      total += stat.size;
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
   * Reads a derivative and persists its last-use timestamp for restart-safe eviction.
   * @param {string} key SHA-256 content/recipe key.
   * @return {Promise<Buffer|null>} Valid cached WebP or a cache miss.
   */
  async function get(key) {
    if (!/^[a-f0-9]{64}$/.test(key)) return null;
    try {
      await ready();
      const entry = entries.get(key);
      if (!entry || entry.size > 12 * 1024 * 1024) return null;
      const file = path.join(directory, `${key}.webp`);
      const stat = await fs.lstat(file);
      if (!stat.isFile() || stat.size !== entry.size) return null;
      const bytes = await fs.readFile(file);
      if (!imageSignatureMatches('webp', bytes)) return null;
      entry.used = Date.now();
      // Cache metadata is best effort; a concurrent eviction is harmless.
      await fs.utimes(file, new Date(), new Date()).catch(() => {});
      return bytes;
    } catch {return null;}
  }

  /**
   * Atomically publishes a bounded derivative and enforces the cache quota.
   * @param {string} key SHA-256 content/recipe key.
   * @param {Buffer} bytes Generated WebP bytes.
   * @return {Promise<void>} Completion of the optional disk-cache write.
   */
  async function put(key, bytes) {
    if (!/^[a-f0-9]{64}$/.test(key) || bytes.length > Math.min(maxBytes, 12 * 1024 * 1024) || !imageSignatureMatches('webp', bytes)) return;
    const task = writes.then(async () => {
      await ready();
      const file = path.join(directory, `${key}.webp`);
      const temporary = path.join(directory, `.tmp-${crypto.randomUUID()}`);
      try {
        await fs.writeFile(temporary, bytes, {flag: 'wx', mode: 0o600});
        await fs.rename(temporary, file);
        total -= entries.get(key)?.size || 0;
        entries.set(key, {size: bytes.length, used: Date.now()});
        total += bytes.length;
        await prune();
      } finally {await fs.rm(temporary, {force: true});}
    });
    writes = task.catch(() => {});
    await writes;
  }
  return {get, put};
}
