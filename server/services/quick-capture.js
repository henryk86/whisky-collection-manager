import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {ROOT} from '../storage/paths.js';
import {writeDurableFile} from '../../shared/durable-files.js';
import {readBottlingProjection, readBottlingBottleIds, collectionETag} from '../storage/collection-store.js';
import {sessionInfo, captureAccounts} from './auth.js';
import {getBottlingStorage} from './warehouse.js';
import {bottlingMetadata} from '../domain/bottling-metadata.js';
import {deleteRevision} from '../domain/edit-revision.js';
import {fail} from '../domain/errors.js';

const filename = path.join(ROOT, '.wcm-quick-capture.json');
const lifetime = 7 * 24 * 60 * 60 * 1000;
const maxGuestSessions = 32;
const maxAccountSessions = 4;
const maxItems = 512;
const onlineWindow = 15000;
/** @type {Map<string, number>} */
const deviceActivity = new Map();

/** @typedef {import('../../shared/types.js').CaptureItem} CaptureItem */
/** @typedef {import('../../shared/types.js').CaptureDevice} CaptureDevice */
/** @typedef {{id?: string, owner: string, producer: string, receiver: string, receiverDevice?: CaptureDevice, code: string, expires: number, done: string[], doneDetails?: CaptureItem[], items: CaptureItem[]}} CaptureSession */
/** @typedef {import('node:http').IncomingMessage} CaptureRequest */
/** @typedef {import('../../shared/types.js').CaptureSnapshot} CaptureSnapshot */
/** @type {CaptureSession[]|null} */
let cachedSessions = null;
let cachedIdentity = null;
/** @type {WeakMap<CaptureSession, {revision: string, items: CaptureItem[]}>} */
const pendingCache = new WeakMap();

/**
 * Reuses bounded workflow metadata until the file changes. Every access still validates expiry and
 * external replacement; mutation callers receive a private copy that cannot leak uncommitted changes.
 * @param {boolean=} writable Whether to isolate a mutation from the read cache.
 * @return {CaptureSession[]} Non-expired sessions, independently of collection persistence.
 */
function sessions(writable = false) {
  try {
    const stat = fs.statSync(filename);
    const identity = `${stat.dev}:${stat.ino}:${stat.size}:${stat.mtimeMs}:${stat.ctimeMs}`;
    if (!cachedSessions || cachedIdentity !== identity) {
      const stored = JSON.parse(fs.readFileSync(filename, 'utf8'));
      if (!Array.isArray(stored)) throw Error('Invalid capture session store');
      cachedSessions = stored;
      cachedIdentity = identity;
    }
    const accounts = new Set(captureAccounts().map(account => account.id));
    const data = cachedSessions.filter(session => session.expires > Date.now() && (session.owner === 'guest' || accounts.has(session.owner)));
    // Account deletion or replacement revokes orphaned workflows on the next access.
    if (cachedSessions.some(session => session.owner !== 'guest' && !accounts.has(session.owner))) persist(data);
    const devices = new Set(data.flatMap(session => [session.producer, session.receiver]));
    for (const token of deviceActivity.keys()) if (!devices.has(token)) deviceActivity.delete(token);
    return writable ? structuredClone(data) : data;
  } catch (error) {
    cachedSessions = null; cachedIdentity = null;
    if (error.code === 'ENOENT') {deviceActivity.clear(); return [];}
    throw error;
  }
}

/**
 * Publishes the complete bounded session store atomically; mutations contain no awaits.
 * A failed or uncertain publication cannot leave uncommitted data in the read cache.
 * @param {CaptureSession[]} data Updated workflow sessions.
 */
function persist(data) {
  cachedSessions = null; cachedIdentity = null;
  writeDurableFile(filename, JSON.stringify(data));
}

/**
 * Hashes pairing and device credentials before persisting them.
 * @param {string} value Secret supplied by the device.
 * @return {string} SHA-256 digest.
 */
function digest(value) {return crypto.createHash('sha256').update(value).digest('hex');}

/**
 * Scopes every workflow to the authenticated account, or to the already public installation.
 * @param {CaptureRequest} request Incoming authenticated application request.
 * @param {boolean=} touch Whether this request counts as login activity.
 * @return {string} Account scope.
 */
function owner(request, touch = true) {
  const user = sessionInfo(request, touch).user;
  if (user?.mustChangePassword) throw fail('Password change required', 403, 'api.errors.passwordChangeRequired');
  return user?.id || 'guest';
}

/**
 * Returns a uniform error for an expired, unknown or unauthorized session.
 * @return {import('../domain/errors.js').HttpError} Localizable session error.
 */
function unavailable() {return fail('Capture session unavailable', 404, 'api.errors.quickCaptureUnavailable');}

