/** Backup administration is deliberately separate from collection.json.
 * The web process never receives cloud credentials or restic encryption keys.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {fail} from '../domain/errors.js';
import {listRestoreSafetyBackups} from './restore-safety-backups.js';
import {authorizeBackupAdministrator} from './auth.js';
import {read} from '../storage/collection-store.js';
import {loadCollectionFiles} from '../storage/collection-files.js';
import {DATA_DIR, IMAGE_DIR, DOCUMENT_DIR, DATA_FILE}
  from '../storage/paths.js';
import {hasBackupPassword, saveBackupPassword}
  from '../../shared/backup-password.js';
import {ensureDurableDirectory, writeDurableFile, syncDirectory, syncTree} from '../../shared/durable-files.js';

import {readBackupControlJson, writeBackupControlJson} from '../../shared/backup-control.js';
import {isBackupTargetPath, isBackupRemoteName} from '../../shared/backup-targets.js';

const CONTROL = process.env.BACKUP_CONTROL_DIR ? path.resolve(process.env.BACKUP_CONTROL_DIR) : null;
const PROVIDERS = new Set([
  'local',
  'dropbox',
  'google-drive',
  'onedrive',
  'sftp',
  's3',
  'webdav',
  'other',
]);
const FREQUENCIES = new Set(['hourly', 'daily', 'weekly']);
const FORMATS = new Set(['zip']); // Restic remains readable for legacy profiles only
export const ZIP_FILENAME =
  new RegExp(
    '^whisky-backup-\\d{4}-\\d{2}-\\d{2}T\\d{2}' + '-\\d{2}-\\d{2}(?:-\\d{3})?-[0-9a-f]{8}\\.z' + 'ip$',
    'i'
  );
const ID = /^[0-9a-f]{8}-[0-9a-f-]{20,50}$/i;
const PROFILE_FILE = 'profiles.json';
const STATUS_FILE = 'worker-status.json';

/**
 * Reads a backup secret from a mounted file or an environment variable.
 *
 * @param {string} name Environment variable or setting name.
 * @return {string} Trimmed secret, or an empty string if a secret file
 *     cannot be read or no value is configured.
 */
function secret(name) {
  const file = process.env[`${name}_FILE`];
  if (file) {
    try {return fs.readFileSync(file, 'utf8').trim();}
    catch {return '';}
  }
  return String(process.env[name] || '').trim();
}

/**
 * Compares access tokens using SHA-256 and a timing-safe digest comparison.
 *
 * @param {string} actual Expected credential stored by the service.
 * @param {*} provided Untrusted token supplied by the requester.
 * @return {boolean} True only for a matching token of sufficient length.
 */
function secureEqual(actual, provided) {
  if (!actual || actual.length < 24 || !provided || typeof provided !== 'string') return false;
  const expected = crypto.createHash('sha256').update(actual).digest();
  const received = crypto.createHash('sha256').update(provided).digest();
  return crypto.timingSafeEqual(expected, received);
}

/**
 * Rejects backup operations unless the control directory and admin token exist.
 * @throws {Error} If backup administration is not configured.
 */
function assertConfigured() {
  if (!CONTROL || !secret('BACKUP_ADMIN_TOKEN')) {
    throw fail(
      'Backup-Verwaltung nicht eingerichtet. Siehe docs/DOCKER_BACKUP.md.',
      503,
      "api.errors.backupManagementIsNotConfiguredSeeDocsDOCKERBACKUPMd"
    );
  }
}

/**
 * Ensures the caller is authorized for administrator backup actions.
 *
 * @param {!Object} req Incoming HTTP request.
 */
export function authorizeAdmin(req) {
  authorizeBackupAdministrator(req);
  assertConfigured();
  if (!secureEqual(secret('BACKUP_ADMIN_TOKEN'), req.headers['x-backup-admin-token'])) {
    throw fail(
      'Backup-Verwaltung gesperrt: Administrator-Schlüssel erforderlich.',
      401,
      "api.errors.backupManagementIsLockedAdministratorKeyRequired"
    );
  }
}

/**
 * Ensures the background worker can perform its backup action.
 *
 * @param {!Object} req Incoming HTTP request.
 */
