import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {prepareCompression, sendContent} from './compression.js';
import {ensurePrivateCacheDirectory} from '../storage/derived-cache.js';

const MIME = {
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm',
  '.onnx': 'application/octet-stream',
};

/** @typedef {{bytes: Buffer, type: string, etag: string}} BuildAsset */
/** @typedef {{file: string, size: number, type: string, etag: string}} FileAsset */
/** @typedef {{source: string, snapshot: string, digest: string, size: number}} ManifestEntry */
/** @typedef {Record<string, ManifestEntry>} ManifestEntries */
const MANIFEST = 'manifest-v1.json';

/**
 * Identifies a regular local file, including its change time and inode. A
 * replaced or modified blob cannot retain its previous manifest identity just
 * by preserving its length and modification time.
 * @param {string} file Source or private snapshot path.
 * @return {string|null} Filesystem version fingerprint, or null on a miss.
 */
function fileIdentity(file) {
  try {
    const stat = fs.lstatSync(file, {bigint: true});
    if (!stat.isFile()) return null;
    return [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(':');
  } catch {return null;}
}

/**
 * Reads only a bounded, regular private manifest. A broken or obsolete
 * manifest is a cache miss, not a startup failure.
 * @param {string} directory Private build-cache directory.
 * @return {ManifestEntries} Prior validated metadata candidates.
 */
function readManifest(directory) {
  try {
    const file = path.join(directory, MANIFEST);
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.size > 4 * 1024 * 1024) return {};
    const manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
    return manifest.version === 1 && manifest.entries && typeof manifest.entries === 'object' && !Array.isArray(manifest.entries) ? manifest.entries : {};
  } catch {return {};}
}

/**
 * Reuses an immutable content-addressed blob only if both its source and its
 * snapshot have exactly the identities recorded after previous hashing.
 * @param {ManifestEntry|undefined} entry Previous manifest candidate.
 * @param {string} source Current source fingerprint including its path.
 * @param {string} directory Private cache directory.
 * @param {string} type Approved media type from the live allowlist.
 * @return {FileAsset|null} Verified unchanged asset or cache miss.
 */
function manifestAsset(entry, source, directory, type) {
  if (!entry || entry.source !== source || !/^[a-f0-9]{64}$/.test(entry.digest) || !Number.isSafeInteger(entry.size) || entry.size < 0) return null;
  const file = path.join(directory, `${entry.digest}.asset`);
  const identity = fileIdentity(file);
  if (!identity || identity !== entry.snapshot || fs.statSync(file).size !== entry.size) return null;
  return {file, size: entry.size, type, etag: `"${entry.digest}"`};
}

/**
 * Publishes the manifest only after every asset has been captured. A failed
 * optional metadata write leaves the already verified build usable.
 * @param {string} directory Private build-cache directory.
 * @param {ManifestEntries} entries Complete current source/snapshot index.
 */
function writeManifest(directory, entries) {
  const temporary = path.join(directory, `.tmp-${crypto.randomUUID()}`);
  try {
    fs.writeFileSync(temporary, JSON.stringify({version: 1, entries}), {flag: 'wx', mode: 0o600});
    fs.renameSync(temporary, path.join(directory, MANIFEST));
  } catch (error) {
    console.warn('Build manifest could not be cached:', error.code || error.message);
  } finally {fs.rmSync(temporary, {force: true});}
}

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
 * serves live source files; unrecognized or changed blobs are rehashed.
 * @param {string} file Approved original asset path.
 * @param {string} directory Private build-cache directory.
 * @param {string} type Response media type.
 * @param {boolean} compactJson Whether to serialize a first-party locale JSON without formatting whitespace.
 * @return {FileAsset} Frozen file descriptor and validator.
 */