/**
 * Resolves the bearer credential within the current account; role checks never depend on client state.
 * @param {CaptureSession[]} data Current session store.
 * @param {CaptureRequest} request Incoming application request.
 * @param {'producer'|'receiver'=} required Optional required device role.
 * @param {boolean=} touch Whether this request counts as login activity.
 * @return {{session: CaptureSession, role: 'producer'|'receiver'}} Authorized session and role.
 */
function access(data, request, required, touch = true) {
  const token = request.headers['x-wcm-capture'];
  if (typeof token !== 'string' || !/^[a-f0-9]{32}$/.test(token)) throw unavailable();
  const hash = digest(token), scope = owner(request, touch);
  const session = data.find(item => item.owner === scope && (item.producer === hash || item.receiver === hash));
  if (!session) throw unavailable();
  const role = session.producer === hash ? 'producer' : 'receiver';
  if (required && role !== required) throw unavailable();
  return {session, role};
}

/**
 * Excludes removed physical bottles without redirecting to a different bottle of the same bottling.
 * @param {CaptureSession} session Authorized capture session.
 * @return {CaptureItem[]} Remaining queue in submission order.
 */
function pendingItems(session) {
  const known = new Map();
  return session.items.filter(item => {
    if (!known.has(item.bottlingId)) known.set(item.bottlingId, readBottlingBottleIds(item.bottlingId) || []);
    return known.get(item.bottlingId).includes(item.bottleId);
  });
}

/**
 * Reuses the filtered queue only for immutable read-cache sessions at the validated collection revision.
 * Collection writes, recovery, restore and external changes invalidate the revision before reuse.
 * @param {CaptureSession} session Authorized, read-only capture session.
 * @return {CaptureItem[]} Remaining queue in submission order.
 */
function cachedPendingItems(session) {
  if (!session.items.length) return [];
  const revision = collectionETag();
  const previous = pendingCache.get(session);
  if (previous?.revision === revision) return previous.items;
  const items = pendingItems(session);
  pendingCache.set(session, {revision, items});
  return items;
}

/**
 * Describes a peer using its last observed activity, never the requesting device's activity.
 * @param {CaptureSession} session Authorized capture session.
 * @param {'producer'|'receiver'} role Requesting device role.
 * @return {CaptureSnapshot['device']} Peer identity and availability, or null before pairing.
 */
function peerDevice(session, role) {
  if (!session.receiver) return null;
  const lastSeen = deviceActivity.get(role === 'producer' ? session.receiver : session.producer) ?? null;
  const device = role === 'producer' ? session.receiverDevice || {name: '', type: 'unknown', browser: ''} : {name: '', type: 'computer', browser: ''};
  return {...device, lastSeen, ageSeconds: lastSeen === null ? null : Math.max(0, Math.floor((Date.now() - lastSeen) / 1000)), online: lastSeen !== null && Date.now() - lastSeen <= onlineWindow};
}

/**
 * Projects the queue and, for the receiver, only the current physical bottle.
 * @param {CaptureSession} session Authorized capture session.
 * @param {'producer'|'receiver'} role Requesting device role.
 * @param {CaptureItem[]=} items Validated queue, or resolve it for a mutation.
 * @return {CaptureSnapshot} Current workflow view.
 */
function snapshot(session, role, items = pendingItems(session)) {
  let active = null;
  if (role === 'receiver' && items.length) {
    const {bottlingId, bottleId} = items[0];
    const projection = readBottlingProjection(bottlingId);
    const bottle = projection?.bottling.bottles.find(entry => entry.id === bottleId);
    if (bottle) active = {name: projection.bottling.name, subtitle: projection.bottling.subtitle || '', bottle: {...bottle, deleteRevision: deleteRevision(bottle)},
      settings: projection.settings, storage: getBottlingStorage(bottlingId)[bottleId]?.label || null};
  }
  const device = peerDevice(session, role);
  return {role, paired: Boolean(session.receiver), device, completed: session.done.length, completedItems: session.doneDetails || [], items, active};
}

/**
 * Starts a new, isolated capture session; pairing does not authenticate a device to WCM.
 * @param {CaptureRequest} request Authenticated producer request.
 * @return {{token: string, code: string}} Device credential and separate pairing code.
 */
export function startCapture(request) {
  const data = sessions(true), scope = owner(request);
  if (data.filter(session => session.owner === scope).length >= (scope === 'guest' ? maxGuestSessions : maxAccountSessions)) throw fail('Too many capture sessions', 409, 'api.errors.quickCaptureLimit');
  const token = crypto.randomBytes(16).toString('hex');
  const code = crypto.randomBytes(8).toString('hex');
  data.push({id: crypto.randomUUID(), owner: scope, producer: digest(token), receiver: '', code: digest(code), expires: Date.now() + lifetime, done: [], items: []});
  persist(data);
  deviceActivity.set(digest(token), Date.now());
  return {token, code};
}

