/** Temporary, administrator-authorized manual backup jobs. */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {Worker} from 'node:worker_threads';
import {BACKUP_DIR, DATA_DIR, IMAGE_DIR, DOCUMENT_DIR} from '../storage/paths.js';
import {read} from '../storage/collection-store.js';
import {loadCollectionFiles} from '../storage/collection-files.js';
import {authorizeAdmin} from './backups.js';
import {authorizeBackupAdministrator} from './auth.js';
import {readBackupPassword} from '../../shared/backup-password.js';
import {fail} from '../domain/errors.js';
import {fileAttachment, resolveByteRange} from '../http/response.js';
import {requireBackupSpace} from '../../shared/backup-zip.js';

const EXPIRY_MS = 15 * 60 * 1000;
const TICKET_EXPIRY_MS = 60 * 1000;
const WORKER_STALL_MS = 10 * 60 * 1000;
/** @typedef {{id: string, requestId?: string, directory: string, filename: string, destination: string, state: 'preparing'|'ready'|'failed'|'downloading'|'complete'|'cancelled', worker?: Worker, cancelling?: boolean, size?: number, progress?: {phase: string, processed: number, total: number}, failure?: string, redeemed?: boolean, ticket?: string, ticketExpires?: number, ticketOwner?: string|null, resumeExpires?: number, interrupted?: boolean, timer?: ReturnType<typeof setTimeout>}} ManualJob */
/** @type {ManualJob|null} */
let current = null;

/** Removes only private temporary manual-backup directories left by a previous process. */
export function cleanManualBackups() {
  for (const name of fs.readdirSync(BACKUP_DIR)) {
    if (/^\.manual-backup-[a-f0-9-]{36}$/.test(name)) fs.rmSync(path.join(BACKUP_DIR, name), {recursive: true, force: true});
  }
}

/**
 * Removes temporary snapshot/archive data and releases the active slot.
 * @param {ManualJob} job Job being discarded.
 */
function discard(job) {
  clearTimeout(job.timer);
  if (current === job) current = null;
  try {fs.rmSync(job.directory, {recursive: true, force: true});}
  catch (error) {console.error('Manual backup cleanup failed', error);}
}

/**
 * Expires a finished job even when the browser has closed or stopped polling.
 * @param {ManualJob} job Completed job.
 */
function expire(job) {
  clearTimeout(job.timer);
  job.timer = setTimeout(() => discard(job), job.resumeExpires === undefined ? EXPIRY_MS : Math.max(0, job.resumeExpires - Date.now()));
  job.timer.unref();
}

/**
 * Freezes application-managed media without copying gigabytes on the HTTP thread.
 * Media is published atomically by writeDurableFile, never edited in place.
 * Links keep the old inode alive even if the application replaces or deletes it.
 * @param {string} from Source directory.
 * @param {string} to Private snapshot directory.
 */
function freezeMedia(from, to) {
  fs.mkdirSync(to, {mode: 0o700});
  if (!fs.existsSync(from)) return;
  if (!fs.lstatSync(from).isDirectory()) throw Error('Invalid media directory');
  for (const entry of fs.readdirSync(from, {withFileTypes: true})) {
    const source = path.join(from, entry.name);
    const destination = path.join(to, entry.name);
    if (entry.isDirectory()) freezeMedia(source, destination);
    else if (entry.isFile()) {
      try {fs.linkSync(source, destination);}
      catch (error) {
        if (!['EXDEV', 'EPERM', 'EOPNOTSUPP', 'ENOSYS', 'EMLINK', 'ENOTSUP'].includes(error.code)) throw error;
        requireBackupSpace(to, fs.statSync(source).size);
        fs.copyFileSync(source, destination, fs.constants.COPYFILE_FICLONE);
      }
    } else throw Error('Unsupported media entry in backup snapshot');
  }
}

/**
 * Freezes a consistent application snapshot under the current request's restore gate.
 * The small mutable data store is copied; large media use the atomic-publication contract.
 * @param {string} source Destination directory for the snapshot.
 */
