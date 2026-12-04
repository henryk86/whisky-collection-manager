import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {execFile} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {ROOT, IMAGE_DIR, PHOTO_CACHE_DIR} from '../storage/paths.js';
import {ensurePrivateCacheDirectory} from '../storage/derived-cache.js';
import {writeDurableFile} from '../../shared/durable-files.js';
import {createPhotoWorkQueue} from './photo-work-queue.js';
import {photoConverter} from './photo-variants.js';

const converter = fileURLToPath(new URL('./photo-converter.js', import.meta.url));
const side = 256;
const maxEntries = 8192;
const cacheFile = path.join(PHOTO_CACHE_DIR, 'warehouse-contours-v1.json');
/** @typedef {import('../../shared/warehouse-bottle-contour.js').BottleSilhouette & {pixels: number}} Contour */
/** @type {Map<string, Contour>} */
const cache = new Map();
/** @type {ReturnType<typeof createPhotoWorkQueue<Contour|null>>} */
const queue = createPhotoWorkQueue({concurrency: 2, maxPending: 24});
/** @type {Promise<void>|undefined} */
let initialized;
let dirty = false;

/**
 * Validates cached and decoded contour statistics before use in geometry.
 * @param {*} value Untrusted derived JSON.
 * @return {value is Contour} True for finite, bounded measurements.
 */
function valid(value) {
  return Boolean(value && ['left', 'top', 'width', 'height', 'volume', 'transparent', 'pixels'].every(key =>
    Number.isFinite(value[key]) && value[key] >= 0) && value.width > 0 && value.height > 0 &&
    value.width <= side && value.height <= side && value.volume > 0 && value.volume <= side ** 3 &&
    value.pixels <= side ** 2 && value.pixels >= value.width * value.height && value.transparent <= value.pixels);
}

/** Loads the bounded disposable index once; invalid cache files are ignored. */
async function initialize() {
  try {
    ensurePrivateCacheDirectory(PHOTO_CACHE_DIR);
    const stat = await fs.lstat(cacheFile);
    if (!stat.isFile() || stat.size > 2 * 1024 * 1024) return;
    for (const [key, value] of Object.entries(JSON.parse(await fs.readFile(cacheFile, 'utf8'))).slice(-maxEntries)) {
      if (/^[a-f0-9]{64}$/.test(key) && valid(value)) cache.set(key, value);
    }
  } catch {}
}

/** Publishes a small restart-safe derived index; a failure never affects stored photos. */
function persist() {
  if (!dirty) return;
  try {
    ensurePrivateCacheDirectory(PHOTO_CACHE_DIR);
    writeDurableFile(cacheFile, JSON.stringify(Object.fromEntries(cache)));
    dirty = false;
  } catch {}
}

/**
 * Checks a canonical image location without following aliases outside images.
 * @param {string} base Authorized image directory.
 * @param {string} file Candidate path.
 * @return {boolean} True for a descendant.
 */
function inside(base, file) {
  const relative = path.relative(base, file);
  return Boolean(relative && relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
}

/**
 * Analyses one source in the existing isolated and time-limited image decoder.
 * @param {string} filename Authorized source file.
 * @param {string} format Expected image format.
 * @return {Promise<Contour|null>} Derived statistics or a decoder failure.
 */
async function decode(filename, format) {
  if (!(await photoConverter())) return null;
  const bytes = await fs.readFile(filename);
  if (bytes.length > 20 * 1024 * 1024) return null;
  return new Promise(resolve => {
    const child = execFile(process.execPath, [converter, format, String(side), '--contour'], {
      encoding: 'utf8', timeout: 15000, maxBuffer: 4096, windowsHide: true,
    }, (error, output) => {
      try {
        const value = !error && JSON.parse(output);
        resolve(valid(value) ? value : null);
      } catch {resolve(null);}
    });
    child.stdin?.on('error', () => {});
    child.stdin?.end(bytes);
  });
}

/**
 * Looks up a referenced image by its real file version; restored or edited files
 * cannot reuse metadata belonging to a different source version.
 * @param {{path: string, requireAlpha: boolean}} candidate Projected photo candidate.
 * @return {Promise<Contour|null>} Cached or newly measured silhouette.
 */
async function contour(candidate) {
  try {
    const file = path.resolve(ROOT, candidate.path);
    if (!inside(IMAGE_DIR, file)) return null;
    const canonical = await fs.realpath(file);
    if (!inside(await fs.realpath(IMAGE_DIR), canonical)) return null;
    const stat = await fs.lstat(canonical, {bigint: true});
    const format = path.extname(canonical).slice(1).toLowerCase();
    if (!stat.isFile() || stat.size > 20n * 1024n * 1024n || !['png', 'webp'].includes(format)) return null;
    const key = crypto.createHash('sha256').update(JSON.stringify([canonical, String(stat.dev), String(stat.ino),
      String(stat.size), String(stat.mtimeNs), String(stat.ctimeNs)])).digest('hex');
    let value = cache.get(key);
    if (value) {cache.delete(key); cache.set(key, value);}
    else {
      const task = queue.enqueue(key, 'thumb', async () => {
        const result = await decode(canonical, format);
        if (result) {
          cache.set(key, result);
          while (cache.size > maxEntries) cache.delete(cache.keys().next().value);
          dirty = true;
        }
        return result;
      });
      value = task ? await task : null;
    }
    return value && (!candidate.requireAlpha || value.transparent >= value.pixels * 0.01) ? value : null;
  } catch {return null;}
}

/**
 * Measures only the requested room's assigned bottles, with two bounded workers.
 * Duplicate sources share the same cache and decoder queue across requests.
 * @param {Array<{id: string, cutoutPhotoCandidates: Array<{path: string, requireAlpha: boolean}>}>} bottles Assigned bottle projections.
 * @param {() => boolean=} cancelled Whether the requesting scene has disconnected.
 * @return {Promise<Record<string, Contour>>} Compact measurements by bottle identifier.
 */
export async function warehouseContours(bottles, cancelled = () => false) {
  if (!initialized) initialized = initialize();
  await initialized;
  /** @type {Record<string, Contour>} */
  const result = Object.create(null);
  let cursor = 0;
  /** Processes one candidate chain at a time without allocating an unbounded queue. */
  async function worker() {
    while (!cancelled() && cursor < bottles.length) {
      const bottle = bottles[cursor++];
      for (const candidate of bottle.cutoutPhotoCandidates || []) {
        if (cancelled()) break;
        const measured = await contour(candidate);
        if (measured) {result[bottle.id] = measured; break;}
      }
    }
  }
  await Promise.all([worker(), worker()]);
  persist();
  return result;
}