/**
 * Pairs a receiver explicitly. Joining again revokes the previous receiver credential.
 * @param {CaptureRequest} request Authenticated receiving device.
 * @param {unknown} code Pairing code from an untrusted request body.
 * @param {Record<string, unknown>=} body Optional user-defined name and coarse device information.
 * @return {{token: string}} Receiver credential.
 */
export function joinCapture(request, code, body = {}) {
  if (typeof code !== 'string' || !/^[a-f0-9]{16}$/i.test(code)) throw unavailable();
  const data = sessions(true), hash = digest(code.toLowerCase()), scope = owner(request);
  const session = data.find(item => item.owner === scope && item.code === hash);
  if (!session) throw unavailable();
  const token = crypto.randomBytes(16).toString('hex');
  const previous = session.receiver;
  session.receiver = digest(token);
  session.receiverDevice = normalizeDevice(body);
  persist(data);
  deviceActivity.delete(previous);
  deviceActivity.set(session.receiver, Date.now());
  return {token};
}

/**
 * Retrieves the queue for one paired device.
 * @param {CaptureRequest} request Incoming application request.
 * @return {ReturnType<typeof snapshot>} Current queue.
 */
export function readCapture(request) {
  const {session, role} = access(sessions(), request, undefined, false);
  deviceActivity.set(role === 'producer' ? session.producer : session.receiver, Date.now());
  return snapshot(session, role, cachedPendingItems(session));
}

/**
 * Reads only the global header projection; no bottle details, photos or storage projection are loaded.
 * @param {CaptureRequest} request Incoming authenticated application request.
 * @return {import('../../shared/types.js').CaptureHeaderStatus} Current peer and number of open physical bottles.
 */
export function readCaptureStatus(request) {
  const {session, role} = access(sessions(), request, undefined, false);
  deviceActivity.set(role === 'producer' ? session.producer : session.receiver, Date.now());
  const peer = peerDevice(session, role);
  return {role, paired: Boolean(session.receiver), device: peer ? {name: peer.name, type: peer.type, online: peer.online} : null, pending: cachedPendingItems(session).length};
}

/**
 * Bounds the display name supplied by an untrusted browser.
 * @param {unknown} name Optional display name.
 * @return {string} Clean, bounded label.
 */
function normalizeDeviceName(name) {
  return typeof name === 'string' ? name.replace(/[\x00-\x1f\x7f]/g, '').trim().slice(0, 80) : '';
}

/**
 * Accepts only a bounded display name and known coarse browser/device families.
 * @param {Record<string, unknown>|undefined} body Untrusted device description.
 * @return {CaptureDevice} Validated device description.
 */
function normalizeDevice(body) {
  return {
    name: normalizeDeviceName(body?.name),
    type: typeof body?.type === 'string' && ['iphone', 'ipad', 'android', 'android-tablet', 'mobile', 'computer'].includes(body.type) ? body.type : 'unknown',
    browser: typeof body?.browser === 'string' && ['Safari', 'Chrome', 'Firefox', 'Edge'].includes(body.browser) ? body.browser : '',
  };
}

/**
 * Updates the label for the authorized receiver without touching the queue.
 * @param {CaptureRequest} request Incoming application request.
 * @param {Record<string, unknown>|undefined} body New device label and detected browser family.
 * @return {CaptureSnapshot} Updated queue.
 */
export function updateCaptureDevice(request, body) {
  const data = sessions(true), {session} = access(data, request, 'receiver');
  session.receiverDevice = normalizeDevice(body);
  persist(data);
  deviceActivity.set(session.receiver, Date.now());
  return snapshot(session, 'receiver');
}

/**
 * Adds only an existing physical bottle under its exact parent. Retries are idempotent.
 * @param {CaptureRequest} request Producer request.
 * @param {Record<string, unknown>|undefined} body Untrusted bottle identifiers.
 * @return {ReturnType<typeof snapshot>} Updated queue.
 */
export function enqueueCapture(request, body) {
  const data = sessions(true), {session} = access(data, request, 'producer');
  const {bottlingId, bottleId} = body || {};
  if (typeof bottlingId !== 'string' || typeof bottleId !== 'string') throw fail('Invalid bottle ID', 400, 'api.errors.invalidBottleID');
  if (session.done.includes(bottleId) || session.items.some(item => item.bottleId === bottleId)) return snapshot(session, 'producer');
  const projection = readBottlingProjection(bottlingId);
  const bottle = projection?.bottling.bottles.find(item => item.id === bottleId);
  if (!bottle) throw fail('Bottle not found', 404, 'api.errors.bottleNotFound');
  session.items = snapshot(session, 'producer').items;
  if (session.items.length + session.done.length >= maxItems) throw fail('Capture queue full', 409, 'api.errors.quickCaptureLimit');
  session.items.push({bottlingId, bottleId, name: bottlingMetadata(projection.bottling).fullName, inventoryNumber: String(bottle.inventoryNumber || '')});
  persist(data);
  return snapshot(session, 'producer');
}

