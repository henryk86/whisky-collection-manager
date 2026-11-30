import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {execFile} from 'node:child_process';
import {imageSignatureMatches} from '../storage/photos.js';
import {readPhotoDisplayMaxSide} from '../storage/collection-store.js';

const MAX_BYTES = 64 * 1024 * 1024;
const MAX_SOURCE = 20 * 1024 * 1024;
const MAX_PENDING = 24;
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
function convert(bytes, extension, side) {
  return new Promise(resolve => {
    const command = process.platform === 'win32' ? 'magick' : 'convert';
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
 * Returns a reproducible, bounded in-memory derivative. Concurrent requests
 * for the same source/settings share a conversion. Original files are never changed.
 * @param {string} file Canonical, authorized source filename.
 * @param {'display'|'thumb'} kind Requested display size.
 * @return {Promise<import('./build-assets.js').BuildAsset|null>} Derived photo or fallback signal.
 */
export async function getPhotoVariant(file, kind) {
  const stat = await fs.stat(file);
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
          const output = await convert(bytes, extension, side);
          if (!output) return resolve(null);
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
