/** Independent, versioned quick-capture profile sidecar, separate from collection schema migrations. */
import fs from 'node:fs';
import path from 'node:path';
import {DATA_DIR} from './paths.js';
import {writeDurableFile} from '../../shared/durable-files.js';
import {normalizeCaptureProfiles} from '../../shared/capture-profiles.js';
import {fail} from '../domain/errors.js';

export const CAPTURE_PROFILE_SCHEMA_VERSION = 1;
/**
 * Shared read and write limit of the complete sidecar. A confirmed write must
 * always be readable again, so both directions use exactly this value.
 */
export const MAX_CAPTURE_PROFILE_BYTES = 4 * 1024 * 1024;
const FILE = path.join(DATA_DIR, 'capture-profiles.json');

/**
 * Validates the independent file envelope without discarding malformed profile records.
 * The original per-account arrays remain intact for explicit repair. Legacy maps are
 * read without rewriting the file; the next authorized mutation publishes version 1.
 * @param {unknown} source Parsed file contents.
 * @return {{schemaVersion: number, profilesByUser: Record<string, unknown[]>}} Validated envelope and unchanged records.
 */
export function parseCaptureProfileStore(source) {
  if (!source || typeof source !== 'object' || Array.isArray(source)) throw Error('Invalid capture profile sidecar');
  const payload = /** @type {Record<string, unknown>} */ (source);
  const versioned = Object.hasOwn(payload, 'schemaVersion') || Object.hasOwn(payload, 'profilesByUser');
  if (versioned && (payload.schemaVersion !== CAPTURE_PROFILE_SCHEMA_VERSION ||
    !Object.hasOwn(payload, 'profilesByUser') || Object.keys(payload).some(key => !['schemaVersion', 'profilesByUser'].includes(key)))) {
    throw Error('Unsupported capture profile sidecar schema');
  }
  const entries = versioned ? payload.profilesByUser : payload;
  if (!entries || typeof entries !== 'object' || Array.isArray(entries) || Object.keys(entries).length > 500) {
    throw Error('Invalid capture profile account map');
  }
  const profilesByUser = Object.create(null);
  for (const [account, records] of Object.entries(entries)) {
    if (!/^(?:guest|[a-zA-Z0-9_-]{1,128})$/.test(account) || !Array.isArray(records) || records.length > 20) {
      throw Error('Invalid capture profile account entries');
    }
    profilesByUser[account] = records;
  }
  return {schemaVersion: CAPTURE_PROFILE_SCHEMA_VERSION, profilesByUser};
}

/**
 * Classifies each profile independently, preserving unknown records for targeted repair.
 * @param {unknown[]} records Original account records.
 * @return {{profiles: Object[], invalidProfiles: {index: number, name: string, source: string}[]}} Valid and repairable records.
 */
export function classifyCaptureProfiles(records) {
  const profiles = [];
  const invalidProfiles = [];
  const ids = new Set();
  records.forEach((value, index) => {
    try {
      const [profile] = normalizeCaptureProfiles([value]);
      if (ids.has(profile.id)) throw Error('Duplicate capture profile identity');
      ids.add(profile.id);
      profiles.push(profile);
    } catch {
      const candidate = value && typeof value === 'object' && !Array.isArray(value) ?
        /** @type {Record<string, unknown>} */ (value) : null;
      const name = typeof candidate?.name === 'string' ? candidate.name.slice(0, 80) : '';
      invalidProfiles.push({index, name, source: JSON.stringify(value, null, 2)});
    }
  });
  return {profiles, invalidProfiles};
}

/**
 * Reads a sidecar without writing migrations or silently replacing corrupt bytes.
 * @param {string=} filename Optional extracted-backup file for validation.
 * @return {{schemaVersion: number, profilesByUser: Record<string, unknown[]>}} Complete sidecar envelope.
 */
export function readCaptureProfileStore(filename = FILE) {
  try {
    if (!fs.lstatSync(filename).isFile()) throw Error('Capture profile path is not a regular file');
    const stat = fs.statSync(filename);
    if (stat.size > MAX_CAPTURE_PROFILE_BYTES) throw Error('Capture profile sidecar exceeds maximum size');
    return parseCaptureProfileStore(JSON.parse(fs.readFileSync(filename, 'utf8')));
  } catch (error) {
    if (error.code === 'ENOENT') return {schemaVersion: CAPTURE_PROFILE_SCHEMA_VERSION, profilesByUser: Object.create(null)};
    throw error;
  }
}

/**
 * Reads the live sidecar for an API operation. Damaged bytes stay untouched and
 * are reported with one stable error code instead of an internal server error.
 * @return {{schemaVersion: number, profilesByUser: Record<string, unknown[]>}} Complete live sidecar envelope.
 * @throws {HttpError} With status 503 if the file needs manual recovery.
 */
export function requireCaptureProfileStore() {
  try {return readCaptureProfileStore();}
  catch {throw fail('Capture profile file needs manual recovery', 503, 'api.errors.captureProfilesStorageInvalid');}
}

/**
 * Atomically publishes the versioned envelope after a complete in-memory validation.
 * @param {{schemaVersion: number, profilesByUser: Record<string, unknown[]>}} store Sidecar to persist.
 * @throws {HttpError} With status 413 before writing if the result could not be read again.
 */
export function writeCaptureProfileStore(store) {
  const contents = `${JSON.stringify(parseCaptureProfileStore(store), null, 2)}\n`;
  if (Buffer.byteLength(contents) > MAX_CAPTURE_PROFILE_BYTES) {
    throw fail('Capture profile sidecar exceeds maximum size', 413, 'api.errors.captureProfilesTooLarge');
  }
  writeDurableFile(FILE, contents);
}

/**
 * Assesses backup profiles without making the collection depend on them. The
 * live application tolerates damaged records and unreadable contents, so a
 * restore keeps the same bytes and only reports the damage for the preview.
 * A missing sidecar is valid for backups predating optional capture profiles.
 * @param {string} filename Extracted backup sidecar path.
 * @return {boolean} Whether profiles need attention after the restore.
 * @throws {Error} If the path is not a regular file, including dangling links.
 */
export function captureProfileRestoreDamaged(filename) {
  // existsSync would treat a dangling link as a missing optional sidecar.
  const stat = fs.lstatSync(filename, {throwIfNoEntry: false});
  if (!stat) return false;
  if (!stat.isFile()) throw Error('Capture profile path is not a regular file');
  try {
    return Object.values(readCaptureProfileStore(filename).profilesByUser)
      .some(records => classifyCaptureProfiles(records).invalidProfiles.length > 0);
  } catch {return true;}
}

/**
 * Deletes an account's profile records while retaining unrelated and invalid records.
 * Callers must finish account deletion only after this durable cleanup succeeds.
 * @param {string} id Account identifier to remove.
 * @return {(() => void)|null} Rollback for a later failed user-store write.
 */
export function removeAccountCaptureProfiles(id) {
  const store = requireCaptureProfileStore();
  if (!Object.hasOwn(store.profilesByUser, id)) return null;
  const previous = structuredClone(store);
  delete store.profilesByUser[id];
  writeCaptureProfileStore(store);
  return () => writeCaptureProfileStore(previous);
}