function freeze(source) {
  read();
  fs.mkdirSync(source, {mode: 0o700});
  const data = path.join(source, 'data');
  fs.cpSync(DATA_DIR, data, {recursive: true, dereference: false, mode: fs.constants.COPYFILE_FICLONE});
  loadCollectionFiles(data);
  freezeMedia(IMAGE_DIR, path.join(source, 'images'));
  freezeMedia(DOCUMENT_DIR, path.join(source, 'documents'));
}

/**
 * Starts a single manual ZIP job without waiting for encryption or verification.
 * @param {import('node:http').IncomingMessage} req Administrator request.
 * @return {{id: string, state: string}} Job identifier and initial status.
 */
export function startManualBackup(req) {
  authorizeAdmin(req);
  const rawRequestId = req.headers['x-wcm-backup-request-id'];
  if (rawRequestId !== undefined && (typeof rawRequestId !== 'string' || !/^[a-f0-9]{32}$/.test(rawRequestId))) throw fail('Invalid backup job ID', 400, 'api.errors.invalidBackupJobID');
  const requestId = typeof rawRequestId === 'string' ? rawRequestId : undefined;
  if (requestId && current?.requestId === requestId) return {id: current.id, state: current.state};
  if (current?.state === 'failed' || current?.state === 'complete' || current?.state === 'cancelled') discard(current);
  // Retry the same verified snapshot after an interrupted or unclaimed native transfer.
  if (current?.state === 'ready' && (current.interrupted || current.ticket)) {
    current.requestId = requestId;
    return {id: current.id, state: current.state};
  }
  if (current) throw fail('Manual backup already active', 409, 'api.errors.manualBackupBusy');
  let password;
  try {password = readBackupPassword();}
  catch (error) {throw fail(error.message, 409, 'api.errors.invalidBackupPassword');}
  const id = crypto.randomUUID();
  const directory = path.join(BACKUP_DIR, `.manual-backup-${id}`);
  const timestamp = new Date().toISOString().slice(0, 23).replace(/[:.]/g, '-');
  const source = path.join(directory, 'snapshot');
  /** @type {ManualJob} */
  const job = {id, requestId, directory, filename: `whisky-backup-${timestamp}-${id.slice(0, 8)}.zip`, destination: path.join(directory, 'archive.zip'), state: 'preparing'};
  current = job;
  try {
    fs.mkdirSync(directory, {mode: 0o700});
    freeze(source);
    const worker = new Worker(new URL('../exports/manual-backup-worker.js', import.meta.url), {workerData: {source, destination: job.destination, password}});
    job.worker = worker;
    worker.on('error', error => console.error('Manual backup worker failed', error));
    const timeout = setTimeout(() => {void worker.terminate();}, WORKER_STALL_MS);
    timeout.unref();
    worker.on('message', message => {
      if (message.error === 'space') job.failure = 'space';
      else if (['encrypting', 'verifying'].includes(message.phase) && Number.isSafeInteger(message.processed) &&
          Number.isSafeInteger(message.total) && message.processed >= 0 && message.processed <= message.total) {
        job.progress = {phase: message.phase, processed: message.processed, total: message.total};
        timeout.refresh();
      }
    });
    worker.once('exit', code => {
      clearTimeout(timeout);
      job.worker = undefined;
      if (job.cancelling) return;
      try {fs.rmSync(source, {recursive: true, force: true});}
      catch (error) {console.error('Manual backup snapshot cleanup failed', error);}
      job.state = 'failed';
      if (code === 0) {
        try {
          const stat = fs.statSync(job.destination);
          if (stat.isFile() && stat.size > 0) {job.size = stat.size; job.state = 'ready';}
        } catch (error) {console.error('Verified manual backup unavailable', error);}
      }
      if (job.state === 'failed') {
        try {fs.rmSync(job.destination, {force: true});}
        catch (error) {console.error('Manual backup archive cleanup failed', error);}
      }
      expire(job);
    });
    return {id, state: job.state};
  } catch (error) {
    discard(job);
    if (error.code === 'ENOSPC') throw fail('Insufficient backup storage', 507, 'api.errors.manualBackupSpace');
    throw error;
  }
}

