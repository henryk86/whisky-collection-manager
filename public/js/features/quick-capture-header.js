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

/** @typedef {import('../../../shared/types.js').CaptureHeaderStatus} CaptureHeaderStatus */
/** @typedef {import('./quick-capture-client.js').CaptureConnection} CaptureConnection */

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
 * Maintains a compact status for the mounted application shell without loading the capture editor.
 * Requests are scoped to the current account and credential and stop on authentication suspension.
 * @param {{root: Element, state: Object}} options Mounted application root and state.
 * @return {{sync: () => void, stop: () => void}} Shell lifecycle operations.
 */
export function createCaptureHeader({root, state}) {
  /** @type {CaptureConnection|null} */
  let connection = null;
  /** @type {CaptureHeaderStatus|null} */
  let snapshot = null;
  let epoch = -1;
  let generation = 0;
  let timer = null;
  let polling = false;
  let unreachable = false;
  let revoked = false;
  let enabled = false;

  /** Updates only the responsive header slots, preserving the existing button and its focus. */
  function paint() {
    const content = snapshot ? captureHeaderButton(snapshot, unreachable) : '';
    for (const slot of root.querySelectorAll('.capture-header-desktop, .capture-header-mobile')) {
      reconcileChildren(slot, materialize(content, root.ownerDocument, slot));
      /** @type {HTMLElement} */ (slot).hidden = !snapshot;
    }
  }

  /** Clears the private status and invalidates outstanding responses before an account or credential change. */
  function clear() {
    generation++;
    clearTimeout(timer); timer = null;
    connection = null; snapshot = null; polling = false; unreachable = false; revoked = false;
    paint();
  }

  /** Stops the monitor when the authentication screen takes ownership of the root. */
  function stop() {
    enabled = false;
    clear();
  }

  /** Schedules only one short request for an active, visible session. */
  function schedule() {
    if (!enabled || !connection || revoked || timer !== null || document.visibilityState === 'hidden') return;
    timer = setTimeout(() => {timer = null; void poll();}, POLL_MS);
  }

  /**
   * Rejects stale responses from replaced credentials, accounts or unmounted shells.
   * @param {number} version Captured status generation.
   * @return {boolean} Whether the current status may be changed.
   */
  function current(version) {
    return enabled && version === generation && epoch === sessionRevision() &&
      captureConnection(state.auth)?.token === connection?.token && Boolean(root.querySelector('.site-header'));
  }

  /**
   * Reads the compact status without fetching photos or the active bottle. A failed request never claims connectivity.
   * @return {Promise<void>} Completion of the guarded status request.
   */
  async function poll() {
    if (!connection || polling || revoked || !enabled || document.visibilityState === 'hidden') return;
    const version = generation;
    if (!current(version)) {sync(); return;}
    polling = true;
    try {
      const next = await captureRequest(connection, '/status');
      if (!current(version)) return;
      if (unreachable || JSON.stringify(snapshot) !== JSON.stringify(next)) {
        snapshot = next; unreachable = false; paint();
      }
    } catch (error) {
      if (!current(version)) return;
      if (error.status === 404) {
        snapshot = null; revoked = true;
        // On the capture page the editor owns revocation: it may retain unsaved local photos.
        if (state.page !== 'quick-capture') saveCaptureConnection(state.auth, null);
      } else unreachable = true;
      paint();
    } finally {
      if (version === generation) {polling = false; schedule();}
    }
  }

  /** Synchronizes after shell renders and local/cross-tab credential changes. */
  function sync() {
    if (!root.querySelector('.site-header')) {stop(); return;}
    enabled = true;
    const stored = captureConnection(state.auth);
    if (epoch !== sessionRevision() || stored?.token !== connection?.token) {
      clear(); epoch = sessionRevision(); connection = stored;
    }
    if (revoked && state.page !== 'quick-capture') {
      saveCaptureConnection(state.auth, null);
      clear();
    }
    paint();
    if (connection && timer === null) void poll();
  }

  // A background browser is not an available capture device. Resume immediately when it becomes visible.
  document.addEventListener('visibilitychange', () => {
    if (!enabled) return;
    clearTimeout(timer); timer = null;
    if (document.visibilityState !== 'hidden') sync();
  });
  window.addEventListener('storage', () => {if (enabled) sync();});
  return {sync, stop};
}
