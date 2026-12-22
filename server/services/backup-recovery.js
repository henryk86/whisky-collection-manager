/** Admin-gated, two-step ZIP restoration. Upload -> validate/preview ->
 * explicit apply.
 * The live collection is never touched by an upload or preview.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {Worker} from 'node:worker_threads';
import {listRestoreSafetyBackups, removeRestoreSafetyBackup} from './restore-safety-backups.js';
import {authorizeAdmin} from './backups.js';
import {fail} from '../domain/errors.js';
import {runExclusive, invalidateCollectionCache}
  from '../storage/collection-store.js';
import {invalidateWarehouseCache} from '../storage/warehouse-store.js';
import {validatePreview, fileDigest} from '../storage/restore-validation.js';
import {restoreDirectories, installRestore, hasInterruptedRestore} from '../storage/restore-transaction.js';
import {ensureDurableDirectory, writeDurableFile, syncDirectory} from '../../shared/durable-files.js';
import {ROOT, BACKUP_DIR} from '../storage/paths.js';
import {inspectReadableZip, MAX_BACKUP_ARCHIVE_BYTES, requireBackupSpace} from '../../shared/backup-zip.js';
import {readBackupPassword} from '../../shared/backup-password.js';

const ID = /^[0-9a-f]{8}-[0-9a-f-]{20,50}$/i;
const LIMIT = MAX_BACKUP_ARCHIVE_BYTES; // streamed to disk, not buffered in memory
const CONTROL = process.env.BACKUP_CONTROL_DIR ? path.resolve(process.env.BACKUP_CONTROL_DIR) : null;
/** @type {Map<string, {phase: string, cancelled: boolean, worker: Worker|null}>} */
const activeRestores = new Map();

/**
 * Returns whether a restore is queued or preparing, including its protected commit phase.
 * @return {boolean} True if archive management must not remove safety copies.
 */
function restoreActive() {return activeRestores.size > 0;}

/**
 * Lists retained pre-restore safety copies using the existing administrator credential.
 * @param {!Object} req Authorized incoming administrator request.
 * @return {{archives: ReturnType<typeof listRestoreSafetyBackups>, bytes: number}} Archive list and total disk usage.
 */
export function safetyBackups(req) {
  authorizeAdmin(req);
  const archives = listRestoreSafetyBackups();
  return {archives, bytes: archives.reduce((total, entry) => total + entry.bytes, 0)};
}

/**
 * Deletes only one completed safety archive when no restore is running.
 * @param {!Object} req Authorized incoming administrator request.
 * @param {string} id Server-issued archive identifier.
 * @return {{deleted: boolean}} Deletion confirmation.
 */
export function deleteSafetyBackup(req, id) {
  authorizeAdmin(req);
  if (restoreActive()) throw fail('Wiederherstellung läuft', 409, 'api.errors.restoreInProgress');
  return removeRestoreSafetyBackup(id);
}

/**
 * Reports server-side restore progress for the exact prepared archive.
 * @param {!Object} req Authorized administrator request.
 * @param {string} id Prepared restore identifier.
 * @return {{phase: string, cancellable: boolean}} Current phase and cancellation availability.
 */
export function restoreProgress(req, id) {
  authorizeAdmin(req);
  pathFor(id);
  const job = activeRestores.get(id);
  return {phase: job?.phase || 'idle', cancellable: Boolean(job && !job.cancelled && !['committing', 'complete'].includes(job.phase))};
}

/**
 * Cancels queued or worker-owned preparation and leaves live stores untouched.
 * A restore already committing cannot be cancelled.
 * @param {!Object} req Authorized administrator request.
 * @param {string} id Prepared restore identifier.
 * @return {{cancelling: boolean}} Acknowledged request, finalized by apply request.
 */
export function cancelRestore(req, id) {
  authorizeAdmin(req);
  pathFor(id);
  const job = activeRestores.get(id);
  if (!job) throw fail('Wiederherstellung nicht aktiv', 404, 'api.errors.uploadedBackupNotFound');
  if (['committing', 'complete'].includes(job.phase)) throw fail('Wiederherstellung wird abgeschlossen', 409, 'api.errors.restoreInProgress');
  job.cancelled = true;
  job.phase = 'cancelling';
  if (job.worker) void job.worker.terminate();
  return {cancelling: true};
}

/**
 * Runs synchronous archive and safety-file preparation in a terminable worker.
 * The worker never writes to the live collection, enabling safe cancellation.
 * @param {{phase: string, cancelled: boolean, worker: Worker|null}} job Active restore state.
 * @param {!Object} inputs Validated worker input paths, digests and passwords.
 * @return {Promise<Object>} Verified restored collection summary.
 */