export function authorizeWorker(req) {
  if (!CONTROL || !secureEqual(secret('BACKUP_WORKER_TOKEN'), req.headers['x-backup-worker-token'])) {
    throw fail('Backup-Worker nicht autorisiert.', 403, "api.errors.backupWorkerIsNotAuthorized");
  }
}

/**
 * Loads and validates the on-disk backup profile catalog.
 * @return {Object} Version-one profile document, or the empty initial catalog.
 */
function profiles() {
  const value = readBackupControlJson(CONTROL, PROFILE_FILE, {version: 1, profiles: []});
  if (value.version !== 1 || !Array.isArray(value.profiles)) throw Error('Ungültige Backup-Profilkonfiguration');
  return value;
}

/**
 * Validates and trims a required bounded text field.
 *
 * @param {*} value Untrusted text value.
 * @param {string} title Field identifier used in validation errors.
 * @param {number=} max Maximum input length before trimming.
 * @return {string} Nonempty trimmed text.
 * @throws {Error} HTTP 400 validation error for missing, non-string or oversized input.
 */
function string(value, title, max = 80) {
  if (typeof value !== 'string' || !value.trim() || value.length > max) throw fail(`${title}: ungültiger Wert`, 400, "api.errors.invalidField", {field: title});
  return value.trim();
}

/**
 * Validates an integer against inclusive bounds without coercing strings.
 *
 * @param {*} value Untrusted integer candidate.
 * @param {number} min Inclusive lower limit.
 * @param {number} max Inclusive upper limit.
 * @param {string} label Field identifier for validation errors.
 * @return {number} Validated integer.
 * @throws {Error} HTTP 400 error when the value is not an integer in range.
 */
function number(value, min, max, label) {
  if (!Number.isInteger(value) || value < min || value > max) throw fail(`${label}: außerhalb des gültigen Bereichs`, 400, "api.errors.fieldOutOfRange", {field: label});
  return value;
}

/**
 * Restricts backup destinations to non-hidden relative path segments without traversal.
 *
 * @param {*} value Untrusted destination path.
 * @return {string} Trimmed, validated relative path with forward slashes.
 * @throws {Error} HTTP 400 error for invalid paths.
 */
export function validateRelativePath(value) {
  const text = string(value, 'targetPath', 180);
  if (!isBackupTargetPath(text)) {
    throw fail(
      'Zielpfad muss relativ sein und darf keine übergeordneten Verzeichnisse enthalten.',
      400,
      "api.errors.destinationPathMustBeRelativeAndMustNotContainParentDirectories"
    );
  }
  return text;
}

/**
 * Validates a new ZIP backup configuration and normalizes schedule and retention defaults.
 *
 * @param {*} input Untrusted profile request body.
 * @return {import('../../shared/backup-profile-types.js').BackupProfileConfig} Validated configuration; no credentials or generated ID.
 * @throws {Error} HTTP 400 error for unsupported providers, legacy write formats, invalid destination or retention and schedule fields.
 */
export function validateProfile(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw fail('Ungültiges Backup-Profil', 400, "api.errors.invalidBackupProfile");
  const provider = string(input.provider, 'provider', 32);
  const format = input.format ?? 'zip';
  if (!FORMATS.has(format)) throw fail('Unbekanntes Backup-Format', 400, "api.errors.unknownBackupFormat");
  if (!PROVIDERS.has(provider)) throw fail('Unbekannter Backup-Anbieter', 400, "api.errors.unknownBackupProvider");
  const remote = provider === 'local' ? '' : string(input.remote, 'remote', 50);
  if (remote && !isBackupRemoteName(remote)) throw fail(
    'Rclone-Verbindung darf nur Buchstaben, Zahlen, - und _ enthalten',
    400,
    "api.errors.rcloneConnectionMayContainOnlyLettersDigitsAnd"
  );
  const frequency = input.schedule?.frequency ?? 'daily';
  if (!FREQUENCIES.has(frequency)) throw fail('Unbekannter Zeitplan', 400, "api.errors.unknownSchedule");
  const schedule = {
    frequency,
    hour: number(input.schedule?.hour ?? 2, 0, 23, 'scheduleHour'),
    minute: number(input.schedule?.minute ?? 0, 0, 59, 'scheduleMinute'),
    weekday: number(input.schedule?.weekday ?? 0, 0, 6, 'scheduleWeekday'),
  };
  const retention = {
    daily: number(input.retention?.daily ?? 7, 0, 366, 'retentionDaily'),
    weekly: number(input.retention?.weekly ?? 4, 0, 104, 'retentionWeekly'),
    monthly: number(input.retention?.monthly ?? 12, 0, 120, 'retentionMonthly'),
  };
  if (Object.values(retention).every(value => !value)) throw fail('Mindestens eine Aufbewahrungsregel erforderlich', 400, "api.errors.atLeastOneRetentionRuleIsRequired");
  if (provider === 'local' && validateRelativePath(input.targetPath).split('/').length !== 2) {
    throw fail(
      'Lokales Backup-Ziel muss aus Laufwerk und Ordner bestehen, z. B. usb/whisky-backups',
      400,
      "api.errors.localBackupDestinationMustIncludeADriveAndFolderEGUsbWhiskyBackups"
    );
  }
  const result = {
    name: string(input.name, 'Profilname'),
    provider: /** @type {import('../../shared/backup-profile-types.js').BackupProvider} */ (provider),
    format,
    remote,
    targetPath: validateRelativePath(input.targetPath),
    enabled: input.enabled !== false,
    schedule,
    retention,
  };
  return result;
}

