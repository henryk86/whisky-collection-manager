import {replaceContent} from '../ui/dom-renderer.js';
import {t} from '../i18n/index.js';
import {query} from '../ui/dom.js';
import {request} from '../api.js';
import {toast} from '../ui/notifications.js';
import {formValues} from './forms/values.js';
import {startPhotoUploadStatus, uploadPhotos} from './photos.js';
import {uploadFiles} from './files.js';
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
  markImageAttached = () => {}
}) {
  const {findBottle} = selectors;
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
      `Weitere Flasche · ${bottling.fullName ?? bottling.name}`,
      bottleForm({}, bottling.id, {fromOverview, importPhoto: Boolean(token)}),
      true
    );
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
    showModal(`Flasche ${b.inventoryNumber || ''} bearbeiten`, bottleForm(b, bottling.id), true);
    const form = /** @type {HTMLFormElement} */ (query('#bottle-form'));
    form.dataset.id = id;
    if (b.editRevision) form.dataset.editRevision = b.editRevision;
  }

  /**
   * Dispatches editor form submission while preventing overlapping saves.
   *
   * @param {*} ev Submit event whose target is the bottling or physical-bottle form.
   * @return {!Promise<void>} Completion of the guarded editor operation.
   */
  async function handleForm(ev) {
    const form = ev.target;
    if (form.id !== 'bottling-form' && form.id !== 'bottle-form') return;
    ev.preventDefault();
    // Set the lock synchronously, before the first await. Duplicated clicks,
    // Enter presses and scripted submit events must all be ignored.
    if (form.dataset.saving === '1') return;
    form.dataset.saving = '1';
    form.setAttribute('aria-busy', 'true');
    const buttons = [...form.querySelectorAll('button[type="submit"],input[type="submit"]')];
    const previouslyDisabled = buttons.map(button => button.disabled);
    buttons.forEach(button => {button.disabled = true;});
    const photoInput = form.id === 'bottling-form' ? form.elements.firstPhotos : form.elements.photos;
    const photoCount = photoInput?.files?.length || 0;
    const progress = photoCount ? startPhotoUploadStatus(photoCount) : null;
    try {
      return await submitForm(ev, progress?.report);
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
   */
  function showEditConflict(form, error) {
    if (!form.dataset.id || ![404, 412].includes(error?.status)) return;
    const notice = /** @type {HTMLElement|null} */ (form.querySelector('[data-edit-conflict]'));
    if (!notice) return;
    notice.textContent = t('api.errors.editConflict');
    notice.hidden = false;
    notice.parentElement.hidden = false;
    notice.focus();
  }

  /**
   * Persists edited or newly created bottlings and physical bottles, then updates the view.
   *
   * @param {*} ev Submit event from the validated editor form.
   * @param {(stage: string, index: number) => void=} report Photo processing stage feedback, if files were selected.
   * @return {!Promise<*>} Completion of the applicable save operation.
   */
  async function submitForm(ev, report) {
    if (ev.target.id === 'bottling-form') {
      ev.preventDefault();
      const form = ev.target;
      const data = formValues(form);
      const editedId = form.dataset.id;
      const result = await action(async () => {
        let id, firstBottleId;
        let importPhotoError = null;
        let photoAutomationFailures = 0;
        if (editedId) {
          await request(`/api/bottlings/${encodeURIComponent(editedId)}`, {
            method: 'PATCH', body: JSON.stringify(data), headers: editHeaders(form),
          });
          id = editedId;
        }
        else {
          const firstBottle = {
            inventoryNumber: data.firstInventoryNumber || '',
            status: data.firstStatus || 'closed',
            volumeType: data.firstVolumeType || 'standard',
            volumeMl: data.firstVolumeMl,
          };
          const result = await request('/api/bottlings', {
            method: 'POST', body: JSON.stringify({...data, firstBottle}),
          });
          id = result.bottling.id;
          firstBottleId = result.bottle.id;
          const files = [...(form.elements.firstPhotos?.files || [])];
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
        return {id, importPhotoError, photoAutomationFailures};
      });
      if (!result.ok) {showEditConflict(form, result.error); return;}
      const {id, importPhotoError, photoAutomationFailures} = result.value;
      navigate('detail', id);
      toast(
        importPhotoError ? t("imports.errors.bottlingSavedImageFailed", {error: importPhotoError}) :
          photoAutomationFailures ? t('settings.photoAutomation.failed', {count: photoAutomationFailures}) : t("features.bottlings.saved"),
        Boolean(importPhotoError || photoAutomationFailures)
      );
    }
    else if (ev.target.id === 'bottle-form') {
      ev.preventDefault();
      const form = ev.target;
      const data = formValues(form);
      const result = await action(async () => {
        let bottleId;
        let importPhotoError = null;
        let photoAutomationFailures = 0;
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
        }
        const files = [...(form.elements.photos?.files || [])];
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
        return {bottleId, importPhotoError, photoAutomationFailures};
      });
      if (!result.ok) {showEditConflict(form, result.error); return;}
      closeModal();
      const {bottleId, importPhotoError, photoAutomationFailures} = result.value;
      toast(
        importPhotoError ?
          t('imports.errors.bottleSavedImageFailed', {error: importPhotoError}) :
          photoAutomationFailures ? t('settings.photoAutomation.failed', {count: photoAutomationFailures}) : t("features.notifications.bottleSaved"),
        Boolean(importPhotoError || photoAutomationFailures)
      );
      if (!form.dataset.id && form.dataset.fromOverview === '1') {
        navigate('detail', form.dataset.bottlingId, {highlightBottleId: bottleId});
      }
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
  };
}
