import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {pipeline} from 'node:stream/promises';
import {ensurePrivateCacheDirectory} from '../storage/derived-cache.js';

const MIME = {
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.wasm': 'application/wasm',
  '.onnx': 'application/octet-stream',
};

/** @typedef {{bytes: Buffer, type: string, etag: string}} BuildAsset */
/** @typedef {{file: string, size: number, type: string, etag: string}} FileAsset */

/**
 * Hashes a local snapshot with a fixed memory budget, including large AI models.
 * @param {string} file Path of the regular snapshot file.
 * @return {string} SHA-256 digest of the bytes that will be served.
 */
function hashFile(file) {
  const digest = crypto.createHash('sha256');
  const fd = fs.openSync(file, 'r');
  const chunk = Buffer.allocUnsafe(64 * 1024);
  try {
    let read;
    while ((read = fs.readSync(fd, chunk, 0, chunk.length, null)) > 0) digest.update(chunk.subarray(0, read));
    return digest.digest('hex');
  } finally {fs.closeSync(fd);}
}

/**
 * Copies a resource into a content-addressed, atomic disk snapshot. Never
 * serves live source files or trusts an existing blob without checking bytes.
 * @param {string} file Approved original asset path.
 * @param {string} directory Private build-cache directory.
 * @param {string} type Response media type.
 * @return {FileAsset} Frozen file descriptor and validator.
 */
function snapshotFile(file, directory, type) {
  const temporary = path.join(directory, `.tmp-${crypto.randomUUID()}`);
  try {
    fs.copyFileSync(file, temporary, fs.constants.COPYFILE_EXCL);
    const digest = hashFile(temporary);
    const target = path.join(directory, `${digest}.asset`);
    const size = fs.statSync(temporary).size;
    if (fs.existsSync(target) && fs.lstatSync(target).isFile() && fs.statSync(target).size === size && hashFile(target) === digest) {
      fs.unlinkSync(temporary);
    } else fs.renameSync(temporary, target);
    return {file: target, size, type, etag: `"${digest}"`};
  } finally {fs.rmSync(temporary, {force: true});}
}

/**
 * Removes obsolete, reproducible blobs when initializing the sole server for
 * a data directory. Unrecognized files and symlinks are never traversed.
 * @param {string} directory Private build-cache directory.
 * @param {Set<string>} live Paths retained by the current build manifest.
 */
function pruneBuildCache(directory, live) {
  for (const entry of fs.readdirSync(directory, {withFileTypes: true})) {
    const file = path.join(directory, entry.name);
    if (entry.isFile() && (/^[a-f0-9]{64}\.asset$/.test(entry.name) || /^\.tmp-[a-f0-9-]+$/.test(entry.name)) && !live.has(file)) fs.rmSync(file, {force: true});
  }
}

/**
 * Captures an immutable resource set for a running server. The URL namespace
 * changes with actual bytes, not a release number or filesystem timestamp.
 * Relative ES module imports keep public/ and shared/ within the same build.
 * Assets are copied to a private, content-addressed disk cache so editing a
 * checkout cannot change immutable bytes, and large vendor files do not use heap memory.
 * @param {string} web Public source directory.
 * @param {string} shared Browser-safe shared source directory.
 * @param {Set<string>} sharedFiles Explicit browser-safe shared filenames.
 * @param {Record<string,string>} vendorFiles Explicit node_modules vendor paths keyed by their HTTP path.
 * @param {(file: string) => boolean} allowed Rejects private locations and aliases.
 * @param {string} directory Private disk cache for reproducible build assets.
 * @return {{prefix: string, assets: Map<string, FileAsset>, index: BuildAsset}} Frozen per-process asset snapshot.
 */
