import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {execFile} from 'node:child_process';
import {imageSignatureMatches} from '../storage/photos.js';
import {readPhotoDisplayMaxSide} from '../storage/collection-store.js';
import {IMAGE_DIR, PHOTO_CACHE_DIR} from '../storage/paths.js';
import {createPhotoDiskCache} from './photo-disk-cache.js';
import {setTimeout as delay} from 'node:timers/promises';

const MAX_BYTES = 64 * 1024 * 1024;
const MAX_SOURCE = 20 * 1024 * 1024;
const MAX_PENDING = 24;
const disk = createPhotoDiskCache(PHOTO_CACHE_DIR);
// Bump whenever resizing, orientation, metadata or encoding semantics change.
const RECIPE = 'wcm-webp-v1-orient-strip-q82';
/** @type {Promise<string|null>|undefined} */
let converter;

/**
 * Probes a local ImageMagick executable for actual WebP encoding support.
 * @param {string} command Fixed executable name, never request input.
 * @return {Promise<boolean>} True when a tiny WebP image can be generated.
 */
function probe(command) {
  return new Promise(resolve => {
    execFile(command, ['-size', '1x1', 'xc:white', 'webp:-'], {encoding: 'buffer', timeout: 5000, maxBuffer: 65536, windowsHide: true}, (error, output) => {
      resolve(!error && imageSignatureMatches('webp', output));
    });
  });
}

/**
 * Detects the image infrastructure once per process; an unavailable encoder
 * does not spawn a failing child on every photo request.
 * @return {Promise<string|null>} Available converter command, or null.
 */
export function photoConverter() {
  if (!converter) converter = (async () => {
    for (const command of process.platform === 'win32' ? ['magick'] : ['magick', 'convert']) {
      if (await probe(command)) return command;
    }
    console.warn('Photo variants: ImageMagick with WebP support unavailable; serving source images on cache misses.');
    return null;
  })();
  return converter;
}
/** @type {Map<string, import('./build-assets.js').BuildAsset>} */
const cache = new Map();
/** @type {Map<string, Promise<import('./build-assets.js').BuildAsset|null>>} */
const pending = new Map();
let totalBytes = 0;
let active = 0;
/** @type {Array<() => void>} */
const queue = [];

/**
 * Converts a validated raster through a local, resource-limited process.
 * No user-controlled command, filename or delegate is passed to the decoder.
 * @param {Buffer} bytes Original raster bytes.
 * @param {string} extension Validated input format.
 * @param {number} side Maximum output side in pixels.
 * @return {Promise<Buffer|null>} WebP bytes, or null on unsupported input or missing converter.
 */
async function convert(bytes, extension, side) {
  const command = await photoConverter();
  if (!command) return null;
  return new Promise(resolve => {
    const format = extension === 'jpg' ? 'jpeg' : extension;
    const child = execFile(command, [
      '-limit', 'thread', '1', '-limit', 'memory', '64MiB', '-limit', 'map', '128MiB',
      '-limit', 'disk', '128MiB', '-limit', 'width', '12000', '-limit', 'height', '12000',
      '-limit', 'time', '12', `${format}:-[0]`, '-auto-orient', '-thumbnail', `${side}x${side}>`,
      '-strip', '-quality', '82', 'webp:-',
    ], {encoding: 'buffer', timeout: 15000, maxBuffer: 12 * 1024 * 1024, windowsHide: true}, (error, output) => {
      resolve(!error && imageSignatureMatches('webp', output) ? output : null);
    });
    child.stdin?.on('error', () => {});
    child.stdin?.end(bytes);
  });
}

/**
 * Returns a reproducible derivative using bounded memory and persistent disk caches. Concurrent requests
 * for the same source/settings share a conversion. Original files are never changed.
 * @param {string} file Canonical, authorized source filename.
 * @param {'display'|'thumb'} kind Requested display size.
 * @return {Promise<import('./build-assets.js').BuildAsset|null>} Derived photo or fallback signal.
 */