function prepareRestore(job, inputs) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./restore-preparation-worker.js', import.meta.url), {workerData: inputs});
    job.worker = worker;
    let completed = false;
    /**
     * Rejects the preparation once and ignores subsequent worker failures or cancellation events.
     * @param {Error} error Worker failure or cancellation.
     */
    function failPreparation(error) {
      if (completed) return;
      completed = true;
      reject(error);
    }
    worker.on('message', message => {
      if (completed || job.cancelled) return;
      if (message.phase === 'failed') failPreparation(Object.assign(new Error(message.message), {code: message.code}));
      else if (message.phase === 'ready') {
        completed = true;
        resolve(message.summary);
      } else job.phase = message.phase;
    });
    worker.on('error', failPreparation);
    worker.on('exit', code => {
      if (!completed) failPreparation(new Error(job.cancelled ? 'Restore preparation cancelled' : `Restore worker exited: ${code}`));
    });
    if (job.cancelled) void worker.terminate();
  });
}

/**
 * Decodes the ZIP-password header and rejects malformed URI encoding.
 *
 * @param {*} req Incoming request to authorize.
 * @return {string} URI-decoded ZIP password header, or empty text when absent.
 */
function suppliedPassword(req) {
  try {return decodeURIComponent(req.headers['x-backup-zip-password'] || '');}
  catch {
    throw fail('Ungültige Passwort-Zeichenkodierung', 400, "api.errors.invalidPasswordEncoding");
  }
}

/**
 * Validates the restore ID and resolves its staging directory under backup control storage.
 * @param {string} id Restore job identifier.
 * @return {string} Absolute restore staging directory.
 */
function pathFor(id) {
  if (!ID.test(id)) throw fail('Ungültige Wiederherstellungs-ID', 400, "api.errors.invalidRestoreID");
  if (!CONTROL) throw fail('Backup-Verwaltung nicht eingerichtet', 503, "api.errors.backupManagementIsNotConfigured");
  return path.join(CONTROL, 'imports', id);
}

/** @typedef {ReturnType<typeof validatePreview>} PreviewSummary */
/** @typedef {{digest: string, summary: PreviewSummary}} VerifiedPreview */

/**
 * Authenticates and extracts a ZIP, validates every live store and referenced file, and binds the confirmed counts to its exact bytes. Plaintext preview files are discarded after validation.
 * @param {string} dir Private import directory.
 * @param {string} password Archive password supplied by the administrator.
 * @return {Object} Archive metadata and validated collection counts.
 */
function verifyPreview(dir, password) {
  const archive = path.join(dir, 'uploaded.zip');
  const preview = path.join(dir, 'preview');
  const proof = path.join(dir, 'preview.json');
  fs.rmSync(proof, {force: true});
  fs.rmSync(preview, {recursive: true, force: true});
  try {
    const digest = fileDigest(archive);
    const zip = inspectReadableZip(archive, preview, password);
    const summary = validatePreview(preview);
    if (fileDigest(archive) !== digest) throw fail('ZIP muss erneut geprüft werden', 409, 'api.errors.restorePreviewChanged');
    writeDurableFile(proof, JSON.stringify({digest, summary}) + '\n');
    return {...zip, ...summary};
  } catch (error) {
    fs.rmSync(proof, {force: true});
    throw error;
  } finally {fs.rmSync(preview, {recursive: true, force: true});}
}

/**
 * Requires the exact archive whose preview was validated. Missing or changed archives must be unlocked again.
 * @param {string} dir Private import directory.
 * @param {boolean=} verifyDigest Whether to hash the ZIP here; worker preparation
 *     rehashes the full archive before commit when this is false.
 * @return {VerifiedPreview} Digest and counts recorded for the confirmed archive.
 */
function requirePreview(dir, verifyDigest = true) {
  let proof;
  try {proof = JSON.parse(fs.readFileSync(path.join(dir, 'preview.json'), 'utf8'));}
  catch {throw fail('ZIP muss erneut geprüft werden', 409, 'api.errors.restorePreviewChanged');}
  if (typeof proof?.digest !== 'string' || !/^[a-f0-9]{64}$/.test(proof.digest) ||
    !['bottlings', 'bottles', 'distilleries'].every(key => Number.isSafeInteger(proof.summary?.[key]) && proof.summary[key] >= 0) ||
    (verifyDigest && fileDigest(path.join(dir, 'uploaded.zip')) !== proof.digest)) {
    throw fail('ZIP muss erneut geprüft werden', 409, 'api.errors.restorePreviewChanged');
  }
  return proof;
}

/**
 * Removes or resets old imports.
 */
function removeOldImports() {
  const base = path.join(CONTROL, 'imports');
  try {
    for (const entry of fs.readdirSync(base, {withFileTypes: true})) {
      if (!entry.isDirectory() || !ID.test(entry.name)) continue;
      const folder = path.join(base, entry.name);
      if (Date.now() - fs.statSync(folder).mtimeMs > 24 * 3600000) fs.rmSync(folder, {recursive: true, force: true});
    }
  } catch { /* no old imports */}
}

