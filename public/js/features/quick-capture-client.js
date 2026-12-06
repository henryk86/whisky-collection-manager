import {request} from '../api.js';
import {getBrowserStorage} from '../browser-storage.js';
import {t} from '../i18n/index.js';
import {toast} from '../ui/notifications.js';

/** @typedef {{role: 'producer'|'receiver', token: string, code?: string, lastShelf?: string}} CaptureConnection */
/** @type {Map<string, CaptureConnection>} */
const memory = new Map();

/**
 * Keeps device credentials isolated by account on shared browsers.
 * @param {!Object} auth Current authentication state.
 * @return {string} Browser preference key.
 */
function key(auth) {return `wcm-quick-capture-${auth?.user?.id || 'guest'}`;}

/**
 * Reads the opt-in device role and session credential, also across extension tabs.
 * @param {!Object} auth Current authentication state.
 * @return {CaptureConnection|null} Stored connection or null.
 */
export function captureConnection(auth) {
  try {
    const storage = getBrowserStorage();
    const value = storage ? JSON.parse(storage.getItem(key(auth)) || 'null') : memory.get(key(auth));
    return ['producer', 'receiver'].includes(value?.role) && /^[a-f0-9]{32}$/.test(value?.token) ? value : null;
  } catch {return memory.get(key(auth)) || null;}
}

/**
 * Saves or clears the pairing for this browser, without storing any photo data.
 * @param {!Object} auth Current authentication state.
 * @param {CaptureConnection|null} value New device connection.
 */
export function saveCaptureConnection(auth, value) {
  const name = key(auth);
  if (value) memory.set(name, value); else memory.delete(name);
  try {
    const storage = getBrowserStorage();
    if (value) storage?.setItem(name, JSON.stringify(value)); else storage?.removeItem(name);
  } catch { /* A denied browser store still supports this page's session. */ }
}

const DEVICE_NAME_KEY = 'wcm-quick-capture-device-name';
let deviceName = '';

/**
 * Reads a locally chosen device name, independent of the current capture session.
 * @return {string} Optional user-defined name.
 */
export function getCaptureDeviceName() {
  try {return getBrowserStorage()?.getItem(DEVICE_NAME_KEY) ?? deviceName;}
  catch {return deviceName;}
}

/**
 * Remembers a device name for future pairings without storing a credential.
 * @param {string} value Optional device name.
 * @return {string} Normalized device name.
 */
export function saveCaptureDeviceName(value) {
  deviceName = value.trim().slice(0, 80);
  try {getBrowserStorage()?.setItem(DEVICE_NAME_KEY, deviceName);}
  catch { /* The current page retains the name when persistent storage is denied. */ }
  return deviceName;
}

/**
 * Infers a coarse device and browser family, never a hardware identifier.
 * @param {{userAgent: string, platform?: string, maxTouchPoints?: number}=} agent Browser navigator or a test substitute.
 * @return {{type: string, browser: string}} Best-effort device description.
 */
export function captureDeviceInfo(agent = navigator) {
  const ua = agent.userAgent;
  const type = /iPad/i.test(ua) || (/Mac/i.test(agent.platform || '') && agent.maxTouchPoints > 1) ? 'ipad' :
    /iPhone|iPod/i.test(ua) ? 'iphone' : /Android/i.test(ua) ? (/Mobile/i.test(ua) ? 'android' : 'android-tablet') :
      /Mobile|Tablet|Windows Phone|BlackBerry|BB10|webOS|KaiOS|Symbian|Opera Mini|Opera Mobi|HarmonyOS/i.test(ua) ? 'mobile' :
        /Windows NT|Macintosh|X11|Linux|CrOS/i.test(ua) ? 'computer' : 'unknown';
  const browser = /Edg(?:A|iOS|e)?\//i.test(ua) ? 'Edge' : /Firefox|FxiOS/i.test(ua) ? 'Firefox' :
    /CriOS|Chrome|Chromium/i.test(ua) ? 'Chrome' : /Safari/i.test(ua) ? 'Safari' : '';
  return {type, browser};
}

/**
 * Resolves the localized fallback label for a detected device family.
 * @param {string} type Coarse device family.
 * @return {string} Device label.
 */
