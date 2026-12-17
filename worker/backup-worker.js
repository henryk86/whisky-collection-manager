/** Backup background process in the same Docker container as the HTTPS app.
 * Uses ZIP for new backups, Rclone for cloud and Restic only for old snapshots.
 * Asks the app for a consistent staging snapshot over
 * certificate-verified HTTPS loopback. It never modifies the live collection.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {writeReadableZip, inspectReadableZip} from '../shared/backup-zip.js';
import {readBackupPassword} from '../shared/backup-password.js';
import {writeDurableFile, syncDirectory, ensureDurableDirectory, syncFile} from '../shared/durable-files.js';
import {backupJobError, serializeBackupJobError}
  from '../shared/backup-job-errors.js';
import {BACKUP_PASSWORD_FAILURE} from '../shared/backup-password.js';
import {commandFailureDiagnostic, logBackupJobFailure, unexpectedBackupDiagnostic}
  from './backup-diagnostics.js';

import {readBackupControlJson, writeBackupControlJson} from '../shared/backup-control.js';
import {isBackupTargetPath, isBackupRemoteName} from '../shared/backup-targets.js';
import {publishRemoteZip, listPublishedRemoteZips, deletePublishedRemoteZip, verifyDownloadedRemoteZip} from './remote-zip-publication.js';

const CONTROL = path.resolve(process.env.BACKUP_CONTROL_DIR || '/backup-control');
const LOCAL_ROOT = path.resolve(process.env.BACKUP_TARGET_ROOT || '/backup-targets');
const TZ = process.env.BACKUP_TIME_ZONE || 'Europe/Berlin';
const APP = process.env.APP_INTERNAL_URL || 'https://127.0.0.1:3543';
if (process.env.NODE_ENV === 'production') {
  const url = new URL(APP);
  if (url.protocol !== 'https:' || !['127.0.0.1', 'localhost'].includes(url.hostname)) {
    throw new Error('Backup-Verbindung muss HTTPS auf localhost verwenden.');
  }
}
const SAFE_ID = /^[0-9a-f]{8}-[0-9a-f-]{20,50}$/i;
const TYPES = new Set(['run', 'check', 'test', 'snapshots', 'restore',
  'prepare']);
const ZIP_FILE =
  new RegExp(
    '^whisky-backup-\\d{4}-\\d{2}-\\d{2}T\\d{2}' + '-\\d{2}-\\d{2}(?:-\\d{3})?-[0-9a-f]{8}\\.z' + 'ip$',
    'i'
  );
const timeFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  weekday: 'short',
  hourCycle: 'h23',
});

/**
 * Formats the worker's current time in its configured time zone.
 *
 * @param {!Date=} now Current time used by the operation.
 * @return {!Object} Local date and time fields used for backup scheduling.
 */
export function localClock(now = new Date()) {
  const parts = Object.fromEntries(timeFormatter.formatToParts(now).map(part => [part.type, part.value]));
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    hour: Number(parts.hour), minute: Number(parts.minute),
    weekday: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(parts.weekday),
  };
}

/**
 * Determines which backup schedule slot is currently due.
 *
 * @param {*} profile Backup configuration selecting the repository, format and retention settings.
 * @param {!Date=} now Current time used by the operation.
 * @return {?string} Local date or date-and-hour slot identifier when due, or null.
 */
export function dueSlot(profile, now = new Date()) {
  if (!profile.enabled || profile.format !== 'zip') return null; // No more automatic Restic backups
  const time = localClock(now);
  const schedule = profile.schedule;
  if (!schedule || !['hourly', 'daily', 'weekly'].includes(schedule.frequency)) return null;
  if (schedule.frequency === 'hourly') return time.minute >= schedule.minute ? `${time.date}T${String(time.hour).padStart(2, '0')}` : null;
  if (time.hour * 60 + time.minute < schedule.hour * 60 + schedule.minute) return null;
  if (schedule.frequency === 'weekly' && time.weekday !== schedule.weekday) return null;
  return time.date;
}

/**
 * Rejects unsafe backup target paths and accepts only normalized relative paths.
 * @param {*} raw Untrusted target path.
 * @return {string} Validated relative target path.
 */
function cleanRelative(raw) {
  if (!isBackupTargetPath(raw)) {
    throw backupJobError('backup.errors.invalidTargetPath');
  }
  return raw;
}

/**
 * Resolves the profile target to a local directory or remote repository, rejecting paths outside allowed storage.
 * @param {Object} profile Backup profile with provider and target configuration.
 * @return {string} Repository path or remote target.
 */