/**
 * Updates the password used to encrypt new backup archives.
 *
 * @param {!Object} req Incoming HTTP request.
 * @param {*} input Input to process.
 * @return {!Object} Current backup-password configuration status after the update.
 */
export function setZipPassword(req, input) {
  authorizeAdmin(req);
  if (typeof input?.password !== 'string' || input.password !== input.confirm) throw fail('Passwörter stimmen nicht überein', 400, "api.errors.passwordsDoNotMatch");
  try {saveBackupPassword(input.password, input.previous);}
  catch (error) {
    throw fail(error.message, 400, "api.errors.invalidBackupProfile");
  }
  return {
    passwordConfigured: true,
    message: 'Backup-Passwort gespeichert. Künftige ZIPs sind AES-256-geschützt.',
  };
}

/**
 * Reads pending non-destructive jobs from the existing durable worker queue.
 * A job file remains present until the worker has finished it.
 * @return {{id: string, profileId: string, type: string, createdAt: string, state: string}[]} Active queue descriptors.
 */
function pendingBackgroundJobs() {
  const dir = path.join(CONTROL, 'jobs');
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).flatMap(name => {
    if (!/^[a-f0-9-]{36}\.json$/.test(name)) return [];
    try {
      const job = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
      if (name !== `${job.id}.json` || typeof job.profileId !== 'string' || typeof job.createdAt !== 'string' || !['run', 'check', 'test', 'snapshots'].includes(job.type)) return [];
      return [{id: job.id, profileId: job.profileId, type: job.type, createdAt: job.createdAt, state: 'queued'}];
    } catch {return [];} // Worker may have just removed a completed queue file.
  });
}

/**
 * Retrieves dashboard for backups.
 *
 * @param {!Object} req Incoming HTTP request.
 * @return {!Object} Backup dashboard including profiles, worker jobs, targets and status.
 */
export function getDashboard(req) {
  authorizeAdmin(req);
  const status = readBackupControlJson(CONTROL, STATUS_FILE, {updatedAt: null, jobs: [], snapshots: {}, remotes: []});
  const lastUpdate = status.updatedAt ? Date.parse(status.updatedAt) : 0;
  const targets = [];
  const root = path.resolve(process.env.BACKUP_TARGET_ROOT || '/backup-targets');
  try {
    for (const dirent of fs.readdirSync(root, {withFileTypes: true})) {
      if (!dirent.isDirectory() || !/^[a-zA-Z0-9_-]{1,50}$/.test(dirent.name)) continue;
      const marker = path.join(root, dirent.name, '.whisky-backup-target');
      if (fs.existsSync(marker) && fs.lstatSync(marker).isFile()) {
        targets.push({
          name: dirent.name,
          label: dirent.name === 'usb' ? 'USB-Stick' : dirent.name,
        });
      }
    }
  } catch { /* optional target path missing */}
  const configuredProfiles = profiles().profiles;
  const snapshots = {...(status.snapshots || {})};
  for (const profile of configuredProfiles) {
    if (profile.format === 'zip' && profile.provider !== 'local' && Array.isArray(snapshots[profile.id])) {
      snapshots[profile.id] = snapshots[profile.id].filter(item => item.publicationVersion === 1);
    }
  }
  const jobs = Array.isArray(status.jobs) ? status.jobs : [];
  const queued = pendingBackgroundJobs().filter(job => !jobs.some(existing => existing.id === job.id));
  return {
    profiles: configuredProfiles,
    targets,
    worker: {
      online: Date.now() - lastUpdate < 120000,
      updatedAt: status.updatedAt || null,
    },
    jobs: [...queued, ...jobs].slice(0, 50).map(job => ['queued', 'running'].includes(job.state) && ID.test(job.id) && fs.existsSync(path.join(CONTROL, 'jobs', `${job.id}.cancel`)) ? {...job, state: 'cancelling'} : job),
    snapshots,
    remotes: Array.isArray(status.remotes) ? status.remotes : [],
    timeZone: status.timeZone || 'Europe/Berlin',
    passwordConfigured: hasBackupPassword(),
    safetyBackups: listRestoreSafetyBackups(),
  };
}