/**
 * Validates and stages an incoming backup ZIP for restoration.
 *
 * @param {!Object} req Incoming HTTP request.
 * @return {!Promise<!Object>} Staged archive identifier and validated restore-preview information.
 */
export async function receiveZip(req) {
  authorizeAdmin(req);
  if (!['application/zip', 'application/octet-stream'].includes((req.headers['content-type'] || '').split(';')[0].trim())) {
    throw fail('Bitte eine ZIP-Datei auswählen', 415, "api.errors.pleaseSelectAZIPFile");
  }
  if (Number(req.headers['content-length'] || 0) > LIMIT) throw fail('ZIP-Upload ist zu groß', 413, "api.errors.zipUploadIsTooLarge");
  removeOldImports();
  const id = crypto.randomUUID();
  const dir = pathFor(id);
  ensureDurableDirectory(dir);
  const archive = path.join(dir, 'uploaded.zip');
  try {requireBackupSpace(dir, Number(req.headers['content-length'] || 0));}
  catch (error) {
    fs.rmSync(dir, {recursive: true, force: true});
    if (error.code === 'ENOSPC') throw fail('Insufficient backup storage', 507, 'api.errors.manualBackupSpace');
    throw error;
  }
  const fd = fs.openSync(archive, 'wx', 0o600);
  let bytes = 0;
  try {
    for await (const chunk of req) {
      bytes += chunk.length;
      if (bytes > LIMIT) throw fail('ZIP-Upload ist zu groß', 413, "api.errors.zipUploadIsTooLarge");
      let written = 0;
      while (written < chunk.length) written += fs.writeSync(fd, chunk, written, chunk.length - written);
    }
    fs.fsyncSync(fd);
    syncDirectory(dir);
  } catch (error) {
    fs.closeSync(fd);
    fs.rmSync(dir, {recursive: true, force: true});
    throw error;
  }
  fs.closeSync(fd);
  try {
    const preview = verifyPreview(dir, suppliedPassword(req));
    return {
      id, ...preview,
      message: 'ZIP geprüft. Die laufende Sammlung wurde noch nicht verändert.',
    };
  } catch (error) {
    fs.rmSync(dir, {recursive: true, force: true});
    if (error.status) throw error;
    throw fail(`ZIP konnte nicht geprüft werden: ${error.message}`, 400, "api.errors.zipCouldNotBeVerified");
  }
}

/**
 * Restores validated backup contents into application storage.
 *
 * @param {!Object} req Incoming HTTP request.
 * @param {string} id Identifier used to select the relevant record.
 * @param {*} input Input to process.
 * @return {!Promise<!Object>} Confirmation of successful application of the validated restore archive.
 */