export function repositoryFor(profile) {
  const target = cleanRelative(profile.targetPath);
  if (profile.provider === 'local') {
    const result = path.resolve(LOCAL_ROOT, target);
    if (!result.startsWith(LOCAL_ROOT + path.sep)) throw backupJobError('backup.errors.invalidLocalTarget');
    // Refuse to silently write to the SD card if a USB/NAS mount went away.
    const drive = path.join(LOCAL_ROOT, target.split('/')[0]);
    const marker = path.join(drive, '.whisky-backup-target');
    if (!fs.existsSync(marker) || !fs.lstatSync(marker).isFile()) {
      throw backupJobError('backup.errors.mountMarkerMissing');
    }
    if (fs.existsSync(result)) {
      const actual = fs.realpathSync(result);
      if (!actual.startsWith(fs.realpathSync(LOCAL_ROOT) + path.sep)) throw backupJobError('backup.errors.targetOutsideRoot');
    }
    return result;
  }
  if (!isBackupRemoteName(profile.remote)) throw backupJobError('backup.errors.invalidRcloneRemote');
  return `rclone:${profile.remote}:${target}`;
}

/**
 * Reads and validates the profile catalog used by the backup scheduler.
 * @return {Object[]} Configured backup profiles.
 */
function loadProfiles() {
  const data = readBackupControlJson(CONTROL, 'profiles.json', {version: 1, profiles: []});
  if (data.version !== 1 || !Array.isArray(data.profiles)) throw backupJobError('backup.errors.invalidProfiles');
  return data.profiles;
}

/**
 * Builds the environment for restic and rclone subprocesses.
 * @return {Record<string,string>} Process environment with backup configuration and secret-file paths.
 */
function jobEnv() {
  const password = process.env.RESTIC_PASSWORD_FILE || '/run/secrets/restic-password';
  const config = process.env.RCLONE_CONFIG || '/config/rclone/rclone.conf';
  return {
    ...process.env,
    RESTIC_PASSWORD_FILE: password,
    RCLONE_CONFIG: config,
    RESTIC_CACHE_DIR: path.join(CONTROL, 'restic-cache'),
  };
}

/**
 * Executes a backup command and captures its result.
 *
 * @param {string} binary Executable to launch without a shell.
 * @param {string[]} args Individual command-line arguments.
 * @param {!Object=} options3 Destructured options for this operation.
 * @return {!Promise<*>} Captured subprocess standard output; rejects on failure or timeout.
 */
export function runCommand(binary, args, {cwd, timeout = 3600000, grace = 15000, stdoutOnly = false, job} = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(binary, args, {cwd, env: jobEnv(), stdio: ['ignore', 'pipe', 'pipe'], shell: false});
    let output = '';
    let stderr = '';
    child.stdout.on(
      'data',
      part => {output = (output + part.toString('utf8')).slice(-120000);}
    );
    child.stderr.on('data', part => {
      const chunk = part.toString('utf8');
      if (!stdoutOnly) output = (output + chunk).slice(-120000);
      stderr = (stderr + chunk).slice(-6000);
    });
    let timedOut = false;
    let cancelled = false;
    /** @type {ReturnType<typeof setTimeout>|undefined} */
    let forceTimer;
    const timer = setTimeout(() => {
      if (cancelled || child.exitCode !== null || child.signalCode !== null) return;
      timedOut = true;
      child.kill('SIGTERM');
      forceTimer = setTimeout(() => {
        if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
      }, grace);
    }, timeout);
    const cancelTimer = job ? setInterval(() => {
      if (cancelled || timedOut || child.exitCode !== null || child.signalCode !== null) return;
      try {checkCancellation(job);}
      catch {
        cancelled = true;
        child.kill('SIGTERM');
        forceTimer = setTimeout(() => {
          if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
        }, grace);
      }
    }, 250) : undefined;
    child.once('exit', () => {
      clearInterval(cancelTimer);
      clearTimeout(timer);
      clearTimeout(forceTimer);
    });
    child.on('error', err => {
      if (timedOut || cancelled) return; // Keep waiting for close and preserve the forced termination timer.
      clearTimeout(timer);
      clearTimeout(forceTimer);
      clearInterval(cancelTimer);
      const failure = /** @type {NodeJS.ErrnoException} */ (err);
      reject(Object.assign(failure, {
        backupCommand: binary,
        backupDiagnostic: commandFailureDiagnostic(binary, null, null, failure.code || 'Startfehler'),
      }));
    });
    child.on('close', (code, signal) => {
      clearInterval(cancelTimer);
      clearTimeout(timer);
      clearTimeout(forceTimer);
      if (cancelled) reject(new DOMException('Backup job cancelled', 'AbortError'));
      else if (timedOut) {
        const error = backupJobError('backup.errors.commandTimeout');
        reject(Object.assign(error, {backupDiagnostic: commandFailureDiagnostic(binary, code, signal, 'Zeitlimit ueberschritten')}));
      } else if (code === 0) resolve(output);
      else {
        const error = backupJobError(binary === 'rclone' ? 'backup.errors.rcloneFailed' : 'backup.errors.resticFailed');
        reject(Object.assign(error, {backupDiagnostic: commandFailureDiagnostic(binary, code, signal, stderr || output.slice(-6000))}));
      }
    });
  });
}