/**
 * Rejects a profile whose local or remote target duplicates another configured profile.
 * @param {Object[]} existing Existing profiles.
 * @param {Object} candidate Candidate backup profile.
 * @param {?string=} excludeId Profile ID excluded when editing in place.
 */
function assertDistinctTarget(existing, candidate, excludeId = null) {
  /**
   * Normalizes the key text for subsequent processing.
   *
   * @param {*} item Current item under consideration.
   * @return {string} Case-insensitive storage-target identity, including Rclone remote for cloud targets.
   */
  const key = item => item.provider === 'local'
    ? `local:${item.targetPath.toLowerCase()}`
    : `rclone:${item.remote.toLowerCase()}:${item.targetPath.toLowerCase()}`;
  if (existing.some(p => p.id !== excludeId && key(p) === key(candidate))) {
    throw fail(
      'Dieses Backup-Ziel wird bereits von einem anderen Profil genutzt. Jedes Profil benötigt ein eigenes Repository.',
      409,
      "api.errors.anotherProfileIsAlreadyUsingThisBackupDestinationEachProfileRequiresItsOwnRepository"
    );
  }
}

/**
 * Authorizes and validates a new backup profile, then persists it with a generated ID and timestamps.
 *
 * @param {!Object} req Incoming HTTP request.
 * @param {*} input Input to process.
 * @return {!Object} Created backup profile.
 */
export function createProfile(req, input) {
  authorizeAdmin(req);
  const data = profiles();
  if (data.profiles.length >= 64) throw fail('Maximal 64 Backup-Profile möglich', 400, "api.errors.atMost64BackupProfilesAreSupported");
  const now = new Date().toISOString();
  const profile = {
    ...validateProfile(input),
    id: crypto.randomUUID(),
    createdAt: now,
    updatedAt: now,
  };
  assertDistinctTarget(data.profiles, profile);
  data.profiles.push(profile);
  writeBackupControlJson(CONTROL, PROFILE_FILE, data);
  return profile;
}

/**
 * Locates a validated backup profile ID in the loaded catalog.
 * @param {Object} data Profile configuration document.
 * @param {string} id Profile ID to locate.
 * @return {number} Index of the existing profile; throws a not-found error otherwise.
 */
function findProfile(data, id) {
  if (!ID.test(id)) throw fail('Ungültige Profil-ID', 404, "api.errors.invalidProfileID");
  const index = data.profiles.findIndex(item => item.id === id);
  if (index < 0) throw fail('Backup-Profil nicht gefunden', 404, "api.errors.backupProfileNotFound");
  return index;
}

/**
 * Updates profile for backups.
 *
 * @param {!Object} req Incoming HTTP request.
 * @param {string} id Identifier used to select the relevant record.
 * @param {*} input Input to process.
 * @return {!Object} Updated and persisted backup profile.
 */
