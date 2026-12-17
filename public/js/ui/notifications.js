import {replaceContent} from './dom-renderer.js';
import {query} from './dom.js';
import {t} from '../i18n/index.js';
import {loadTemplates} from './templates.js';
import {isOutdatedBuild} from './resource-url.js';

const renderTemplate = await loadTemplates('components/notifications.html');


/**
 * Shows a transient status notification in the application shell.
 *
 * @param {*} message Notification text or render content to display temporarily.
 * @param {boolean=} error Whether the notification reports an error.
 * @param {((element: Element, content: *) => void)=} mountContent Content mount boundary.
 * @param {{label: string, run: () => (void|Promise<void>) }=} followUp Optional one-shot action for a success notification.
 */
export function toast(message, error = false, mountContent = replaceContent, followUp) {
  query('.toast')?.remove();
  const el = document.createElement('div');
  el.className = 'toast' + (error ? ' error' : '');
  if (error) {
    el.setAttribute('role', 'alert');
    const text = document.createElement('span');
    text.className = 'toast-message';
    text.textContent = message;
    el.append(text);

    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'toast-close';
    close.setAttribute('aria-label', t('common.actions.close'));
    close.title = t('common.actions.close');
    mountContent(close, renderTemplate('toastSvg'));
    close.addEventListener('click', () => el.remove());
    el.append(close);
  } else if (followUp) {
    el.classList.add('toast-with-action');
    const text = document.createElement('span');
    text.className = 'toast-message';
    text.setAttribute('role', 'status');
    text.textContent = message;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'toast-action';
    button.textContent = followUp.label;
    button.addEventListener('click', async () => {
      if (button.disabled) return;
      button.disabled = true;
      el.remove();
      try {await followUp.run();}
      catch (err) {toast(err.message, true);}
    });
    el.append(text, button);
  } else {
    // Preserve the existing success notification markup and behavior.
    el.textContent = message;
  }

  (document.querySelector('.toast-stack') || document.body).append(el);
  setTimeout(() => el.remove(), followUp && !error ? 10000 : 4600);
}

/**
 * Opens a persistent modal progress overlay without replacing an open editor.
 * Native modal dialogs keep background controls inert, including other dialogs.
 * @param {string} title Accessible and visible operation heading.
 * @param {string} message Initial status message.
 * @param {string} stage Initial visual stage identifier.
 * @return {{update: (message: string, stage: string) => void, close: () => void}} Progress controls.
 */
export function startOperationStatus(title, message, stage) {
  let group = /** @type {HTMLDialogElement} */ (document.querySelector('dialog.operation-statuses'));
  if (!group) {
    group = document.createElement('dialog');
    group.className = 'operation-statuses';
    group.setAttribute('aria-label', title);
    replaceContent(group, renderTemplate('operationFrame', {title}));
    // Do not dismiss an in-flight write, or let Escape close an underlying editor.
    group.addEventListener('cancel', event => event.preventDefault());
    group.addEventListener('keydown', event => {
      event.stopPropagation();
      if (event.key === 'Escape' || event.key === 'Tab') event.preventDefault();
    });
    group.addEventListener('wheel', event => event.preventDefault(), {passive: false});
    group.addEventListener('touchmove', event => event.preventDefault(), {passive: false});
    document.body.append(group);
  }
  const list = group.querySelector('.operation-status-list');
  const item = document.createElement('div');
  item.className = 'operation-status';
  replaceContent(item, renderTemplate('operationItem'));
  const text = item.querySelector('.operation-status-message');
  list.append(item);

  /**
   * Announces the actual processing stage without replacing the live region.
   * @param {string} message Localized stage description.
   * @param {string} stage Visual stage identifier independent of language.
   */
  function update(message, stage) {
    item.dataset.stage = stage;
    text.textContent = message;
  }

  /** Removes this operation and closes the overlay when no work remains. */
  function close() {
    item.remove();
    if (!list.childElementCount) {
      group.close();
      group.remove();
    }
  }
  update(message, stage);
  if (!group.open) group.showModal();
  return {update, close};
}

/**
 * Reports feature-loading failures consistently without discarding live form
 * inputs. A replaced application build requires an explicit reload.
 * @param {Error & {code?: string}} error Failed action or module load.
 * @return {Promise<void>} Completion of error classification and notification.
 */
export async function reportLoadFailure(error) {
  if (error.name === 'AbortError') return;
  if (error.code === 'WCM_BUILD_EXPIRED' || (error instanceof TypeError && await isOutdatedBuild())) {
    toast(t('ui.errors.applicationUpdated'), false, undefined, {
      label: t('ui.errors.reloadApplication'),
      /** Reloads only after the user deliberately accepts the update. */
      run: () => {location.reload();},
    });
  } else toast(error.message, true);
}

/** @type {Map<string, () => void>} Active background operations, independent of mounted views. */
const backgroundOperations = new Map();

/**
 * Returns native control attributes that survive rendering while a task runs.
 * @param {string} key Stable operation identity.
 * @param {boolean=} disabled Whether the control is independently unavailable.
 * @return {import('./render-plan.js').AttributeMap} Native attributes.
 */
export function backgroundOperationAttributes(key, disabled = false) {
  const blocked = backgroundOperations.has(key) && !disabled;
  return {'data-operation-key': key, disabled: disabled || blocked, 'data-operation-blocked': blocked ? '' : null};
}

