import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {execFile} from 'node:child_process';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {imageSignatureMatches} from '../storage/photos.js';
import {displayPhotoPath} from '../../shared/photo-images.js';
import {readWarehouse, warehouseETag} from '../storage/warehouse-store.js';
import {read, readPhotoDisplayMaxSide, collectionETag} from '../storage/collection-store.js';
import {IMAGE_DIR, PHOTO_CACHE_DIR} from '../storage/paths.js';
import {createPhotoDiskCache} from './photo-disk-cache.js';
import {createPhotoWorkQueue} from './photo-work-queue.js';
import {setTimeout as delay} from 'node:timers/promises';

const MAX_BYTES = 64 * 1024 * 1024;
const MAX_SOURCE = 20 * 1024 * 1024;
const disk = createPhotoDiskCache(PHOTO_CACHE_DIR);
const require = createRequire(import.meta.url);
const CONVERTER = fileURLToPath(new URL('./photo-converter.js', import.meta.url));
/** @typedef {import('./build-assets.js').BuildAsset & {temporary?: boolean}} PhotoAsset */
/** @typedef {PhotoAsset|null|'busy'} PhotoResult */
/** @typedef {'display'|'thumb'} VariantKind */
/** @type {Promise<boolean>|undefined} */
let converter;

/**
 * Identifies the actual installed Sharp version, not a hardcoded release.
 * Reading package metadata never loads native code into the server process.
 * @return {string} Conversion recipe including decoder version.
 */
function recipe() {
  let version = 'unavailable';
  try {version = require('sharp/package.json').version;} catch {}
  return `wcm-webp-v2-sharp-${version}-orient-strip-q82`;
}
const RECIPE = recipe();

/**
 * Probes the bundled Node image decoder once per process. No system image
 * command or platform-specific executable lookup is required.
 * @return {Promise<boolean>} True when the installed decoder produces WebP.
 */
export function photoConverter() {
  if (!converter) converter = new Promise(resolve => {
    execFile(process.execPath, [CONVERTER, '--probe'], {encoding: 'buffer', timeout: 5000, maxBuffer: 65536, windowsHide: true}, (error, output) => {
      const available = !error && imageSignatureMatches('webp', output);
      if (!available) console.warn('Photo variants: bundled Sharp decoder unavailable; run npm ci with optional dependencies. Serving source images on cache misses.');
      resolve(available);
    });
  });
  return converter;
}
/** @type {Map<string, PhotoAsset>} */
const cache = new Map();
const queue = createPhotoWorkQueue();
let totalBytes = 0;
let admissionWaiters = 0;
let lookupActive = 0;

/**
 * Converts a validated raster through a local, resource-limited process.
 * @param {Buffer} bytes Original raster bytes.
 * @param {string} extension Validated input format.
 * @param {number} side Maximum output side in pixels.
 * @return {Promise<Buffer|null>} WebP bytes, or null on unsupported input or missing converter.
 */
async function convert(bytes, extension, side) {
  if (!(await photoConverter())) return null;
  return new Promise(resolve => {
    const format = extension === 'jpg' ? 'jpeg' : extension;
    const child = execFile(process.execPath, [CONVERTER, format, String(side)], {
      encoding: 'buffer', timeout: 15000, maxBuffer: 12 * 1024 * 1024, windowsHide: true,
    }, (error, output) => {
      resolve(!error && imageSignatureMatches('webp', output) ? output : null);
    });
    child.stdin?.on('error', () => {});
    child.stdin?.end(bytes);
  });
}

/**
 * Binds the cache lookup to a specific source file version. Nanosecond stat
 * metadata detects replacements even when byte size and mtime are restored.
 * @param {string} file Canonical authorized source path.
 * @param {import('node:fs').BigIntStats} stat Current regular source file metadata.
 * @param {number} side Output side in pixels.
 * @return {string} SHA-256 source identity and recipe digest.
 */
function sourceIdentity(file, stat, side) {
  return crypto.createHash('sha256').update(JSON.stringify([RECIPE, file, String(stat.dev), String(stat.ino), String(stat.size), String(stat.mtimeNs), String(stat.ctimeNs), side])).digest('hex');
}

/**
 * Confirms that the source identity still matches after asynchronous cache I/O.
 * @param {string} file Canonical authorized source path.
 * @param {number} side Requested variant size.
 * @param {string} identity Initial source identity digest.
 * @return {Promise<boolean>} True if this regular source version still exists.
 */
async function unchanged(file, side, identity) {
  try {
    const stat = await fs.lstat(file, {bigint: true});
    return stat.isFile() && sourceIdentity(file, stat, side) === identity;
  } catch {return false;}
}

/**
 * Publishes a bounded memory-cache entry and immutable response validator.
 * @param {string} identity Source version and recipe digest.
 * @param {Buffer} output Validated WebP bytes.
 * @param {boolean=} warm Background work must not evict foreground entries.
 * @return {PhotoAsset} Response descriptor.
 */