/**
 * Resolves a job only for an authorized backup administrator.
 * @param {import('node:http').IncomingMessage} req Administrator request.
 * @param {string} id Job identifier.
 * @param {boolean=} allowRequestId Whether read-only status polling may use the original start correlation.
 * @return {ManualJob} Matching active job.
 */
function find(req, id, allowRequestId = false) {
  authorizeAdmin(req);
  if (!current || (current.id !== id && (!allowRequestId || current.requestId !== id))) throw fail('Manual backup expired', 404, 'api.errors.preparedBackupNotFound');
  return current;
}

/**
 * Stops archive preparation and removes its private files before acknowledging.
 * @param {import('node:http').IncomingMessage} req Administrator request.
 * @param {string} id Canonical job identifier.
 * @return {Promise<{id: string, state: string}>} Confirmed terminal state.
 */
export async function cancelManualBackup(req, id) {
  const job = find(req, id);
  if (job.state === 'cancelled') return {id, state: job.state};
  if (!['preparing', 'ready'].includes(job.state)) throw fail('Manual backup no longer cancellable', 409, 'api.errors.manualBackupBusy');
  job.cancelling = true;
  clearTimeout(job.timer);
  // Prevent a previously issued native ticket from starting a transfer.
  job.state = 'preparing';
  if (job.worker) await job.worker.terminate();
  fs.rmSync(job.directory, {recursive: true, force: true});
  job.state = 'cancelled';
  expire(job);
  return {id, state: job.state};
}

/**
 * Returns the preparation state without exposing filesystem paths or secrets.
 * @param {import('node:http').IncomingMessage} req Administrator request.
 * @param {string} id Job identifier.
 * @return {{id: string, state: string, interrupted?: boolean, progress?: {phase: string, processed: number, total: number}}} Job state and transfer interruption, if any.
 */
export function manualBackupStatus(req, id) {
  const job = find(req, id, true);
  if (job.state === 'failed') {
    if (job.failure === 'space') throw fail('Insufficient backup storage', 507, 'api.errors.manualBackupSpace');
    throw fail('Manual backup preparation failed', 500, 'api.errors.manualBackupFailed');
  }
  return {id: job.id, state: job.state, ...(job.interrupted ? {interrupted: true} : {}),
    ...(job.state === 'preparing' && job.progress ? {progress: job.progress} : {})};
}

/**
 * Issues a short-lived capability for one initial native download and range resumes.
 * The independent administrator credential is checked here, never put in the URL.
 * @param {import('node:http').IncomingMessage} req Administrator request.
 * @param {string} id Job identifier.
 * @return {{ticket: string, name: string}} Scoped download credential and filename.
 */
export function issueManualBackupTicket(req, id) {
  const job = find(req, id);
  if (job.state !== 'ready') throw fail('Manual backup not ready', 409, 'api.errors.manualBackupBusy');
  const owner = authorizeBackupAdministrator(req);
  job.ticket = crypto.randomBytes(32).toString('hex');
  job.ticketExpires = Date.now() + TICKET_EXPIRY_MS;
  job.ticketOwner = owner;
  job.resumeExpires = undefined;
  job.redeemed = false;
  expire(job);
  job.interrupted = false;
  return {ticket: job.ticket, name: job.filename};
}

/**
 * Streams a verified encrypted archive. Native range retries can use the same
 * capability after initial redemption within a fixed window beginning when
 * the initial transfer ends or is interrupted.
 * @param {ManualJob} job Authorized archive job.
 * @param {import('node:http').IncomingMessage} req Request carrying optional range headers.
 * @param {import('node:http').ServerResponse} response Native HTTP response.
 * @param {boolean} native Whether the browser can resume using its download URL.
 * @return {Promise<void>} Transfer completion and cleanup.
 */
