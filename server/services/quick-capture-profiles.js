import fs from 'node:fs';
import path from 'node:path';
import {DATA_DIR} from '../storage/paths.js';
import {writeDurableFile} from '../../shared/durable-files.js';
import {normalizeCaptureProfiles} from '../../shared/capture-profiles.js';
import {sessionInfo} from './auth.js';
import {fail} from '../domain/errors.js';
import {editRevision, requireEditRevision} from '../domain/edit-revision.js';

const filename = path.join(DATA_DIR, 'capture-profiles.json');

/**
 * Resolves the authenticated account without exposing another user's profile configuration.
 * @param {import('node:http').IncomingMessage} request Authenticated application request.
 * @return {string} Account-scoped storage key.
 */
function owner(request) {
  const user = sessionInfo(request).user;
  if (user?.mustChangePassword) throw fail('Password change required', 403, 'api.errors.passwordChangeRequired');
  return user?.id || 'guest';
}

/**
 * Reads the independent profile sidecar, which participates in full data-directory backups.
 * @return {Record<string, Object[]>} Account-keyed profile definitions.
 */
function readProfiles() {
  try {
    if (!fs.lstatSync(filename).isFile()) throw Error('Invalid capture profile file');
    const data = JSON.parse(fs.readFileSync(filename, 'utf8'));
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw Error('Invalid capture profile data');
    return data;
  } catch (error) {
    if (error.code === 'ENOENT') return {};
    throw error;
  }
}

/**
 * Derives an account-local revision for conditional profile updates.
 * @param {Object[]} profiles Current profiles belonging to one account.
 * @return {string} Revision digest.
 */
function revision(profiles) {return editRevision({profiles});}

/**
 * Returns custom profiles and their revision without changing pairing or queue status.
 * @param {import('node:http').IncomingMessage} request Authenticated application request.
 * @return {{profiles: Object[], editRevision: string, revision: string}} Account's profile configuration.
 */
export function getCaptureProfiles(request) {
  const profiles = normalizeCaptureProfiles(readProfiles()[owner(request)] || []);
  const editRevision = revision(profiles);
  return {profiles, editRevision, revision: editRevision.slice(1, -1)};
}

/**
 * Atomically publishes only the caller's validated profiles with optimistic concurrency.
 * @param {import('node:http').IncomingMessage} request Authenticated application request.
 * @param {unknown} input Submitted profiles and current revision.
 * @return {{profiles: Object[], editRevision: string, revision: string}} Confirmed configuration.
 */
export function putCaptureProfiles(request, input) {
  const payload = /** @type {{revision?: unknown, profiles?: unknown}|null} */ (input);
  const condition = request.headers['if-match'];
  if (condition !== undefined && typeof condition !== 'string')
    throw fail('Invalid edit condition', 412, 'api.errors.editConflict');
  if (!payload || typeof payload !== 'object' || Array.isArray(payload) ||
    (typeof condition !== 'string' && typeof payload.revision !== 'string') ||
    (payload.revision !== undefined && typeof payload.revision !== 'string')) {
    throw fail('Invalid capture profile request', 400, 'api.errors.invalidCaptureProfiles');
  }
  let profiles;
  try {profiles = normalizeCaptureProfiles(payload.profiles);}
  catch {throw fail('Invalid capture profile configuration', 400, 'api.errors.invalidCaptureProfiles');}
  const data = readProfiles();
  const scope = owner(request);
  const current = normalizeCaptureProfiles(data[scope] || []);
  requireEditRevision({profiles: current}, condition);
  // Legacy clients may still submit the unquoted body digest. A supplied
  // body validator is never silently ignored, even when If-Match is present.
  if (payload.revision !== undefined && payload.revision !== revision(current).slice(1, -1)) {
    if (condition !== undefined) throw fail('Record changed during editing', 412, 'api.errors.editConflict');
    throw fail('Capture profiles changed', 409, 'api.errors.captureProfilesChanged');
  }
  data[scope] = profiles;
  writeDurableFile(filename, `${JSON.stringify(data, null, 2)}\n`);
  const editRevision = revision(profiles);
  return {profiles, editRevision, revision: editRevision.slice(1, -1)};
}