function assetFor(identity, output, warm = false) {
  const asset = {bytes: output, type: 'image/webp', etag: `"${crypto.createHash('sha256').update(output).digest('hex')}"`};
  if (warm) return asset;
  if (cache.has(identity)) totalBytes -= cache.get(identity).bytes.length;
  cache.delete(identity);
  while (cache.size && (totalBytes + output.length > MAX_BYTES || cache.size >= 512)) {
    const oldest = cache.keys().next().value;
    totalBytes -= cache.get(oldest).bytes.length;
    cache.delete(oldest);
  }
  cache.set(identity, asset);
  totalBytes += output.length;
  return asset;
}

/**
 * Touches an already resident derivative without copying its bytes.
 * @param {string} identity Source version and recipe digest.
 * @param {boolean=} touch Whether to update foreground LRU order.
 * @return {PhotoAsset|undefined} Current LRU entry, if present.
 */
function memoryHit(identity, touch = true) {
  const hit = cache.get(identity);
  if (hit && touch) {cache.delete(identity); cache.set(identity, hit);}
  return hit;
}

/**
 * Checks indexed variants when the conversion queue is saturated. A display
 * request may temporarily use an existing thumbnail, but never a larger
 * original merely because the decoder is busy. Limit extra disk readers.
 * @param {string} file Canonical authorized source path.
 * @param {import('node:fs').BigIntStats} stat Current file identity.
 * @param {number} side Requested size.
 * @param {number} thumb Thumbnail size.
 * @return {Promise<PhotoAsset|null>} Exact or smaller cached derivative.
 */
async function cachedUnderLoad(file, stat, side, thumb) {
  for (const size of new Set([side, thumb])) {
    const identity = sourceIdentity(file, stat, size);
    let asset = memoryHit(identity);
    if (!asset && lookupActive < 4) {
      lookupActive++;
      try {
        const output = await disk.getByIdentity(identity);
        if (output && await unchanged(file, size, identity)) asset = assetFor(identity, output);
      } finally {lookupActive--;}
    }
    if (asset && await unchanged(file, size, identity)) return size === side ? asset : {...asset, temporary: true};
  }
  return null;
}

/**
 * Returns a derivative, a genuine source-fallback signal, or a temporary
 * overload signal. Thumbnails get reserved admission slots and queue priority.
 * @param {string} file Canonical, authorized source filename.
 * @param {VariantKind} kind Requested display size.
 * @param {boolean=} warm Low-priority background preparation.
 * @return {Promise<PhotoResult>} Derived photo, unsupported source, or busy.
 */
export async function getPhotoVariant(file, kind, warm = false) {
  const stat = await fs.lstat(file, {bigint: true});
  if (!stat.isFile()) return null;
  const extension = path.extname(file).slice(1).toLowerCase();
  if (stat.size > BigInt(MAX_SOURCE) || !['jpg', 'jpeg', 'png', 'webp'].includes(extension)) return null;
  const configured = readPhotoDisplayMaxSide();
  const thumb = Math.min(480, configured);
  const side = kind === 'thumb' ? thumb : configured;
  const identity = sourceIdentity(file, stat, side);
  const hit = memoryHit(identity, !warm);
  if (hit) return hit;
  const previous = queue.get(identity);
  if (previous) return previous;
  if (warm && (!(await disk.hasWarmCapacity()) || queue.size)) return null;
  if (!queue.canAdmit(kind, warm)) {
    if (warm) return null;
    const cached = await cachedUnderLoad(file, stat, side, thumb);
    if (cached) return cached;
    // Brief bounded admission backpressure avoids visible failures for normal
    // bursts without growing a second unbounded queue of pending conversions.
    if (admissionWaiters >= 16) return 'busy';
    admissionWaiters++;
    try {
      for (let attempt = 0; attempt < 20 && !queue.canAdmit(kind); attempt++) {
        const existing = queue.get(identity);
        if (existing) return existing;
        await delay(100);
      }
    } finally {admissionWaiters--;}
    if (!queue.canAdmit(kind)) return 'busy';
    if (!await unchanged(file, side, identity)) return null;
  }
  const task = queue.enqueue(identity, kind, async () => {
    try {
      let output = await disk.getByIdentity(identity, !warm);
      if (!output) {
        if (warm && !await disk.hasWarmCapacity()) return null;
        const bytes = await fs.readFile(file);
        if (bytes.length > MAX_SOURCE || !imageSignatureMatches(extension, bytes) || !await unchanged(file, side, identity)) return null;
        const diskKey = crypto.createHash('sha256').update(`${RECIPE}:${extension}:${side}:`).update(bytes).digest('hex');
        output = await disk.get(diskKey, !warm);
        if (output) await disk.remember(identity, diskKey, !warm);
        else {
          output = await convert(bytes, extension, side);
          if (!output) return null;
          if (!await unchanged(file, side, identity)) return null;
          await disk.put(diskKey, output, {identity, evict: !warm});
        }
      }
      if (!await unchanged(file, side, identity)) return null;
      return assetFor(identity, output, warm);
    } catch {return null;}
  }, warm);
  return task || (warm ? null : 'busy');
}