async function transfer(job, req, response, native) {
  if (job.state !== 'ready' && !(native && job.state === 'complete')) throw fail('Manual backup not ready', 409, 'api.errors.manualBackupBusy');
  const etag = `"${job.id}"`;
  const range = resolveByteRange(req.headers.range, job.size);
  if (range === false || (req.headers.range && req.headers['if-range'] && req.headers['if-range'] !== etag)) {
    response.writeHead(416, {'Content-Range': `bytes */${job.size}`, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store'});
    response.end();
    return;
  }
  clearTimeout(job.timer);
  if (native) job.redeemed = true;
  else {job.ticket = undefined; job.ticketExpires = undefined; job.ticketOwner = undefined; job.resumeExpires = undefined; job.redeemed = false;}
  job.interrupted = false;
  job.state = 'downloading';
  try {
    await fileAttachment(response, {filename: job.filename, type: 'application/zip', path: job.destination, expectedSize: job.size, range: range || undefined, etag});
  } catch (error) {
    console.warn('Manual backup transfer interrupted:', error.code || error.name);
    if (['ENOENT', 'ERR_FILE_LENGTH_MISMATCH'].includes(error.code)) discard(job);
    else {
      job.state = 'ready';
      job.interrupted = true;
      if (native) job.resumeExpires ??= Date.now() + EXPIRY_MS;
      expire(job);
    }
    throw error;
  }
  if (native) job.resumeExpires ??= Date.now() + EXPIRY_MS;
  if (range && range.end < job.size - 1) {
    job.state = 'ready';
    job.interrupted = true;
    expire(job);
    return;
  }
  if (!native) {
    discard(job);
    return;
  }
  // Retain the verified archive briefly even after the server finished sending:
  // the browser or a proxy may have lost the final bytes after the server ended.
  job.state = 'complete';
  expire(job);
}

/**
 * Streams a verified archive to an explicitly authorized HTTP client.
 * @param {import('node:http').IncomingMessage} req Administrator request.
 * @param {string} id Job identifier.
 * @param {import('node:http').ServerResponse} response Native HTTP response.
 * @return {Promise<void>} Transfer completion and cleanup.
 */
export async function downloadManualBackup(req, id, response) {
  await transfer(find(req, id), req, response, false);
}

/**
 * Redeems the short-lived capability once for a full download. Subsequent
 * requests can only resume a byte range of the same archive; application login and
 * administrator role checks still apply to native browser requests.
 * @param {import('node:http').IncomingMessage} req Native download request.
 * @param {string} id Job identifier.
 * @param {string} ticket Scoped download credential.
 * @param {import('node:http').ServerResponse} response Native HTTP response.
 * @return {Promise<void>} Transfer completion and cleanup.
 */
export async function downloadNativeManualBackup(req, id, ticket, response) {
  const owner = authorizeBackupAdministrator(req);
  const job = current;
  if (!job || job.id !== id || !['ready', 'complete'].includes(job.state) || !job.ticket ||
      job.ticketOwner !== owner ||
      (job.redeemed ? Date.now() >= job.resumeExpires : Date.now() >= job.ticketExpires) ||
      !/^[a-f0-9]{64}$/.test(ticket) || !crypto.timingSafeEqual(Buffer.from(ticket, 'hex'), Buffer.from(job.ticket, 'hex'))) {
    throw fail('Manual backup download ticket expired', 404, 'api.errors.preparedBackupNotFound');
  }
  // A redeemed capability never starts another full transfer. A browser resume
  // must request a positive offset. A fresh full transfer requires admin approval.
  if (job.redeemed && !/^bytes=[1-9]\d*-\d*$/.test(req.headers.range || '')) {
    throw fail('Manual backup download ticket consumed', 404, 'api.errors.preparedBackupNotFound');
  }
  await transfer(job, req, response, true);
}
