import {successIcon} from '../ui/action-icons.js';
import {bindInputSuggestions} from '../ui/fields.js';
import {actionButton} from '../ui/buttons.js';
import {replaceContent} from '../ui/dom-renderer.js';
import {composeMarkup} from '../ui/render-plan.js';
import {loadTemplates} from '../ui/templates.js';
import {t} from '../i18n/index.js';
import {query} from '../ui/dom.js';
import {request} from '../api.js';
import {toast} from '../ui/notifications.js';
import {editDistillationRows} from './forms/bottling.js';
import {formValues, compareEditFields, applyEditFields} from './forms/values.js';
import {startPhotoUploadStatus} from './photos.js';
import {clearDraftMediaSelection, draftMedia, updateDraftMediaSelection, prepareDraftMedia, persistDraftMedia, refreshDraftMedia, assertDraftActive, handleDraftAttachmentAction} from './forms/media-selection.js';
import {captureConnection, publishCaptureBottle, suggestCaptureNumber} from './quick-capture-client.js';
import {bottlingChoiceDialog, bottlingChoiceOptions, matchingBottlings}
  from './forms/bottling-choice.js';

/**
 * Coordinates forms and API calls; templates and persistence are separate
 * modules.
 *
 * @param {!Object} options Optional configuration for the operation.
 * @return {!Object} Bottling and bottle editor operations and guarded form submission.
 */