/**
 * Updates only the controls belonging to the operation, preserving independent disabled states.
 * @param {string} key Stable operation identity.
 * @param {boolean} active Whether the operation is running.
 */
function syncOperationControls(key, active) {
  for (const control of document.querySelectorAll('button[data-operation-key], input[data-operation-key]')) {
    if (!(control instanceof HTMLButtonElement || control instanceof HTMLInputElement) || control.dataset.operationKey !== key) continue;
    if (active && !control.disabled) {
      control.disabled = true;
      control.setAttribute('data-operation-blocked', '');
    } else if (!active && control.hasAttribute('data-operation-blocked')) {
      control.disabled = false;
      control.removeAttribute('data-operation-blocked');
    }
  }
}

/**
 * Mounts the shared notification stack outside the route and editor roots.
 * @return {HTMLElement} Notification container.
 */
function notificationStack() {
  let stack = document.querySelector('.toast-stack');
  if (!(stack instanceof HTMLElement)) {
    stack = document.createElement('div');
    stack.className = 'toast-stack';
    document.body.append(stack);
    const existing = document.querySelector('.toast');
    if (existing) stack.append(existing);
  }
  return /** @type {HTMLElement} */ (stack);
}

/** Returns ordinary notifications to their original position when no tasks remain. */
function cleanupTaskStack() {
  const stack = document.querySelector('.toast-stack');
  if (!stack || stack.querySelector('.operation-toast')) return;
  const ordinary = stack.querySelector('.toast');
  if (ordinary) document.body.append(ordinary);
  stack.remove();
}

/** Updates the compact task switch without changing normal notifications. */
function syncTaskSummary() {
  const stack = notificationStack();
  let toggle = stack.querySelector('.operation-toast-toggle');
  if (!backgroundOperations.size) {
    toggle?.remove();
    stack.removeAttribute('data-collapsed');
    return;
  }
  if (!(toggle instanceof HTMLButtonElement)) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'toast-action operation-toast-toggle';
    button.addEventListener('click', () => {
      button.setAttribute('aria-expanded', String(!stack.toggleAttribute('data-collapsed')));
    });
    toggle = button;
  }
  toggle.textContent = t('ui.backgroundTasks', {count: backgroundOperations.size});
  toggle.setAttribute('aria-expanded', String(!stack.hasAttribute('data-collapsed')));
  stack.prepend(toggle);
}

/**
 * Starts a persistent, non-modal task. The operation key prevents duplicate
 * launches even when navigation has replaced the originating controls.
 * @param {string} key Stable operation identity.
 * @param {string} title Localized heading.
 * @param {string} message Localized initial progress.
 * @param {string} stage Existing visual stage identifier.
 * @return {{update: (message: string, stage: string, percent?: number) => void, close: () => void, fail: (message: string) => void, signal: AbortSignal}|null} Task controls, or null if already active.
 */
export function startBackgroundOperation(key, title, message, stage) {
  if (backgroundOperations.has(key)) return null;
  const controller = new AbortController();
  const item = document.createElement('div');
  item.className = 'operation-toast operation-status';
  item.setAttribute('aria-label', title);
  replaceContent(item, renderTemplate('backgroundOperation', {title, closeLabel: t('common.actions.close'), closeIcon: renderTemplate('toastSvg')}));
  const text = item.querySelector('.operation-status-message');
  const progress = /** @type {HTMLProgressElement} */ (item.querySelector('progress'));
  let active = true;

  /**
   * Displays the current stage and an optional measured progress percentage.
   * @param {string} message Localized progress.
   * @param {string} stage Existing visual stage identifier.
   * @param {number=} percent Measured percentage for the current phase.
   */
  function update(message, stage, percent) {
    if (!active) return;
    item.dataset.stage = stage;
    text.textContent = message;
    progress.hidden = !Number.isFinite(percent);
    if (!progress.hidden) progress.value = Math.max(0, Math.min(100, percent));
  }

  /** Releases the task's single-flight guard and its currently mounted controls. */
  function release() {
    if (!active) return;
    active = false;
    controller.abort();
    backgroundOperations.delete(key);
    syncOperationControls(key, false);
    syncTaskSummary();
  }

  /** Removes the progress notification after completion or cancellation. */
  function close() {
    if (!active) return;
    release();
    item.remove();
    cleanupTaskStack();
  }

  /**
   * Releases the task but keeps its error visible until explicitly dismissed.
   * @param {string} message Localized error.
   */
  function fail(message) {
    if (!active) return;
    release();
    item.classList.add('error');
    item.removeAttribute('data-stage');
    progress.hidden = true;
    text.setAttribute('role', 'alert');
    text.textContent = message;
    const closeButton = /** @type {HTMLButtonElement} */ (item.querySelector('.toast-close'));
    closeButton.hidden = false;
    closeButton.addEventListener('click', () => {item.remove(); cleanupTaskStack();}, {once: true});
  }
  backgroundOperations.set(key, close);
  syncOperationControls(key, true);
  update(message, stage);
  notificationStack().prepend(item);
  syncTaskSummary();
  return {update, close, fail, signal: controller.signal};
}

/** Cancels session-owned operations and removes their private status messages. */
export function clearBackgroundOperations() {
  for (const close of backgroundOperations.values()) close();
  document.querySelector('.toast-stack')?.remove();
  document.querySelector('.toast')?.remove();
}