function snapshotFile(file, directory, type, compactJson) {
  const temporary = path.join(directory, `.tmp-${crypto.randomUUID()}`);
  try {
    if (compactJson) {
      fs.writeFileSync(temporary, JSON.stringify(JSON.parse(fs.readFileSync(file, 'utf8'))), {flag: 'wx', mode: 0o600});
    } else fs.copyFileSync(file, temporary, fs.constants.COPYFILE_EXCL);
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
 * @return {{prefix: string, assets: Map<string, FileAsset>, index: BuildAsset, stats: {reused: number, captured: number, durationMs: number}}} Frozen per-process asset snapshot and startup diagnostics.
 */
export function createBuildAssets(web, shared, sharedFiles, vendorFiles, allowed, directory) {
  const started = performance.now();
  ensurePrivateCacheDirectory(directory);
  const previous = readManifest(directory);
  /** @type {ManifestEntries} */
  const next = Object.create(null);
  let reused = 0;
  let captured = 0;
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
    const identity = fileIdentity(file);
    if (!identity) return;
    const compactJson = name.startsWith('public/locales/') && type.startsWith('application/json');
    // Include the representation policy in the manifest identity so upgrades
    // cannot reuse the old, formatted locale snapshots for unchanged sources.
    const source = `${file}\0${identity}${compactJson ? '\0compact-json-v1' : ''}`;
    let asset = manifestAsset(Object.hasOwn(previous, name) ? previous[name] : undefined, source, directory, type);
    if (asset) reused++;
    else {
      asset = snapshotFile(file, directory, type, compactJson);
      captured++;
    }
    // Never associate bytes with a source edited while the snapshot was copied.
    if (fileIdentity(file) !== identity) throw Error(`Build asset changed during startup: ${name}`);
    const snapshot = fileIdentity(asset.file);
    if (!snapshot) throw Error(`Build snapshot missing: ${name}`);
    next[name] = {source, snapshot, digest: asset.etag.slice(1, -1), size: asset.size};
    assets.set(name, asset);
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
  // PDF generators resolve their original branding through immutable build URLs.
  for (const name of ['logo.svg', 'app-icon.svg']) add(`public/assets/${name}`, path.join(web, 'assets', name));
  for (const name of sharedFiles) add(`shared/${name}`, path.join(shared, name));
  for (const [name, file] of Object.entries(vendorFiles)) add(name.slice(1), file);
  const digest = crypto.createHash('sha256');
  for (const [name, asset] of [...assets].sort(([a], [b]) => a.localeCompare(b, 'en'))) digest.update(`${name}\0${asset.etag}\0`);
  const prefix = `/build/${digest.digest('hex')}/`;
  const source = assets.get('public/index.html');
  if (!source) throw Error('Missing application entry point');
  const live = new Set([...assets.values()].map(asset => asset.file));
  assets.delete('public/index.html');
  const imports = Object.fromEntries(Object.keys(vendorFiles).filter(name => name.includes('three')).map(name => [name, prefix + name.slice(1)]));
  imports.three = prefix + 'vendor/three.module.js';
  const html = fs.readFileSync(source.file, 'utf8')
    .replace('href="/style.css"', `href="${prefix}public/style.css"`)
    .replace('src="/app.js"', `src="${prefix}public/app.js"`)
    .replace('{"imports":{"three":"/vendor/three.module.js"}}', JSON.stringify({imports}));
  const bytes = Buffer.from(html);
  const index = {bytes, type: source.type, etag: `"${crypto.createHash('sha256').update(bytes).digest('hex')}"`};
  writeManifest(directory, next);
  pruneBuildCache(directory, live);
  return {prefix, assets, index, stats: {reused, captured, durationMs: Math.round(performance.now() - started)}};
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
  const size = 'file' in asset ? asset.size : asset.bytes.length;
  const coding = prepareCompression(req, res, headers, size);
  const validator = req.headers?.['if-none-match'];
  if (typeof validator === 'string' && (validator.trim() === '*' || validator.split(',').some(value => value.trim().replace(/^W\//, '') === headers.ETag.replace(/^W\//, '')))) {
    res.writeHead(304, headers);
    res.end();
    return;
  }
  return sendContent(res, {...headers, 'Content-Length': size}, 'file' in asset ? fs.createReadStream(asset.file) : asset.bytes, coding);
}