/**
 * Stops a job at a safe checkpoint when the app has requested cancellation.
 * @param {{id: string, type: string}} job Worker job.
 * @throws {Error} AbortError when a cancellable job has a durable request.
 */
function checkCancellation(job) {
  if (['run', 'check', 'test', 'snapshots'].includes(job.type) && SAFE_ID.test(job.id) &&
      fs.existsSync(path.join(CONTROL, 'jobs', `${job.id}.cancel`))) throw new DOMException('Backup job cancelled', 'AbortError');
}

/**
 * Runs restic against the specified repository.
 * @param {string} repo Restic repository path or URL.
 * @param {string[]} args Restic operation arguments.
 * @param {Object=} options Subprocess options.
 * @return {Promise<*>} Subprocess result.
 */
const restic = (repo, args, options) => runCommand('restic', ['-r', repo, ...args], options);

/**
 * Invokes Rclone directly, keeping diagnostic stderr out of machine-readable stdout.
 * @param {string[]} args Rclone arguments (native remote:path syntax).
 * @param {{timeout?: number, job?: Object}=} options Command time limit and optional cancellable read job.
 * @return {Promise<string>} Standard output.
 */
const rclone = (args, options) => runCommand('rclone', args, {...options, stdoutOnly: true});

/**
 * Parses snapshots data from JSON input.
 *
 * @param {*} repo Repository used for the check.
 * @param {Object=} job Optional cancellable read job.
 * @return {!Promise<*>} Recent backup snapshot descriptors, newest first.
 */
async function snapshots(repo, job) {
  const raw = await restic(repo, ['snapshots', '--json'], {timeout: 120000, job});
  let entries;
  try {entries = JSON.parse(raw);} catch {
    throw backupJobError('backup.errors.invalidResticListing');
  }
  if (!Array.isArray(entries)) throw backupJobError('backup.errors.invalidResticListing');
  return entries.slice(-80).reverse().map(x => ({
    id: x.id, shortId: x.short_id || x.id?.slice(0, 8), time: x.time,
    paths: x.paths, hostname: x.hostname, tags: x.tags || [],
  }));
}

/**
 * Distinguishes ZIP profiles from existing Restic profiles without a format field.
 * @param {Object} profile Backup profile configuration.
 * @return {('zip'|'restic')} Effective backup format.
 */
function formatOf(profile) {
  // Existing profiles have no format field and must keep their Restic
  // repositories.
  return profile.format === 'zip' ? 'zip' : 'restic';
}

/**
 * Builds a unique ZIP backup filename using the current UTC timestamp and job ID.
 * @param {Object} job Backup job carrying its ID.
 * @return {string} Generated archive filename.
 */
function archiveName(job) {
  const timestamp = new Date().toISOString().slice(0, 23).replace(/[:.]/g, '-');
  return `whisky-backup-${timestamp}-${job.id.slice(0, 8)}.zip`;
}

/**
 * Enumerates ZIP archives and their metadata in the selected local or remote target.
 * @param {Object} profile Backup profile.
 * @param {string} repo Resolved target repository.
 * @param {Object=} job Optional cancellable read job.
 * @return {Promise<Object[]>} Discovered ZIP archive records.
 */
async function zipFilesFor(profile, repo, job) {
  let entries;
  if (profile.provider === 'local') {
    try {
      entries = fs.readdirSync(repo, {withFileTypes: true}).filter(d => d.isFile() && ZIP_FILE.test(d.name)).map(d => ({
        name: d.name, size: fs.statSync(path.join(repo, d.name)).size,
      }));
    } catch (error) {
      if (error.code === 'ENOENT') entries = []; else throw error;
    }
  } else {
    entries = await listPublishedRemoteZips((args, options) => rclone(args, {...options, job}), repo, ZIP_FILE);
  }
  return entries.sort((a, b) => b.name.localeCompare(a.name)).map(entry => ({
    id: entry.name,
    filename: entry.name,
    shortId: entry.name.slice(14, 33).replace('T', ' '),
    time: `${entry.name.slice(14, 24)}T${entry.name.slice(25, 27)}:${entry.name.slice(28, 30)}:${entry.name.slice(31, 33)}.${entry.name[33] === '-' && /\d{3}/.test(entry.name.slice(34, 37)) ? entry.name.slice(34, 37) : '000'}Z`,
    size: entry.size,
    format: 'zip',
    ...('publicationVersion' in entry ? {publicationVersion: entry.publicationVersion, sha256: entry.sha256} : {}),
  }));
}