export function captureDeviceLabel(type) {
  return {iphone: 'iPhone', ipad: 'iPad', android: t('quickCapture.deviceAndroid'),
    'android-tablet': t('quickCapture.deviceAndroidTablet'), computer: t('quickCapture.deviceComputer')}[type] || t('quickCapture.deviceUnknown');
}

/**
 * Extracts only a valid pairing link for this WCM origin. Never follows scanned URLs.
 * @param {string} value Decoded QR text.
 * @param {string=} base Current application document URL.
 * @return {string|null} Pairing code, or null for unrelated or foreign QR codes.
 */
export function captureCodeFromUrl(value, base = document.baseURI) {
  try {
    const url = new URL(value.trim());
    if (url.origin !== new URL(base).origin || url.username || url.password ||
      url.pathname !== '/' || url.search !== '?view=quick-capture') return null;
    return /^#wcm-capture=([a-f0-9]{16})$/i.exec(url.hash)?.[1].toLowerCase() || null;
  } catch {return null;}
}

/**
 * Calls a scoped workflow endpoint, never putting the device secret in a URL.
 * @param {CaptureConnection} connection Device role and credential.
 * @param {string=} suffix Endpoint suffix.
 * @param {string=} method HTTP verb.
 * @param {Object=} body Optional JSON payload.
 * @param {AbortSignal=} signal Optional cancellation of a read or explicitly cancellable request.
 * @return {Promise<*>} Workflow response.
 */
export function captureRequest(connection, suffix = '', method = 'GET', body, signal) {
  return request(`/api/quick-capture${suffix}`, {method, signal, headers: {'X-WCM-Capture': connection.token}, cache: 'no-store', ...(body ? {body: JSON.stringify(body)} : {})});
}

/**
 * Automatically queues a newly committed bottle only for an explicitly enabled producer.
 * A queue failure never turns the committed collection mutation into a failed save.
 * @param {!Object} auth Current authentication state.
 * @param {string} bottlingId Parent bottling ID.
 * @param {string} bottleId Exact newly created physical bottle ID.
 * @param {boolean=} manual Whether to acknowledge explicit queue publication.
 * @return {Promise<string|null>} Localized failure, or null on success or inactive workflow.
 */
export async function publishCaptureBottle(auth, bottlingId, bottleId, manual = false) {
  const connection = captureConnection(auth);
  if (connection?.role !== 'producer') return null;
  try {
    await captureRequest(connection, '/items', 'POST', {bottlingId, bottleId});
    if (manual) toast(t('quickCapture.enqueued'));
    return null;
  } catch (error) {
    const message = t('quickCapture.enqueueFailed', {error: error.message});
    if (manual) toast(message, true);
    return message;
  }
}

/**
 * Suggests the existing next-number API result without overwriting user input or a replacement editor.
 * @param {!Object} auth Current authentication state.
 * @param {string} formId New editor identifier.
 * @param {string} fieldName Inventory input name.
 * @return {Promise<void>} Completion of an optional suggestion.
 */
export async function suggestCaptureNumber(auth, formId, fieldName) {
  if (captureConnection(auth)?.role !== 'producer') return;
  const form = /** @type {HTMLFormElement|null} */ (document.getElementById(formId));
  const field = /** @type {HTMLInputElement|null} */ (form?.elements.namedItem(fieldName));
  if (!field || field.value) return;
  let edited = false;
  field.addEventListener('input', () => {edited = true;}, {once: true});
  try {
    const {number} = await request('/api/suggest-number');
    if (field.isConnected && !edited && !field.value && !form.dataset.saving) field.value = number;
  } catch (error) {toast(error.message, true);}
}

/**
 * Returns the last successfully assigned shelf, only during an active producer workflow.
 * @param {!Object} auth Current authentication state.
 * @return {string|null} Preferred shelf identity.
 */
export function preferredCaptureShelf(auth) {
  const connection = captureConnection(auth);
  return connection?.role === 'producer' ? connection.lastShelf || null : null;
}

/**
 * Remembers an explicitly confirmed shelf without changing any warehouse assignment.
 * @param {!Object} auth Current authentication state.
 * @param {string|null} shelfId Confirmed shelf ID.
 */
export function rememberCaptureShelf(auth, shelfId) {
  const connection = captureConnection(auth);
  if (connection?.role === 'producer' && shelfId) saveCaptureConnection(auth, {...connection, lastShelf: shelfId});
}
