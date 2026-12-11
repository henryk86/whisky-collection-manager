import {successIcon} from '../ui/action-icons.js';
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
import {startPhotoUploadStatus, uploadPhotos} from './photos.js';
import {uploadFiles} from './files.js';
import {clearDraftMediaSelection, draftBottlePhotos, updateDraftMediaSelection} from './forms/media-selection.js';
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
   */
  function editBottling() {
    const b = state.collection.bottlings.find(x => x.id === state.selected);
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
    // Set the lock synchronously, before the first await. Duplicated clicks,
    // Enter presses and scripted submit events must all be ignored.
    if (form.dataset.saving === '1' || form.querySelector('[data-edit-resolution]')) return;
    form.dataset.saving = '1';
    form.setAttribute('aria-busy', 'true');
    const buttons = [...form.querySelectorAll('button[type="submit"],input[type="submit"], [data-draft-media] input[type="file"], [data-act="clear-draft-media"]')];
    const previouslyDisabled = buttons.map(button => button.disabled);
    buttons.forEach(button => {button.disabled = true;});
    const photoCount = draftBottlePhotos(form).length;
    const progress = photoCount ? startPhotoUploadStatus(photoCount) : null;
    try {
      return await submitForm(ev, progress?.report, leave);
    } finally {
      progress?.close();
      delete form.dataset.saving;
      form.removeAttribute('aria-busy');
      buttons.forEach((button, index) => {
        button.disabled = previouslyDisabled[index];
      });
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
   * Persists edited or newly created bottlings and physical bottles, then updates the view.
   *
   * @param {*} ev Submit event from the validated editor form.
   * @param {(stage: string, index: number) => void=} report Photo processing stage feedback, if files were selected.
   * @param {boolean=} leave Whether a guard owns the subsequent navigation.
   * @return {Promise<boolean|void>} Confirmed save or failed validation.
   */
  async function submitForm(ev, report, leave = false) {
    if (ev.target.id === 'bottling-form') {
      ev.preventDefault();
      const form = ev.target;
      const data = formValues(form);
      const editedId = form.dataset.id;
      const result = await action(async () => {
        let id, firstBottleId;
        let importPhotoError = null;
        let photoAutomationFailures = 0;
        let captureError = null;
        if (editedId) {
          await request(`/api/bottlings/${encodeURIComponent(editedId)}`, {
            method: 'PATCH', body: JSON.stringify(data), headers: editHeaders(form),
          });
          id = editedId;
        }
        else {
          const firstBottle = {
            inventoryNumber: data.firstInventoryNumber || '',
            bottleNumber: data.firstBottleNumber,
            status: data.firstStatus || 'closed',
            volumeType: data.firstVolumeType || 'standard',
            volumeMl: data.firstVolumeMl,
          };
          const result = await request('/api/bottlings', {
            method: 'POST', body: JSON.stringify({...data, firstBottle}),
          });
          id = result.bottling.id;
          firstBottleId = result.bottle.id;
          captureError = await publishCaptureBottle(state.auth, id, firstBottleId);
          const files = draftBottlePhotos(form);
          if (files.length) {
            try {
              photoAutomationFailures = await uploadPhotos(firstBottleId, files, {...state.collection.settings?.photoAutomation, maxSide: state.collection.settings?.photoMaxSide, displayMaxSide: state.collection.settings?.photoDisplayMaxSide}, report);
            }
            catch (err) {
              toast(t("features.bottlings.photoUploadFailed", {error: err.message}), true);
            }
          }
          if (getPendingImageToken() && form.querySelector('#import-image:checked')) {
            try {
              await request(
                `/api/bottles/${encodeURIComponent(firstBottleId)}/photos/from-stage`,
                {
                  method: 'POST',
                  body: JSON.stringify({token: getPendingImageToken()}),
                }
              );
              markImageAttached();
            } catch (error) {
              importPhotoError = error.message;
            }
          }
          const documents = [...(form.elements.firstFiles?.files || [])];
          if (documents.length) {
            try {
              await uploadFiles(firstBottleId, documents);
            }
            catch (err) {
              toast(t('errors.files.bottlingSavedUploadFailed', {error: err.message}), true);
            }
          }
        }
        return {id, firstBottleId, importPhotoError, photoAutomationFailures, captureError};
      });
      if (!result.ok) {await showEditConflict(form, result.error); return;}
      const {id, firstBottleId, importPhotoError, photoAutomationFailures, captureError} = result.value;
      closeModal();
      if (!leave && !editGuard?.isLeaving()) {
        if (firstBottleId && captureConnection(state.auth)?.role === 'producer') {
          await navigate('detail', id, {highlightBottleId: firstBottleId});
          await openCaptureAssignment?.(firstBottleId);
        } else navigate('detail', id);
      }
      toast(
        captureError || (importPhotoError ? t("imports.errors.bottlingSavedImageFailed", {error: importPhotoError}) :
          photoAutomationFailures ? t('settings.photoAutomation.failed', {count: photoAutomationFailures}) : t("features.bottlings.saved")),
        Boolean(captureError || importPhotoError || photoAutomationFailures)
      );
      return true;
    }
    else if (ev.target.id === 'bottle-form') {
      ev.preventDefault();
      const form = ev.target;
      const data = formValues(form);
      const result = await action(async () => {
        let bottleId;
        let importPhotoError = null;
        let photoAutomationFailures = 0;
        let captureError = null;
        if (form.dataset.id) {
          await request(`/api/bottles/${encodeURIComponent(form.dataset.id)}`, {
            method: 'PATCH', body: JSON.stringify(data), headers: editHeaders(form),
          });
          bottleId = form.dataset.id;
        }
        else {
          const created = await request('/api/bottles', {
            method: 'POST', body: JSON.stringify({
              ...data, bottlingId: form.dataset.bottlingId,
            }),
          });
          bottleId = created.id;
          captureError = await publishCaptureBottle(state.auth, form.dataset.bottlingId, bottleId);
        }
        const files = draftBottlePhotos(form);
        if (files.length) {
          try {
            photoAutomationFailures = await uploadPhotos(bottleId, files, {...state.collection.settings?.photoAutomation, maxSide: state.collection.settings?.photoMaxSide, displayMaxSide: state.collection.settings?.photoDisplayMaxSide}, report);
          }
          catch (err) {
            toast(t('errors.files.bottleSavedPhotoFailed', {error: err.message}), true);
          }
        }
        if (form.elements.importReferencePhoto?.checked && getPendingImageToken()) {
          try {
            await request(
              `/api/bottles/${encodeURIComponent(bottleId)}/photos/from-stage`,
              {
                method: 'POST',
                body: JSON.stringify({token: getPendingImageToken()}),
              }
            );
            markImageAttached();
          } catch (error) {
            importPhotoError = error.message;
          }
        }
        const documents = [...(form.elements.documents?.files || [])];
        if (documents.length) {
          try {
            await uploadFiles(bottleId, documents);
          }
          catch (err) {
            toast(t('errors.files.bottleSavedUploadFailed', {error: err.message}), true);
          }
        }
        return {bottleId, importPhotoError, photoAutomationFailures, captureError};
      });
      if (!result.ok) {await showEditConflict(form, result.error); return;}
      closeModal();
      const {bottleId, importPhotoError, photoAutomationFailures, captureError} = result.value;
      toast(
        captureError || (importPhotoError ?
          t('imports.errors.bottleSavedImageFailed', {error: importPhotoError}) :
          photoAutomationFailures ? t('settings.photoAutomation.failed', {count: photoAutomationFailures}) : t("features.notifications.bottleSaved")),
        Boolean(captureError || importPhotoError || photoAutomationFailures)
      );
      if (!leave && !editGuard?.isLeaving() && !form.dataset.id) {
        const capture = captureConnection(state.auth)?.role === 'producer';
        if (form.dataset.fromOverview === '1' || capture) await navigate('detail', form.dataset.bottlingId, {highlightBottleId: bottleId});
        if (capture) await openCaptureAssignment?.(bottleId);
      }
      return true;
    }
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
    updateDraftMediaSelection,
  };
}