export async function applyZip(req, id, input) {
  authorizeAdmin(req);
  if (input?.acknowledge !== true) throw fail('Wiederherstellung muss ausdrücklich bestätigt werden', 400, 'api.errors.restoreMustBeExplicitlyConfirmed');
  const dir = pathFor(id);
  const archive = path.join(dir, 'uploaded.zip');
  if (!fs.existsSync(archive)) throw fail('Hochgeladene Sicherung nicht gefunden', 404, 'api.errors.uploadedBackupNotFound');
  if (restoreActive()) throw fail('Wiederherstellung läuft', 409, 'api.errors.restoreInProgress');
  const job = {phase: 'queued', cancelled: false, worker: null};
  activeRestores.set(id, job);
  try {
    return await runExclusive(async () => {
      if (job.cancelled) throw fail('Wiederherstellung abgebrochen', 409, 'api.errors.restoreCancelled');
      // Large archives are hashed by the cancellable worker, never on the HTTP thread.
      const {digest} = requirePreview(dir, false);
      const transactionId = crypto.randomUUID();
      const {fresh} = restoreDirectories(ROOT, transactionId);
      const safetyName = `pre-restore-${transactionId}.zip`;
      const safetyPath = path.join(BACKUP_DIR, safetyName);
      fs.mkdirSync(fresh, {mode: 0o700});
      let committed = false;
      try {
        job.phase = 'extracting';
        let summary;
        try {
          summary = await prepareRestore(job, {
            root: ROOT, fresh, archive, digest, password: input?.password || '',
            backupDirectory: BACKUP_DIR, safetyPath, safetyPassword: readBackupPassword(),
          });
        } catch (error) {
          if (job.cancelled) throw fail('Wiederherstellung abgebrochen', 409, 'api.errors.restoreCancelled');
          if (error.code === 'restorePreviewChanged') throw fail('ZIP muss erneut geprüft werden', 409, 'api.errors.restorePreviewChanged');
          throw fail(`ZIP-Prüfung fehlgeschlagen: ${error.message}`, 400, 'api.errors.zipVerificationFailed');
        } finally {job.worker = null;}
        if (job.cancelled) throw fail('Wiederherstellung abgebrochen', 409, 'api.errors.restoreCancelled');
        // Synchronous commit starts immediately after a verified worker result.
        // No cancellation handler can interleave with the directory renames.
        job.phase = 'committing';
        let cleanupStatus;
        try {({cleanupStatus} = installRestore(ROOT, transactionId));}
        catch (error) {
          if (error.syscall !== 'rename' || !['EPERM', 'EBUSY', 'EACCES'].includes(error.code)) throw error;
          console.warn('Restore directory rename failed.', error);
          if (hasInterruptedRestore(ROOT)) throw fail('Wiederherstellung muss vor weiteren Zugriffen abgeschlossen werden', 503, 'api.errors.restoreRecoveryRequired');
          throw fail('Datenverzeichnis konnte nicht umbenannt werden; Wiederherstellung zurückgerollt', 409, 'api.errors.restoreDirectoryLocked');
        }
        committed = true;
        invalidateCollectionCache();
        invalidateWarehouseCache();
        try {fs.rmSync(dir, {recursive: true, force: true});}
        catch (error) {console.warn('Committed restore: import cleanup failed.', error.code);}
        job.phase = 'complete';
        return {
          applied: true, cleanupStatus, ...summary,
          safetyBackup: path.join('backups', safetyName),
          message: cleanupStatus !== 'complete' ? 'Sicherung übernommen. Bereinigung nicht vollständig bestätigt; Speichermedium prüfen und Server neu starten.' :
            'Sicherung übernommen. Vorherige Sammlung als Sicherheits-ZIP gespeichert.',
        };
      } finally {
        if (!committed && !hasInterruptedRestore(ROOT)) {
          fs.rmSync(fresh, {recursive: true, force: true});
          fs.rmSync(`${safetyPath}.part`, {force: true});
          // A complete safety backup remains available even after a pre-commit cancellation.
        }
      }
    });
  } finally {activeRestores.delete(id);}
}

/**
 * Preview a previously uploaded ZIP or a saved archive prepared by the worker.
 *
 * @param {!Object} req Incoming HTTP request.
 * @param {string} id Identifier used to select the relevant record.
 * @return {!Object} Prepared archive metadata and current validated restore preview.
 */
export function previewZip(req, id) {
  authorizeAdmin(req);
  const dir = pathFor(id);
  const archive = path.join(dir, 'uploaded.zip');
  if (!fs.existsSync(archive)) throw fail('Sicherung nicht gefunden', 404, 'api.errors.backupNotFound');
  const {digest, summary} = requirePreview(dir);
  const result = inspectReadableZip(archive, null, suppliedPassword(req));
  if (fileDigest(archive) !== digest) throw fail('ZIP muss erneut geprüft werden', 409, 'api.errors.restorePreviewChanged');
  return {id, ...result, ...summary};
}

/**
 * Explicit password check after a worker has staged a saved archive; no
 * passwords in job JSON.
 *
 * @param {!Object} req Incoming HTTP request.
 * @param {string} id Identifier used to select the relevant record.
 * @param {*} input Input to process.
 * @return {!Object} Unlocked archive metadata and validated restore preview.
 */
export function unlockPreparedZip(req, id, input) {
  authorizeAdmin(req);
  const dir = pathFor(id);
  const archive = path.join(dir, 'uploaded.zip');
  if (!fs.existsSync(archive)) throw fail('Vorbereitete Sicherung nicht gefunden', 404, "api.errors.preparedBackupNotFound");
  try {return {id, ...verifyPreview(dir, input?.password || '')};}
  catch (error) {
    if (error.status) throw error;
    throw fail(`ZIP konnte nicht geprüft werden: ${error.message}`, 400, 'api.errors.zipCouldNotBeVerified');
  }
}

/**
 * Allows an existing Restic snapshot, converted by the worker, to be saved as
 * a portable ZIP.
 *
 * @param {!Object} req Incoming HTTP request.
 * @param {string} id Identifier used to select the relevant record.
 * @return {!Object} File-download descriptor for the prepared portable ZIP archive.
 */
export function downloadPreparedZip(req, id) {
  authorizeAdmin(req);
  const dir = pathFor(id);
  const filename = path.join(dir, 'uploaded.zip');
  if (!fs.existsSync(filename) || !fs.lstatSync(filename).isFile()) throw fail('Vorbereitete Sicherung nicht gefunden', 404, "api.errors.preparedBackupNotFound");
  return {
    path: filename,
    filename: 'whisky-backup-wiederherstellung.zip',
    type: 'application/zip',
  };
}
