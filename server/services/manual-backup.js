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
import {fileAttachment} from '../http/response.js';

const EXPIRY_MS = 15 * 60 * 1000;
const TICKET_EXPIRY_MS = 60 * 1000;
const WORKER_TIMEOUT_MS = 2 * 60 * 60 * 1000;
/** @typedef {{id: string, directory: string, filename: string, destination: string, state: 'preparing'|'ready'|'failed'|'downloading'|'complete', size?: number, ticket?: string, ticketExpires?: number, interrupted?: boolean, timer?: ReturnType<typeof setTimeout>}} ManualJob */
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
  job.timer = setTimeout(() => discard(job), EXPIRY_MS);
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
  if (current?.state === 'failed' || current?.state === 'complete') discard(current);
  // Retry the same verified snapshot after an interrupted or unclaimed native transfer.
  if (current?.state === 'ready' && (current.interrupted || current.ticket)) return {id: current.id, state: current.state};
  if (current) throw fail('Manual backup already active', 409, 'api.errors.manualBackupBusy');
  let password;
  try {password = readBackupPassword();}
  catch (error) {throw fail(error.message, 409, 'api.errors.invalidBackupPassword');}
  const id = crypto.randomUUID();
  const directory = path.join(BACKUP_DIR, `.manual-backup-${id}`);
  const timestamp = new Date().toISOString().slice(0, 23).replace(/[:.]/g, '-');
  const source = path.join(directory, 'snapshot');
  /** @type {ManualJob} */
  const job = {id, directory, filename: `whisky-backup-${timestamp}-${id.slice(0, 8)}.zip`, destination: path.join(directory, 'archive.zip'), state: 'preparing'};
  current = job;
  try {
    fs.mkdirSync(directory, {mode: 0o700});
    freeze(source);
    const worker = new Worker(new URL('../exports/manual-backup-worker.js', import.meta.url), {workerData: {source, destination: job.destination, password}});
    worker.on('error', error => console.error('Manual backup worker failed', error));
    const timeout = setTimeout(() => {void worker.terminate();}, WORKER_TIMEOUT_MS);
    timeout.unref();
    worker.once('exit', code => {
      clearTimeout(timeout);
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
    throw error;
  }
}

/**
 * Resolves a job only for an authorized backup administrator.
 * @param {import('node:http').IncomingMessage} req Administrator request.
 * @param {string} id Job identifier.
 * @return {ManualJob} Matching active job.
 */
function find(req, id) {
  authorizeAdmin(req);
  if (!current || current.id !== id) throw fail('Manual backup expired', 404, 'api.errors.preparedBackupNotFound');
  return current;
}

/**
 * Returns the preparation state without exposing filesystem paths or secrets.
 * @param {import('node:http').IncomingMessage} req Administrator request.
 * @param {string} id Job identifier.
 * @return {{id: string, state: string, interrupted?: boolean}} Job state and transfer interruption, if any.
 */
export function manualBackupStatus(req, id) {
  const job = find(req, id);
  if (job.state === 'failed') throw fail('Manual backup preparation failed', 500, 'api.errors.manualBackupFailed');
  return {id, state: job.state, ...(job.interrupted ? {interrupted: true} : {})};
}

/**
 * Issues a short-lived, single-use capability for a native browser download.
 * The independent administrator credential is checked here, never put in the URL.
 * @param {import('node:http').IncomingMessage} req Administrator request.
 * @param {string} id Job identifier.
 * @return {{ticket: string, name: string}} Scoped download credential and filename.
 */
export function issueManualBackupTicket(req, id) {
  const job = find(req, id);
  if (job.state !== 'ready') throw fail('Manual backup not ready', 409, 'api.errors.manualBackupBusy');
  job.ticket = crypto.randomBytes(32).toString('hex');
  job.ticketExpires = Date.now() + TICKET_EXPIRY_MS;
  job.interrupted = false;
  return {ticket: job.ticket, name: job.filename};
}

/**
 * Streams a verified encrypted archive, retaining it for a fresh attempt after an interruption.
 * @param {ManualJob} job Authorized archive job.
 * @param {import('node:http').ServerResponse} response Native HTTP response.
 * @param {boolean} native Whether the browser will poll for transfer completion.
 * @return {Promise<void>} Transfer completion and cleanup.
 */
async function transfer(job, response, native) {
  if (job.state !== 'ready') throw fail('Manual backup not ready', 409, 'api.errors.manualBackupBusy');
  clearTimeout(job.timer);
  job.ticket = undefined;
  job.ticketExpires = undefined;
  job.interrupted = false;
  job.state = 'downloading';
  try {
    await fileAttachment(response, {filename: job.filename, type: 'application/zip', path: job.destination, expectedSize: job.size});
  } catch (error) {
    console.warn('Manual backup transfer interrupted:', error.code || error.name);
    // A changed/missing archive is not safe to reuse; a new request must rebuild it.
    if (['ENOENT', 'ERR_FILE_LENGTH_MISMATCH'].includes(error.code)) discard(job);
    else {
      job.state = 'ready';
      job.interrupted = true;
      expire(job);
    }
    throw error;
  }
  if (!native) {
    discard(job);
    return;
  }
  // Keep only the status for the polling client, never the successful archive.
  job.state = 'complete';
  try {fs.rmSync(job.directory, {recursive: true, force: true});}
  catch (error) {console.error('Manual backup cleanup failed', error);}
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
  await transfer(find(req, id), response, false);
}

/**
 * Redeems the short-lived capability once; mandatory application login and
 * administrator role checks still apply to native browser requests.
 * @param {import('node:http').IncomingMessage} req Native download request.
 * @param {string} id Job identifier.
 * @param {string} ticket Single-use download credential.
 * @param {import('node:http').ServerResponse} response Native HTTP response.
 * @return {Promise<void>} Transfer completion and cleanup.
 */
export async function downloadNativeManualBackup(req, id, ticket, response) {
  authorizeBackupAdministrator(req);
  const job = current;
  if (!job || job.id !== id || job.state !== 'ready' || !job.ticket || Date.now() >= job.ticketExpires ||
      !/^[a-f0-9]{64}$/.test(ticket) || !crypto.timingSafeEqual(Buffer.from(ticket, 'hex'), Buffer.from(job.ticket, 'hex'))) {
    throw fail('Manual backup download ticket expired', 404, 'api.errors.preparedBackupNotFound');
  }
  await transfer(job, response, true);
}