/**
 * Groups a timestamp into a UTC ISO week for retention selection.
 * @param {(string|number|Date)} time Archive timestamp.
 * @return {string} ISO week-year and week number.
 */
function weekBucket(time) {
  const d = new Date(time);
  d.setUTCHours(0, 0, 0, 0);
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  return `${d.getUTCFullYear()}-${Math.ceil((((d.getTime() - Date.UTC(d.getUTCFullYear(), 0, 1)) / 86400000) + 1) / 7)}`;
}

/**
 * Retrieves zip retention for backup worker.
 *
 * @param {Array<{id: string, time: string}>} items Archives ordered newest first, each with an id and ISO timestamp.
 * @param {{daily?: number, weekly?: number, monthly?: number}} retention Daily, weekly and monthly retention limits.
 * @return {Set<string>} IDs of retained archives, always including the newest archive.
 */
export function selectZipRetention(items, retention) {
  const keep = new Set(items.length ? [items[0].id] : []);
  for (const [rule, keyOf] of /** @type {Array<['daily'|'weekly'|'monthly', (item: {id: string, time: string}) => string]>} */ ([
    ['daily', item => item.time.slice(0, 10)],
    ['weekly', item => weekBucket(item.time)],
    ['monthly', item => item.time.slice(0, 7)],
  ])) {
    const seen = new Set();
    for (const item of items) {
      const key = keyOf(item);
      if (seen.has(key)) continue;
      if (seen.size >= (retention?.[rule] || 0)) break;
      seen.add(key); keep.add(item.id);
    }
  }
  return keep;
}

/**
 * Captures a local target identity and rejects a missing or replaced mount.
 * @param {Object} profile Backup profile.
 * @param {string} repo Local backup directory.
 * @return {string} Canonical path and filesystem identity.
 */
function localTargetIdentity(profile, repo) {
  if (repositoryFor(profile) !== repo) throw backupJobError('backup.errors.invalidLocalTarget');
  const stat = fs.statSync(repo, {bigint: true});
  return `${fs.realpathSync(repo)}:${stat.dev}:${stat.ino}`;
}

/**
 * Records a safe warning without exposing command output or paths in status.
 * @param {string[]} warnings Public warning codes.
 * @param {string} code Stable warning identifier.
 * @param {unknown} error Technical failure.
 */
function recordWarning(warnings, code, error) {
  if (!warnings.includes(code)) warnings.push(code);
  console.warn(`[Backup-Worker] ${code}: ${unexpectedBackupDiagnostic(error)}`);
}

/**
 * Prunes only after confirming the new archive exists. Individual local
 * permission failures are recoverable; target or remote failures stop pruning.
 * @param {Object} profile Backup profile.
 * @param {string} repo Repository path.
 * @param {string} filename Newly published archive, always retained.
 * @param {() => void} assertTarget Revalidates local target identity.
 * @param {string[]} warnings Public warning codes.
 * @return {Promise<void>} Completion of retention attempts.
 */
async function zipPrune(profile, repo, filename, assertTarget, warnings) {
  assertTarget();
  const items = await zipFilesFor(profile, repo);
  if (!items.some(item => item.filename === filename)) throw backupJobError('backup.errors.missingFile');
  const keep = selectZipRetention(items, profile.retention);
  keep.add(filename);
  for (const item of items) {
    if (keep.has(item.id)) continue;
    assertTarget();
    if (profile.provider !== 'local') {
      await deletePublishedRemoteZip(rclone, repo, item.filename);
      continue;
    }
    try {fs.unlinkSync(path.join(repo, item.filename));}
    catch (error) {
      assertTarget();
      if (error.code === 'ENOENT') continue;
      if (!['EACCES', 'EPERM', 'EBUSY', 'EROFS'].includes(error.code)) throw error;
      recordWarning(warnings, 'backup.warnings.retentionIncomplete', error);
    }
  }
}

/**
 * Creates and verifies an encrypted ZIP, publishes it, then independently
 * attempts retention and staging cleanup. A published archive stays successful.
 * @param {*} job Queued backup job and its snapshot identifier.
 * @param {*} profile Backup profile specifying destination provider and retention.
 * @param {string} repo Repository used for the check.
 * @param {*} status Worker status record.
 * @return {Promise<Object>} Backup result with optional warnings.
 */
