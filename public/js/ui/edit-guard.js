import {t} from '../i18n/index.js';
import {toast} from './notifications.js';

/**
 * A local editor owns its data and validation. The guard owns only the leave
 * decision. Saving returns true only after a confirmed mutation.
 * @typedef {{isDirty: () => boolean, pending?: () => Promise<boolean>|null,
 *   save?: () => Promise<boolean>, canSave?: () => boolean, discardMessage?: () => string|undefined, discard: () => void}} EditParticipant
 */

/**
 * Coordinates leave decisions without replacing editors or invoking their
 * persistence twice. Only one confirmation/continuation can be active.
 * @param {{choose: (title: string, message: string, options: Array<{id: string, label: string, primary?: boolean}>) => Promise<string>}} options Existing application choice dialog.
 * @return {{authorize: (participant: EditParticipant) => boolean|Promise<boolean>,
 *   isLeaving: () => boolean}} Shared leave-decision operations.
 */
export function createEditGuard({choose}) {
  let leaving = false;

  /**
   * Resolves whether an editor may be left. A failed save never authorizes
   * navigation. Repeated leave requests during the decision are ignored.
   * @param {EditParticipant} participant Editor being left.
   * @return {boolean|Promise<boolean>} Permission to leave this editor.
   */
  function authorize(participant) {
    if (leaving) return false;
    if (!participant) return true;
    const pending = participant.pending?.();
    if (!pending && !participant.isDirty()) return true;
    leaving = true;
    return (async () => {
      try {
        if (pending) return await pending;
        const canSave = participant.save && (participant.canSave?.() ?? true);
        const answer = await choose(t('editing.unsavedTitle'), participant.discardMessage?.() || t(canSave ? 'editing.unsavedMessage' : 'editing.unsavedDiscardMessage'), [
          {id: 'cancel', label: t('editing.continue')},
          {id: 'discard', label: t('editing.discard')},
          ...(canSave ? [{id: 'save', label: t('common.actions.save'), primary: true}] : []),
        ]);
        if (answer === 'discard') {participant.discard(); return true;}
        if (answer === 'save' && canSave) return await participant.save() === true;
        return false;
      } catch (error) {toast(error.message, true); return false;}
      finally {leaving = false;}
    })();
  }
  return {
    authorize,
    /**
     * Reports whether another leave decision is awaiting the user or a save.
     * @return {boolean} Whether the guard is occupied.
     */
    isLeaving: () => leaving,
  };
}

/**
 * Captures effective form values including files and un-named compartment
 * controls used by warehouse editors. Empty file controls are not changes.
 * @param {HTMLFormElement} form Mounted editor form.
 * @return {string} Stable comparison value.
 */
export function formSnapshot(form) {
  const values = [...new FormData(form).entries()].flatMap(([name, value]) => {
    if (typeof value === 'string') return [[name, value]];
    return value.name ? [[name, JSON.stringify([value.name, value.size, value.type, value.lastModified])]] : [];
  });
  const ranges = [...form.querySelectorAll('.warehouse-door-range select')].map(control =>
    /** @type {HTMLSelectElement} */ (control).value);
  const media = [...form.querySelectorAll('[data-draft-media]')].map(field => field.getAttribute('data-draft-media-snapshot') || '');
  return JSON.stringify([values, ranges, media, form.dataset?.draftMetadataLocked || '']);
}

/**
 * Constructs a participant for forms using the current DOM and the actual
 * asynchronous submit handler rather than synthetic clicks.
 * @param {HTMLFormElement} form Editor form.
 * @param {string} baseline Snapshot captured when the form opened.
 * @param {(form: HTMLFormElement) => Promise<boolean>} saveForm Real save handler.
 * @param {() => Promise<boolean>|null} pending Current direct save, if any.
 * @return {EditParticipant} Participant retaining files and mounted controls.
 */
export function formParticipant(form, baseline, saveForm, pending) {
  return {
    /**
     * Compares current effective form values with the captured baseline.
     * @return {boolean} Whether the form has changed.
     */
    isDirty: () => formSnapshot(form) !== baseline,
    pending,
    /**
     * Warns before discarding pending attachments after an ambiguous or partial commit.
     * @return {string|undefined} Partial-save warning if applicable.
     */
    discardMessage: () => form.dataset?.draftMetadataLocked ? t('forms.media.discardPartial') : undefined,
    /**
     * Validates native constraints before invoking the actual save handler.
     * @return {Promise<boolean>} Confirmed save result.
     */
    save: async () => form.reportValidity() && await saveForm(form),
    /** The owning modal destroys this form only after the guard authorizes closing it. */
    discard: () => {},
  };
}

/**
 * Serializes one editor mutation; concurrent direct and guarded saves share
 * its confirmed outcome rather than starting duplicate operations.
 * @param {() => Promise<boolean>} perform Persistence operation.
 * @return {{save: () => Promise<boolean>, pending: () => Promise<boolean>|null}} Save and observation methods.
 */
export function singleEditorSave(perform) {
  let pending = null;
  return {
    /**
     * Starts or joins the active mutation.
     * @return {Promise<boolean>} Confirmed outcome.
     */
    save() {
      if (!pending) pending = Promise.resolve().then(perform).finally(() => {pending = null;});
      return pending;
    },
    /**
     * Reads the current mutation promise without starting one.
     * @return {Promise<boolean>|null} Active save.
     */
    pending: () => pending,
  };
}

/**
 * Captures values in a non-form editor, ignoring transient display controls.
 * @param {Element} root Editor container.
 * @param {string=} selector Relevant controls.
 * @return {string} Stable draft comparison.
 */
export function controlSnapshot(root, selector = 'input, select, textarea') {
  return JSON.stringify([...root.querySelectorAll(selector)].map(control => {
    const input = /** @type {HTMLInputElement} */ (control);
    return [input.name, input.type, ['radio', 'checkbox'].includes(input.type) ? input.checked : input.value];
  }));
}