/**
 * Completes only the current head of the queue, so a stale device cannot complete the next bottle.
 * @param {CaptureRequest} request Receiver request.
 * @param {unknown} bottleId Physical bottle identifier observed by the receiver.
 * @return {ReturnType<typeof snapshot>} Updated queue.
 */
export function completeCapture(request, bottleId) {
  const data = sessions(true), {session} = access(data, request, 'receiver');
  if (typeof bottleId === 'string' && session.done.includes(bottleId)) return snapshot(session, 'receiver');
  const items = snapshot(session, 'receiver').items;
  if (!items.length || items[0].bottleId !== bottleId) throw fail('Capture head changed', 409, 'api.errors.quickCaptureOutOfOrder');
  session.done.push(items[0].bottleId);
  session.doneDetails = [...(session.doneDetails || []), items[0]];
  session.items = items.slice(1);
  persist(data);
  return snapshot(session, 'receiver');
}

/**
 * Revokes the receiver from either authorized device. The producer and queue survive.
 * @param {CaptureRequest} request Receiver request.
 * @return {{disconnected: boolean}} Disconnection confirmation.
 */
export function disconnectCapture(request) {
  const data = sessions(true), {session} = access(data, request);
  const previous = session.receiver;
  session.receiver = '';
  delete session.receiverDevice;
  persist(data);
  deviceActivity.delete(previous);
  return {disconnected: true};
}

/**
 * Removes a workflow and both activity records only after durable publication.
 * @param {CaptureSession[]} data Current writable sessions.
 * @param {CaptureSession} session Authorized target session.
 * @return {{closed: boolean}} Closure confirmation.
 */
function terminateCapture(data, session) {
  persist(data.filter(item => item !== session));
  deviceActivity.delete(session.receiver);
  deviceActivity.delete(session.producer);
  return {closed: true};
}

/**
 * Explicitly closes a session from its producer; queued bottles themselves are never deleted.
 * @param {CaptureRequest} request Producer request.
 * @return {{closed: boolean}} Closure confirmation.
 */
export function closeCapture(request) {
  const data = sessions(true), {session} = access(data, request, 'producer');
  return terminateCapture(data, session);
}

/**
 * Provides a stable non-credential identifier for legacy sessions without rewriting their pairing data.
 * @param {CaptureSession} session Stored session.
 * @return {string} Public management identifier, never a stored credential digest.
 */
function managementId(session) {return session.id || digest(`capture-management:${session.producer}`).slice(0, 32);}

/**
 * Determines the account scope and whether cross-account management is authorized.
 * @param {CaptureRequest} request Incoming application request.
 * @return {{scope: string, admin: boolean}} Management scope.
 */
function managementScope(request) {
  const scope = owner(request);
  return {scope, admin: sessionInfo(request).canManageUsers};
}

/**
 * Lists only safe session metadata. The optional device credential identifies this browser's session.
 * @param {CaptureRequest} request Incoming application request.
 * @return {import('../../shared/types.js').CaptureManagementSession[]} Visible workflow sessions.
 */
export function listCaptureSessions(request) {
  const {scope, admin} = managementScope(request);
  const accounts = new Map(captureAccounts().map(account => [account.id, account.username]));
  const token = request.headers['x-wcm-capture'];
  const hash = typeof token === 'string' && /^[a-f0-9]{32}$/.test(token) ? digest(token) : null;
  return sessions().filter(session => admin || session.owner === scope).map(session => ({
    id: managementId(session), owner: session.owner === 'guest' ? null : accounts.get(session.owner) || null,
    current: session.owner === scope && (session.producer === hash || session.receiver === hash),
    paired: Boolean(session.receiver), device: peerDevice(session, 'producer'),
    producerOnline: Date.now() - (deviceActivity.get(session.producer) ?? 0) <= onlineWindow,
    expires: session.expires, pending: cachedPendingItems(session).length, completed: session.done.length,
  }));
}

/**
 * Ends an authorized workflow even when its original device token is lost.
 * @param {CaptureRequest} request Incoming application request.
 * @param {string} id Public management identifier, not a bearer credential.
 * @return {{closed: boolean}} Closure confirmation.
 */
export function removeCaptureSession(request, id) {
  const {scope, admin} = managementScope(request);
  const data = sessions(true);
  const session = data.find(item => managementId(item) === id && (admin || item.owner === scope));
  if (!session) throw unavailable();
  return terminateCapture(data, session);
}
