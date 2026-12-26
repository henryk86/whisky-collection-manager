import {readCaptureProfileStore, writeCaptureProfileStore, classifyCaptureProfiles} from '../storage/capture-profile-store.js';
import {normalizeCaptureProfiles} from '../../shared/capture-profiles.js';
import {sessionInfo} from './auth.js';
import {fail} from '../domain/errors.js';
import {editRevision, requireEditRevision} from '../domain/edit-revision.js';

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
 * Derives an account-local revision for conditional profile updates.
 * @param {Object[]} profiles Current profiles belonging to one account.
 * @return {string} Revision digest.
 */
function revision(profiles) {return editRevision({profiles});}

/**
 * Returns custom profiles and their revision without changing pairing or queue status.
 * @param {import('node:http').IncomingMessage} request Authenticated application request.
 * @return {{profiles: Object[], invalidProfiles: {index: number, name: string, source: string}[], editRevision: string, revision: string}} Account's profile configuration.
 */
export function getCaptureProfiles(request) {
  let store;
  try {store = readCaptureProfileStore();}
  catch {throw fail('Capture profile file needs manual recovery', 503, 'api.errors.captureProfilesStorageInvalid');}
  const records = store.profilesByUser[owner(request)] || [];
  const {profiles, invalidProfiles} = classifyCaptureProfiles(records);
  const editRevision = revision(records);
  return {profiles, invalidProfiles, editRevision, revision: editRevision.slice(1, -1)};
}

/**
 * Atomically publishes only the caller's validated profiles with optimistic concurrency.
 * @param {import('node:http').IncomingMessage} request Authenticated application request.
 * @param {unknown} input Submitted profiles and current revision.
 * @return {{profiles: Object[], invalidProfiles: {index: number, name: string, source: string}[], editRevision: string, revision: string}} Confirmed configuration.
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
  let store;
  try {store = readCaptureProfileStore();}
  catch {throw fail('Capture profile file needs manual recovery', 503, 'api.errors.captureProfilesStorageInvalid');}
  const scope = owner(request);
  const current = store.profilesByUser[scope] || [];
  requireEditRevision({profiles: current}, condition);
  // Legacy clients may still submit the unquoted body digest. A supplied
  // body validator is never silently ignored, even when If-Match is present.
  if (payload.revision !== undefined && payload.revision !== revision(current).slice(1, -1)) {
    if (condition !== undefined) throw fail('Record changed during editing', 412, 'api.errors.editConflict');
    throw fail('Capture profiles changed', 409, 'api.errors.captureProfilesChanged');
  }
  // Keep damaged records unchanged as JSON values. Only an explicit repair
  // request may replace them; ordinary edits never erase unknown legacy fields.
  const {invalidProfiles} = classifyCaptureProfiles(current);
  const invalid = new Set(invalidProfiles.map(item => item.index));
  const remaining = new Map(profiles.map(profile => [profile.id, profile]));
  const updated = current.flatMap((record, index) => {
    if (invalid.has(index)) return [record];
    const recordId = /** @type {{id: string}} */ (record).id;
    if (!remaining.has(recordId)) return [];
    const next = remaining.get(recordId);
    remaining.delete(recordId);
    return [next];
  });
  updated.push(...remaining.values());
  store.profilesByUser[scope] = updated;
  writeCaptureProfileStore(store);
  const editRevision = revision(updated);
  return {profiles, invalidProfiles: classifyCaptureProfiles(updated).invalidProfiles,
    editRevision, revision: editRevision.slice(1, -1)};
}

/**
 * Replaces one explicitly selected invalid record with a corrected profile.
 * Unrelated records are never normalized, reordered or discarded.
 * @param {import('node:http').IncomingMessage} request Authenticated request with a strong edit validator.
 * @param {unknown} input Index and replacement validated against the current account snapshot.
 * @return {{profiles: Object[], invalidProfiles: Object[], editRevision: string, revision: string}} Updated account configuration.
 */
export function repairCaptureProfile(request, input) {
  const condition = request.headers['if-match'];
  const payload = /** @type {Record<string, unknown>} */ (input);
  if (!payload || !Number.isSafeInteger(payload.index) || typeof payload.index !== 'number' || payload.index < 0 || !payload.profile) {
    throw fail('Invalid capture profile repair request', 400, 'api.errors.invalidCaptureProfiles');
  }
  let replacement;
  try {[replacement] = normalizeCaptureProfiles([payload.profile]);}
  catch {throw fail('Invalid capture profile replacement', 400, 'api.errors.invalidCaptureProfiles');}
  let store;
  try {store = readCaptureProfileStore();}
  catch {throw fail('Capture profile file needs manual recovery', 503, 'api.errors.captureProfilesStorageInvalid');}
  const scope = owner(request);
  const records = store.profilesByUser[scope] || [];
  requireEditRevision({profiles: records}, condition);
  const index = /** @type {number} */ (payload.index);
  const invalid = classifyCaptureProfiles(records).invalidProfiles;
  if (!invalid.some(item => item.index === index)) {
    throw fail('Capture profile does not need repair', 400, 'api.errors.invalidCaptureProfiles');
  }
  const updated = records.slice();
  updated[index] = replacement;
  if (classifyCaptureProfiles(updated).invalidProfiles.some(item => item.index === index)) {
    throw fail('Capture profile replacement conflicts with an existing ID', 400, 'api.errors.invalidCaptureProfiles');
  }
  store.profilesByUser[scope] = updated;
  writeCaptureProfileStore(store);
  const editRevision = revision(updated);
  const result = classifyCaptureProfiles(updated);
  return {...result, editRevision, revision: editRevision.slice(1, -1)};
}
