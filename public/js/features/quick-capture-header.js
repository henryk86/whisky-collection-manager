import {sessionRevision} from '../api.js';
import {t} from '../i18n/index.js';
import {actionButton} from '../ui/buttons.js';
import {smartphoneIcon, laptopIcon, tabletIcon, chevronRightIcon} from '../ui/action-icons.js';
import {loadTemplates} from '../ui/templates.js';
import {materialize} from '../ui/dom-renderer.js';
import {reconcileChildren} from '../ui/dom-reconcile.js';
import {captureConnection, captureRequest, captureDeviceLabel, saveCaptureConnection} from './quick-capture-client.js';

const renderTemplate = await loadTemplates('components/shell.html');
const POLL_MS = 2000;
const REQUEST_TIMEOUT_MS = 5000;

/** @typedef {import('../../../shared/types.js').CaptureHeaderStatus} CaptureHeaderStatus */
/** @typedef {import('./quick-capture-client.js').CaptureConnection} CaptureConnection */
/** @typedef {import('../../../shared/types.js').CaptureSnapshot} CaptureSnapshot */
/** @typedef {{token: string, snapshot: CaptureSnapshot|null, error: (Error & {status?: number})|null}} CapturePollResult */

/**
 * Builds both responsive presentations of the same authenticated status.
 * @param {CaptureHeaderStatus} status Last confirmed header projection.
 * @param {boolean=} unreachable Whether the local status request failed.
 * @return {import('../ui/render-plan.js').RenderPlan} Accessible quick-capture navigation button.
 */
export function captureHeaderButton(status, unreachable = false) {
  const device = status.device;
  const name = status.role === 'receiver' ? t('quickCapture.headerLaptop') : device?.name ||
    (device ? captureDeviceLabel(device.type) : t('quickCapture.headerPhone'));
  const availability = !status.paired ? 'waiting' : device?.online && !unreachable ? 'online' : 'offline';
  const activity = t(availability === 'online' ? 'quickCapture.header.online' :
    availability === 'offline' ? 'quickCapture.header.offline' : 'quickCapture.header.waiting');
  const pending = t('quickCapture.headerPending', {count: status.pending});
  const accessible = `${t('quickCapture.title')}: ${name} · ${activity} · ${pending}`;
  const icon = status.role === 'receiver' || device?.type === 'computer' ? laptopIcon :
    ['ipad', 'android-tablet'].includes(device?.type) ? tabletIcon : smartphoneIcon;
  return actionButton({action: 'goto-quick-capture', className: 'header-btn capture-header-button',
    ariaLabel: accessible, title: accessible, trustedContent: renderTemplate('captureHeader', {
      icon, name, state: activity, availability, pending, chevron: chevronRightIcon,
    })});
}

/**
 * Derives the compact header from the same authorized queue the editor receives.
 * @param {CaptureSnapshot} queue Full capture response.
 * @return {CaptureHeaderStatus} Header projection without the bottle or its photos.
 */
function headerStatus(queue) {
  const {role, paired, device, items} = queue;
  return {role, paired, device: device ? {name: device.name, type: device.type, online: device.online} : null, pending: items.length};
}

/**
 * Owns the sole capture polling loop for the mounted application shell and optional editor.
 * Outside the capture page only the compact status is requested; inside it the same full queue
 * response updates both consumers. Requests are scoped to a route, credential and login epoch.
 * @param {{root: Element, state: Object, onQueue: (result: CapturePollResult) => void}} options Shell and mounted editor callback.
 * @return {{sync: () => void, stop: () => void, refresh: () => void}} Shell and mutation lifecycle operations.
 */