async function runZipBackup(job, profile, repo, status) {
  const folder = await ensureSourceSnapshot(job);
  const local = profile.provider === 'local';
  const filename = archiveName(job);
  const tempFolder = local ? repo : path.join(CONTROL, 'zip-temp', job.id);
  const temporary = path.join(tempFolder, `.${filename}.part`);
  const finished = path.join(tempFolder, filename);
  const warnings = [];
  let published = false;
  let cancelled = false;
  let identity = '';
  /** Rechecks the destination before accessing its contents. */
  const assertTarget = () => {
    if (local && (!identity || localTargetIdentity(profile, repo) !== identity)) {
      throw backupJobError('backup.errors.invalidLocalTarget');
    }
  };
  try {
    if (local) {
      repositoryFor(profile);
      if (fs.existsSync(path.join(repo, 'config'))) throw backupJobError('backup.errors.legacyTargetForZip');
    }
    ensureDurableDirectory(tempFolder);
    if (local) identity = localTargetIdentity(profile, repo);
    const password = backupPassword();
    checkCancellation(job);
    writeReadableZip(folder, temporary, password, undefined, () => checkCancellation(job));
    verifyZipArchive(temporary, password, job);
    checkCancellation(job);
    assertTarget();
    fs.renameSync(temporary, finished);
    syncDirectory(tempFolder);
    if (!local) {
      await publishRemoteZip(rclone, repo, finished, {
        /** Stops before the final remote publication. */
        check: () => {checkCancellation(job);},
        /**
         * Runs a cancellable staging command.
         * @param {string[]} args Rclone arguments.
         * @param {{timeout?: number}=} options Command options.
         * @return {Promise<string>} Command output after termination.
         */
        command: (args, options) => rclone(args, {...options, job}),
      });
    }
    published = true;
    try {await zipPrune(profile, repo, filename, assertTarget, warnings);}
    catch (error) {recordWarning(warnings, 'backup.warnings.retentionIncomplete', error);}
    try {
      assertTarget();
      const remaining = await zipFilesFor(profile, repo);
      if (!remaining.some(item => item.filename === filename)) throw backupJobError('backup.errors.missingFile');
      status.snapshots[profile.id] = remaining;
    } catch (error) {
      delete status.snapshots[profile.id];
      recordWarning(warnings, 'backup.warnings.inventoryUnavailable', error);
    }
  } catch (error) {
    cancelled = error.name === 'AbortError';
    throw error;
  } finally {
    let cleanupFailure;
    for (const resource of [folder, local ? temporary : tempFolder]) {
      try {
        if (local && resource === temporary) {
          if (!identity) continue;
          assertTarget();
        }
        fs.rmSync(resource, {recursive: resource !== temporary, force: true});
      } catch (error) {
        cleanupFailure = error;
        // Never mask the original publication error with cleanup failure.
        recordWarning(warnings, 'backup.warnings.cleanupIncomplete', error);
      }
    }
    if (cancelled && cleanupFailure) throw cleanupFailure;
  }
  return {
    message: 'AES-256-geschütztes ZIP-Backup erstellt (Sammlung, Bilder und Dokumente)',
    snapshotCount: status.snapshots[profile.id]?.length ?? null, filename,
    ...(published && warnings.length ? {warnings} : {}),
  };
}

/**
 * Legacy Restic is read-only: convert an old snapshot into the same ZIP format
 * for preview/apply.
 *
 * @param {*} job Restore job containing the requested restic snapshot identifier.
 * @param {string} repo Restic repository path or remote location.
 * @return {!Promise<!Object>} Prepared portable ZIP restore metadata from the legacy snapshot.
 */
async function prepareLegacyRestore(job, repo) {
  if (!/^(latest|[0-9a-f]{8,64})$/i.test(job.snapshotId || '')) throw backupJobError('backup.errors.invalidSnapshotId');
  const folder = path.join(CONTROL, 'imports', job.id);
  const extracted = path.join(folder, 'preview');
  ensureDurableDirectory(extracted);
  try {
    await restic(repo, ['restore', job.snapshotId, '--target', extracted], {timeout: 3600000});
    const archive = path.join(folder, 'uploaded.zip');
    const password = backupPassword();
    writeReadableZip(extracted, archive, password);
    verifyZipArchive(archive, password);
    syncDirectory(folder);
    return {
      message: 'Altes Restic-Backup in prüfbares ZIP umgewandelt',
      importId: job.id,
      filename: 'altes-restic-backup.zip',
    };
  } catch (error) {
    fs.rmSync(folder, {recursive: true, force: true});
    throw error;
  }
}

