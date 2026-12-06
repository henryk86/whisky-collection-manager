import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {ROOT} from '../storage/paths.js';
import {writeDurableFile} from '../../shared/durable-files.js';
import {readBottlingProjection, readBottlingBottleIds} from '../storage/collection-store.js';
import {sessionInfo} from './auth.js';
import {getBottlingStorage} from './warehouse.js';
import {bottlingMetadata} from '../domain/bottling-metadata.js';
import {fail} from '../domain/errors.js';

const filename = path.join(ROOT, '.wcm-quick-capture.json');
const lifetime = 7 * 24 * 60 * 60 * 1000;
const maxSessions = 32;
const maxItems = 512;
const onlineWindow = 15000;
/** @type {Map<string, number>} */
const receiverActivity = new Map();

/** @typedef {{bottleId: string, bottlingId: string, name: string, inventoryNumber: string}} CaptureItem */
/** @typedef {{name: string, type: string, browser: string}} CaptureDevice */
/** @typedef {{owner: string, producer: string, receiver: string, receiverDevice?: CaptureDevice, code: string, expires: number, done: string[], items: CaptureItem[]}} CaptureSession */
/** @typedef {import('node:http').IncomingMessage} CaptureRequest */
/** @typedef {{name: string, subtitle: string, bottle: import('../../shared/types.js').Bottle, settings: {photoAutomation?: {cutout?: boolean, adjustments?: boolean}, photoMaxSide?: number|null, photoDisplayMaxSide?: number}, storage: string|null}} CaptureActive */
/** @typedef {{role: string, paired: boolean, device: (CaptureDevice & {lastSeen: number|null, ageSeconds: number|null, online: boolean})|null, completed: number, items: CaptureItem[], active: CaptureActive|null}} CaptureSnapshot */

/**
 * Reads only the bounded, disposable workflow metadata. No collection or image data is stored here.
 * @return {CaptureSession[]} Non-expired sessions, independently of collection persistence.
 */
function sessions() {
  try {
    const stored = JSON.parse(fs.readFileSync(filename, 'utf8'));
    if (!Array.isArray(stored)) throw Error('Invalid capture session store');
    const data = stored.filter(session => session.expires > Date.now());
    const receivers = new Set(data.map(session => session.receiver));
    for (const token of receiverActivity.keys()) if (!receivers.has(token)) receiverActivity.delete(token);
    return data;
  } catch (error) {
    if (error.code === 'ENOENT') {receiverActivity.clear(); return [];}
    throw error;
  }
}

/**
 * Publishes the complete bounded session store atomically; mutations contain no awaits.
 * @param {CaptureSession[]} data Updated workflow sessions.
 */
