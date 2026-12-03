/** Temporary, administrator-authorized manual backup jobs. */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {Worker} from 'node:worker_threads';
import {BACKUP_DIR, DATA_DIR, IMAGE_DIR, DOCUMENT_DIR} from '../storage/paths.js';
import {read} from '../storage/collection-store.js';
import {loadCollectionFiles} from '../storage/collection-files.js';
import {authorizeAdmin} from './backups.js';
import {readBackupPassword} from '../../shared/backup-password.js';
import {fail} from '../domain/errors.js';
import {fileAttachment} from '../http/response.js';

const EXPIRY_MS = 15 * 60 * 1000;
const WORKER_TIMEOUT_MS = 2 * 60 * 60 * 1000;
/** @typedef {{id: string, directory: string, filename: string, destination: string, state: 'preparing'|'ready'|'failed'|'downloading', timer?: ReturnType<typeof setTimeout>}} ManualJob */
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
  if (current?.state === 'failed') discard(current);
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
      job.state = code === 0 && fs.existsSync(job.destination) ? 'ready' : 'failed';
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
 * @return {{id: string, state: string}} Job state.
 */
export function manualBackupStatus(req, id) {
  const job = find(req, id);
  if (job.state === 'failed') throw fail('Manual backup preparation failed', 500, 'api.errors.manualBackupFailed');
  return {id, state: job.state};
}

/**
 * Streams a verified encrypted archive once and removes its staging data.
 * @param {import('node:http').IncomingMessage} req Administrator request.
 * @param {string} id Job identifier.
 * @param {import('node:http').ServerResponse} response Native HTTP response.
 * @return {Promise<void>} Transfer completion and cleanup.
 */
export async function downloadManualBackup(req, id, response) {
  const job = find(req, id);
  if (job.state !== 'ready') throw fail('Manual backup not ready', 409, 'api.errors.manualBackupBusy');
  clearTimeout(job.timer);
  job.state = 'downloading';
  try {await fileAttachment(response, {filename: job.filename, type: 'application/zip', path: job.destination});}
  finally {discard(job);}
}