export function updateProfile(req, id, input) {
  authorizeAdmin(req);
  const data = profiles();
  const index = findProfile(data, id);
  const profile = {
    ...validateProfile(input),
    id,
    createdAt: data.profiles[index].createdAt,
    updatedAt: new Date().toISOString(),
  };
  if (data.profiles[index].format !== 'zip' && profile.provider === data.profiles[index].provider &&
    profile.remote === data.profiles[index].remote && profile.targetPath === data.profiles[index].targetPath) {
    throw fail(
      'Altes Restic-Repository: Bitte für ZIP-Sicherungen einen neuen Zielordner auswählen. Das alte Backup bleibt erhalten.',
      400,
      "api.errors.legacyResticRepositoryChooseANewDestinationFolderForZIPBackupsTheOldBackupIsRetained"
    );
  }
  assertDistinctTarget(data.profiles, profile, id);
  data.profiles[index] = profile;
  writeBackupControlJson(CONTROL, PROFILE_FILE, data);
  return profile;
}

/**
 * Clears profile for backups.
 *
 * @param {!Object} req Incoming HTTP request.
 * @param {string} id Identifier used to select the relevant record.
 * @return {!Object} Deletion confirmation with repositoryDeleted false to indicate archives were retained.
 */
export function deleteProfile(req, id) {
  authorizeAdmin(req);
  const data = profiles();
  data.profiles.splice(findProfile(data, id), 1);
  writeBackupControlJson(CONTROL, PROFILE_FILE, data);
  // Archives / Restic repositories and snapshots intentionally remain
  // untouched.
  return {deleted: true, repositoryDeleted: false};
}

/**
 * Schedules a backup job using the configured backup profile.
 *
 * @param {!Object} req Incoming HTTP request.
 * @param {string} profileId Identifier of the configured backup profile.
 * @param {string} type Requested backup job operation; checked against the supported operation list.
 * @param {!Object=} body Request or response body.
 * @return {!Object} Queued job descriptor with its generated identifier and queued flag.
 */
export function queueJob(req, profileId, type, body = {}) {
  authorizeAdmin(req);
  findProfile(profiles(), profileId);
  if (!['run', 'check', 'test', 'snapshots', 'restore', 'prepare'].includes(type)) throw fail('Unbekannter Backup-Auftrag', 400, "api.errors.unknownBackupJob");
  const item = profiles().profiles.find(p => p.id === profileId);
  if (item.format !== 'zip' && type === 'run') throw fail(
    'Dieses Altprofil verwendet Restic. Für neue Sicherungen bitte auf ZIP umstellen.',
    409,
    "api.errors.thisLegacyProfileUsesResticSwitchToZIPForNewBackups"
  );
  if (item.format === 'zip' && type === 'restore') throw fail('ZIP-Sicherungen über die Vorschau einspielen.', 409, "api.errors.restoreZIPBackupsThroughThePreview");
  const job = {
    id: crypto.randomUUID(),
    profileId,
    type,
    createdAt: new Date().toISOString(),
  };
  if (type === 'restore' || type === 'prepare') {
    const isZip = item.format === 'zip';
    if (!(isZip ? body?.snapshotId === 'latest' || ZIP_FILENAME.test(body?.snapshotId || '')
      : /^(latest|[0-9a-f]{8,64})$/i.test(body?.snapshotId || ''))) throw fail('Ungültige Sicherungs-ID', 400, "api.errors.invalidBackupID");
    job.snapshotId = body.snapshotId;
  }
  const existing = pendingBackgroundJobs().find(job => job.profileId === profileId && job.type === type);
  if (existing) return {...existing, queued: true};
  const dir = path.join(CONTROL, 'jobs');
  ensureDurableDirectory(dir);
  writeDurableFile(path.join(dir, `${job.id}.json`), JSON.stringify(job) + '\n');
  return {...job, queued: true};
}

/**
 * Persists cancellation for a non-destructive queued or running job.
 * The worker alone acknowledges termination after cleanup.
 * @param {!Object} req Administrator request.
 * @param {string} id Job identifier.
 * @return {{id: string, state: string}} Cancellation request status.
 */
export function cancelJob(req, id) {
  authorizeAdmin(req);
  if (!ID.test(id) || !pendingBackgroundJobs().some(job => job.id === id)) throw fail('Backup job no longer active', 409, 'api.errors.invalidBackupJobID');
  const marker = path.join(CONTROL, 'jobs', `${id}.cancel`);
  writeDurableFile(marker, '');
  return {id, state: 'cancelling'};
}

/**
 * Only the worker can request a synchronous, consistent source snapshot.
 * Node's event loop processes no app writes while these copies are in
 * progress.
 *
 * @param {!Object} req Incoming HTTP request.
 * @param {string} jobId Worker job identifier used to name the staging directory.
 * @return {!Object} Source-snapshot job identifier and creation status.
 */