export function createEditors({
  state,
  selectors,
  bottlingForm,
  bottleForm,
  showModal,
  closeModal,
  navigate,
  action,
  getPendingImageToken = () => null,
  markImageAttached = () => {},
  editGuard,
  openCaptureAssignment,
}) {
  const {findBottle} = selectors;
  const editBaselines = new WeakMap();
  /**
   * The global New Bottle action can reuse an existing bottling.
   *
   * @return {void} No return value; opens the existing or new bottling chooser.
   */
  function newBottling() {
    if (!(state.collection.bottlings || []).length) return createBottling();
    showModal(t("features.bottles.new"), bottlingChoiceDialog(state.collection), true);
  }

  /**
   * Constructs bottling from the supplied data.
   */
  function createBottling() {
    showModal(t("collection.actions.newBottling"), bottlingForm(), true);
    void suggestCaptureNumber(state.auth, 'bottling-form', 'firstInventoryNumber');
  }

  /**
   * Selects existing bottlings matching the input.
   *
   * @param {string} term Search text for filtering existing bottlings in the selector.
   */
  function filterExistingBottlings(term) {
    const select = /** @type {HTMLSelectElement} */ (query('#bottling-choice-select'));
    if (!select) return;
    const previous = select.value;
    const matches = matchingBottlings(state.collection, term);
    replaceContent(select, bottlingChoiceOptions(state.collection, term));
    if (matches.some(item => item.id === previous)) select.value = previous;
    const counter = query('#bottling-choice-count');
    if (counter) counter.textContent = t("features.bottlings.searchResults", {count: matches.length});
  }

  /**
   * Opens the new-bottle editor for a known bottling, returning to the collection on completion.
   *
   * @param {*} id Identifier of the affected record.
   */
  function chooseExistingBottling(id) {
    const bottling = state.collection.bottlings.find(item => item.id === id);
    if (!bottling) throw Error(t('features.bottlings.selectExisting'));
    showNewBottleEditor(bottling, {fromOverview: true});
  }

  /**
   * Opens the editor for the selected bottling.
   * @param {string=} id Work list target, defaulting to the current detail page.
   */
  function editBottling(id = state.selected) {
    const b = state.collection.bottlings.find(x => x.id === id);
    if (!b) {toast(t('api.errors.bottlingNotFound'), true); return;}
    showModal(t("features.bottlings.edit"), bottlingForm(b), true);
    const form = /** @type {HTMLFormElement} */ (query('#bottling-form'));
    if (b.editRevision) form.dataset.editRevision = b.editRevision;
    editBaselines.set(form, formValues(form));
  }

  /**
   * Renders new bottle editor in the current view.
   *
   * @param {*} bottling Bottling record being inspected or updated.
   * @param {!Object=} options Options controlling the operation.
   */
  function showNewBottleEditor(bottling, {fromImport = false, fromOverview =
    false} = {}) {
    const token = fromImport ? getPendingImageToken() : null;
    showModal(
      t('features.bottles.addToBottling', {name: bottling.fullName ?? bottling.name}),
      bottleForm({}, bottling.id, {fromOverview, importPhoto: Boolean(token)}),
      true
    );
    if (typeof document !== 'undefined') {
      const form = /** @type {HTMLFormElement|null} */ (query('#bottle-form'));
      if (form) bindInputSuggestions(form);
    }
    void suggestCaptureNumber(state.auth, 'bottle-form', 'inventoryNumber');
  }

  /**
   * Opens a new physical-bottle editor for the selected bottling.
   *
   * @param {boolean=} fromImport Whether the new-bottle editor follows an import operation.
   */
  function newBottle(fromImport = false) {
    const bottling = state.collection.bottlings.find(item => item.id === state.selected);
    if (!bottling) throw Error(t('features.bottlings.selectFirst'));
    showNewBottleEditor(bottling, {fromImport});
  }

  /**
   * Opens the requested bottle editor and reports a missing bottle.
   *
   * @param {*} id Identifier of the affected record.
   * @return {*} Notification when the requested bottle cannot be resolved.
   */
  function editBottle(id) {
    const found = findBottle(id);
    if (!found) {
      return toast(t("features.errors.bottleNotFound"), true);
    }
    const {bottle: b, bottling} = found;
    const title = b.inventoryNumber ? t('features.bottles.editNumbered', {number: b.inventoryNumber}) : t('features.bottles.edit');
    showModal(title, bottleForm(b, bottling.id), true);
    const form = /** @type {HTMLFormElement} */ (query('#bottle-form'));
    bindInputSuggestions(form);
    form.dataset.id = id;
    if (b.editRevision) form.dataset.editRevision = b.editRevision;
    editBaselines.set(form, formValues(form));
  }

  /**
   * Dispatches editor form submission while preventing overlapping saves.
   *
   * @param {*} ev Submit event whose target is the bottling or physical-bottle form.
   * @param {boolean=} leave Whether a guard owns the subsequent navigation.
   * @return {Promise<boolean|void>} Confirmed save or failed validation.
   */
  async function handleForm(ev, leave = false) {
    const form = ev.target;
    if (form.id !== 'bottling-form' && form.id !== 'bottle-form') return;
    ev.preventDefault();
    // Lock before the first await, including preparation of asynchronous photos.
    if (form.dataset.saving === '1' || form.querySelector('[data-edit-resolution]') || !form.reportValidity()) return false;
    const draft = draftMedia(form);
    const data = draft.creationPayload || formValues(form);
    form.dataset.saving = '1';
    form.setAttribute('aria-busy', 'true');
    const controls = [...form.querySelectorAll('button, input, select, textarea')].filter(control => control.dataset.act !== 'close-modal');
    const previouslyDisabled = controls.map(control => control.disabled);
    controls.forEach(control => {control.disabled = true;});
    const progress = draft.photos.some(entry => !entry.done) ? startPhotoUploadStatus(draft.photos.length) : null;
    try {
      await prepareDraftMedia(draft);
      return await submitForm(form, data, draft, progress?.report, leave);
    } catch (error) {
      if (!draft.disposed) {showMediaFailure(form, draft, error); toast(error.message, true);}
      return false;
    } finally {
      progress?.close();
      delete form.dataset.saving;
      form.removeAttribute('aria-busy');
      controls.forEach((control, index) => {control.disabled = previouslyDisabled[index];});
      if (!draft.disposed) {
        refreshDraftMedia(draft);
        if (draft.lockedMetadata) lockCommittedMetadata(form);
        if (draft.conflictError) {
          const error = draft.conflictError;
          draft.conflictError = null;
          await showEditConflict(form, error);
        }
      }
    }
  }

  /**
   * Sends the validator captured at form opening, even after nested dialogs or refreshes.
   * @param {HTMLFormElement} form Mounted editor.
   * @return {Record<string, string>} Conditional mutation headers.
   */
  function editHeaders(form) {
    const revision = form.dataset.editRevision;
    if (!revision || !/^"[a-f0-9]{64}"$/.test(revision)) throw new Error(t('errors.api.resourceChanged'));
    return {'If-Match': revision};
  }

  /**
   * Keeps the rejected draft mounted and gives a persistent conflict explanation.
   * @param {HTMLFormElement} form Mounted editor.
   * @param {Error & {status?: number}} error Failed save.
   * @return {Promise<void>} Completion of current-record comparison, if still available.
   */
  async function showEditConflict(form, error) {
    if (!form.dataset.id || ![404, 412].includes(error?.status)) return;
    const notice = /** @type {HTMLElement|null} */ (form.querySelector('[data-edit-conflict]'));
    if (!notice) return;
    notice.textContent = t('api.errors.editConflict');
    notice.hidden = false;
    notice.parentElement.hidden = false;
    notice.focus();
    if (error.status !== 412 || !editBaselines.has(form)) return;
    try {
      const physical = form.id === 'bottle-form';
      const id = physical ? form.dataset.bottlingId : form.dataset.id;
      const {bottling} = await request(`/api/bottlings/${encodeURIComponent(id)}`);
      const record = physical ? bottling.bottles.find(item => item.id === form.dataset.id) : bottling;
      if (!record?.editRevision || !form.isConnected) return;
      const holder = document.createElement('div');
      replaceContent(holder, physical ? bottleForm(record, id) : bottlingForm(record));
      const latest = formValues(/** @type {HTMLFormElement} */ (holder.querySelector('form')));
      if (!physical) latest.distilleryIds = record.distilleryIds || [];
      const renderTemplate = await loadTemplates('forms/edit-conflict.html');
      if (!form.isConnected) return;
      const base = editBaselines.get(form);
      const draft = formValues(form);
      const {merged, changes} = compareEditFields(base, draft, latest);
      const wrapper = notice.parentElement;
      wrapper.querySelector('[data-edit-resolution]')?.remove();
      const panel = document.createElement('div');
      replaceContent(panel, renderTemplate('review', {
        rows: composeMarkup(changes.map(change => {
        const field = [...form.querySelectorAll('[name]')].find(input => input.getAttribute('name') === change.key);
        const label = field?.closest('label');
        const text = label?.firstChild?.textContent?.trim() || change.key;
        return renderTemplate('row', {label: text, server: String(change.server ?? '–'), draft: String(change.draft ?? '–'),
          choice: change.conflict ? renderTemplate('choice', {key: change.key}) : ''});
      })),
        actionButton: actionButton({icon: successIcon, variant: 'primary', label: t('forms.conflict.apply'), attributes: {'data-apply-edit-resolution': ''}}),
      }));
      wrapper.append(panel.firstElementChild);
      wrapper.querySelector('[data-apply-edit-resolution]').addEventListener('click', () => {
        // If a draft changed while the comparison was open, refresh the review
        // rather than applying a choice to values the user has not reviewed.
        if (JSON.stringify(formValues(form)) !== JSON.stringify(draft)) {
          void showEditConflict(form, error);
          return;
        }
        for (const select of wrapper.querySelectorAll('[data-edit-choice]')) {
          const choice = /** @type {HTMLSelectElement} */ (select);
          if (!choice.reportValidity()) return;
          if (choice.value === 'server') merged[choice.dataset.editChoice] = latest[choice.dataset.editChoice];
        }
        if (!applyEditFields(form, merged)) {
          toast(t('forms.conflict.unavailable'), true);
          return;
        }
        form.dataset.editRevision = record.editRevision;
        editBaselines.set(form, latest);
        wrapper.querySelector('[data-edit-resolution]')?.remove();
        wrapper.hidden = true;
        notice.hidden = true;
        toast(t('forms.conflict.ready'));
      });
    } catch (failure) {toast(failure.message, true);}
  }

  /**
   * Shows the failure persistently inside the mounted form. A committed
   * record is not a successful editor save until its attachments are saved.
   * @param {HTMLFormElement} form Mounted editor.
   * @param {!Object} draft Current retry state.
   * @param {Error} error Failed stage.
   */
  function showMediaFailure(form, draft, error) {
    const message = draft.metadata ? t('forms.media.partialSave', {error: error.message}) :
      draft.lockedMetadata ? t('forms.media.uncertainSave', {error: error.message}) : error.message;
    const notice = /** @type {HTMLElement|null} */ (form.querySelector('[data-draft-save-status]'));
    if (notice) {notice.textContent = message; notice.hidden = false;}
  }

  /**
   * Metadata already sent to a possibly committed creation must not be silently
   * changed on retry. Only the unsaved media groups and save/cancel remain editable.
   * @param {HTMLFormElement} form Editor with a confirmed or uncertain creation.
   */
  function lockCommittedMetadata(form) {
    form.dataset.draftMetadataLocked = '1';
    for (const control of form.querySelectorAll('input, select, textarea, button')) {
      if (control.closest('[data-draft-media]') || control.matches('button[type="submit"], [data-act="close-modal"], #import-image, [name="importReferencePhoto"]')) continue;
      /** @type {HTMLInputElement} */ (control).disabled = true;
    }
  }

  /**
   * Performs the one-time metadata mutation, reusing stable creation IDs when
   * the server may have committed but the client did not receive its response.
   * @param {HTMLFormElement} form Mounted editor.
   * @param {!Object} data Validated normalized values captured before disabling controls.
   * @param {!Object} draft Retry state.
   * @return {Promise<{id: string, bottleId?: string}>} Confirmed record identities.
   */
  async function saveMetadata(form, data, draft) {
    if (draft.metadata) return draft.metadata;
    const first = form.id === 'bottling-form';
    const editedId = form.dataset.id;
    const signal = draft.controller.signal;
    assertDraftActive(draft);
    if (editedId) {
      await request(`/api/${first ? 'bottlings' : 'bottles'}/${encodeURIComponent(editedId)}`, {
        method: 'PATCH', body: JSON.stringify(data), headers: editHeaders(form), signal,
      });
      return {id: first ? editedId : form.dataset.bottlingId, ...(first ? {} : {bottleId: editedId})};
    }
    draft.creationPayload = data;
    try {
      if (first) {
        const firstBottle = {
          inventoryNumber: data.firstInventoryNumber || '', bottleNumber: data.firstBottleNumber,
          status: data.firstStatus || 'closed', volumeType: data.firstVolumeType || 'standard', volumeMl: data.firstVolumeMl,
          creationId: draft.bottleId,
        };
        const created = await request('/api/bottlings', {method: 'POST', signal, body: JSON.stringify({...data, creationId: draft.id, firstBottle})});
        if (created?.bottling?.id !== draft.id || created?.bottle?.id !== draft.bottleId) throw Error(t('forms.media.unconfirmedCreation'));
        return {id: created.bottling.id, bottleId: created.bottle.id};
      }
      const created = await request('/api/bottles', {method: 'POST', signal, body: JSON.stringify({...data, bottlingId: form.dataset.bottlingId, creationId: draft.bottleId})});
      if (created?.id !== draft.bottleId) throw Error(t('forms.media.unconfirmedCreation'));
      return {id: form.dataset.bottlingId, bottleId: created.id};
    } catch (error) {
      if (!draft.lockedMetadata && [400, 404, 409, 413, 415, 422].includes(error.status)) draft.creationPayload = null;
      else draft.lockedMetadata = true;
      throw error;
    }
  }

  /**
   * Persists both kinds of editor through the same resumable attachment flow.
   * Partial commits refresh the background but retain the form and all pending
   * attachments. Retrying never issues a second confirmed metadata mutation.
   * @param {HTMLFormElement} form Mounted editor.
   * @param {!Object} data Validated form values.
   * @param {!Object} draft Form-local persistence state.
   * @param {(stage: string, index: number) => void=} report Shared photo progress.
   * @param {boolean=} leave Whether the edit guard owns subsequent navigation.
   * @return {Promise<boolean>} Confirmed save of metadata and all attachments.
   */
  async function submitForm(form, data, draft, report, leave = false) {
    const first = form.id === 'bottling-form';
    const editedId = form.dataset.id;
    const result = await action(async () => {
      draft.metadata = await saveMetadata(form, data, draft);
      draft.lockedMetadata = true;
      draft.creationPayload = data;
      const {id, bottleId} = draft.metadata;
      let captureError = null;
      try {
        assertDraftActive(draft);
        if (bottleId) {
          await persistDraftMedia(draft, bottleId, report);
          const wantsReference = first ? form.querySelector('#import-image:checked') : form.querySelector('[name="importReferencePhoto"]:checked');
          const token = draft.referenceToken || getPendingImageToken();
          if (!draft.referenceSaved && wantsReference && token) {
            draft.referenceToken = token;
            const reference = await request(`/api/bottles/${encodeURIComponent(bottleId)}/photos/from-stage`, {
              method: 'POST', signal: draft.controller.signal, body: JSON.stringify({token, creationId: draft.referenceId}),
            });
            if (reference?.id !== draft.referenceId) throw Error(t('forms.media.unconfirmedCreation'));
            draft.referenceSaved = true;
            markImageAttached();
          }
          assertDraftActive(draft);
          if (!editedId) captureError = await publishCaptureBottle(state.auth, id, bottleId);
        }
      } catch (error) {
        return {id, bottleId, error};
      }
      return {id, bottleId, captureError};
    });
    if (draft.disposed) return false;
    if (!result.ok) {
      showMediaFailure(form, draft, result.error);
      draft.conflictError = result.error;
      return false;
    }
    const {id, bottleId, error, captureError} = result.value;
    if (error) {
      showMediaFailure(form, draft, error);
      toast(t('forms.media.partialSave', {error: error.message}), true);
      return false;
    }
    closeModal();
    toast(captureError || t(first ? 'features.bottlings.saved' : 'features.notifications.bottleSaved'), Boolean(captureError));
    if (!leave && !editGuard?.isLeaving() && !(editedId && state.page === "analytics" && state.selected === "quality")) {
      const capture = !editedId && captureConnection(state.auth)?.role === 'producer';
      if (first || (!editedId && (form.dataset.fromOverview === '1' || capture))) {
        await navigate('detail', id, capture || (!first && bottleId) ? {highlightBottleId: bottleId} : undefined);
      }
      if (capture && bottleId) await openCaptureAssignment?.(bottleId);
    }
    return true;
  }
  return {
    newBottling,
    createBottling,
    filterExistingBottlings,
    chooseExistingBottling,
    editBottling,
    newBottle,
    editBottle,
    handleForm,
    editDistillationRows,
    clearDraftMediaSelection,
    /**
     * Adds a native input batch using the current shared photo preferences.
     * @param {HTMLInputElement} input Changed upload input.
     */
    updateDraftMediaSelection(input) {
      const settings = state.collection?.settings;
      updateDraftMediaSelection(input, {...settings?.photoAutomation, maxSide: settings?.photoMaxSide, displayMaxSide: settings?.photoDisplayMaxSide});
    },
    handleDraftAttachmentAction,
  };
}
