/** Independent, versioned quick-capture profile sidecar, separate from collection schema migrations. */
import fs from 'node:fs';
import path from 'node:path';
import {DATA_DIR} from './paths.js';
import {writeDurableFile} from '../../shared/durable-files.js';
import {normalizeCaptureProfiles} from '../../shared/capture-profiles.js';

export const CAPTURE_PROFILE_SCHEMA_VERSION = 1;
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
    if (stat.size > 256 * 1024) throw Error('Capture profile sidecar exceeds maximum size');
    return parseCaptureProfileStore(JSON.parse(fs.readFileSync(filename, 'utf8')));
  } catch (error) {
    if (error.code === 'ENOENT') return {schemaVersion: CAPTURE_PROFILE_SCHEMA_VERSION, profilesByUser: Object.create(null)};
    throw error;
  }
}

/**
 * Atomically publishes the versioned envelope after a complete in-memory validation.
 * @param {{schemaVersion: number, profilesByUser: Record<string, unknown[]>}} store Sidecar to persist.
 */
export function writeCaptureProfileStore(store) {
  const checked = parseCaptureProfileStore(store);
  writeDurableFile(FILE, `${JSON.stringify(checked, null, 2)}\n`);
}

/**
 * Rejects corrupt or future-format backup profiles before the restore commit.
 * A missing sidecar is valid for backups predating optional capture profiles.
 * @param {string} filename Extracted backup sidecar path.
 */
export function validateCaptureProfileRestore(filename) {
  // lstat inside the reader also rejects dangling links. existsSync would
  // incorrectly treat such a link as a missing optional sidecar.
  const store = readCaptureProfileStore(filename);
  for (const records of Object.values(store.profilesByUser)) {
    const {invalidProfiles} = classifyCaptureProfiles(records);
    if (invalidProfiles.length) throw Error('Backup contains invalid capture profiles');
  }
}

/**
 * Deletes an account's profile records while retaining unrelated and invalid records.
 * Callers must finish account deletion only after this durable cleanup succeeds.
 * @param {string} id Account identifier to remove.
 * @return {(() => void)|null} Rollback for a later failed user-store write.
 */
export function removeAccountCaptureProfiles(id) {
  const store = readCaptureProfileStore();
  if (!Object.hasOwn(store.profilesByUser, id)) return null;
  const previous = structuredClone(store);
  delete store.profilesByUser[id];
  writeCaptureProfileStore(store);
  return () => writeCaptureProfileStore(previous);
}
