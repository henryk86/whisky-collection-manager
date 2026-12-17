import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {backupJobError} from '../shared/backup-job-errors.js';

const MARKER_SUFFIX = '.complete.json';
const MAX_MARKER_BYTES = 4096;
/** @typedef {(args: string[], options?: {timeout?: number}) => Promise<string>} RemoteCommand */

/**
 * Computes a digest without allocating the archive in memory.
 * @param {string} file Local archive path.
 * @param {string=} algorithm Node hash algorithm.
 * @return {Promise<string>} Hexadecimal digest.
 */
async function archiveDigest(file, algorithm = 'sha256') {
  const hash = crypto.createHash(algorithm);
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

/**
 * Validates a completion marker against the exact archive name and size.
 * @param {string} text Untrusted remote marker content.
 * @param {string} filename Expected archive name.
 * @param {number} size Expected archive byte size.
 * @return {{version: number, filename: string, size: number, sha256: string}|null} Validated marker or null.
 */
export function parsePublicationMarker(text, filename, size) {
  if (Buffer.byteLength(text) > MAX_MARKER_BYTES || !Number.isSafeInteger(size) || size <= 0) return null;
  try {
    const marker = JSON.parse(text);
    if (marker?.version === 1 && marker.filename === filename && marker.size === size &&
      typeof marker.sha256 === 'string' && /^[a-f0-9]{64}$/.test(marker.sha256)) {
      return {version: 1, filename, size, sha256: marker.sha256};
    }
  } catch { /* Invalid markers are not publications. */ }
  return null;
}

/**
 * Parses Rclone metadata and fails closed if the response is not JSON.
 * @param {string} output Rclone stdout.
 * @return {*} Parsed metadata.
 */
function parseListing(output) {
  try {return JSON.parse(output);}
  catch {throw backupJobError('backup.errors.invalidRcloneListing');}
}

/**
 * Confirms size and a common content hash; when none is available, Rclone
 * streams the object back and computes SHA-256 without a second local file.
 * @param {RemoteCommand} command Rclone invocation.
 * @param {string} remoteFile Exact remote object path.
 * @param {string} file Local archive path.
 * @param {number} size Expected byte length.
 * @param {string} sha256 Local SHA-256 digest.
 * @param {boolean} requireDigest Whether a download fallback is required.
 * @return {Promise<void>} Resolves only when the requested checks succeed.
 */
async function verifyRemote(command, remoteFile, file, size, sha256, requireDigest) {
  const stat = parseListing(await command(['lsjson', '--stat', '--hash', remoteFile], {timeout: 120000}));
  if (!stat || stat.IsDir || stat.Size !== size) throw backupJobError('backup.errors.remoteVerificationFailed');
  for (const [name, algorithm, length] of /** @type {Array<[string, string, number]>} */ ([
    ['SHA-256', 'sha256', 64], ['SHA-1', 'sha1', 40], ['MD5', 'md5', 32],
  ])) {
    const digest = stat.Hashes?.[name];
    if (typeof digest !== 'string' || !new RegExp(`^[a-f0-9]{${length}}$`, 'i').test(digest)) continue;
    const expected = algorithm === 'sha256' ? sha256 : await archiveDigest(file, algorithm);
    if (digest.toLowerCase() !== expected) throw backupJobError('backup.errors.remoteVerificationFailed');
    return;
  }
  if (!requireDigest) return; // Verify content at the final name, avoiding two full downloads.
  const output = await command(['hashsum', 'sha256', remoteFile, '--download']);
  const match = output.trim().match(/^([a-f0-9]{64})[ \t]+[^\r\n]+$/i);
  if (!match || match[1].toLowerCase() !== sha256) throw backupJobError('backup.errors.remoteVerificationFailed');
}

/**
 * Publishes an already authenticated archive using a temporary remote object,
 * final verification and a read-back completion marker. No old object is removed.
 * @param {RemoteCommand} command Rclone invocation.
 * @param {string} repo Rclone remote directory (without Restic prefix).
 * @param {string} file Local verified archive.
 * @param {{check: () => void, command: RemoteCommand}=} cancellation Cancellable staging only, before final publication.
 * @return {Promise<void>} Publication confirmed by marker read-back.
 */
export async function publishRemoteZip(command, repo, file, cancellation) {
  const filename = path.basename(file);
  const remoteFile = `${repo}/${filename}`;
  const partial = `${remoteFile}.part`;
  const markerFile = `${file}${MARKER_SUFFIX}`;
  const size = fs.statSync(file).size;
  const sha256 = await archiveDigest(file);
  cancellation?.check();
  try {
    const stagingCommand = cancellation?.command || command;
    await stagingCommand(['copyto', file, partial, '--immutable']);
    await verifyRemote(stagingCommand, partial, file, size, sha256, false);
    cancellation?.check();
  } catch (error) {
    if (error.name === 'AbortError') {
      // The subprocess has stopped. Remove only this job's unpublished staging object.
      const listing = parseListing(await command(['lsjson', '--files-only', repo], {timeout: 120000}));
      if (!Array.isArray(listing)) throw backupJobError('backup.errors.invalidRcloneListing');
      if (listing.some(entry => entry.Name === `${filename}.part`)) {
        await command(['deletefile', partial], {timeout: 120000});
      }
    }
    throw error;
  }
  // From here, finish the verified publication and retention rather than
  // risking an unmarked final object or a partially applied retention policy.
  await command(['moveto', partial, remoteFile, '--immutable']);
  await verifyRemote(command, remoteFile, file, size, sha256, true);
  fs.writeFileSync(markerFile, JSON.stringify({version: 1, filename, size, sha256}), {flag: 'wx', mode: 0o600});
  await command(['copyto', markerFile, `${remoteFile}${MARKER_SUFFIX}`, '--immutable'], {timeout: 120000});
  const marker = parsePublicationMarker(await command(['cat', `${remoteFile}${MARKER_SUFFIX}`, '--count', String(MAX_MARKER_BYTES + 1)], {timeout: 120000}), filename, size);
  if (!marker || marker.sha256 !== sha256) throw backupJobError('backup.errors.remoteVerificationFailed');
}

/**
 * Enumerates only remote archives with a valid matching publication marker.
 * @param {RemoteCommand} command Rclone invocation.
 * @param {string} repo Rclone remote directory.
 * @param {RegExp} archivePattern Allowed archive basenames.
 * @return {Promise<Array<{name: string, size: number, publicationVersion: number, sha256: string}>>} Confirmed objects.
 */
export async function listPublishedRemoteZips(command, repo, archivePattern) {
  const listing = parseListing(await command(['lsjson', '--files-only', repo], {timeout: 120000}));
  if (!Array.isArray(listing)) throw backupJobError('backup.errors.invalidRcloneListing');
  /** @type {Map<string, {Name: string, Size: number}>} */
  const byName = new Map();
  for (const item of listing) {
    if (!item || item.IsDir || typeof item.Name !== 'string') continue;
    if (!archivePattern.test(item.Name) && !item.Name.endsWith(MARKER_SUFFIX)) continue;
    // Some remotes (e.g. Drive) allow duplicate names. A path would then
    // identify an ambiguous object and must never be used for retention.
    if (byName.has(item.Name)) throw backupJobError('backup.errors.invalidRcloneListing');
    byName.set(item.Name, item);
  }
  const result = [];
  for (const [name, entry] of byName) {
    if (!archivePattern.test(name)) continue;
    const markerName = `${name}${MARKER_SUFFIX}`;
    const descriptor = byName.get(markerName);
    if (!descriptor || !Number.isSafeInteger(descriptor.Size) || descriptor.Size <= 0 || descriptor.Size > MAX_MARKER_BYTES) continue;
    const text = await command(['cat', `${repo}/${markerName}`, '--count', String(MAX_MARKER_BYTES + 1)], {timeout: 120000});
    const marker = parsePublicationMarker(text, name, entry.Size);
    if (marker) result.push({name, size: marker.size, publicationVersion: marker.version, sha256: marker.sha256});
  }
  return result;
}

/**
 * Deletes an archive before its marker; failed archive deletion preserves the
 * marker and a failed marker deletion leaves only a harmless orphan.
 * @param {RemoteCommand} command Rclone invocation.
 * @param {string} repo Rclone remote directory.
 * @param {string} filename Validated published archive name.
 * @return {Promise<void>} Both objects removed.
 */
export async function deletePublishedRemoteZip(command, repo, filename) {
  await command(['deletefile', `${repo}/${filename}`], {timeout: 120000});
  await command(['deletefile', `${repo}/${filename}${MARKER_SUFFIX}`], {timeout: 120000});
}

/**
 * Verifies downloaded content against its publication marker before restore.
 * @param {string} file Downloaded local archive.
 * @param {{size: number, sha256: string}} entry Validated remote marker metadata.
 * @return {Promise<void>} Archive matches the published byte content.
 */
export async function verifyDownloadedRemoteZip(file, entry) {
  if (fs.statSync(file).size !== entry.size || await archiveDigest(file) !== entry.sha256) {
    throw backupJobError('backup.errors.remoteVerificationFailed');
  }
}