let warmTimer;
/** @type {Promise<void>|null} */
let warmPass = null;
let warmPaused = false;
let warmAll = false;
const warmOwners = new Set();

/**
 * Selects currently displayed, referenced photos only; never scans orphan files.
 * @param {import('../../shared/types.js').Collection} collection Current collection.
 * @param {!Object} warehouse Current warehouse layout.
 * @param {Set<string>|null=} owners Optional restricted set of owner IDs.
 * @return {string[]} Unique relative image paths, restricted to their owner directory.
 */
export function referencedPhotoPaths(collection, warehouse, owners = null) {
  const records = [...collection.bottlings.flatMap(b => b.bottles), ...warehouse.rooms.flatMap(room => room.furniture)];
  const paths = new Set();
  for (const owner of records) {
    if (owners && !owners.has(owner.id)) continue;
    for (const photo of owner.photos || []) {
      const relative = displayPhotoPath(photo);
      if (/^images\/[\w-]+\/[\w.-]+\.(?:jpg|jpeg|png|webp)$/i.test(relative) && relative.split('/')[1] === owner.id) paths.add(relative);
    }
  }
  return [...paths];
}

/**
 * Warms only currently referenced image paths with the existing low priority quota.
 * @param {Set<string>|null} owners Owner filter or null for all.
 * @param {VariantKind} kind Requested variant.
 * @return {Promise<void>} Completion of bounded preparation.
 */
async function warmReferences(owners, kind) {
  let revision = `${collectionETag()}:${warehouseETag()}`;
  const initial = referencedPhotoPaths(read(), readWarehouse(), owners);
  let current = new Set(initial);
  for (const relative of initial) {
    if (warmPaused || !await disk.hasWarmCapacity()) break;
    while (!warmPaused && queue.size) await delay(250, undefined, {ref: false});
    if (warmPaused) break;
    const file = path.join(IMAGE_DIR, ...relative.split('/').slice(1));
    // Do not process a photo removed or superseded since the pass began.
    const next = `${collectionETag()}:${warehouseETag()}`;
    if (next !== revision) {
      revision = next;
      current = new Set(referencedPhotoPaths(read(), readWarehouse(), owners));
    }
    if (!current.has(relative) || !(await fs.lstat(path.dirname(file)).catch(() => null))?.isDirectory()) continue;
    if (warmPaused) break;
    await getPhotoVariant(file, kind, true).catch(() => null);
    await delay(50, undefined, {ref: false});
  }
}

/**
 * Schedules a coalesced low-priority pass. A photo write only warms its owner;
 * startup, import, restore and a changed display limit request a full traversal.
 * @param {string=} owner Physical bottle or furniture identifier, or all images when omitted.
 */
export function schedulePhotoPrewarm(owner) {
  if (warmPaused) return;
  if (!owner) {warmAll = true; warmOwners.clear();}
  else if (!warmAll && /^[\w-]+$/.test(owner) && owner !== '.' && owner !== '..') warmOwners.add(owner);
  if (warmPass || warmTimer || (!warmAll && !warmOwners.size)) return;
  warmTimer = setTimeout(() => {
    warmTimer = null;
    const owners = warmAll ? null : new Set(warmOwners);
    warmAll = false;
    warmOwners.clear();
    warmPass = (async () => {
      try {
        if (await photoConverter()) for (const kind of /** @type {const} */ (['thumb', 'display'])) {
          if (warmPaused) break;
          await warmReferences(owners, kind).catch(() => {});
        }
      } finally {
        warmPass = null;
        if (!warmPaused && (warmAll || warmOwners.size)) schedulePhotoPrewarm(warmAll ? undefined : warmOwners.values().next().value);
      }
    })();
  }, 2000);
  warmTimer.unref();
}

/**
 * Stops new background photo work and waits for the current pass to release
 * its source files before the restore renames the live storage directories.
 * The caller holds the exclusive restore gate so foreground reads are drained.
 * @return {Promise<void>} Completion of outstanding background reads and conversions.
 */
export async function pausePhotoPrewarm() {
  warmPaused = true;
  clearTimeout(warmTimer);
  warmTimer = null;
  warmAll = false;
  warmOwners.clear();
  await warmPass;
}

/**
 * Allows new background preparation after exclusive storage access ends.
 * The caller schedules a fresh pass only if the storage is safe to read.
 */
export function resumePhotoPrewarm() {
  warmPaused = false;
}