/**
 * Prepare a selected saved ZIP for the same preview/confirmation used by
 * browser uploads.
 *
 * @param {*} job Restore job containing the requested ZIP snapshot identifier.
 * @param {*} profile Profile data used for the comparison.
 * @param {string} repo Local directory or remote ZIP repository location.
 * @return {!Promise<!Object>} Prepared ZIP restore metadata from the selected backup archive.
 */
async function prepareZipRestore(job, profile, repo) {
  const archives = await zipFilesFor(profile, repo);
  const selected = job.snapshotId === 'latest' ? archives[0] : archives.find(item => item.id === job.snapshotId);
  if (!selected) throw backupJobError('backup.errors.snapshotNotFound');
  const folder = path.join(CONTROL, 'imports', job.id);
  ensureDurableDirectory(folder);
  const target = path.join(folder, 'uploaded.zip');
  try {
    if (profile.provider === 'local') {
      const source = path.join(repo, selected.filename);
      if (!fs.lstatSync(source).isFile()) throw backupJobError('backup.errors.invalidZipFile');
      fs.copyFileSync(source, target, fs.constants.COPYFILE_EXCL);
    } else {
      await rclone(['copyto', `${repo}/${selected.filename}`, target]);
      await verifyDownloadedRemoteZip(target, selected);
    }
    syncFile(target);
    syncDirectory(folder);
    // Password supplied later via the authenticated browser; never store it in
    // queue/status files.
    return {
      message: 'ZIP zur Passwortprüfung bereit',
      importId: job.id,
      filename: selected.filename,
    };
  } catch (error) {
    fs.rmSync(folder, {recursive: true, force: true});
    throw error;
  }
}

/**
 * Requests a consistent source snapshot from the application using the internal worker token.
 * @param {Object} job Backup job whose ID identifies the snapshot.
 * @return {Promise<string>} Source snapshot directory.
 */
async function ensureSourceSnapshot(job) {
  const file = process.env.BACKUP_WORKER_TOKEN_FILE || '/run/secrets/backup-worker-token';
  const token = fs.readFileSync(file, 'utf8').trim();
  let result;
  try {
    result = await fetch(`${APP}/internal/backup/snapshot/${job.id}`, {
      method: 'POST',
      headers: {
        'X-Backup-Worker-Token': token, 'Content-Type': 'application/json',
      },
      body: '{}',
      signal: AbortSignal.timeout(120000),
    });
  } catch {
    throw backupJobError('backup.errors.sourceUnavailable');
  }
  if (!result.ok) throw backupJobError('backup.errors.sourceSnapshotFailed', {status: String(result.status)});
  const folder = path.join(CONTROL, 'staging', job.id);
  if (!fs.existsSync(path.join(folder, 'data/collection.json')) ||
    !fs.statSync(path.join(folder, 'data/collection.json')).isFile()) throw backupJobError('backup.errors.sourceSnapshotIncomplete');
  return folder;
}

/**
 * Verifies that the ZIP archive can be read using the configured password and maps validation failures to job errors.
 *
 * @param {*} file File resource to read, write or inspect.
 * @param {*=} password Password or secret supplied by the caller.
 * @param {{id: string, type: string}=} job Optional cancellable verification job.
 */
function verifyZipArchive(file, password = backupPassword(), job) {
  try {inspectReadableZip(file, null, password, () => {if (job) checkCancellation(job);});}
  catch (error) {
    if (error.code || error.name === 'AbortError') throw error;
    throw backupJobError('backup.errors.zipVerificationFailed');
  }
}

/**
 * Loads the configured backup password and maps missing or too-short passwords to worker error codes.
 * @return {*} Validated configured backup password.
 */
function backupPassword() {
  try {return readBackupPassword();}
  catch (error) {
    if (error.backupPasswordCode === BACKUP_PASSWORD_FAILURE.missing ||
      error.backupPasswordCode === BACKUP_PASSWORD_FAILURE.tooShort) {
      throw backupJobError('backup.errors.passwordNotConfigured');
    }
    if (error.backupPasswordCode === BACKUP_PASSWORD_FAILURE.controlMissing) {
      throw backupJobError('backup.errors.controlNotConfigured');
    }
    throw error;
  }
}

/**
 * Executes a queued backup job and records its completion state.
 *
 * @param {*} job Queued job with its operation type and snapshot selection.
 * @param {*} profile Profile data used for the comparison.
 * @param {*} status HTTP or entity status used for validation.
 * @return {!Promise<(!Object)>} Job result containing a message and any snapshot or restore metadata.
 */
