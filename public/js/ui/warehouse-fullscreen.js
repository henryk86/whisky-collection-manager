import {t} from '../i18n/index.js';
import {acquireInert} from './inert-lock.js';

/**
 * Manages an interactive viewport independently of its renderer. Native fullscreen
 * targets the document so application dialogs remain visible. Browsers without
 * the Fullscreen API retain the same viewport-filling CSS layout.
 * @param {Document} doc Document hosting the viewport and dialogs.
 * @param {{buttonSelector:string, expandedClass:string, rootClass:string, focusSelector:string, enterLabel:string, exitLabel:string}} options Existing component selectors and localized labels.
 * @return {!Object} Viewport binding and fullscreen cleanup operations.
 */
export function createViewportFullscreen(doc, options) {
  let viewport = null, button = null, roomId = null, listeners = null;
  let active = false, native = false, pending = false, observer = null;
  let releaseLocks = [];
  const root = doc.documentElement;

  /** Restores the surrounding application's interaction state. */
  function unlock() {
    for (const release of releaseLocks) release();
    releaseLocks = [];
  }

  /** Excludes the covered controls from keyboard navigation, but leaves dialogs available. */
  function lock() {
    unlock();
    for (let node = viewport; node?.parentElement && node !== doc.body; node = node.parentElement) {
      for (const sibling of node.parentElement.children) {
        if (sibling !== node && sibling.id !== 'modal-root' && sibling instanceof HTMLElement) releaseLocks.push(acquireInert(sibling));
      }
    }
  }

  /** Synchronizes the expanded layout and its accessible toggle. */
  function sync() {
    root.classList.toggle(options.rootClass, active);
    viewport?.classList.toggle(options.expandedClass, active);
    button?.setAttribute('aria-pressed', String(active));
    if (button) {
      const label = t(active ? options.exitLabel : options.enterLabel);
      button.title = label;
      button.setAttribute('aria-label', label);
    }
    if (active) lock(); else unlock();
  }

  /** Exits only native fullscreen initiated by this controller. */
  function leaveNative() {
    if (native && doc.fullscreenElement === root) void doc.exitFullscreen().catch(() => {});
    native = false;
  }

  /** Closes fullscreen and releases the page and its native fullscreen session. */
  function close() {
    if (!active && !native) return;
    active = false;
    sync(); leaveNative();
  }

  /** Opens fullscreen in a user gesture, with a CSS fallback on API failure. */
  function open() {
    if (active || !viewport?.isConnected) return;
    active = true; sync();
    focusCanvas();
    if (pending || doc.fullscreenElement || !doc.fullscreenEnabled || typeof root.requestFullscreen !== 'function') return;
    pending = true;
    // Call immediately, while transient user activation is available.
    try {
      void root.requestFullscreen().then(() => {
        pending = false;
        native = doc.fullscreenElement === root;
        if (!active) leaveNative();
      }).catch(() => {pending = false;});
    } catch {pending = false;}
  }

  /** Releases a previous viewport's controls before rebinding. */
  function unbind() {
    listeners?.abort(); listeners = null;
    observer?.disconnect(); observer = null;
    unlock(); viewport?.classList.remove(options.expandedClass);
    viewport = null; button = null;
  }

  /**
   * Attaches the current room viewport. Same-room rerenders keep fullscreen;
   * room changes, switching to 2D and leaving the warehouse close it.
   * @param {?HTMLElement} next Next interactive viewport, if any.
   * @param {?string=} nextRoomId Room identifier for same-room continuity.
   */
  function bind(next, nextRoomId = null) {
    if (!next?.isConnected || typeof next.querySelector !== 'function') next = null;
    if (!next || nextRoomId !== roomId) close();
    unbind(); roomId = nextRoomId;
    if (!next) return;
    viewport = next;
    button = /** @type {HTMLButtonElement} */(next.querySelector(options.buttonSelector));
    if (!button) {close(); return;}
    listeners = new AbortController();
    const signal = listeners.signal;
    button.addEventListener('click', () => {if (active) close(); else open();}, {signal});
    doc.addEventListener('fullscreenchange', () => {
      if (active && native && doc.fullscreenElement !== root) {native = false; close();}
    }, {signal});
    doc.addEventListener('keydown', event => {
      if (active && event.key === 'Escape' && !doc.querySelector('#modal-root .overlay')) {
        event.preventDefault(); close(); button?.focus({preventScroll: true});
      }
    }, {signal});
    sync();
    // Route changes may remove the viewport without calling the warehouse view.
    if (typeof MutationObserver !== 'undefined') {
      observer = new MutationObserver(() => {if (!viewport?.isConnected) bind(null);});
      observer.observe(doc.body, {childList: true, subtree: true});
    }
  }

  /** Restores keyboard navigation after a same-room canvas remount. */
  function focusCanvas() {
    if (active && !doc.querySelector('#modal-root .overlay')) {
      /** @type {HTMLElement} */(viewport?.querySelector(options.focusSelector))?.focus({preventScroll: true});
    }
  }

  return {bind, close, focusCanvas};
}

/**
 * Binds the warehouse's 3D viewport to the shared fullscreen interaction.
 * @param {Document} doc Document containing the 3D scene.
 * @return {!Object} Room binding and fullscreen cleanup operations.
 */
export function createWarehouseFullscreen(doc) {
  return createViewportFullscreen(doc, {
    buttonSelector: '[data-camera-fullscreen]',
    expandedClass: 'warehouse-three-expanded',
    rootClass: 'warehouse-fullscreen-active',
    focusSelector: '.warehouse-three-canvas',
    enterLabel: 'warehouse.view.fullscreen',
    exitLabel: 'warehouse.view.exitFullscreen',
  });
}
