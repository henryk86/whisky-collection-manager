import {arrowRightIcon, closeIcon, copyIcon, editIcon, newBottlingIcon, successIcon} from '../../ui/action-icons.js';
import {setDistillationFormList} from '../forms/bottling.js';
import {readDistillationFormList} from '../forms/values.js';
import {formatDate} from '../../ui/format.js';
import {actionButton} from '../../ui/buttons.js';
import {controlSnapshot} from '../../ui/edit-guard.js';
import {BOTTLING_PROPERTIES} from '../../../../shared/bottling-properties.js';
import {composeMarkup} from '../../ui/render-plan.js';
import {appendContent, replaceContent} from '../../ui/dom-renderer.js';
import {t, formatNumber} from '../../i18n/index.js';
import {query, queryAll} from '../../ui/dom.js';
import {categoryLabels} from '../../domain/labels.js';
import {toast} from '../../ui/notifications.js';
import {request} from '../../api.js';
import {importChoice, importPropertyChoice} from './choice-template.js';
import {matchImportedDistilleries} from './distillery-matching.js';
import {suggestSingleDistilleryComposition} from '../forms/composition.js';
import {loadTemplates} from '../../ui/templates.js';
import {normalizeImportPayload} from './payload.js';
import {findReferencedBottling} from '../../domain/bottling-references.js';

const renderTemplate = await loadTemplates('import/controller.html');

/**
 * Formats import comparison text without changing the incoming or current form value.
 * @param {string} key Import field identifier.
 * @param {*} value Incoming or existing field value.
 * @param {?Object=} settings Categories available in the current collection.
 * @return {*} Localized presentation value; unspecified fields retain their original text.
 */
function importDisplayValue(key, value, settings = null) {
  if (value == null || value === '') return value;
  if (Array.isArray(value)) return value.map(item => importDisplayValue(key, item, settings)).join(', ');
  if (key === 'whiskyType') return categoryLabels(settings)[value] || value;
  if (['distillationDates', 'bottlingDate'].includes(key)) return formatDate(value);
  if (['ageYears', 'abv', 'volumeMl', 'limitedEditionCount'].includes(key) && Number.isFinite(Number(value))) return formatNumber(Number(value));
  return value;
}


/**
 * Source-independent import workflow. Existing records can be recognized by
 * optional bottling references, without requiring any external provider.
 *
 * @param {!Object} options Optional configuration for the operation.
 * @return {!Object} External-import, preview and image-attachment operations.
 */
