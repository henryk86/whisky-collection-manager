import {closeIcon, editIcon, successIcon} from './action-icons.js';
import {composeMarkup} from './render-plan.js';
import {materialize, replaceContent} from './dom-renderer.js';
import {reconcileChildren} from './dom-reconcile.js';
import {t} from '../i18n/index.js';
import {query, isOpenNativeSelect} from './dom.js';
import {actionButton} from './buttons.js';
import {modalFrame, modalFooter, destructiveFooter} from './modal-layout.js';
import {loadTemplates} from './templates.js';
import {acquireInert} from './inert-lock.js';
import {formParticipant, formSnapshot} from './edit-guard.js';

const renderTemplate = await loadTemplates('dialogs/modal.html');


/**
 * Manages the active dialog and suspended parent dialogs without recreating
 * their DOM or losing entered values.
 *
 * @param {!Object} options Shared application state and close callback.
 * @return {!Object} Methods for opening, updating, closing and confirming
 *     dialogs.
 */
export function createModal({state, onClose, mountContent = replaceContent, editGuard}) {
  const suspended = [];
  /** @type {WeakMap<Object, {read: () => {title: string, content: import('./render-plan.js').RenderContent}, afterRender?: () => void}>} */
  const liveDialogs = new WeakMap();
  /** @type {WeakMap<Object, import('./edit-guard.js').EditParticipant>} */
  const editorParticipants = new WeakMap();
  /** @type {WeakMap<HTMLFormElement, Promise<boolean>>} */
  const formSaves = new WeakMap();
  /** @type {(form: HTMLFormElement, leave: boolean) => Promise<boolean>} */
  let formSaver = null;

  /**
   * Installs the actual delegated submit handler for registered form editors.
   * @param {(form: HTMLFormElement, leave: boolean) => Promise<boolean>} saver Validated persistence dispatcher.
   */
  function setFormSaver(saver) {formSaver = saver;}

  /**
   * Tracks direct and guard-triggered saves using the same single-flight promise.
   * @param {HTMLFormElement} form Active form.
   * @param {boolean=} leave Whether this save is part of a requested exit.
   * @return {Promise<boolean>} Confirmed persistence outcome.
   */
  function runFormSave(form, leave = false) {
    const existing = formSaves.get(form);
    if (existing) return existing;
    if (!formSaver) return Promise.resolve(false);
    const task = Promise.resolve().then(() => formSaver(form, leave)).finally(() => formSaves.delete(form));
    formSaves.set(form, task);
    return task;
  }

  /**
   * Reads the shared in-flight promise for a form without starting another save.
   * @param {HTMLFormElement} form Current form.
   * @return {Promise<boolean>|null} Active persistence operation.
   */
  function pendingFormSave(form) {return formSaves.get(form) || null;}

  /**
   * Registers a participant against the active modal object. Suspended parent
   * dialogs keep their original participants and DOM until restored.
   * @param {import('./edit-guard.js').EditParticipant} participant Editor lifecycle.
   */
  function registerEditor(participant) {
    if (editGuard && state.modal) editorParticipants.set(state.modal, participant);
  }

  const cleanup = new WeakMap();

  /**
   * Registers resources belonging to the current layer. Nested dialogs do not dispose their parents.
   * @param {() => void} callback Resource cleanup.
   */
  function registerCleanup(callback) {
    if (!state.modal) return;
    const callbacks = cleanup.get(state.modal) || [];
    callbacks.push(callback);
    cleanup.set(state.modal, callbacks);
  }

  /**
   * Releases resources when a modal layer is permanently removed.
   * @param {?Object} entry Modal identity.
   */
  function disposeLayer(entry) {
    if (!entry) return;
    const callbacks = cleanup.get(entry) || [];
    cleanup.delete(entry);
    for (const callback of callbacks) callback();
  }

  /**
   * Registers the standard form after rendering its initial controls.
   * @param {HTMLFormElement} form Mounted form with a supported save handler.
   */
  function registerForm(form) {
    if (!form) return;
    registerCleanup(() => form.dispatchEvent(new Event('wcm:dispose-form')));
    if (!editGuard) return;
    registerEditor(formParticipant(form, formSnapshot(form), f => runFormSave(f, true), () => formSaves.get(form) || null));
  }

  /**
   * Reads the current editor (not a suspended parent) for a guarded dismissal.
   * @return {import('./edit-guard.js').EditParticipant|undefined} Active editor participant.
   */
  function currentEditor() {return state.modal && editorParticipants.get(state.modal);}

  /**
   * Examines all retained modal editors, including detached parents.
   * @return {boolean} Whether a modal has unsaved data or an in-flight save.
   */
  function hasUnsavedEdits() {
    return [state.modal, ...suspended.map(parent => parent.modal)].some(entry => {
      const participant = entry && editorParticipants.get(entry);
      return Boolean(participant && (participant.pending?.() || participant.isDirty()));
    });
  }

  /**
   * Handles user dismissal separately from trusted successful-save and security
   * closures. Closing a choice restores its parent without another prompt.
   * @return {boolean|Promise<boolean>} True when the requested layer was left.
   */
  function requestDismiss() {
    if (!state.modal) return true;
    if (pendingChoice || pendingConfirmation || !editGuard) {closeModal(); return true;}
    const origin = state.modal;
    const permission = editGuard.authorize(currentEditor());
    /**
     * Closes the originating layer only; a successful save may already have
     * restored its parent.
     * @param {boolean} allowed Guard result.
     * @return {boolean} Whether the editor was left.
     */
    function finish(allowed) {
      if (allowed && state.modal === origin) closeModal();
      return allowed;
    }
    return typeof permission === 'boolean' ? finish(permission) : permission.then(finish);
  }

  /**
   * Walks suspended layers in display order so a parent save can still access
   * its original, mounted controls. No second choice is opened while busy.
   * @return {boolean|Promise<boolean>} Permission to navigate away.
   */
  function dismissForNavigation() {
    if (editGuard?.isLeaving()) return false;
    if (!state.modal) return true;
    if (!hasUnsavedEdits()) {closeModal(true); return true;}
    const result = requestDismiss();
    if (typeof result === 'boolean') return result && dismissForNavigation();
    return result.then(allowed => allowed ? dismissForNavigation() : false);
  }

  /** @type {{resolve?: (accepted: boolean) => void, task?: () => Promise<*>}|null} */
  let pendingConfirmation = null;
  let confirmationBusy = false;
  let pendingChoice = null;
  let scrollLock = null;
  let originFocus = null;
  let releaseSiblings = [];
  /**
   * Freezes page scrolling and marks the siblings of the modal host inert while
   * acquiring independent interaction locks.
   *
   * @param {?Element} host Container that holds the active modal.
   */
  function lockBackground(host) {
    if (scrollLock || typeof document === 'undefined') return;
    const body = document.body, html = document.documentElement;
    if (!body || !html) return;
    const top = typeof window !== 'undefined' ? window.scrollY : 0;
    scrollLock = {
      top,
      bodyCss: body.getAttribute('style'),
      htmlCss: html.getAttribute('style'),
    };
    body.style.position = 'fixed';
    body.style.top = `-${top}px`;
    body.style.left = '0'; body.style.right = '0'; body.style.width = '100%';
    // Do not remove the classic scrollbar track or the page jumps sideways.
    html.style.overflowY = 'scroll';
    html.style.overscrollBehavior = 'none';
    // Keep application content out of the keyboard and accessibility tree.
    releaseSiblings = [...(host?.parentElement?.children || [])].filter(element => element !== host).map(element => acquireInert(/** @type {HTMLElement} */ (element)));
  }

  /**
   * Releases dialog-owned interaction locks and restores page styles and scroll after
   * the final dialog closes.
   */
  function unlockBackground() {
    if (!scrollLock || typeof document === 'undefined') return;
    const {top, bodyCss, htmlCss} = scrollLock;
    scrollLock = null;
    for (const release of releaseSiblings) release();
    releaseSiblings = [];
    if (bodyCss === null) document.body.removeAttribute('style'); else document.body.setAttribute('style', bodyCss);
    if (htmlCss === null) document.documentElement.removeAttribute('style'); else document.documentElement.setAttribute('style', htmlCss);
    if (typeof window !== 'undefined' && typeof window.scrollTo === 'function')
      window.scrollTo({top, left: 0, behavior: 'instant'});
  }

  /**
   * Focuses a connected element without scrolling the page or dialog.
   *
   * @param {?Element} element Candidate to focus; absent elements are
   *     ignored.
   */
  function focusElement(element) {
    const control = /** @type {HTMLElement|SVGElement} */ (element);
    if (control?.isConnected !== false && typeof control?.focus === 'function')
      control.focus({preventScroll: true});
  }

  /**
   * Finds visible, enabled controls in the active dialog that can receive
   * keyboard focus.
   *
   * @param {?Element} dialog Dialog whose descendants are inspected.
   * @return {!Array<!HTMLElement>} Focusable controls in DOM order.
   */
  function focusable(dialog) {
    if (!dialog?.querySelectorAll) return [];
    return [.../** @type {NodeListOf<HTMLElement>} */ (dialog.querySelectorAll(
      'a[href],button:not(:disabled),input:not([type="hidden"]):not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex]:not([tabindex="-1"])'))]
      .filter((/** @type {HTMLElement} */ element) => !element.inert && element.getClientRects?.().length !== 0 && element.getAttribute('aria-hidden') !== 'true' &&
        element.closest('[hidden]') === null && getComputedStyle(element).visibility !== 'hidden');
  }

  /**
   * Focuses the autofocus control, first form field, first focusable control or
   * the dialog itself, in that order.
   *
   * @param {?Element} dialog Newly rendered or restored dialog.
   */
  function focusFirst(dialog) {
    if (!dialog) return;
    const controls = focusable(dialog);
    const auto = controls.find(element => element.hasAttribute('autofocus'));
    const field = controls.find(element => element.matches('input,select,textarea'));
    focusElement(auto || field || controls[0] || dialog);
  }

  /**
   * Closes the active dialog on Escape and cycles Tab focus within it rather
   * than allowing focus into the background.
   *
   * @param {!KeyboardEvent} event Key event dispatched from the active overlay.
   */
  function trapKeys(event) {
    if (isOpenNativeSelect(event.target)) {
      // Do not cancel the native picker's own Escape/Tab handling.
      if (event.key === 'Escape') event.stopPropagation();
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault(); event.stopPropagation(); void requestDismiss(); return;
    }
    if (event.key !== 'Tab') return;
    const dialog = /** @type {Element} */ (event.currentTarget).querySelector?.('.dialog');
    const controls = focusable(dialog);
    if (!controls.length) {
      event.preventDefault(); focusElement(dialog);
      return;
    }
    const active = document.activeElement;
    const i = controls.indexOf(/** @type {HTMLElement} */(active));
    if (event.shiftKey && (i <= 0)) {event.preventDefault(); focusElement(controls.at(-1));}
    else if (!event.shiftKey && (i < 0 || i === controls.length - 1)) {event.preventDefault(); focusElement(controls[0]);}
  }

  /**
   * Opens a dialog, suspending the previous dialog by default or replacing it
   * when requested. Cancels an unresolved confirmation or choice.
   *
   * @param {string} title Visible dialog heading.
   * @param {import('./render-plan.js').RenderContent} content Prepared dialog body.
   * @param {boolean=} wide Enables the wide layout when no explicit variant
   *     overrides it.
   * @param {(boolean|string)=} nested Whether to suspend the parent; 'replace'
   *     swaps the active dialog without adding a stack entry.
   * @param {import('./render-plan.js').RenderContent=} headingAction Optional heading action.
   * @param {string=} variant Explicit dialog size or layout variant.
   * @param {{read: () => {title: string, content: import('./render-plan.js').RenderContent}, afterRender?: () => void}=} live Read-only projection to refresh without resetting suspended edit forms.
   */
  function showModal(
    title,
    content,
    wide = false,
    nested = true,
    headingAction = '',
    variant = '',
    live
  ) {
    if (pendingChoice) {
      const callback = pendingChoice; pendingChoice = null; callback('cancel');
    }
    cancelConfirmation();
    const host = query('#modal-root');
    if (!state.modal && typeof document !== 'undefined') originFocus = document.activeElement;
    if (nested === 'replace') {
      disposeLayer(state.modal);
      // Swap sibling forms without pushing another history entry.
    } else if (nested && state.modal && host?.firstElementChild) {
      suspended.push({
        modal: state.modal,
        overlay: host.firstElementChild,
        focus: document.activeElement,
      });
    } else {
      disposeLayer(state.modal);
      for (const parent of suspended) disposeLayer(parent.modal);
      suspended.length = 0;
    }
    lockBackground(host);
    state.modal = {title, content, wide, headingAction, variant};
    if (live) liveDialogs.set(state.modal, live);
    renderModal();
  }

  /**
   * Mounts the current dialog only when its state object has changed. Registers
   * focus trapping and backdrop dismissal without resetting an existing edit
   * form.
   */
  function renderModal() {
    const host = query('#modal-root');
    if (!host || !state.modal) return;
    // Refreshes of the background view must never reset an open edit form.
    if (/** @type {Element & {__dsModalState?: Object}} */ (host.firstElementChild)?.__dsModalState === state.modal) {
      refreshLiveContent();
      return;
    }
    mountContent(host, modalFrame({
      ...state.modal, closeLabel: t('common.actions.close'),
    }));
    const overlay = /** @type {HTMLElement & {__dsModalState?: Object}} */ (host.querySelector('.overlay'));
    if (!overlay) return;
    overlay.__dsModalState = state.modal;
    // A drag from a form field can dispatch click on the common ancestor.
    // Dismiss only when the primary pointer starts and ends on the backdrop.
    let backdropPressed = false;
    overlay.addEventListener('pointerdown', (/** @type {PointerEvent} */ event) => {
      backdropPressed = event.isPrimary && event.button === 0 && event.target === overlay;
    }, true);
    overlay.addEventListener('pointerup', (/** @type {PointerEvent} */ event) => {
      backdropPressed = backdropPressed && event.isPrimary && event.target === overlay;
    }, true);
    overlay.addEventListener('pointercancel', () => {
      backdropPressed = false;
    }, true);
    overlay.addEventListener('click', event => {
      const dismiss = backdropPressed && event.target === overlay;
      backdropPressed = false;
      if (dismiss) void requestDismiss();
    });
    overlay.addEventListener('keydown', trapKeys);
    overlay.addEventListener('touchmove', event => {
      if (!/** @type {Element} */ (event.target).closest('.dialog')) event.preventDefault();
    }, {passive: false});
    liveDialogs.get(state.modal)?.afterRender?.();
    focusFirst(host.querySelector('.dialog'));
    const form = /** @type {HTMLFormElement|null} */ (overlay.querySelector('#bottling-form, #bottle-form, #distillery-form, #custom-category-form, #warehouse-form, #backup-profile-form, #cask-form'));
    if (form) registerForm(form);
  }

  /**
   * Cancels outstanding choices, then restores the suspended parent or clears
   * the entire modal stack and unlocks the background.
   *
   * @param {boolean=} all Close every layer instead of restoring the parent.
   */
  function closeModal(all = false) {
    if (pendingChoice) {
      const callback = pendingChoice; pendingChoice = null; callback('cancel');
    }
    cancelConfirmation();
    disposeLayer(state.modal);
    onClose();
    const host = query('#modal-root');
    if (!all && suspended.length) {
      const parent = suspended.pop();
      state.modal = parent.modal;
      if (host) host.replaceChildren(parent.overlay);
      refreshLiveContent();
      if (parent.focus?.isConnected && !parent.focus.matches?.(':disabled')) focusElement(parent.focus);
      else if (liveDialogs.has(parent.modal)) focusElement(parent.overlay.querySelector?.('.ds-modal-close'));
      else focusFirst(parent.overlay.querySelector?.('.dialog'));
      return;
    }
    for (const parent of suspended) disposeLayer(parent.modal);
    suspended.length = 0;
    state.modal = null;
    if (host) mountContent(host, '');
    unlockBackground();
    // Restore focus without a hidden scroll-to-element action.
    focusElement(originFocus);
    originFocus = null;
  }

  /**
   * Clears the pending choice on dismissal or replacement. A running task is
   * not cancelled, but its eventual result cannot affect a replacement dialog.
   */
  function cancelConfirmation() {
    const confirmation = pendingConfirmation;
    pendingConfirmation = null;
    confirmation?.resolve?.(false);
  }

  /**
   * Opens the shared confirmation body and footer. The destructive variant
   * retains its original action styling and waits for persistence on acceptance.
   * @param {string} title Dialog heading.
   * @param {string} message Literal confirmation text.
   * @param {string} acceptLabel Label of the primary action.
   * @param {string} cancelLabel Label of the dismissal action.
   * @param {{resolve?: (accepted: boolean) => void, task?: () => Promise<*>}} confirmation Decision callback or persisted action.
   */
  function openConfirmation(title, message, acceptLabel, cancelLabel, confirmation) {
    const footer = confirmation.task ? destructiveFooter({
      cancelLabel, acceptLabel, acceptAction: 'confirm-action',
    }) : modalFooter(composeMarkup(
      actionButton({icon: closeIcon, label: cancelLabel, action: 'close-modal'}),
      actionButton({icon: successIcon, label: acceptLabel, action: 'modal-confirm-accept', variant: 'primary'})
    ));
    showModal(title, renderTemplate('confirmP', {message, modalFooter: footer}), false, Boolean(state.modal));
    pendingConfirmation = confirmation;
    if (!confirmation.task) focusElement(query('#modal-root .ds-modal-footer [data-act="close-modal"]'));
  }

  /**
   * Shows an application confirmation and resolves on acceptance or dismissal.
   * The original parent form is restored before the caller acts on the result.
   * @param {string} title Dialog heading.
   * @param {string} message Literal text, never interpreted as markup.
   * @param {string} acceptLabel Label of the primary confirmation button.
   * @param {string=} cancelLabel Label of the dismissal button.
   * @return {Promise<boolean>} True on acceptance; false on dismissal.
   */
  function confirm(title, message, acceptLabel, cancelLabel = t('common.actions.cancel')) {
    return new Promise(resolve => openConfirmation(title, message, acceptLabel, cancelLabel, {resolve}));
  }

  /**
   * Opens a destructive confirmation that stays open until persistence succeeds.
   * @param {string} title Dialog heading.
   * @param {string} message Literal confirmation text.
   * @param {() => Promise<*>} task Mutation callback, returning false or an unsuccessful outcome on failure.
   * @param {string=} acceptLabel Destructive button label.
   */
  function confirmAction(title, message, task, acceptLabel = t('common.actions.deletePermanently')) {
    openConfirmation(title, message, acceptLabel, t('common.actions.cancel'), {task});
  }

  /**
   * Executes a destructive confirmation once at a time. Errors and unsuccessful
   * outcomes preserve the dialog for retry; successful deletion closes the stack
   * only if the task did not already leave or replace the originating dialog.
   * @param {{task?: () => Promise<*>, resolve?: (accepted: boolean) => void}} confirmation Accepted confirmation identity.
   * @return {Promise<boolean>} Whether the task reported success.
   */
  async function runConfirmedAction(confirmation) {
    if (confirmationBusy) return false;
    confirmationBusy = true;
    const origin = state.modal;
    try {
      const result = await confirmation.task();
      if (result === false || result?.ok === false) return false;
      if (pendingConfirmation === confirmation && state.modal === origin) {
        pendingConfirmation = null;
        closeModal(true);
      }
      return true;
    } finally {
      confirmationBusy = false;
    }
  }

  /**
   * Accepts the active confirmation using its decision or persistence contract.
   * @return {boolean|Promise<boolean>} Acceptance or mutation outcome, false when no confirmation is pending.
   */
  function acceptConfirmation() {
    const confirmation = pendingConfirmation;
    if (!confirmation) return false;
    if (confirmation.task) return runConfirmedAction(confirmation);
    pendingConfirmation = null;
    closeModal();
    confirmation.resolve?.(true);
    return true;
  }

  /**
   * Shows a choice dialog and resolves with the selected action ID or 'cancel'
   * on dismissal.
   *
   * @param {string} title Dialog heading.
   * @param {string} message Literal text, never interpreted as markup.
   * @param {!Array<{id: string, label: string, primary: boolean}>} options
   *     Buttons to display; accepted action IDs are save, discard and cancel.
   * @return {!Promise<string>} Selected action ID or cancel.
   */
  function choose(title, message, options) {
    return new Promise(resolve => {
      const buttons = composeMarkup(options.map(({id, label, primary}) =>
        actionButton({
          icon: id === 'save' ? successIcon : id === 'discard' ? closeIcon : editIcon,
          label,
          variant: primary ? 'primary' : 'secondary',
          action: 'modal-choice',
          attributes: {'data-choice': id},
        })));
      showModal(
        title,
        renderTemplate('chooseP', {
          message: message,
          modalFooter: modalFooter(buttons),
        }),
        false,
        Boolean(state.modal)
      );
      pendingChoice = resolve;
      focusElement(query('#modal-root [data-choice="cancel"]'));
    });
  }

  /**
   * Resolves a pending choice only for one of the supported action IDs and
   * restores the parent dialog if present.
   *
   * @param {string} choice Requested save, discard or cancel action.
   * @return {boolean} True when the pending choice was resolved.
   */
  function acceptChoice(choice) {
    if (!pendingChoice || !['save', 'discard', 'cancel'].includes(choice)) return false;
    const resolve = pendingChoice; pendingChoice = null;
    closeModal(); resolve(choice); return true;
  }

  /**
   * Updates only explicitly live dialogs from their current resource snapshots.
   * Restored parents use the same path as active dialogs on a page refresh.
   * A removed or disabled focused control falls back to the dialog heading action.
   */
  function refreshLiveContent() {
    const live = state.modal && liveDialogs.get(state.modal);
    if (!live) return;
    const host = query('#modal-root');
    const dialog = host?.querySelector('.dialog');
    if (!dialog) return;
    const focused = document.activeElement;
    const hadFocus = dialog.contains(focused);
    const {title, content} = live.read();
    if (state.modal.title !== title) {
      const heading = dialog.querySelector('#ds-modal-title');
      if (heading?.firstChild?.nodeType === 3) heading.firstChild.nodeValue = title;
      else heading?.prepend(document.createTextNode(title));
      state.modal.title = title;
      dialog.setAttribute('aria-label', title);
    }
    updateContent(content, true);
    live.afterRender?.();
    if (hadFocus) {
      if (!focused?.isConnected || focused.matches(':disabled')) focusElement(dialog.querySelector('.ds-modal-close'));
      else if (document.activeElement !== focused) focusElement(focused);
    }
  }

  /**
   * Replaces the active dialog body in both application state and DOM, leaving
   * its header and stack intact.
   *
   * @param {import('./render-plan.js').RenderContent} content Replacement dialog body.
   * @param {boolean=} reconcile Preserve unchanged nodes in read-only dialogs,
   *     including the focused action and existing images.
   */
  function updateContent(content, reconcile = false) {
    if (!state.modal) return;
    state.modal.content = content;
    const host = query('#modal-root');
    const body = host?.querySelector('.ds-modal-body');
    if (!body) return;
    if (reconcile) reconcileChildren(body, materialize(content, body.ownerDocument, body));
    else mountContent(body, content);
  }
  return {
    showModal,
    renderModal,
    closeModal,
    requestDismiss,
    dismissForNavigation,
    hasUnsavedEdits,
    currentEditor,
    registerEditor,
    registerCleanup,
    registerForm,
    setFormSaver,
    runFormSave,
    pendingFormSave,
    confirm,
    confirmAction,
    acceptConfirmation,
    choose,
    acceptChoice,
    updateContent,
  };
}