function persist(data) {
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
 * @return {string} Account scope.
 */
function owner(request) {
  const user = sessionInfo(request).user;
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
 * @return {{session: CaptureSession, role: 'producer'|'receiver'}} Authorized session and role.
 */
function access(data, request, required) {
  const token = request.headers['x-wcm-capture'];
  if (typeof token !== 'string' || !/^[a-f0-9]{32}$/.test(token)) throw unavailable();
  const hash = digest(token), scope = owner(request);
  const session = data.find(item => item.owner === scope && (item.producer === hash || item.receiver === hash));
  if (!session) throw unavailable();
  const role = session.producer === hash ? 'producer' : 'receiver';
  if (required && role !== required) throw unavailable();
  return {session, role};
}

/**
 * Projects the queue, ignoring removed bottles rather than redirecting to a different bottle of the same bottling.
 * @param {CaptureSession} session Authorized capture session.
 * @param {'producer'|'receiver'} role Requesting device role.
 * @return {CaptureSnapshot} Current queue in submission order and the receiver's current bottle only.
 */
function snapshot(session, role) {
  const known = new Map();
  const items = session.items.filter(item => {
    if (!known.has(item.bottlingId)) known.set(item.bottlingId, readBottlingBottleIds(item.bottlingId) || []);
    return known.get(item.bottlingId).includes(item.bottleId);
  });
  let active = null;
  if (role === 'receiver' && items.length) {
    const {bottlingId, bottleId} = items[0];
    const projection = readBottlingProjection(bottlingId);
    const bottle = projection?.bottling.bottles.find(entry => entry.id === bottleId);
    if (bottle) active = {name: projection.bottling.name, subtitle: projection.bottling.subtitle || '', bottle,
      settings: projection.settings, storage: getBottlingStorage(bottlingId)[bottleId]?.label || null};
  }
  const lastSeen = receiverActivity.get(session.receiver) ?? null;
  const device = role === 'producer' && session.receiver ? {...(session.receiverDevice || {name: '', type: 'unknown', browser: ''}),
    lastSeen, ageSeconds: lastSeen === null ? null : Math.max(0, Math.floor((Date.now() - lastSeen) / 1000)), online: lastSeen !== null && Date.now() - lastSeen <= onlineWindow} : null;
  return {role, paired: Boolean(session.receiver), device, completed: session.done.length, items, active};
}

/**
 * Starts a new, isolated capture session; pairing does not authenticate a device to WCM.
 * @param {CaptureRequest} request Authenticated producer request.
 * @return {{token: string, code: string}} Device credential and separate pairing code.
 */
export function startCapture(request) {
  const data = sessions();
  if (data.length >= maxSessions) throw fail('Too many capture sessions', 409, 'api.errors.quickCaptureLimit');
  const token = crypto.randomBytes(16).toString('hex');
  const code = crypto.randomBytes(8).toString('hex');
  data.push({owner: owner(request), producer: digest(token), receiver: '', code: digest(code), expires: Date.now() + lifetime, done: [], items: []});
  persist(data);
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
  const data = sessions(), hash = digest(code.toLowerCase()), scope = owner(request);
  const session = data.find(item => item.owner === scope && item.code === hash);
  if (!session) throw unavailable();
  const token = crypto.randomBytes(16).toString('hex');
  const previous = session.receiver;
  session.receiver = digest(token);
  session.receiverDevice = normalizeDevice(body);
  persist(data);
  receiverActivity.delete(previous);
  receiverActivity.set(session.receiver, Date.now());
  return {token};
}

/**
 * Retrieves the queue for one paired device.
 * @param {CaptureRequest} request Incoming application request.
 * @return {ReturnType<typeof snapshot>} Current queue.
 */
export function readCapture(request) {
  const {session, role} = access(sessions(), request);
  if (role === 'receiver') receiverActivity.set(session.receiver, Date.now());
  return snapshot(session, role);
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
  const data = sessions(), {session} = access(data, request, 'receiver');
  session.receiverDevice = normalizeDevice(body);
  persist(data);
  receiverActivity.set(session.receiver, Date.now());
  return snapshot(session, 'receiver');
}

/**
 * Adds only an existing physical bottle under its exact parent. Retries are idempotent.
 * @param {CaptureRequest} request Producer request.
 * @param {Record<string, unknown>|undefined} body Untrusted bottle identifiers.
 * @return {ReturnType<typeof snapshot>} Updated queue.
 */
export function enqueueCapture(request, body) {
  const data = sessions(), {session} = access(data, request, 'producer');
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
  const data = sessions(), {session} = access(data, request, 'receiver');
  if (typeof bottleId === 'string' && session.done.includes(bottleId)) return snapshot(session, 'receiver');
  const items = snapshot(session, 'receiver').items;
  if (!items.length || items[0].bottleId !== bottleId) throw fail('Capture head changed', 409, 'api.errors.quickCaptureOutOfOrder');
  session.done.push(items[0].bottleId);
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
  const data = sessions(), {session} = access(data, request);
  const previous = session.receiver;
  session.receiver = '';
  delete session.receiverDevice;
  persist(data);
  receiverActivity.delete(previous);
  return {disconnected: true};
}

/**
 * Explicitly closes a session from its producer; queued bottles themselves are never deleted.
 * @param {CaptureRequest} request Producer request.
 * @return {{closed: boolean}} Closure confirmation.
 */
export function closeCapture(request) {
  const data = sessions(), {session} = access(data, request, 'producer');
  persist(data.filter(item => item !== session));
  receiverActivity.delete(session.receiver);
  return {closed: true};
}