export function createExternalImport({
  state, navigate, showModal, closeModal, action, createBottling, editBottling, prepareLeave, needsLeave, registerEditor, currentEditor,
  mountContent = replaceContent, mountAppend = appendContent,
}) {
  const IMPORT_FIELD_LABELS = {
    whiskyType: t('forms.bottling.whiskyCategory'),
    brand: t('forms.bottling.brandOrProductLine'),
    name: t('imports.preview.name'),
    subtitle: t('forms.bottling.subtitle'),
    label: t('forms.bottling.label'),
    bottledFor: t('forms.bottling.bottledFor'),
    market: t('forms.bottling.market'),
    bottler: t('forms.bottling.bottler'),
    ageYears: t('imports.preview.ageYears'),
    distillationYear: t('forms.bottling.distillationYear'),
    distillationYears: t('forms.bottling.distillationYears'),
    distillationDates: t('forms.bottling.distillationDates'),
    bottlingYear: t('forms.bottling.bottlingYear'),
    distillationDate: t('forms.bottling.distillationDate'),
    bottlingDate: t('forms.bottling.bottlingDate'),
    abv: t('imports.preview.abv'),
    volumeMl: t('imports.preview.volumeMl'),
    caskNumber: t('forms.bottling.caskNumber'),
    caskType: t('forms.bottling.caskType'),
    limitedEditionCount: t('imports.preview.limitedEditionCount'),
    region: t('detail.facts.labelRegion'),
    country: t('detail.facts.labelCountry'),
    whiskybaseId: t('forms.bottling.whiskybaseId'),
    whiskybaseUrl: t('forms.bottling.whiskybaseUrl'),
  };
  let importDetails = null;
  let pendingExtensionImport = null;
  /**
   * Updates or inserts the import status in the mounted preview panel.
   *
   * @param {*} message Message to display or use for diagnostics.
   */
  function importMessage(message) {
    const panel = query('#import-panel');
    if (panel) {
      const oldStatus = query('#import-status', panel);
      if (oldStatus) oldStatus.textContent = message;
      else mountAppend(panel, renderTemplate('importStatus', {message: message, }));
    }
  }

  /**
   * The editor has no import UI until an external payload is received.
   *
   * @param {*} form Editor form whose import preview area is found or created.
   * @return {*} Existing or newly inserted import panel, or null if the form has no field container.
   */
  function ensurePreviewPanel(form) {
    const previous = query('#import-panel', form);
    if (previous) return previous;
    const fields = query('.forms', form);
    if (!fields) return null;
    const panel = document.createElement('div');
    panel.id = 'import-panel';
    panel.className = 'form-field full import-area';
    panel.setAttribute('aria-live', 'polite');
    const category = form.elements.whiskyType?.closest?.('.form-field');
    if (category && category.parentElement === fields) fields.insertBefore(panel, category);
    else fields.prepend(panel);
    return panel;
  }

  /**
   * Selects and transforms the preview import records.
   *
   * @param {*} data Input data to process.
   */
  function previewImport(data) {
    importDetails = normalizeImportPayload(data);
    const form = /** @type {HTMLFormElement} */ (query('#bottling-form'));
    if (!form) return;
    const panel = ensurePreviewPanel(form);
    if (!panel) {
      return;
    }
    const distilleries = matchImportedDistilleries(importDetails.distilleryName, state.collection.distilleries);
    const selectedDistilleries = new Set(queryAll('input[name=distilleryIds]:checked', form).map((/** @type {HTMLInputElement} */ input) => input.value));
    const values = Object.entries(importDetails.fields).filter(([k, v]) => !BOTTLING_PROPERTIES.includes(k) && v !== null && v !== undefined && v !== '');
    const distilleryChoice = composeMarkup(distilleries.map(distillery =>
      importChoice({
        label: t("imports.fields.distillery"),
        value: distillery.name,
        distillery: true,
        distilleryId: distillery.id,
        checked: Boolean(distillery.id && !selectedDistilleries.has(distillery.id)),
        disabled: !distillery.id,
      })));
    const fieldChoices = composeMarkup(values.map(([key, value]) => {
      const plural = ['distillationYears', 'distillationDates'].includes(key);
      const formData = plural ? new FormData(form) : null;
      const dateValues = key === 'distillationYears' ? readDistillationFormList(formData, 'distillationDates').map(date => date.slice(0, 4)) : [];
      const existing = plural ? [...new Set(readDistillationFormList(formData, key).concat(dateValues))].sort() : [];
      const old = plural ? existing : form.elements[key]?.value;
      return importChoice({
        field: key, label: IMPORT_FIELD_LABELS[key] || key,
        value: importDisplayValue(key, value, state.collection?.settings),
        currentValue: importDisplayValue(key, old, state.collection?.settings), checked: plural ? old.length === 0 : !old,
      });
    }));
    const propertyChoices = composeMarkup(BOTTLING_PROPERTIES.filter(key => form.elements[key]).map(key => {
      const old = form.elements[key].value;
      return importPropertyChoice(key, importDetails.fields[key] ?? null, old === '' ? null : old === 'true');
    }));
    mountContent(panel, renderTemplate('panel', {
      title: importDetails.referenceId ? t('imports.preview.titleWithReference', {id: importDetails.referenceId}) : t('imports.preview.title'),
      openPhoto: importDetails.imageToken ?
        renderTemplate('openPhoto', {
          openOverlay: t("imports.images.openOverlay"),
          imageToken: importDetails.imageToken,
          reference: t("imports.images.reference"),
          hint: form.dataset.id ? renderTemplate('hint') : renderTemplate('importImage'),
          referenceNotOwnership: t("imports.images.referenceNotOwnership"),
        }) : '',
      distilleryChoice: distilleryChoice,
      fieldChoices: composeMarkup(fieldChoices, propertyChoices),
      importApplyButton: actionButton({icon: successIcon, action: 'import-apply', variant: 'primary', label: t('imports.import.applySelectedFields')}),
    }));
    const participant = currentEditor?.();
    if (participant) {
      const baseline = controlSnapshot(panel);
      registerEditor?.({...participant,
        /**
         * Retains the form's initial values and the user's preview choices.
         * @return {boolean} Whether the import or form has been edited.
         */
        isDirty: () => participant.isDirty() || controlSnapshot(panel) !== baseline,
      });
    }
  }

  /**
   * Consumes an import fragment from the URL and defers it if an unsaved editor is open.
   */
  function importFromExtension() {
    const prefix = '#wcm-import=';
    if (!location.hash.startsWith(prefix)) {
      return;
    }
    const raw = location.hash.slice(prefix.length);
    history.replaceState(history.state, '', location.pathname + location.search);
    if (state.modal || needsLeave?.()) {
      // Do not silently destroy an open editor and its unsaved input.
      pendingExtensionImport = raw;
      showModal(
        t("imports.import.ready"),
        renderTemplate('importFromExtensionP', {
          unsavedDialogNotice: t("imports.import.unsavedDialogNotice"),
          closeModalButton: actionButton({icon: editIcon, action: 'close-modal', label: t('imports.import.keepCurrentInput')}),
          importContinueButton: actionButton({icon: arrowRightIcon, action: 'import-continue', variant: 'primary', label: t('imports.import.discardPreviousDialog'), mobileLabel: t('imports.import.openImportShort')}),
        }),
        false,
        true
      );
      return;
    }
    processExtensionImport(raw);
  }

  /**
   * Consumes the pending extension payload after the user confirms the import.
   */
  function confirmPendingImport() {
    if (pendingExtensionImport == null) return;
    const raw = pendingExtensionImport;
    if (!prepareLeave) {
      pendingExtensionImport = null;
      closeModal(true);
      processExtensionImport(raw);
      return;
    }
    closeModal();
    const permission = prepareLeave();
    Promise.resolve(permission).then(allowed => {
      if (!allowed) return;
      pendingExtensionImport = null;
      processExtensionImport(raw);
    });
  }

  /**
   * Validates the extension payload and opens the appropriate existing or new bottling workflow.
   *
   * @param {string} raw URL-encoded JSON payload from the browser extension.
   */
  function processExtensionImport(raw) {
    try {
      if (raw.length > 12000) {
        throw Error(t('imports.errors.tooLarge'));
      }
      const data = normalizeImportPayload(JSON.parse(decodeURIComponent(raw)));
      const existing = findReferencedBottling(state.collection.bottlings, data.fields);
      if (existing) {
        navigate('detail', existing.id, {replace: true, });
        showModal(t("imports.import.alreadyExists"), renderTemplate('panel2', {
          existingBottlingPrefix: t("imports.import.existingBottlingPrefix"),
          name: existing.fullName ?? existing.name,
          importExistingPhoto: data.imageToken ? renderTemplate('importExistingPhoto', {
            preparedLocally: t("imports.images.preparedLocally"),
            formField: (existing.bottles || []).length ? renderTemplate('formField', {
              bottles: composeMarkup(existing.bottles.map(b => renderTemplate('processExtensionImportOption', {
                id: b.id,
                inventoryNumber: b.inventoryNumber || t("imports.bottles.noInventoryNumber"),
                volumeType: b.volumeType === 'sample' ? t("imports.bottles.sample") : t("imports.bottles.standard"),
              }))),
              importExistingPhotoButton: actionButton({icon: copyIcon, action: 'import-existing-photo', label: t('imports.images.copyToSelectedBottle'), mobileLabel: t('imports.images.copyShort')}),
            }) : '',
          }) : '',
          importExistingBottleButton: actionButton({icon: newBottlingIcon, action: 'import-existing-bottle', variant: 'primary', label: t('imports.bottles.addAnother')}),
          importExistingEditButton: actionButton({icon: editIcon, action: 'import-existing-edit', label: t('imports.import.reviewMasterData')}),
          closeModalButton: actionButton({icon: closeIcon, action: 'close-modal', label: t('common.actions.cancel')}),
        }), true);
        importDetails = data;
      }
      else {
        navigate('home', null, {replace: true, });
        createBottling();
        previewImport(data);
      }
    }
    catch (err) {
      toast(t('imports.errors.importFailed', {error: err.message}), true);
    }
  }

  /**
   * Applies the selected imported fields and distilleries to the mounted bottling form.
   */
  function applyImport() {
    const form = /** @type {HTMLFormElement} */ (query('#bottling-form'));
    if (!form || !importDetails) {
      return;
    }
    const checkedFields = /** @type {HTMLElement[]} */ (queryAll('[data-import-field]:checked', query('#import-panel')));
    const selectedFields = new Set(checkedFields.map(checkbox => checkbox.dataset.importField));
    for (const checkbox of checkedFields) {
      const k = checkbox.dataset.importField;
      if (!form.elements[k] && !form.querySelector(`[data-distillation-list="${k}"]`)) continue;
      if (BOTTLING_PROPERTIES.includes(k)) {
        const choice = /** @type {HTMLSelectElement|null} */ (query(`[data-import-property="${k}"]`, query('#import-panel')));
        if (choice && ['', 'true', 'false'].includes(choice.value)) form.elements[k].value = choice.value;
      } else if (Array.isArray(importDetails.fields[k]) && ['distillationYears', 'distillationDates'].includes(k)) {
        const values = k === 'distillationYears' && selectedFields.has('distillationDates') ? importDetails.fields[k].filter(year => !importDetails.fields.distillationDates.some(date => Number(date.slice(0, 4)) === year)) : importDetails.fields[k];
        setDistillationFormList(form, k, values);
      } else if (importDetails.fields[k] != null) {
        form.elements[k].value = importDetails.fields[k];
      }
    }
    const selectedIds = new Set(queryAll('[name=import-distillery]:checked', query('#import-panel')).map((/** @type {HTMLInputElement} */ input) => input.value));
    const distilleryChoices = /** @type {!Array<HTMLInputElement>} */ (queryAll('input[name=distilleryIds]', form));
    for (const choice of distilleryChoices) {
      if (selectedIds.has(choice.value)) choice.checked = true;
    }
    // Re-evaluate previous inference on every import; only infer anew for a matched source.
    const whiskyType = /** @type {?HTMLSelectElement} */ (form.elements.namedItem('whiskyType'));
    const matched = importDetails.fields.whiskyType === whiskyType?.value ?
      matchImportedDistilleries(importDetails.distilleryName, state.collection.distilleries) : [];
    suggestSingleDistilleryComposition(form, matched.length === 1 ? matched[0].id || null : null);
    importMessage(t('imports.import.selectedApplied'));
    toast(t("imports.import.dataApplied"));
  }

  /**
   * Opens the existing bottling editor while retaining its incoming import preview.
   */
  function editExisting() {
    const incoming = importDetails;
    editBottling();
    previewImport(incoming);
  }

  /**
   * Returns the staged image token only when the import-image option remains enabled.
   * @return {*} Selected staged-image token, or null if no attachment is requested.
   */
  function getPendingImageToken() {
    if (!importDetails?.imageToken) return null;
    const choice = /** @type {HTMLInputElement} */ (query('#import-image'));
    return choice && !choice.checked ? null : importDetails.imageToken;
  }

  /**
   * Clears the staged image token after it has been attached.
   */
  function markImageAttached() {
    if (importDetails) importDetails.imageToken = null;
  }

  /**
   * Registers to existing bottle for controller.
   *
   * @return {!Promise<void>} Completion of attaching the staged imported image to an existing bottle.
   */
  async function attachToExistingBottle() {
    const id = /** @type {HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement} */ (query('#import-existing-photo-bottle'))?.value;
    const token = getPendingImageToken();
    if (!id || !token) return toast(t("imports.validation.selectBottle"), true);
    const found = state.collection.bottlings.some(b => (b.bottles || []).some(p => p.id === id));
    if (!found) return toast(t("features.errors.bottleNotFound"), true);
    const result = await action(async () => {
      await request(
        `/api/bottles/${encodeURIComponent(id)}/photos/from-stage`,
        {
          method: 'POST', body: JSON.stringify({token}),
        }
      );
      return true;
    });
    if (result.ok) {
      markImageAttached();
      closeModal();
      toast(t("imports.images.savedLocally"));
    }
  }
  return {
    previewImport,
    applyImport,
    importFromExtension,
    confirmPendingImport,
    editExisting,
    getPendingImageToken,
    markImageAttached,
    attachToExistingBottle,
  };
}