export async function executeJob(job, profile, status) {
  checkCancellation(job);
  const repository = repositoryFor(profile);
  // Restic uses rclone:remote:path; Rclone itself uses remote:path.
  const repo = profile.provider !== 'local' && (formatOf(profile) === 'zip' || job.type === 'test') ? repository.slice('rclone:'.length) : repository;
  if (job.type === 'test') {
    // Test writes, not just read-only directory listings.
    const probe = `.whisky-write-test-${job.id}`;
    if (profile.provider === 'local') {
      ensureDurableDirectory(repo);
      const testFile = path.join(repo, probe);
      fs.writeFileSync(testFile, 'test', {flag: 'wx', mode: 0o600});
      fs.unlinkSync(testFile);
    } else {
      const probePath = path.join(CONTROL, probe);
      fs.writeFileSync(probePath, 'test', {flag: 'wx', mode: 0o600});
      try {
        await rclone(['copyto', probePath, `${repo}/${probe}`], {timeout: 120000});
        await rclone(['deletefile', `${repo}/${probe}`], {timeout: 120000});
      } finally {fs.rmSync(probePath, {force: true});}
    }
    checkCancellation(job);
    return {message: 'Schreibtest erfolgreich: Backup-Ziel ist bereit'};
  }
  if (job.type === 'prepare') {
    return formatOf(profile) === 'zip' ? prepareZipRestore(job, profile, repo) : prepareLegacyRestore(job, repo);
  }
  if (job.type === 'run') {
    if (formatOf(profile) !== 'zip') throw backupJobError('backup.errors.legacyProfileReadOnly');
    return runZipBackup(job, profile, repo, status);
  }
  if (job.type === 'check' && formatOf(profile) === 'zip') {
    const archives = await zipFilesFor(profile, repo, job);
    if (!archives.length) throw backupJobError('backup.errors.noZipArchives');
    for (const item of archives) {
      checkCancellation(job);
      if (profile.provider === 'local') verifyZipArchive(path.join(repo, item.filename), undefined, job);
      else {
        const folder = path.join(CONTROL, 'zip-temp', job.id);
        fs.mkdirSync(folder, {recursive: true, mode: 0o700});
        try {
          const file = path.join(folder, item.filename);
          await rclone(['copyto', `${repo}/${item.filename}`, file], {job});
          await verifyDownloadedRemoteZip(file, item);
          verifyZipArchive(file, undefined, job);
        } finally {fs.rmSync(folder, {recursive: true, force: true});}
      }
    }
    checkCancellation(job);
    return {message: `${archives.length} ZIP-Datei(en) inklusive AES-Authentifizierung kontrolliert`, };
  }
  if (job.type === 'check') {
    await restic(repo, ['check'], {timeout: 3600000, job});
    checkCancellation(job);
    return {message: 'Restic-Repository geprüft (Struktur/Metadaten)'};
  }
  if (job.type === 'snapshots') {
    status.snapshots[profile.id] = formatOf(profile) === 'zip' ? await zipFilesFor(profile, repo, job) : await snapshots(repo, job);
    checkCancellation(job);
    return {message: `${status.snapshots[profile.id].length} Sicherungsstände geladen`, };
  }
  if (job.type === 'restore') {
    if (formatOf(profile) === 'zip') throw backupJobError('backup.errors.zipRestoreViaPreview');
    const snapshotId = job.snapshotId;
    if (!/^(latest|[0-9a-f]{8,64})$/i.test(snapshotId || '')) throw backupJobError('backup.errors.invalidSnapshotId');
    const target = path.join(CONTROL, 'restores', profile.id, job.id);
    fs.mkdirSync(target, {recursive: true, mode: 0o700});
    try {
      await restic(repo, ['restore', snapshotId, '--target', target]);
    } catch (error) {
      fs.rmSync(target, {recursive: true, force: true});
      throw error;
    }
    return {
      message: 'Wiederherstellung in separaten Prüf-Ordner abgeschlossen. Laufende Sammlung unverändert.',
      restorePath: target,
    };
  }
  throw backupJobError('backup.errors.unknownJobType');
}
const EMPTY_STATUS = {
  updatedAt: null, timeZone: TZ, jobs: [], snapshots: {},
  remotes: [],
};
/**
 * Creates the backup worker, recovering interrupted jobs and maintaining queue state.
 *
 * @return {!Object} Worker startup and queue-processing operations.
 */
