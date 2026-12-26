import {numberInputOptions, validCaptureFieldValue} from '../../../shared/collection-field-rules.js';
import {CAPTURE_FIELDS, STANDARD_CAPTURE_PROFILE, newCaptureProfile, normalizeCaptureProfiles} from '../../../shared/capture-profiles.js';
import {captureProfileReferenceProblems} from '../../../shared/capture-profile-references.js';
import {editCondition, request} from '../api.js';
import {mergeCaptureProfile} from '../../../shared/capture-profile-merge.js';
import {getBrowserStorage} from '../browser-storage.js';
import {newCreationId} from '../domain/creation-id.js';
import {t, formatNumber} from '../i18n/index.js';
import {composeMarkup} from '../ui/render-plan.js';
import {loadTemplates} from '../ui/templates.js';
import {replaceContent} from '../ui/dom-renderer.js';
import {textInput, selectInput, checkboxInput, areaInput, bindInputSuggestions} from '../ui/fields.js';
import {actionButton, fileAction} from '../ui/buttons.js';
import {arrowUpIcon, arrowDownIcon, cameraIcon, copyIcon, deleteIcon, editIcon, plusIcon, successIcon, closeIcon} from '../ui/action-icons.js';
import {matchingBottlings} from './forms/bottling-choice.js';
import {renderReadonlyBottlingContext, knownMerchants} from './forms/bottle.js';
import {bottlingDistilleryIds} from '../../../shared/collection-selectors.js';
import {bottleStatusOptions, categoryLabels} from '../domain/labels.js';
import {propertyOptions} from '../domain/bottling-properties.js';
import {startPhotoUploadStatus} from './photos.js';
import {draftMedia, disposeDraftMedia, updateDraftMediaSelection, appendDraftPhotoFiles, prepareDraftMedia, persistDraftMedia, refreshDraftMedia, handleDraftAttachmentAction, clearDraftMediaSelection} from './forms/media-selection.js';
import {publishCaptureBottle} from './quick-capture-client.js';
import {toast} from '../ui/notifications.js';

const renderTemplate = await loadTemplates('collection/quick-capture-profiles.html');
const MAX_ENTRY_PHOTOS = 6;

/**
 * Renders optional profile-driven entries without changing the paired capture session or queue controller.
 * @param {{state: Object, modal: Object, refresh: Function, redraw: Function}} options Shared application services.
 * @return {Object} Entry profile presentation, configuration and save actions.
 */