export function createSourceSnapshot(req, jobId) {
  authorizeWorker(req);
  if (!ID.test(jobId)) throw fail('Ungültige Backup-Auftrags-ID', 400, "api.errors.invalidBackupJobID");
  const stagingRoot = path.join(CONTROL, 'staging');
  ensureDurableDirectory(stagingRoot);
  const folder = path.join(stagingRoot, jobId);
  // Reuse an already frozen snapshot when a worker was interrupted mid-job.
  if (fs.existsSync(folder)) {
    if (fs.existsSync(path.join(folder, 'data/collection.json'))) return {
      jobId, created: false,
    };
    throw fail('Unvollständiges Backup-Staging vorhanden', 409, "api.errors.incompleteBackupStagingIsPresent");
  }
  const temporary = `${folder}.tmp`;
  // A previous process may have stopped before publishing this snapshot.
  fs.rmSync(temporary, {recursive: true, force: true});
  fs.mkdirSync(temporary, {mode: 0o700});
  try {
    if (!fs.existsSync(DATA_FILE)) throw fail('Sammlungsdatei fehlt', 503, "api.errors.collectionFileIsMissing");
    read(); // Finish any pending multi-file commit before copying.
    for (const [from, name] of [[DATA_DIR, 'data'], [IMAGE_DIR, 'images'],
    [DOCUMENT_DIR, 'documents']]) {
      const dest = path.join(temporary, name);
      if (fs.existsSync(from)) {
        fs.cpSync(from, dest, {recursive: true, dereference: false});
      } else {
        fs.mkdirSync(dest);
      }
    }
    // Validate the complete frozen logical snapshot, including all sidecars.
    loadCollectionFiles(path.join(temporary, 'data'));
    syncTree(temporary);
    fs.renameSync(temporary, folder);
    syncDirectory(path.dirname(folder));
  } catch (error) {
    fs.rmSync(temporary, {recursive: true, force: true});
    throw error;
  }
  return {jobId, created: true};
}

/**
 * Download ZIP archives only from marked local targets; never accept a client
 * path.
 *
 * @param {!Object} req Incoming HTTP request.
 * @param {string} profileId Identifier of the local ZIP backup profile.
 * @param {string} filename File name used to locate the resource.
 * @return {!Object} Authorized local archive path, download filename and ZIP media type.
 */
export function downloadLocalZip(req, profileId, filename) {
  authorizeAdmin(req);
  const data = profiles();
  const profile = data.profiles[findProfile(data, profileId)];
  if (profile.format !== 'zip' || profile.provider !== 'local') throw fail(
    'Direkter Download ist derzeit nur für lokale ZIP-Backups verfügbar',
    400,
    "api.errors.directDownloadIsCurrentlyAvailableOnlyForLocalZIPBackups"
  );
  if (!ZIP_FILENAME.test(filename)) throw fail('Ungültiger Archivname', 400, "api.errors.invalidArchiveName");
  const root = path.resolve(process.env.BACKUP_TARGET_ROOT || '/backup-targets');
  const repository = path.resolve(root, profile.targetPath);
  if (!repository.startsWith(root + path.sep)) throw fail('Ungültiges Backup-Ziel', 400, "api.errors.invalidBackupDestination");
  const marker = path.join(path.dirname(repository), '.whisky-backup-target');
  if (!fs.existsSync(marker) || !fs.lstatSync(marker).isFile()) throw fail('USB-Backup-Ziel nicht eingebunden', 409, "api.errors.usbBackupDestinationIsNotMounted");
  try {
    const actualRepo = fs.realpathSync(repository);
    if (!actualRepo.startsWith(fs.realpathSync(root) + path.sep)) throw fail('Backup-Ziel nicht erlaubt', 403, "api.errors.backupDestinationIsNotAllowed");
    const file = path.join(actualRepo, filename);
    if (!fs.lstatSync(file).isFile()) throw fail('Backup-Datei nicht gefunden', 404, "api.errors.backupFileNotFound");
    return {path: file, filename, type: 'application/zip'};
  } catch (error) {
    if (error?.status) throw error;
    if (error.code === 'ENOENT') throw fail('Backup-Datei nicht gefunden', 404, "api.errors.backupFileNotFound");
    throw error;
  }
}