export function createBuildAssets(web, shared, sharedFiles, vendorFiles, allowed, directory) {
  ensurePrivateCacheDirectory(directory);
  /** @type {Map<string, FileAsset>} */
  const assets = new Map();
  /**
   * Reads a regular, allowed build resource and computes its content validator.
   * @param {string} name Virtual path within the build.
   * @param {string} file Local file path selected by the allowlist.
   */
  function add(name, file) {
    if (!fs.existsSync(file) || !fs.lstatSync(file).isFile() || !allowed(file)) return;
    const type = MIME[path.extname(file)];
    if (!type) return;
    assets.set(name, snapshotFile(file, directory, type));
  }

  /**
   * Walks only first-party resource directories, without following symlinks.
   * @param {string} directory Local directory.
   * @param {string} name Relative virtual directory.
   */
  function walk(directory, name) {
    if (!fs.existsSync(directory) || !fs.lstatSync(directory).isDirectory() || !allowed(directory)) return;
    for (const entry of fs.readdirSync(directory, {withFileTypes: true})) {
      const file = path.join(directory, entry.name);
      const relative = `${name}/${entry.name}`;
      if (entry.isDirectory()) walk(file, relative);
      else if (entry.isFile()) add(relative, file);
    }
  }
  for (const name of ['js', 'styles', 'templates', 'locales']) walk(path.join(web, name), `public/${name}`);
  for (const name of ['app.js', 'style.css', 'index.html', 'ai/vendor/ort.wasm.min.mjs', 'ai/vendor/ort-wasm-simd-threaded.mjs', 'ai/vendor/ort-wasm-simd-threaded.wasm', 'ai/models/u2netp.onnx']) add(`public/${name}`, path.join(web, name));
  for (const name of sharedFiles) add(`shared/${name}`, path.join(shared, name));
  for (const [name, file] of Object.entries(vendorFiles)) add(name.slice(1), file);
  const digest = crypto.createHash('sha256');
  for (const [name, asset] of [...assets].sort(([a], [b]) => a.localeCompare(b, 'en'))) digest.update(`${name}\0${asset.etag}\0`);
  const prefix = `/build/${digest.digest('hex')}/`;
  const source = assets.get('public/index.html');
  if (!source) throw Error('Missing application entry point');
  assets.delete('public/index.html');
  const imports = Object.fromEntries(Object.keys(vendorFiles).filter(name => name.includes('three')).map(name => [name, prefix + name.slice(1)]));
  imports.three = prefix + 'vendor/three.module.js';
  const html = fs.readFileSync(source.file, 'utf8')
    .replace('href="/style.css"', `href="${prefix}public/style.css"`)
    .replace('src="/app.js"', `src="${prefix}public/app.js"`)
    .replace('{"imports":{"three":"/vendor/three.module.js"}}', JSON.stringify({imports}));
  const bytes = Buffer.from(html);
  const index = {bytes, type: source.type, etag: `"${crypto.createHash('sha256').update(bytes).digest('hex')}"`};
  pruneBuildCache(directory, new Set([...assets.values()].map(asset => asset.file)));
  return {prefix, assets, index};
}

/**
 * Sends a snapshotted public resource with a content-based validator.
 * @param {!Object} req HTTP request.
 * @param {!Object} res HTTP response.
 * @param {BuildAsset|FileAsset} asset Immutable file or small in-memory response.
 * @param {string} cacheControl Cache policy of the resource URL.
 * @param {!Object=} extra Additional response headers (e.g. CSP on the entry point).
 * @return {Promise<void>} Streaming completion when serving a file asset.
 */
export async function sendBuildAsset(req, res, asset, cacheControl, extra = {}) {
  const headers = {'Content-Type': asset.type, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': cacheControl, ETag: asset.etag, ...extra};
  const validator = req.headers?.['if-none-match'];
  if (typeof validator === 'string' && (validator.trim() === '*' || validator.split(',').some(value => value.trim().replace(/^W\//, '') === asset.etag))) {
    res.writeHead(304, headers);
    res.end();
    return;
  }
  if ('file' in asset) {
    res.writeHead(200, {...headers, 'Content-Length': asset.size});
    await pipeline(fs.createReadStream(asset.file), res);
    return;
  }
  res.writeHead(200, {...headers, 'Content-Length': asset.bytes.length});
  res.end(asset.bytes);
}