export function createCaptureProfiles({state, modal, refresh, redraw}) {
  /** @type {Object[]} */
  let profiles = [];
  let revision = '';
  let loaded = false;
  let storageUnavailable = false;
  /** @type {{index: number, name: string, source: string}[]} */
  let invalidProfiles = [];
  /** @type {{id: string, fields: {key: string, value: string}[]}[]} */
  let invalidReferences = [];
  /** @type {{index: number, source: string, revision: string}|null} */
  let repairing = null;
  /** @type {Promise<boolean>|null} */
  let repairSave = null;
  let catalog = null;
  let warehouse = null;
  let warehouseLoad = null;
  let warehouseError = '';
  let shelfAssigned = false;
  let pendingCatalog = null;
  let catalogError = '';
  let pendingLoad = null;
  let selected = 'standard';
  let count = 0;
  let saving = false;
  let dirty = false;
  let status = '';
  /** @type {Record<string, Record<string, string>>} */
  const remembered = {};
  /** @type {{bottlingId: string, bottleId: string}|null} */
  let committed = null;
  /** @type {{bottlingId: string, bottleId: string}|null} */
  let creation = null;
  /** @type {Object|null} Immutable mutation data for retries after an unconfirmed save. */
  let submitted = null;
  /** @type {Promise<boolean>|null} */
  let pendingSave = null;
  /** @type {Object|null} */
  let editing = null;
  /** @type {Object|null} Original profile snapshot for the current editing session. */
  let editingBaseline = null;
  let editingIsNew = false;
  /** @type {Promise<boolean>|null} Shared direct and guarded profile save. */
  let profileSave = null;
  /** @type {string[]} */
  let fieldOrder = [];
  /** @type {MediaStream|null} */
  let camera = null;
  let cameraStarting = false;
  let cameraEpoch = 0;

  /**
   * Resolves the selected immutable standard profile or a saved custom definition.
   * @return {Object} Selected profile.
   */
  function current() {return profiles.find(profile => profile.id === selected) || STANDARD_CAPTURE_PROFILE;}

  /**
   * Resolves the latest known problems for a profile without inventing missing
   * catalog entries. Server diagnostics apply until both catalogs are loaded.
   * @param {Object} profile Selected saved or currently edited profile.
   * @return {{key: string, value: string}[]} Unresolved default fields.
   */
  function referenceProblems(profile) {
    if (profile.builtIn) return [];
    if (!catalog || profile.fields?.some(field => field.key === 'shelfId' && field.defaultValue) && !warehouse) {
      return invalidReferences.find(item => item.id === profile.id)?.fields || [];
    }
    return captureProfileReferenceProblems(profile, {...catalog, rooms: warehouse?.rooms || []});
  }

  /**
   * Namespaces the last active profile by account, matching the pairing preference.
   * @param {Object} auth Current authentication state.
   * @return {string} Browser preference key.
   */
  function selectionKey(auth) {return `wcm-quick-capture-profile-${auth?.user?.id || 'guest'}`;}

  /**
   * Reads the previous selection without requiring browser storage in Node tests.
   * @param {Object} auth Current authentication state.
   * @return {string} Last selected profile ID or the standard profile.
   */
  function savedSelection(auth) {
    try {return getBrowserStorage()?.getItem(selectionKey(auth)) || 'standard';}
    catch {return 'standard';}
  }

  /**
   * Persists the active selection for this browser and account only.
   * @param {string} id Selected profile identifier.
   */
  function rememberSelection(id) {
    try {getBrowserStorage()?.setItem(selectionKey(state.auth), id);}
    catch { /* Denied browser storage must not block profile selection. */ }
  }

  /**
   * Loads the account profiles once, or refreshes the revision after a conflict.
   * A forced read preserves the current editor and bottle-entry draft.
   * @param {boolean=} force Explicitly bypass the loaded guard after a conflict.
   * @return {Promise<void>} Completed profile read (forced errors propagate).
   */
  function load(force = false) {
    if (loaded && !force) return Promise.resolve();
    if (pendingLoad) return pendingLoad;
    const auth = state.auth;
    pendingLoad = request('/api/quick-capture/profiles', {cache: 'no-store'}).then(response => {
      if (state.auth !== auth) return;
      profiles = normalizeCaptureProfiles(response.profiles);
      invalidProfiles = response.invalidProfiles || [];
      invalidReferences = response.invalidReferences || [];
      storageUnavailable = false;
      revision = response.editRevision;
      loaded = true;
      if (!force) {
        const previous = savedSelection(auth);
        selected = previous === 'standard' || profiles.some(profile => profile.id === previous) ? previous : 'standard';
        if (previous !== selected) rememberSelection(selected);
        if (selected !== 'standard') {
          void loadCatalog();
          if (current().fields?.some(field => field.key === 'shelfId')) void loadWarehouse();
        }
        redraw();
      }
    }).catch(error => {
      if (force) throw error;
      // A damaged sidecar never prevents use of the independent standard pairing workflow.
      // Do not permit a new profile write until the original file is repaired.
      profiles = []; invalidProfiles = []; invalidReferences = []; revision = ''; storageUnavailable = true;
      selected = 'standard'; loaded = true;
      toast(error.message, true); redraw();
    }).finally(() => {pendingLoad = null;});
    return pendingLoad;
  }

  /**
   * Lazily fetches the complete collection only when a custom profile needs
   * distilleries or existing bottlings. The standard paired workflow does not
   * fetch collection data on this otherwise resource-free page.
   * @return {Promise<void>} Loaded search catalog or a surfaced connection error.
   */
  function loadCatalog() {
    if (catalog) return Promise.resolve();
    if (pendingCatalog) return pendingCatalog;
    const auth = state.auth;
    catalogError = '';
    pendingCatalog = request('/api/collection', {cache: 'no-store'}).then(response => {
      if (state.auth !== auth) return;
      catalog = response;
      if (!saving) redraw();
    }).catch(error => {
      if (state.auth !== auth) return;
      catalogError = error.message;
      toast(error.message, true);
      if (!saving) redraw();
    }).finally(() => {pendingCatalog = null;});
    return pendingCatalog;
  }

  /**
   * Loads the existing storage hierarchy only for profiles using a shelf field.
   * @return {Promise<void>} Current shelf choices and their occupancy.
   */
  function loadWarehouse() {
    if (warehouse) return Promise.resolve();
    if (warehouseLoad) return warehouseLoad;
    const auth = state.auth;
    warehouseError = '';
    warehouseLoad = request('/api/warehouse', {cache: 'no-store'}).then(result => {
      if (state.auth !== auth) return;
      warehouse = result;
      if (!saving) redraw();
    }).catch(error => {warehouseError = error.message; toast(error.message, true); if (!saving) redraw();}).finally(() => {warehouseLoad = null;});
    return warehouseLoad;
  }

  /**
   * Offers real WCM shelf destinations labelled by room, furniture and compartment.
   * @return {Array<[string, string]>} Available shelf paths.
   */
  function shelfChoices() {
    /** @type {Array<[string, string]>} */
    const available = [['', t('warehouse.assignment.withoutLocation')]];
    for (const room of warehouse?.rooms || []) {
      for (const furniture of room.furniture || []) {
        for (const shelf of furniture.shelves || []) {
          const occupied = Object.values(warehouse.assignments || {}).filter(id => id === shelf.id).length;
          if (shelf.capacity !== null && shelf.capacity !== undefined && occupied >= shelf.capacity) continue;
          available.push([shelf.id, `${room.name} / ${furniture.name} / ${shelf.name}`]);
        }
      }
    }
    return available;
  }

  /** Stops the optional local camera without changing remote device pairing. */
  function stopCamera() {
    cameraEpoch++;
    camera?.getTracks().forEach(track => track.stop());
    camera = null;
    const video = /** @type {HTMLVideoElement|null} */ (document.getElementById('quick-capture-webcam'));
    if (video) {video.pause(); video.srcObject = null; video.hidden = true;}
    updateCameraControls();
  }

  /**
   * Displays only actions available in the current camera state.
   * @return {import('../ui/render-plan.js').RenderPlan|string} Available camera controls.
   */
  function cameraActions() {
    const file = fileAction({label: t('capture.selectPhotos'), className: 'btn', icon: cameraIcon,
      attributes: {type: 'file', name: 'photos', accept: 'image/*', multiple: true}});
    if (!camera) return composeMarkup(file, actionButton({icon: cameraIcon, label: t('capture.startCamera'),
      action: 'quick-capture-webcam', disabled: saving || cameraStarting}));
    return composeMarkup(file,
      actionButton({icon: successIcon, label: t('capture.takePhoto'), action: 'quick-capture-snapshot',
        disabled: saving || photoCount() >= MAX_ENTRY_PHOTOS}),
      actionButton({icon: closeIcon, label: t('capture.stopCamera'), action: 'quick-capture-camera-stop', disabled: saving}));
  }

  /** Updates only the camera action buttons, keeping the live video and form inputs mounted. */
  function updateCameraControls() {
    const controls = document.querySelector('[data-capture-camera-actions]');
    if (controls) replaceContent(controls, cameraActions());
  }

  /** Reattaches a running camera after the next bottle form is rendered. */
  function bindCamera() {
    updateExisting();
    const form = /** @type {HTMLFormElement|null} */ (document.getElementById('quick-capture-entry-form'));
    if (form) bindInputSuggestions(form);
    if (form && form.querySelector('[data-draft-media]')) refreshDraftMedia(draftMedia(form));
    const video = /** @type {HTMLVideoElement|null} */ (document.getElementById('quick-capture-webcam'));
    if (!video || !camera) return;
    video.srcObject = camera;
    video.hidden = false;
    void video.play().catch(() => {});
    updateCameraControls();
  }

  /** Returns the current form's photo count without a parallel image list. @return {number} Selected originals. */
  function photoCount() {
    const form = /** @type {HTMLFormElement|null} */ (document.getElementById('quick-capture-entry-form'));
    return form?.querySelector('[data-draft-media]') ? draftMedia(form).photos.length : 0;
  }

  /** Returns collection-wide photo processing settings used by the normal bottle editor. @return {Object} Photo preferences. */
  function photoPreferences() {
    const settings = catalog?.settings || state.collection?.settings || {};
    return {...settings.photoAutomation, maxSide: settings.photoMaxSide, displayMaxSide: settings.photoDisplayMaxSide};
  }

  /** Resets only the current entry draft, preserving pairing and saved profiles. */
  function resetEntry() {
    const form = /** @type {HTMLFormElement|null} */ (document.getElementById('quick-capture-entry-form'));
    if (form) {disposeDraftMedia(form); form.remove();}
    committed = null;
    creation = null;
    submitted = null;
    dirty = false;
    shelfAssigned = false;
    status = '';
  }

  /** Changes the active entry configuration without changing a capture session. */
  function selectProfile() {
    const field = /** @type {HTMLSelectElement|null} */ (document.querySelector('[name="captureProfileId"]'));
    if (!field || field.value === selected || saving) return;
    if (dirty || committed) {toast(t('capture.unsaved'), true); field.value = selected; return;}
    stopCamera(); resetEntry(); selected = field.value; rememberSelection(selected);
    if (selected !== 'standard') {
      void loadCatalog();
      if (current().fields?.some(field => field.key === 'shelfId')) void loadWarehouse();
    }
    redraw();
  }

  /**
   * Creates the existing release selector without ever merging records by name.
   * @return {import('../ui/render-plan.js').RenderPlan} Existing-bottling search controls.
   */
  function existingPicker() {
    return renderTemplate('existing', {
      search: textInput(t('capture.search'), 'existingSearch', '', {placeholder: t('capture.searchHint'), full: true}),
      select: selectInput(t('capture.existing'), 'existingBottlingId', [['', t('capture.createRelease')]], '', {full: true}),
    });
  }

  /**
   * Refreshes only the list of existing release choices after a locally typed search.
   */
  function searchBottlings() {
    const input = /** @type {HTMLInputElement|null} */ (document.querySelector('#quick-capture-entry-form [name="existingSearch"]'));
    const select = /** @type {HTMLSelectElement|null} */ (document.querySelector('#quick-capture-entry-form [name="existingBottlingId"]'));
    if (!input || !select) return;
    const previous = select.value;
    const term = input.value.trim();
    const ready = Array.from(term).length >= 3;
    const matches = ready ? matchingBottlings(catalog, term) : [];
    const feedback = /** @type {HTMLElement|null} */ (document.querySelector('#quick-capture-entry-form [data-capture-search-count]'));
    if (feedback) {
      feedback.hidden = term.length === 0;
      feedback.textContent = !term ? '' : !ready ? t('capture.searchMinLength') :
        matches.length ? t('capture.searchMatches', {count: matches.length}) : t('capture.searchNoMatches');
    }
    const items = [renderTemplate('existingOption', {id: '', label: t('capture.createRelease')}),
      ...matches.map(item => renderTemplate('existingOption', {id: item.id, label: [item.fullName ?? item.name, item.abv == null ? '' : `${formatNumber(item.abv)} % Vol.`, item.bottler].filter(Boolean).join(' · ')}))];
    replaceContent(select, composeMarkup(items));
    if (matches.some(item => item.id === previous)) select.value = previous;
    updateExisting();
  }

  /**
   * Returns a remembered or configured initial scalar without treating zero as missing.
   * @param {Object} field Configured field.
   * @return {string} Initial control value.
   */
  function initialValue(field) {
    return field.remember ? remembered[selected]?.[field.key] ?? field.defaultValue : field.defaultValue;
  }

  /**
   * Renders a supported release or physical-bottle field with its native WCM control.
   * @param {Object} field Configured field.
   * @return {import('../ui/render-plan.js').RenderPlan|string} Field control.
   */
  function entryField(field) {
    const spec = CAPTURE_FIELDS.find(item => item.key === field.key);
    if (!spec || spec.type === 'photo' || field.fixed) return '';
    const key = `entry-${field.key}`;
    const options = {required: field.required, full: ['name', 'subtitle', 'description', 'comment'].includes(field.key)};
    if (spec.type === 'shelf') return selectInput(t(spec.label), key, shelfChoices(), initialValue(field), options);
    if (spec.type === 'distillery') {
      const available = (catalog?.distilleries || []).map(item => [item.id, item.name]);
      available.sort((a, b) => String(a[1]).localeCompare(String(b[1])));
      return selectInput(t(spec.label), key, [['', '–'], ...available], initialValue(field), options);
    }
    if (spec.type === 'status') return selectInput(t(spec.label), key, bottleStatusOptions(), initialValue(field) || 'closed', options);
    if (spec.type === 'category') return selectInput(t(spec.label), key,
      [['', t('forms.bottling.notProvided')], ...Object.entries(categoryLabels(catalog?.settings))], initialValue(field), options);
    if (spec.type === 'property') return selectInput(t(spec.label), key, propertyOptions(spec.key), initialValue(field), options);
    if (spec.type === 'composition') return selectInput(t(spec.label), key,
      [['', t('forms.bottling.notProvided')], ['true', t('forms.bottling.compositionKnown')], ['false', t('forms.bottling.compositionUnknown')]], initialValue(field), options);
    if (spec.type === 'completion') return selectInput(t(spec.label), key,
      [['', t('forms.bottling.notProvided')], ['complete', t('detail.status.complete')], ['incomplete', t('detail.status.incomplete')]], initialValue(field), options);
    if (spec.type === 'multiline') return areaInput(t(spec.label), key, initialValue(field), options);
    if (field.key === 'merchant') return textInput(t(spec.label), key, initialValue(field), {
      ...options, autocomplete: 'off', suggestions: knownMerchants(catalog), maxlength: 180,
    });
    if (spec.type === 'number') return textInput(t(spec.label), key, initialValue(field),
      {...options, ...numberInputOptions(field.key)});
    return textInput(t(spec.label), key, initialValue(field), {...options,
      type: ['date', 'url'].includes(spec.type) ? spec.type : 'text', maxlength: spec.type === 'text' ? 180 : undefined});
  }

  /**
   * Renders capture-by-file and persistent browser camera controls when the photo field is enabled.
   * @return {import('../ui/render-plan.js').RenderPlan|string} Optional image capture.
   */
  function entryPhotos() {
    if (!current().fields?.some(field => field.key === 'photo')) return '';
    return renderTemplate('photo', {actions: cameraActions()});
  }

  /**
   * Presents one profile selector above the unmodified producer pairing and queue.
   * @return {import('../ui/render-plan.js').RenderPlan|string} Configurable entry panel.
   */
  function controls() {
    if (!loaded) return '';
    const options = [[STANDARD_CAPTURE_PROFILE.id, t('capture.standard')], ...profiles.map(item => [item.id, item.name])];
    return renderTemplate('profileToolbar', {
      warning: storageUnavailable || invalidProfiles.length || referenceProblems(current()).length ? renderTemplate('profileWarning', {
        message: t(storageUnavailable ? 'capture.storageUnavailable' : invalidProfiles.length ? 'capture.repairNotice' : 'capture.invalidReference'),
      }) : '',
      controls: renderTemplate('selectorControls', {
        select: selectInput(t('capture.profile'), 'captureProfileId', options, selected),
        manage: actionButton({icon: editIcon, label: t('capture.title'), action: 'quick-capture-profile-manage', disabled: storageUnavailable || dirty || Boolean(committed) || saving}),
      }),
    });
  }

  /**
   * Opens the shared WCM modal to manage capture profiles, not an inline toolbar.
   */
  function manageProfiles() {
    if (!loaded || storageUnavailable || saving || dirty || committed) return;
    modal.showModal(t('capture.title'), renderTemplate('profileManagement', {
      profiles: composeMarkup([...[STANDARD_CAPTURE_PROFILE, ...profiles].map(profile => renderTemplate('profileManagementRow', {
        id: profile.id,
        name: profile.builtIn ? t('capture.standard') : profile.name,
        description: profile.builtIn ? t('quickCapture.producerHint') : [profile.fields.map(field => t(CAPTURE_FIELDS.find(item => item.key === field.key)?.label || field.key)).join(' · '),
          ...referenceProblems(profile).map(issue => `${t('capture.invalidReference')} ${t(CAPTURE_FIELDS.find(item => item.key === issue.key)?.label || issue.key)}: ${issue.value}`)].join(' · '),
        actions: composeMarkup([
          actionButton({icon: successIcon, label: t('common.actions.select'), action: 'quick-capture-profile-use',
            data: {id: profile.id}, disabled: profile.id === selected || referenceProblems(profile).length > 0}),
          profile.builtIn ? '' : actionButton({icon: editIcon, label: t('capture.edit'),
            action: 'quick-capture-profile-edit-one', data: {id: profile.id}}),
          profile.builtIn ? '' : actionButton({icon: copyIcon, label: t('capture.copy'),
            action: 'quick-capture-profile-copy-one', data: {id: profile.id}}),
          profile.builtIn ? '' : actionButton({icon: deleteIcon, label: t('capture.delete'),
            action: 'quick-capture-profile-delete-one', data: {id: profile.id}}),
        ]),
      })), ...invalidProfiles.map(item => renderTemplate('profileManagementRow', {
        id: `damaged-${item.index}`,
        name: item.name || t('capture.repair'),
        description: t('capture.repairNotice'),
        actions: actionButton({icon: editIcon, label: t('capture.repair'),
          action: 'quick-capture-profile-repair-one', data: {index: item.index}}),
      }))]),
      newButton: actionButton({icon: plusIcon, label: t('capture.new'), action: 'quick-capture-profile-new'}),
    }), true);
  }

  /**
   * Presents the original damaged JSON in a guarded editor without coercing
   * unknown fields or silently discarding data from older installations.
   * @param {number} index Original position in the account's stored array.
   */
  function openRepairProfile(index) {
    const entry = invalidProfiles.find(item => item.index === index);
    if (!entry || saving) return;
    repairing = {index, source: entry.source, revision};
    modal.showModal(t('capture.repair'), renderTemplate('profileRepairEditor', {
      input: areaInput(t('capture.repairJson'), 'captureRepairJson', entry.source, {required: true}),
      save: actionButton({icon: successIcon, variant: 'primary', type: 'submit', label: t('common.actions.save')}),
    }), true, 'replace');
    modal.registerEditor({
      /** Detects a changed JSON repair draft without auto-normalizing its source.
       * @return {boolean} Whether the original JSON has been edited. */
      isDirty: () => Boolean(repairing && (/** @type {HTMLTextAreaElement|null} */ (document.querySelector('[name="captureRepairJson"]')))?.value !== repairing.source),
      /** Exposes the current repair operation to the shared modal guard.
       * @return {Promise<boolean>|null} Current repair operation. */
      pending: () => repairSave,
      /** Delegates guarded and direct saves to the same repair operation.
       * @return {Promise<boolean>} Confirmed repair operation. */
      save: () => saveRepairProfile(),
      /** Prevents guard saves when the repair draft is no longer active.
       * @return {boolean} Whether a damaged record is selected. */
      canSave: () => Boolean(repairing),
      /** Removes only the transient repair draft, leaving the server record intact. */
      discard: () => {repairing = null;},
    });
  }

  /**
   * Repairs exactly one invalid profile with a strongly conditional write.
   * @return {Promise<boolean>} True after the corrected record was persisted.
   */
  function saveRepairProfile() {
    if (repairSave) return repairSave;
    if (!repairing) return Promise.resolve(false);
    const form = /** @type {HTMLFormElement|null} */ (document.getElementById('quick-capture-profile-repair-form'));
    if (!form?.reportValidity()) return Promise.resolve(false);
    let profile;
    try {
      profile = normalizeCaptureProfiles([JSON.parse(/** @type {HTMLTextAreaElement} */
        (form.elements.namedItem('captureRepairJson')).value)])[0];
    } catch {toast(t('api.errors.invalidCaptureProfiles'), true); return Promise.resolve(false);}
    const index = repairing.index;
    const task = request('/api/quick-capture/profiles/repair', {
      method: 'PUT', headers: editCondition(repairing.revision), body: JSON.stringify({index, profile}),
    }).then(result => {
      profiles = normalizeCaptureProfiles(result.profiles);
      invalidProfiles = result.invalidProfiles || [];
      invalidReferences = result.invalidReferences || [];
      revision = result.editRevision;
      repairing = null;
      modal.closeModal(); redraw();
      return true;
    }).catch(async error => {
      // Keep the original validator and JSON on a conflict. Retrying without
      // reopening must not accidentally overwrite a different damaged record.
      toast(error.status === 412 ? t('api.errors.editConflict') : error.message, true);
      return false;
    }).finally(() => {repairSave = null;});
    repairSave = task;
    return task;
  }

  /**
   * Activates a selected profile without affecting the paired smartphone session.
   * @param {string} id Profile identifier.
   */
  function useProfile(id) {
    if (!profiles.some(profile => profile.id === id) && id !== STANDARD_CAPTURE_PROFILE.id) return;
    if (referenceProblems(profiles.find(profile => profile.id === id) || STANDARD_CAPTURE_PROFILE).length) {toast(t('capture.invalidReference'), true); return;}
    if (dirty || committed || saving) {toast(t('capture.unsaved'), true); return;}
    stopCamera(); resetEntry(); selected = id; rememberSelection(selected);
    if (selected !== 'standard') {
      void loadCatalog();
      if (current().fields?.some(field => field.key === 'shelfId')) void loadWarehouse();
    }
    modal.closeModal();
    redraw();
  }

  /**
   * Opens the editor for a profile selected in the manager.
   * @param {string} id Profile identifier.
   * @return {Promise<void>|undefined} Editor completion.
   */
  function editManagedProfile(id) {
    const profile = profiles.find(item => item.id === id);
    if (profile) return openEditor(profile);
  }

  /**
   * Shows only the fields of the selected profile, never a parallel data-entry workflow.
   * @return {import('../ui/render-plan.js').RenderPlan|string} Selected entry form or standard guidance.
   */
  function entryPanel() {
    if (!loaded) return '';
    const profile = current();
    if (profile.builtIn) return '';
    if (referenceProblems(profile).length) return renderTemplate('profileWarning', {message: t('capture.invalidReference')});
    if (profile.fields.some(field => field.key === 'shelfId') && !warehouse) {
      if (!warehouseLoad && !warehouseError) void loadWarehouse();
      return warehouseError || t('capture.collectionLoading');
    }
    return !catalog ?
        (catalogError || t('capture.collectionLoading')) : renderTemplate('entry', {
        existing: existingPicker(),
        fields: composeMarkup(profile.fields.map(field => entryField(field))),
        photo: entryPhotos(),
        save: actionButton({icon: successIcon, variant: 'primary', type: 'submit', label: t('capture.saveNext'), disabled: saving}),
        discard: actionButton({icon: closeIcon, label: t('capture.discard'), action: 'quick-capture-entry-discard', disabled: saving}),
        status: status || t('capture.savedCount', {count}),
      });
  }

  /**
   * Opens the native webcam in the currently selected form without uploading live video.
   * @return {Promise<void>} Camera permission and preview attachment.
   */
  async function startCamera() {
    if (saving || camera || cameraStarting || current().builtIn || !navigator.mediaDevices?.getUserMedia) {
      toast(t('capture.cameraUnavailable'), true); return;
    }
    cameraStarting = true;
    const epoch = cameraEpoch;
    updateCameraControls();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({video: {facingMode: 'environment'}, audio: false});
      if (epoch !== cameraEpoch || current().builtIn || state.page !== 'quick-capture') stream.getTracks().forEach(track => track.stop());
      else {camera = stream; bindCamera();}
    } catch (error) {toast(error.message, true);}
    finally {cameraStarting = false; updateCameraControls();}
  }

  /**
   * Captures a still as a normal File; only the saved original enters WCM photo storage.
   * @return {Promise<void>} Capture completion.
   */
  async function snapshot() {
    const video = /** @type {HTMLVideoElement|null} */ (document.getElementById('quick-capture-webcam'));
    const form = /** @type {HTMLFormElement|null} */ (document.getElementById('quick-capture-entry-form'));
    if (!form || !camera || !video?.videoWidth || photoCount() >= MAX_ENTRY_PHOTOS || saving) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth; canvas.height = video.videoHeight;
    try {
      canvas.getContext('2d').drawImage(video, 0, 0);
      const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', .92));
      if (!blob) throw Error(t('features.validation.photoUnreadable'));
      const file = new File([blob], `sample-${Date.now()}.jpg`, {type: 'image/jpeg'});
      appendDraftPhotoFiles(form, [file], photoPreferences());
      markDirty();
      updateCameraControls();
    } catch (error) {toast(error.message, true);}
    finally {canvas.width = 0; canvas.height = 0;}
  }

  /**
   * Collects multiple selected original images, retaining them even when the input resets.
   * @param {HTMLInputElement} input Selected local file input.
   */
  function selectPhotos(input) {
    if (saving || current().builtIn) return;
    const files = [...(input.files || [])];
    if (photoCount() + files.length > MAX_ENTRY_PHOTOS) {
      input.value = '';
      toast(t('capture.tooManyPhotos'), true);
      return;
    }
    updateDraftMediaSelection(input, photoPreferences());
    if (files.length) markDirty();
    updateCameraControls();
  }

  /**
   * Confirms discarding only the local entry, without cancelling a paired session.
   * @return {Promise<void>} Local draft reset after user confirmation.
   */
  async function discardEntry() {
    if (saving) return;
    if ((dirty || committed) && !await modal.confirm(t('capture.discard'),
      committed ? t('capture.partialDiscard') : t('capture.discardConfirm'),
      t('capture.discard'))) return;
    resetEntry(); redraw(); bindCamera();
  }

  /**
   * Updates native required controls when an existing release is explicitly selected.
   */
  function updateExisting() {
    const form = /** @type {HTMLFormElement|null} */ (document.getElementById('quick-capture-entry-form'));
    if (!form) return;
    const existing = /** @type {HTMLSelectElement|null} */ (form.elements.namedItem('existingBottlingId'));
    const useExisting = Boolean(existing?.value);
    const context = /** @type {HTMLElement|null} */ (form.querySelector('[data-capture-existing-context]'));
    if (context && (context.dataset.bottlingId || '') !== (existing?.value || '')) {
      const owner = catalog?.bottlings?.find(item => item.id === existing?.value);
      if (owner) {
        const names = new Map((catalog.distilleries || []).map(item => [item.id, item.name]));
        replaceContent(context, renderReadonlyBottlingContext(owner,
          bottlingDistilleryIds(owner).map(id => names.get(id)).filter(Boolean).join(', '), catalog.settings));
      } else replaceContent(context, '');
      context.dataset.bottlingId = existing?.value || '';
    }
    for (const field of current().fields || []) {
      const spec = CAPTURE_FIELDS.find(item => item.key === field.key);
      if (spec?.section !== 'bottling') continue;
      const control = /** @type {HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement|null} */ (
        form.elements.namedItem(`entry-${field.key}`));
      if (!control) continue;
      // A linked bottling is authoritative; only fields of the physical bottle may be edited.
      control.disabled = useExisting;
      const wrapper = /** @type {HTMLElement|null} */ (control.closest('label.form-field'));
      if (wrapper) wrapper.hidden = useExisting;
      if (wrapper) wrapper.style.display = useExisting ? 'none' : '';
    }
  }

  /**
   * Reads one configured field value from the active native form.
   * @param {HTMLFormElement} form Current entry form.
   * @param {string} key Whitelisted field key.
   * @return {string} Typed input value or empty string.
   */
  function valueOf(form, key) {
    const field = current().fields?.find(item => item.key === key);
    if (field?.fixed) return field.defaultValue;
    return /** @type {HTMLInputElement|null} */ (form.elements.namedItem(`entry-${key}`))?.value?.trim() || '';
  }

  /**
   * Persists exactly one physical bottle with stable retry identities before moving to the next entry.
   * @param {HTMLFormElement} form Active entry form.
   * @return {Promise<boolean>} True only after metadata, images and queue handling complete.
   */
  async function saveNext(form) {
    const profile = current();
    if (profile.builtIn || saving) return false;
    if (referenceProblems(profile).length) {toast(t('capture.invalidReference'), true); return false;}
    const existing = submitted?.existing ?? (/** @type {HTMLSelectElement|null} */ (form.elements.namedItem('existingBottlingId'))?.value || '');
    const parent = existing ? catalog.bottlings.find(item => item.id === existing) : null;
    if (existing && !parent) {toast(t('capture.missingRelease'), true); return false;}
    const title = /** @type {HTMLInputElement|null} */ (form.elements.namedItem('entry-name'));
    if (title) title.required = !parent && profile.fields.some(field => field.key === 'name' && field.required);
    if (!submitted && !form.reportValidity()) return false;
    if (!submitted) for (const field of profile.fields) {
      const spec = CAPTURE_FIELDS.find(item => item.key === field.key);
      if (!spec || !validCaptureFieldValue(spec, valueOf(form, field.key))) {
        toast(t(spec?.type === 'number' ? 'api.errors.invalidNumberField' :
          spec?.type === 'date' ? 'api.errors.invalidDateField' : 'api.errors.invalidCaptureProfiles',
        {field: t(spec?.label || 'capture.defaultValue')}), true);
        return false;
      }
    }

    if (!submitted && !parent && !valueOf(form, 'name')) {toast(t('capture.nameRequired'), true); return false;}
    const requestedShelf = valueOf(form, 'shelfId');
    if (requestedShelf && !shelfChoices().some(([id]) => id === requestedShelf)) {
      toast(t('warehouse.assignment.selectRequired'), true);
      return false;
    }
    if (submitted && committed && !shelfAssigned) submitted.shelfId = requestedShelf;
    /** @type {Record<string, string|number|boolean|string[]|null>} */
    const bottleData = submitted?.bottleData || {volumeType: profile.target, status: valueOf(form, 'status') || 'closed',
      currency: valueOf(form, 'currency') || 'EUR'};
    /** @type {Record<string, string|number|boolean|string[]|null>} */
    const releaseData = submitted?.releaseData || {name: valueOf(form, 'name')};
    if (!submitted) {
      for (const field of profile.fields) {
        const spec = CAPTURE_FIELDS.find(item => item.key === field.key);
        if (!spec || spec.type === 'photo' || field.key === 'name' || field.key === 'status' || field.key === 'currency') continue;
        const raw = valueOf(form, field.key);
        if (!raw) continue;
        const value = spec.type === 'number' ? Number(raw) :
          ['property', 'composition'].includes(spec.type) ? raw === 'true' : raw;
        if (field.key === 'shelfId') continue;
        if (field.key === 'distilleryId') releaseData.distilleryIds = [raw];
        else if (field.key === 'nominalVolumeMl') releaseData.volumeMl = value;
        else if (spec.section === 'bottling') releaseData[field.key] = value;
        else if (spec.section === 'bottle') bottleData[field.key] = value;
      }
    }
    const savedValues = submitted?.savedValues || Object.fromEntries(profile.fields.filter(field => field.remember).map(field => [field.key, valueOf(form, field.key)]));
    if (!submitted) submitted = {existing, bottleData, releaseData, savedValues, shelfId: valueOf(form, 'shelfId')};
    if (!creation) creation = {bottlingId: newCreationId(), bottleId: newCreationId()};
    const session = state.auth;
    saving = true;
    form.setAttribute('aria-busy', 'true');
    for (const control of /** @type {NodeListOf<HTMLInputElement|HTMLSelectElement|HTMLButtonElement|HTMLTextAreaElement>} */ (form.querySelectorAll('input,select,button,textarea'))) control.disabled = true;
    const media = form.querySelector('[data-draft-media]') ? draftMedia(form) : null;
    const progress = media?.photos.length ? startPhotoUploadStatus(media.photos.length) : null;
    try {
      if (media) await prepareDraftMedia(media);
      if (!committed) {
        if (parent) {
          const created = await request('/api/bottles', {method: 'POST', body: JSON.stringify({...bottleData, bottlingId: parent.id, creationId: creation.bottleId})});
          if (created?.id !== creation.bottleId) throw Error(t('forms.media.unconfirmedCreation'));
          committed = {bottlingId: parent.id, bottleId: created.id};
        } else {
          const created = await request('/api/bottlings', {method: 'POST', body: JSON.stringify({...releaseData,
            creationId: creation.bottlingId, firstBottle: {...bottleData, creationId: creation.bottleId}})});
          if (created?.bottling?.id !== creation.bottlingId || created?.bottle?.id !== creation.bottleId) throw Error(t('forms.media.unconfirmedCreation'));
          committed = {bottlingId: created.bottling.id, bottleId: created.bottle.id};
        }
      }
      if (media) await persistDraftMedia(media, committed.bottleId, (stage, index) => progress?.report(stage, index));
      if (submitted.shelfId && !shelfAssigned) {
        // Storage is a separate WCM aggregate. A confirmed bottle ID is reused
        // on retry rather than recreating the bottle after an assignment error.
        const latest = await request('/api/warehouse', {cache: 'no-store'});
        const location = latest.rooms.flatMap(room => room.furniture.flatMap(furniture => furniture.shelves)).find(shelf => shelf.id === submitted.shelfId);
        if (!location) throw Error(t('warehouse.assignment.selectRequired'));
        await request(`/api/warehouse/bottles/${encodeURIComponent(committed.bottleId)}`, {
          method: 'PUT', body: JSON.stringify({shelfId: submitted.shelfId,
            expectedAssignments: {[committed.bottleId]: latest.assignments?.[committed.bottleId] ?? null},
            targetRevision: location.deleteRevision}),
        });
        shelfAssigned = true;
      }
      let warning = null;
      if (profile.queuePhotos) warning = await publishCaptureBottle(state.auth, committed.bottlingId, committed.bottleId);
      if (state.auth !== session) return false;
      catalog = null;
      warehouse = null;
      await loadCatalog();
      if (profile.fields.some(field => field.key === 'shelfId')) await loadWarehouse();
      try {await refresh('collection');} catch (error) {toast(error.message, true);}
      remembered[selected] = savedValues;
      count++;
      resetEntry();
      status = warning || t('capture.savedCount', {count});
      saving = false;
      redraw();
      bindCamera();
      toast(warning || t('capture.saved'), Boolean(warning));
      return true;
    } catch (error) {
      if (!committed && [400, 404, 409, 413, 415, 422].includes(error.status)) {
        creation = null; submitted = null;
      }
      if (state.auth === session) {
        dirty = true; status = error.message; toast(error.message, true);
        const notice = form.parentElement?.querySelector('[role="status"]');
        if (notice) notice.textContent = error.message;
      }
      return false;
    } finally {
      progress?.close();
      saving = false;
      if (form.isConnected) {
        form.removeAttribute('aria-busy');
        const locked = Boolean(creation || committed);
        for (const control of /** @type {NodeListOf<HTMLInputElement|HTMLSelectElement|HTMLButtonElement|HTMLTextAreaElement>} */ (form.querySelectorAll('input,select,button,textarea'))) {
          control.disabled = locked && control.getAttribute('type') !== 'submit' && control.dataset.act !== 'quick-capture-entry-discard' &&
            !(control.name === 'entry-shelfId' && committed && !shelfAssigned);
        }
      }
    }
  }

  /**
   * Publishes the save promise to the shared navigation guard until settled.
   * @param {HTMLFormElement} form Validated entry form.
   * @return {Promise<boolean>} The current entry save attempt.
   */
  function beginSaveNext(form) {
    if (pendingSave) return pendingSave;
    const task = saveNext(form);
    pendingSave = task;
    void task.then(() => {if (pendingSave === task) pendingSave = null;},
      () => {if (pendingSave === task) pendingSave = null;});
    return task;
  }

  /**
   * Uses existing native WCM controls for typed defaults rather than requiring internal enum IDs.
   * @param {Object} spec Whitelisted field descriptor.
   * @param {string} value Current configured default.
   * @return {import('../ui/render-plan.js').RenderPlan} Localized editable default.
   */
  function profileDefault(spec, value) {
    const name = `profile-default-${spec.key}`;
    const label = t('capture.defaultValue');
    const unresolved = referenceProblems({fields: [{key: spec.key, defaultValue: value}]}).length > 0;
    const referenceOptions = {error: unresolved ? t('capture.invalidReference') : ''};
    if (spec.type === 'shelf') {
      const choices = shelfChoices();
      if (value && !choices.some(([id]) => id === value)) choices.push([value, unresolved ? `${value} (${t('capture.invalidReference')})` : value]);
      return selectInput(t(spec.label), name, choices, value, referenceOptions);
    }
    if (spec.type === 'status') return selectInput(label, name, [['', '–'], ...bottleStatusOptions()], value);
    if (spec.type === 'category') {
      const choices = [['', '–'], ...Object.entries(categoryLabels(catalog?.settings))];
      if (unresolved) choices.push([value, `${value} (${t('capture.invalidReference')})`]);
      return selectInput(label, name, choices, value, referenceOptions);
    }
    if (spec.type === 'property') return selectInput(label, name, propertyOptions(spec.key), value);
    if (spec.type === 'composition') return selectInput(label, name,
      [['', '–'], ['true', t('forms.bottling.compositionKnown')], ['false', t('forms.bottling.compositionUnknown')]], value);
    if (spec.type === 'completion') return selectInput(label, name,
      [['', '–'], ['complete', t('detail.status.complete')], ['incomplete', t('detail.status.incomplete')]], value);
    if (spec.type === 'distillery' && catalog?.distilleries) {
      const choices = [['', '–'], ...catalog.distilleries.map(item => [item.id, item.name]).sort((a, b) => String(a[1]).localeCompare(String(b[1])))];
      if (unresolved) choices.push([value, `${value} (${t('capture.invalidReference')})`]);
      return selectInput(label, name, choices, value, referenceOptions);
    }
    if (spec.type === 'number') return textInput(label, name, value, numberInputOptions(spec.key));
    return textInput(label, name, value, {type: ['date', 'url'].includes(spec.type) ? spec.type : 'text', maxlength: 180});
  }

  /**
   * Shows one selected field with consistently aligned settings and local actions.
   * @param {string} key Selected catalog field.
   * @param {number} index Position among enabled fields.
   * @return {import('../ui/render-plan.js').RenderPlan} Compact configuration row.
   */
  function profileField(key, index) {
    const spec = CAPTURE_FIELDS.find(item => item.key === key);
    const field = editing.fields.find(item => item.key === key);
    const photo = spec.type === 'photo';
    return renderTemplate('profileField', {
      key,
      label: t(spec.label),
      section: t(`capture.section.${spec.section}`),
      move: composeMarkup(
        actionButton({icon: arrowUpIcon, action: 'quick-capture-field-up', iconOnly: true, label: t('capture.up'),
          data: {key}, disabled: index === 0}),
        actionButton({icon: arrowDownIcon, action: 'quick-capture-field-down', iconOnly: true, label: t('capture.down'),
          data: {key}, disabled: index === fieldOrder.length - 1}),
        actionButton({icon: closeIcon, action: 'quick-capture-field-remove', iconOnly: true, label: t('capture.removeField'), data: {key}})),
      options: photo ? t('capture.photoHint') : renderTemplate('fieldOptions', {
        required: checkboxInput(t('capture.required'), `profile-required-${key}`, Boolean(field?.required)),
        remember: checkboxInput(t('capture.remember'), `profile-remember-${key}`, Boolean(field?.remember)),
        fixed: checkboxInput(t('capture.fixed'), `profile-fixed-${key}`, Boolean(field?.fixed)),
        defaultField: profileDefault(spec, field?.defaultValue || ''),
      }),
    });
  }

  /**
   * Renders the field picker and configuration form from the selected field list.
   * @return {import('../ui/render-plan.js').RenderPlan} Profile editor.
   */
  function editorContent() {
    const candidates = CAPTURE_FIELDS.filter(field => !fieldOrder.includes(field.key));
    return renderTemplate('profileEditor', {
      name: textInput(t('capture.name'), 'profileName', editing.name, {required: true, maxlength: 80, full: true}),
      type: selectInput(t('capture.type'), 'profileTarget',
        [['sample', t('forms.bottle.sampleBottle')], ['standard', t('forms.bottle.normalBottle')]], editing.target),
      queue: checkboxInput(t('capture.queuePhotos'), 'profileQueue', editing.queuePhotos),
      fields: composeMarkup(fieldOrder.map((key, index) => profileField(key, index))),
      addField: candidates.length ? renderTemplate('addField', {
        picker: selectInput(t('capture.addField'), 'captureNewField', [['', t('capture.chooseField')],
          ...candidates.map(field => [field.key, `${t(`capture.section.${field.section}`)} · ${t(field.label)}`])]),
        add: actionButton({icon: plusIcon, label: t('capture.addField'), action: 'quick-capture-field-add'}),
      }) : '',
      save: actionButton({icon: successIcon, label: t('common.actions.save'), variant: 'primary', type: 'submit'}),
    });
  }

  /** Preserves edited settings while the selected field list is reordered or modified. */
  function collectEditor() {
    const form = /** @type {HTMLFormElement|null} */ (document.getElementById('quick-capture-profile-form'));
    if (!form || !editing) return;
    editing.name = /** @type {HTMLInputElement} */ (form.elements.namedItem('profileName')).value;
    editing.target = /** @type {HTMLSelectElement} */ (form.elements.namedItem('profileTarget')).value;
    editing.queuePhotos = /** @type {HTMLInputElement} */ (form.elements.namedItem('profileQueue')).checked;
    editing.fields = fieldOrder.map(key => ({
      key,
      required: key !== 'photo' && /** @type {HTMLInputElement} */ (form.elements.namedItem(`profile-required-${key}`)).checked,
      remember: key !== 'photo' && /** @type {HTMLInputElement} */ (form.elements.namedItem(`profile-remember-${key}`)).checked,
      fixed: key !== 'photo' && /** @type {HTMLInputElement} */ (form.elements.namedItem(`profile-fixed-${key}`)).checked,
      defaultValue: key === 'photo' ? '' : /** @type {HTMLInputElement} */ (form.elements.namedItem(`profile-default-${key}`)).value,
    }));
  }

  /** Adds a catalog field selected in the editor without losing unsaved settings. */
  function addField() {
    const picker = /** @type {HTMLSelectElement|null} */ (document.querySelector('[name="captureNewField"]'));
    const key = picker?.value;
    if (!editing || !CAPTURE_FIELDS.some(field => field.key === key) || fieldOrder.includes(key)) return;
    collectEditor();
    fieldOrder.push(key);
    if (key === 'shelfId') void loadWarehouse().then(() => {if (editing) modal.updateContent(editorContent());});
    editing.fields.push({key, required: false, remember: false, fixed: false, defaultValue: ''});
    modal.updateContent(editorContent());
  }

  /**
   * Removes one chosen field while keeping all other unsaved settings.
   * @param {string} key Field identifier to remove.
   */
  function removeField(key) {
    if (!editing || !fieldOrder.includes(key)) return;
    collectEditor();
    fieldOrder = fieldOrder.filter(item => item !== key);
    editing.fields = editing.fields.filter(item => item.key !== key);
    modal.updateContent(editorContent());
  }

  /**
   * Opens the shared modal for one editable profile without disturbing device pairing.
   * @param {Object} profile Editable profile copy.
   * @return {Promise<void>} Editor opened after loading reference data.
   */
  async function openEditor(profile) {
    if (saving || dirty || committed) {toast(t('capture.unsaved'), true); return;}
    const original = selected;
    await loadCatalog();
    if (profile.fields.some(field => field.key === 'shelfId')) await loadWarehouse();
    if (saving || dirty || committed || state.page !== 'quick-capture' || selected !== original) return;
    editing = structuredClone(profile);
    editingBaseline = structuredClone(profile);
    editingIsNew = !profiles.some(item => item.id === profile.id);
    fieldOrder = editing.fields.map(field => field.key);
    modal.showModal(t('capture.editor'), editorContent(), true, 'replace');
    modal.registerEditor({
      /**
       * Checks whether any profile field or the profile order differs from the opening snapshot.
       * @return {boolean} Whether the current profile draft differs from its opening snapshot.
       */
      isDirty: () => Boolean(editing && JSON.stringify(editorDraft()) !== JSON.stringify(normalizedEditor(editingBaseline))),
      /**
       * Shares the in-flight profile persistence with the modal exit guard.
       * @return {Promise<boolean>|null} Any profile save currently shared with the exit guard.
       */
      pending: () => profileSave,
      /**
       * Delegates guarded saves to the same single-flight handler as direct submission.
       * @return {Promise<boolean>} True only after the profile was persisted successfully.
       */
      save: () => saveProfile(),
      /**
       * Checks that the editor still owns a profile before offering a save.
       * @return {boolean} Whether the editor still has a profile to save.
       */
      canSave: () => Boolean(editing),
      /** Discards the editor snapshot and field order after the user confirms dismissal. */
      discard: () => {editing = null; editingBaseline = null; editingIsNew = false; fieldOrder = [];},
    });
  }

  /** Opens an unsaved named entry profile. @return {Promise<void>|undefined} Opened editor. */
  function addProfile() {if (loaded) return openEditor(newCaptureProfile(newCreationId()));}

  /** Edits the active nonstandard profile. @return {Promise<void>|undefined} Opened editor. */
  function editProfile() {if (!current().builtIn) return openEditor(current());}

  /**
   * Normalizes transient unchecked flags before comparing a profile draft.
   * @param {Object} profile Editor configuration.
   * @return {Object} Canonical structured profile values.
   */
  function normalizedEditor(profile) {
    return {...profile, fields: profile.fields.map(field => ({
      key: field.key, required: Boolean(field.required), remember: Boolean(field.remember),
      defaultValue: field.defaultValue || '', ...(field.fixed ? {fixed: true} : {}),
    }))};
  }

  /**
   * Collects current DOM values and field order without replacing the editor.
   * @return {Object} Canonical local profile draft for dirty checks and persistence.
   */
  function editorDraft() {
    collectEditor();
    return normalizedEditor(editing);
  }

  /**
   * Persists a complete list using the strong account-scoped HTTP validator.
   * @param {Object[]} next Proposed custom profile list.
   * @return {Promise<boolean>} Confirmed mutation.
   */
  async function persist(next) {
    const result = await request('/api/quick-capture/profiles', {
      method: 'PUT', headers: editCondition(revision), body: JSON.stringify({profiles: normalizeCaptureProfiles(next)}),
    });
    profiles = normalizeCaptureProfiles(result.profiles);
    invalidProfiles = result.invalidProfiles || [];
    invalidReferences = result.invalidReferences || [];
    revision = result.editRevision;
    return true;
  }

  /**
   * Makes remote changes to the same profile explicit before any overwrite.
   * Safe edits to other profiles or disjoint settings are merged by stable ID.
   * @param {Object} draft Local editor snapshot.
   * @return {Promise<Object|null>} Rebased draft, or null when the user declines.
   */
  async function reconcileProfile(draft) {
    const remote = profiles.find(profile => profile.id === draft.id) || null;
    const original = profilesAtOpen();
    const {merged, resolved, conflicts} = mergeCaptureProfile(original, draft, remote);
    if (!conflicts.length) return merged;
    /**
     * Finds a localized description for a field or profile-level conflict.
     * @param {string} path Property path reported by the merge algorithm.
     * @return {string} Description shown in the conflict dialog.
     */
    const describe = path => {
      if (path === 'deleted') return t('capture.conflictDeleted');
      if (path === 'id') return t('capture.profile');
      if (path === 'fields.order') return t('capture.conflictOrder');
      if (path.startsWith('fields.')) {
        const [, key, option] = path.split('.');
        const field = CAPTURE_FIELDS.find(item => item.key === key);
        const labels = {required: 'capture.required', remember: 'capture.remember',
          fixed: 'capture.fixed', defaultValue: 'capture.defaultValue'};
        return `${field ? t(field.label) : key}${option ? ` / ${t(labels[option])}` : ''}`;
      }
      return path === 'name' ? t('capture.name') : path === 'target' ? t('capture.type') : t('capture.queuePhotos');
    };

    /**
     * Formats one conflicting value without requiring the remote profile to exist.
     * @param {Object|null} profile Local or remote profile, possibly deleted.
     * @param {string} path Property path being compared.
     * @return {string} Human-readable value for the conflict dialog.
     */
    const value = (profile, path) => {
      if (!profile) return '–';
      if (path === 'deleted') return profile.name;
      if (path === 'fields.order') return profile.fields.map(field => t(CAPTURE_FIELDS.find(item => item.key === field.key)?.label || field.key)).join(', ');
      if (path.startsWith('fields.')) {
        const [, key, option] = path.split('.');
        const field = profile.fields.find(item => item.key === key);
        return field ? String(option ? field[option] ?? false : JSON.stringify(field)) : '–';
      }
      return String(profile[path]);
    };
    const detail = conflicts.map(path => `${describe(path)}: ${t('capture.conflictMine')} ${value(draft, path)} / ${t('capture.conflictServer')} ${value(remote, path)}`).join(' · ');
    const choice = await modal.choose(t('capture.conflictTitle'), `${t('capture.conflictMessage')} ${detail}`, [
      {id: 'cancel', label: t('editing.continue')},
      {id: 'discard', label: t('capture.conflictUseServer')},
      {id: 'save', label: t('capture.conflictKeepMine'), primary: true},
    ]);
    if (choice === 'cancel') return null;
    if (choice === 'discard') {
      if (remote) {
        editing = structuredClone(remote);
        editingBaseline = structuredClone(remote);
        editingIsNew = false;
        fieldOrder = editing.fields.map(field => field.key);
        modal.updateContent(editorContent());
      } else {
        editing = null;
        editingBaseline = null;
        editingIsNew = false;
        fieldOrder = [];
        if (selected === draft.id) {selected = 'standard'; rememberSelection(selected); resetEntry();}
        modal.closeModal();
        redraw();
      }
      return null;
    }
    // The local snapshot was explicitly chosen against this remote snapshot.
    editingBaseline = remote ? structuredClone(remote) : null;
    editingIsNew = !remote;
    return resolved || draft;
  }

  /**
   * Holds the editor's opening snapshot, including the unsaved-new case.
   * @return {Object|null} Server profile at editor opening.
   */
  function profilesAtOpen() {return editingIsNew ? null : editingBaseline;}

  /**
   * Saves the visible profile using one promise for direct submit and exit guard.
   * A failure or declined conflict leaves the local draft mounted.
   * @param {HTMLFormElement=} form Original submit form, if still mounted.
   * @return {Promise<boolean>} True only on a confirmed server save.
   */
  function saveProfile(form) {
    if (profileSave) return profileSave;
    if (saving || !editing) return Promise.resolve(false);
    const active = form || /** @type {HTMLFormElement|null} */ (document.getElementById('quick-capture-profile-form'));
    if (!active?.reportValidity()) return Promise.resolve(false);
    const draft = structuredClone(editorDraft());
    if (!draft.fields.length) {toast(t('capture.atLeastOneField'), true); return Promise.resolve(false);}
    const auth = state.auth;
    const task = (async () => {
      try {
        let proposed = draft;
        for (let attempt = 0; attempt < 3; attempt++) {
          const remote = profiles.find(profile => profile.id === proposed.id) || null;
          const comparison = mergeCaptureProfile(profilesAtOpen(), proposed, remote);
          if (comparison.conflicts.length) {
            proposed = await reconcileProfile(proposed);
            if (!proposed) return false;
          } else proposed = comparison.merged;
          try {
            await persist([...profiles.filter(profile => profile.id !== proposed.id), proposed]);
            if (state.auth !== auth) return false;
            selected = proposed.id; rememberSelection(selected);
            if (!catalog) void loadCatalog();
            if (current().fields?.some(field => field.key === 'shelfId')) void loadWarehouse();
            editing = null; editingBaseline = null; editingIsNew = false; fieldOrder = [];
            resetEntry();
            modal.closeModal();
            redraw();
            return true;
          } catch (error) {
            if (error.status !== 412) throw error;
            await load(true);
            if (state.auth !== auth) return false;
          }
        }
        toast(t('api.errors.editConflict'), true);
      } catch (error) {toast(error.message, true);}
      return false;
    })();
    profileSave = task;
    void task.finally(() => {if (profileSave === task) profileSave = null;});
    return task;
  }

  /**
   * Changes field display order without discarding edited values.
   * @param {string} key Field identifier.
   * @param {number} offset Adjacent position delta.
   */
  function moveField(key, offset) {
    if (!editing) return;
    const index = fieldOrder.indexOf(key);
    const next = index + offset;
    if (index < 0 || next < 0 || next >= fieldOrder.length) return;
    collectEditor();
    [fieldOrder[index], fieldOrder[next]] = [fieldOrder[next], fieldOrder[index]];
    modal.updateContent(editorContent());
  }

  /**
   * Duplicates a custom profile with an independent identity.
   * @param {string=} id Profile to duplicate.
   * @return {Promise<void>} Persisted profile copy.
   */
  async function copyProfile(id = selected) {
    const profile = profiles.find(item => item.id === id);
    if (!profile || dirty || committed || saving) {if (dirty || committed) toast(t('capture.unsaved'), true); return;}
    const copy = {...structuredClone(profile), id: newCreationId(), name: `${profile.name} (${t('capture.copy')})`.slice(0, 80)};
    try {await persist([...profiles, copy]); selected = copy.id; rememberSelection(selected); if (!catalog) void loadCatalog(); resetEntry(); modal.closeModal(); redraw();}
    catch (error) {await handleProfileListConflict(error);}
  }

  /**
   * Deletes a selected custom profile after the application's native confirmation modal.
   * @param {string=} id Profile to remove.
   * @return {Promise<void>} Removal completion.
   */
  async function deleteProfile(id = selected) {
    const profile = profiles.find(item => item.id === id);
    if (!profile || profile.builtIn || dirty || saving) return;
    if (!await modal.confirm(t('capture.delete'), t('capture.deleteConfirm'), t('capture.delete'))) return;
    try {await persist(profiles.filter(item => item.id !== profile.id)); if (selected === profile.id) {selected = 'standard'; rememberSelection(selected); resetEntry();} modal.closeModal(); redraw();}
    catch (error) {await handleProfileListConflict(error);}
  }

  /**
   * Reloads a stale manager list without losing an open bottle-entry draft.
   * @param {Error & {status?: number}} error Failed mutation.
   */
  async function handleProfileListConflict(error) {
    if (error.status !== 412) {toast(error.message, true); return;}
    try {await load(true); redraw(); toast(t('api.errors.editConflict'), true);}
    catch (reason) {toast(reason.message, true);}
  }

  /**
   * Marks the active form as changed for navigation guard without changing a pairing status.
   */
  function markDirty() {
    if (current().builtIn) return;
    dirty = true;
    const manage = /** @type {HTMLButtonElement|null} */ (document.querySelector('[data-act="quick-capture-profile-manage"]'));
    if (manage) manage.disabled = true;
  }

  /**
   * Returns a guard participant for unsaved profile-driven bottle data and photos.
   * @return {import('../ui/edit-guard.js').EditParticipant} Guard participant.
   */
  function activeEditor() {
    return {
      /** Reports whether the active profile has an unsaved bottle draft. @return {boolean} Whether local data is uncommitted. */
      isDirty: () => dirty || Boolean(committed || pendingSave),
      /** Exposes an in-flight metadata or image save to the existing leave guard. @return {Promise<boolean>|null} Active save. */
      pending: () => pendingSave,
      /** Discards only local uncommitted input, not a confirmed bottle. */
      discard: () => {stopCamera(); resetEntry();},
    };
  }

  /** Resets account-owned profile state after an authentication boundary. */
  function reset() {
    stopCamera(); resetEntry(); profiles = []; invalidProfiles = []; invalidReferences = []; repairing = null; repairSave = null; storageUnavailable = false; revision = ''; loaded = false; pendingLoad = null;
    catalog = null; pendingCatalog = null; catalogError = '';
    warehouse = null; warehouseLoad = null; warehouseError = '';
    selected = 'standard'; count = 0; editing = null; editingBaseline = null; editingIsNew = false; fieldOrder = []; profileSave = null;
    for (const key of Object.keys(remembered)) delete remembered[key];
  }

  // Profile-only controls are delegated by the lazy capture feature. They must
  // not increase the global event module loaded by unrelated WCM pages.
  const profileActions = {
    /** Opens a new editable capture profile.
     * @return {Promise<void>|undefined} Handler completion.
     */
    'quick-capture-profile-new': () => addProfile(),
    /** Opens the profile manager dialog.
     * @return {void} Action completion.
     */
    'quick-capture-profile-manage': () => manageProfiles(),
    /** Changes the active profile from the manager.
     * @param {HTMLElement} button Profile row action.
     * @return {void} Action completion.
     */
    'quick-capture-profile-use': button => useProfile(button.dataset.id || ''),
    /** Opens a selected profile editor.
     * @param {HTMLElement} button Profile row action.
     * @return {Promise<void>|undefined} Action completion.
     */
    'quick-capture-profile-edit-one': button => editManagedProfile(button.dataset.id || ''),
    /** Duplicates a profile from the manager.
     * @param {HTMLElement} button Profile row action.
     * @return {Promise<void>} Action completion.
     */
    'quick-capture-profile-copy-one': button => copyProfile(button.dataset.id || ''),
    /** Deletes a profile from the manager.
     * @param {HTMLElement} button Profile row action.
     * @return {Promise<void>} Action completion.
     */
    'quick-capture-profile-delete-one': button => deleteProfile(button.dataset.id || ''),
    /** Opens the original damaged profile for explicit JSON repair.
     * @param {HTMLElement} button Repair action.
     * @return {void} Opens the repair modal synchronously when the entry exists.
     */
    'quick-capture-profile-repair-one': button => openRepairProfile(Number(button.dataset.index)),
    /** Opens the currently selected profile editor.
     * @return {Promise<void>|undefined} Handler completion.
     */
    'quick-capture-profile-edit': () => editProfile(),
    /** Creates a separate editable copy of the active profile.
     * @return {Promise<void>} Handler completion.
     */
    'quick-capture-profile-copy': () => copyProfile(),
    /** Removes the active profile after confirmation.
     * @return {Promise<void>} Handler completion.
     */
    'quick-capture-profile-delete': () => deleteProfile(),
    /** Moves one configurable field upward.
     * @param {HTMLElement} button Profile field action with key.
     * @return {void} Handler completion.
     */
    'quick-capture-field-up': button => moveField(button.dataset.key, -1),
    /** Moves one configurable field downward.
     * @param {HTMLElement} button Profile field action with key.
     * @return {void} Handler completion.
     */
    'quick-capture-field-down': button => moveField(button.dataset.key, 1),
    /** Adds a field from the existing WCM field catalog. @return {void} Handler completion. */
    'quick-capture-field-add': () => addField(),
    /** Removes a selected field. @param {HTMLElement} button Field action. @return {void} Handler completion. */
    'quick-capture-field-remove': button => removeField(button.dataset.key),
    /** Requests webcam permission for an entry.
     * @return {Promise<void>} Handler completion.
     */
    'quick-capture-webcam': () => startCamera(),
    /** Captures a still image from the webcam.
     * @return {Promise<void>} Handler completion.
     */
    'quick-capture-snapshot': () => snapshot(),
    /** Stops the webcam without disconnecting the phone.
     * @return {void} Handler completion.
     */
    'quick-capture-camera-stop': () => stopCamera(),
    /** Discards the local entry after confirmation.
     * @return {Promise<void>} Handler completion.
     */
    'quick-capture-entry-discard': () => discardEntry(),
  };
  document.addEventListener('click', event => {
    if (state.page !== 'quick-capture') return;
    const button = /** @type {HTMLButtonElement|null} */ (/** @type {Element} */ (event.target).closest?.('[data-act]'));
    const handler = profileActions[button?.dataset?.act];
    if (button && button.closest('#quick-capture-entry-form [data-draft-media]')) {
      if (['delete-photo', 'move-photo'].includes(button.dataset.act) && handleDraftAttachmentAction(button)) {
        event.preventDefault(); event.stopImmediatePropagation(); markDirty(); return;
      }
      if (button.dataset.act === 'clear-draft-media') {
        event.preventDefault(); event.stopImmediatePropagation(); clearDraftMediaSelection(button); markDirty(); return;
      }
    }
    if (!handler || button.disabled) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    void Promise.resolve().then(() => handler(button)).catch(error => toast(error.message, true));
  }, {capture: true});
  document.addEventListener('submit', event => {
    if (state.page !== 'quick-capture') return;
    const form = /** @type {HTMLFormElement} */ (event.target);
    if (!['quick-capture-entry-form', 'quick-capture-profile-form', 'quick-capture-profile-repair-form'].includes(form.id)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const task = form.id === 'quick-capture-entry-form' ? beginSaveNext(form) :
      form.id === 'quick-capture-profile-repair-form' ? saveRepairProfile() : saveProfile(form);
    void task.catch(error => toast(error.message, true));
  }, {capture: true});
  document.addEventListener('input', event => {
    if (state.page !== 'quick-capture') return;
    const target = /** @type {HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement} */ (event.target);
    if (!target.closest?.('#quick-capture-entry-form')) return;
    if (target.name.startsWith('entry-')) markDirty();
    if (target.name === 'existingSearch') searchBottlings();
  }, {capture: true});
  document.addEventListener('change', event => {
    if (state.page !== 'quick-capture') return;
    const target = /** @type {HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement} */ (event.target);
    if (target.name === 'captureProfileId') selectProfile();
    else if (target.name === 'existingBottlingId' && target.closest?.('#quick-capture-entry-form')) {updateExisting(); markDirty();}
    else if (['photos', 'photoCapture'].includes(target.name) && target instanceof HTMLInputElement && target.closest('#quick-capture-entry-form')) {
      event.stopImmediatePropagation();
      selectPhotos(target);
    }
  }, {capture: true});

  return {load, controls, entryPanel, bindCamera, selectProfile, searchBottlings, updateExisting, startCamera, stopCamera, snapshot, selectPhotos,
    saveNext: beginSaveNext, discardEntry, addProfile, editProfile, saveProfile, moveField, copyProfile, deleteProfile, markDirty, activeEditor, reset};
}