export async function getPhotoVariant(file, kind) {
  const stat = await fs.lstat(file);
  if (!stat.isFile()) return null;
  const extension = path.extname(file).slice(1).toLowerCase();
  if (stat.size > MAX_SOURCE || extension === 'gif') return null;
  const configured = readPhotoDisplayMaxSide();
  const side = kind === 'thumb' ? Math.min(480, configured) : configured;
  const key = JSON.stringify([file, stat.dev, stat.ino, stat.size, stat.mtimeMs, stat.ctimeMs, side]);
  const hit = cache.get(key);
  if (hit) {cache.delete(key); cache.set(key, hit); return hit;}
  if (pending.has(key)) return pending.get(key);
  if (pending.size >= MAX_PENDING) return null;
  /** @type {Promise<import('./build-assets.js').BuildAsset|null>} */
  const task = new Promise(resolve => {
    /** Runs one queued conversion, releasing the slot on every outcome. */
    const run = () => {
      active++;
      void (async () => {
        try {
          const bytes = await fs.readFile(file);
          if (bytes.length > MAX_SOURCE || !imageSignatureMatches(extension, bytes)) return resolve(null);
          const diskKey = crypto.createHash('sha256').update(`${RECIPE}:${extension}:${side}:`).update(bytes).digest('hex');
          let output = await disk.get(diskKey);
          if (!output) {
            output = await convert(bytes, extension, side);
            if (!output) return resolve(null);
            await disk.put(diskKey, output);
          }
          // Do not publish a derivative against a source which changed while decoding.
          const after = await fs.lstat(file);
          if (!after.isFile() || after.ino !== stat.ino || after.dev !== stat.dev || after.size !== stat.size || after.mtimeMs !== stat.mtimeMs || after.ctimeMs !== stat.ctimeMs) return resolve(null);
          const asset = {bytes: output, type: 'image/webp', etag: `"${crypto.createHash('sha256').update(output).digest('hex')}"`};
          while (cache.size && (totalBytes + output.length > MAX_BYTES || cache.size >= 512)) {
            const oldest = cache.keys().next().value;
            totalBytes -= cache.get(oldest).bytes.length;
            cache.delete(oldest);
          }
          cache.set(key, asset);
          totalBytes += output.length;
          resolve(asset);
        } catch {resolve(null);}
        finally {
          active--;
          pending.delete(key);
          queue.shift()?.();
        }
      })();
    };
    if (active < 2) run(); else queue.push(run);
  });
  pending.set(key, task);
  return task;
}

let warmTimer;
let warming = false;
let warmAll = false;
const warmOwners = new Set();

/**
 * Iterates regular image files without following aliases or loading the entire
 * inventory into memory. Each conversion yields to foreground work.
 * @param {string} directory Canonical image directory or descendant.
 * @return {Promise<void>} Completion of the low-priority traversal.
 */
async function warmDirectory(directory) {
  if (!(await fs.lstat(directory)).isDirectory()) return;
  const entries = await fs.opendir(directory);
  for await (const entry of entries) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) {await warmDirectory(file).catch(() => {}); continue;}
    if (!entry.isFile() || !/\.(?:jpg|jpeg|png|webp)$/i.test(entry.name)) continue;
    // Leave the foreground queue alone; use no more than one conversion slot.
    for (const kind of /** @type {const} */ (['thumb', 'display'])) {
      while (pending.size) await delay(250, undefined, {ref: false});
      await getPhotoVariant(file, kind).catch(() => null);
      await delay(50, undefined, {ref: false});
    }
  }
}

/**
 * Schedules a coalesced low-priority pass. A photo write only warms its owner;
 * startup, import, restore and a changed display limit request a full traversal.
 * @param {string=} owner Physical bottle or furniture identifier, or all images when omitted.
 */
export function schedulePhotoPrewarm(owner) {
  if (!owner) {warmAll = true; warmOwners.clear();}
  else if (!warmAll && /^[\w-]+$/.test(owner) && owner !== '.' && owner !== '..') warmOwners.add(owner);
  if (warming || warmTimer || (!warmAll && !warmOwners.size)) return;
  warmTimer = setTimeout(async () => {
    warmTimer = null;
    warming = true;
    const directories = warmAll ? [IMAGE_DIR] : [...warmOwners].map(id => path.join(IMAGE_DIR, id));
    warmAll = false;
    warmOwners.clear();
    try {
      if (await photoConverter()) for (const directory of directories) await warmDirectory(directory).catch(() => {});
    } finally {
      warming = false;
      if (warmAll || warmOwners.size) schedulePhotoPrewarm(warmAll ? undefined : warmOwners.values().next().value);
    }
  }, 2000);
  warmTimer.unref();
}