export function createCaptureHeader({root, state, onQueue}) {
  /** @type {CaptureConnection|null} */
  let connection = null;
  /** @type {CaptureHeaderStatus|null} */
  let snapshot = null;
  let epoch = -1;
  let generation = 0;
  let timer = null;
  /** @type {AbortController|null} */
  let polling = null;
  let unreachable = false;
  let revoked = false;
  let enabled = false;
  let full = false;

  /** Updates only the responsive header slots, preserving the existing button and its focus. */
  function paint() {
    const content = snapshot ? captureHeaderButton(snapshot, unreachable) : '';
    for (const slot of root.querySelectorAll('.capture-header-desktop, .capture-header-mobile')) {
      reconcileChildren(slot, materialize(content, root.ownerDocument, slot));
      /** @type {HTMLElement} */ (slot).hidden = !snapshot;
    }
  }

  /** Aborts obsolete reads and invalidates their results before scheduling a new request. */
  function cancelPoll() {
    generation++;
    clearTimeout(timer); timer = null;
    polling?.abort(); polling = null;
  }

  /** Clears private status before an account or credential change. */
  function clear() {
    cancelPoll();
    connection = null; snapshot = null; unreachable = false; revoked = false;
    paint();
  }

  /** Stops the monitor when the authentication screen takes ownership of the root. */
  function stop() {
    enabled = false;
    clear();
  }

  /** Schedules one short request for an active, visible session. */
  function schedule() {
    if (!enabled || !connection || (revoked && !full) || timer !== null || document.visibilityState === 'hidden') return;
    timer = setTimeout(() => {timer = null; void poll();}, POLL_MS);
  }

  /**
   * Rejects stale responses from replaced credentials, routes, accounts or unmounted shells.
   * @param {number} version Captured status generation.
   * @return {boolean} Whether the current status may be changed.
   */
  function current(version) {
    return enabled && version === generation && epoch === sessionRevision() && full === (state.page === 'quick-capture') &&
      captureConnection(state.auth)?.token === connection?.token && Boolean(root.querySelector('.site-header'));
  }

  /**
   * Reads the appropriate projection with a hard deadline covering fetch and response decoding.
   * A failed request never claims connectivity. Intentional cancellation is not a network failure.
   * @return {Promise<void>} Completion of the guarded status request.
   */
  async function poll() {
    if (!connection || polling || (revoked && !full) || !enabled || document.visibilityState === 'hidden') return;
    const version = generation;
    if (!current(version)) {sync(); return;}
    const token = connection.token;
    const controller = new AbortController();
    polling = controller;
    const deadline = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const next = await captureRequest(connection, full ? '' : '/status', 'GET', undefined, controller.signal);
      if (!current(version)) return;
      const status = full ? headerStatus(next) : next;
      revoked = false;
      if (unreachable || JSON.stringify(snapshot) !== JSON.stringify(status)) {
        snapshot = status; unreachable = false; paint();
      }
      if (full) onQueue({token, snapshot: next, error: null});
    } catch (error) {
      if (!current(version)) return;
      /** @type {Error & {status?: number}} */
      const failure = controller.signal.aborted ? new Error(t('errors.api.network')) : error;
      if (failure.status === 404) {
        snapshot = null; revoked = true;
        // The editor may retain unconfirmed local photos after a remote revocation.
        if (!full) saveCaptureConnection(state.auth, null);
      } else unreachable = true;
      paint();
      if (full) onQueue({token, snapshot: null, error: failure});
    } finally {
      clearTimeout(deadline);
      if (version === generation) {polling = null; schedule();}
    }
  }

  /** Synchronizes after shell renders and local/cross-tab credential or route changes. */
  function sync() {
    if (!root.querySelector('.site-header')) {stop(); return;}
    enabled = true;
    const stored = captureConnection(state.auth);
    const nextFull = state.page === 'quick-capture';
    if (epoch !== sessionRevision() || stored?.token !== connection?.token) {
      clear(); epoch = sessionRevision(); connection = stored;
    }
    if (nextFull !== full) {cancelPoll(); full = nextFull;}
    if (revoked && !full) {
      saveCaptureConnection(state.auth, null);
      clear();
    }
    paint();
    if (connection && timer === null && !polling) void poll();
  }

  /** Refreshes after a user mutation, discarding any response captured before that mutation. */
  function refresh() {
    if (!enabled) return;
    cancelPoll();
    sync();
  }

  // A background browser is not an available capture device. Resume with a fresh confirmation.
  document.addEventListener('visibilitychange', () => {
    if (!enabled) return;
    cancelPoll(); unreachable = true;
    if (document.visibilityState !== 'hidden') sync();
  });
  window.addEventListener('storage', () => {if (enabled) sync();});
  return {sync, stop, refresh};
}
