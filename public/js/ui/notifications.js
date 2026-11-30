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

  document.body.append(el);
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