export function createWorker() {
  const status = readBackupControlJson(CONTROL, 'worker-status.json', EMPTY_STATUS);
  status.jobs = (status.jobs || []).map(job => {
    if (job.state !== 'running') return job;
    const {error, ...rest} = job;
    return {
      ...rest, state: 'failed',
      errorCode: 'backup.errors.workerInterrupted',
    };
  });
  status.snapshots ||= {};
  status.remotes ||= [];
  const schedule = readBackupControlJson(CONTROL, 'schedule-state.json', {});
  let busy = false;
  /**
   * Converts date information for the flush operation.
   */
  function flush() {
    status.updatedAt = new Date().toISOString();
    status.timeZone = TZ;
    status.jobs = status.jobs.slice(0, 100);
    writeBackupControlJson(CONTROL, 'worker-status.json', status);
  }

  /**
   * Refreshes configured rclone remote names, clearing the list if discovery fails.
   * @return {!Promise<*>} Completion of remote discovery.
   */
  async function loadRemotes() {
    try {
      const result = await runCommand('rclone', ['listremotes'], {timeout: 15000});
      status.remotes = result.split(/\r?\n/).map(s => s.trim().replace(/:$/, '')).filter(isBackupRemoteName);
    } catch {status.remotes = [];}
  }

  /**
   * Writes schedule due data to the local filesystem.
   */
  function scheduleDue() {
    for (const profile of loadProfiles()) {
      const slot = dueSlot(profile);
      if (!slot || schedule[profile.id] === slot) continue;
      const job = {
        id: crypto.randomUUID(),
        profileId: profile.id,
        type: 'run',
        createdAt: new Date().toISOString(),
        scheduled: true,
      };
      const file = path.join(CONTROL, 'jobs', `${job.id}.json`);
      writeDurableFile(file, JSON.stringify(job), {exclusive: true});
      schedule[profile.id] = slot;
      writeBackupControlJson(CONTROL, 'schedule-state.json', schedule);
    }
  }

  /**
   * Processes due schedules and queued jobs serially, skipping overlapping queue runs.
   */
  async function processQueue() {
    if (busy) return;
    busy = true;
    try {
      scheduleDue();
      const dir = path.join(CONTROL, 'jobs');
      ensureDurableDirectory(dir);
      for (const name of fs.readdirSync(dir)) {
        if (name.endsWith('.cancel') && SAFE_ID.test(name.slice(0, -7)) && !fs.existsSync(path.join(dir, `${name.slice(0, -7)}.json`))) fs.rmSync(path.join(dir, name), {force: true});
      }
      const files = fs.readdirSync(dir).filter(f => SAFE_ID.test(f.replace(/\.json$/, '')) && f.endsWith('.json')).sort();
      for (const file of files) {
        const full = path.join(dir, file);
        let job;
        try {job = JSON.parse(fs.readFileSync(full, 'utf8'));}
        catch {fs.unlinkSync(full); continue;}
        if (!SAFE_ID.test(job.id) || file !== `${job.id}.json` || !SAFE_ID.test(job.profileId) || !TYPES.has(job.type)) {
          fs.unlinkSync(full); continue;
        }
        const log = {
          ...job, state: 'running', startedAt: new Date().toISOString(),
        };
        status.jobs.unshift(log);
        flush();
        try {
          const profile = loadProfiles().find(profile => profile.id === job.profileId);
          if (!profile) throw backupJobError('backup.errors.profileMissing');
          const result = await executeJob(job, profile, status);
          Object.assign(
            log,
            {
              state: 'success', finishedAt: new Date().toISOString(), ...result,
            }
          );
        } catch (error) {
          if (error.name === 'AbortError') {
            Object.assign(log, {state: 'cancelled', finishedAt: new Date().toISOString()});
          } else {
            const diagnostic = serializeBackupJobError(error);
            Object.assign(log, {
              state: 'failed',
              finishedAt: new Date().toISOString(),
              ...diagnostic,
            });
            logBackupJobFailure(job.id, diagnostic, error);
          }
        } finally {
          flush();
          fs.unlinkSync(full);
          fs.rmSync(path.join(dir, `${job.id}.cancel`), {force: true});
        }
      }
    } finally {busy = false; flush();}
  }

  /**
   * Loads remote configuration, processes initial jobs and starts periodic worker timers.
   * @return {!Promise<*>} Completion of initial worker startup.
   */
  async function start() {
    await loadRemotes();
    flush();
    await processQueue();
    // Unref is not used: the worker must stay alive to execute schedules.
    setInterval(() => {
      processQueue().catch(error => console.error('Backup-Worker:', error));
    }, 15000);
    setInterval(
      () => {loadRemotes().then(flush).catch(console.error);},
      300000
    );
    console.log(`Backup-Worker gestartet (Zeitzone: ${TZ})`);
  }
  return {
    start, processQueue,
    /**
     * Returns the current backup-worker status snapshot.
     * @return {Object} Current in-memory status record.
     */
    getStatus: () => status,
  };
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  createWorker().start().catch(error => {console.error(error); process.exitCode = 1;});
}
