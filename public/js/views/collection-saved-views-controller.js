import {normalizeOverviewFilters} from '../../../shared/collection-overview-filters.js';


import {composeMarkup} from '../ui/render-plan.js';

import {actionButton} from '../ui/buttons.js';

import {request, editCondition} from '../api.js';
import {toast} from '../ui/notifications.js';
import {singleEditorSave} from '../ui/edit-guard.js';

import {normalizeFlavorCriteria, normalizeSavedViews}
  from '../../../shared/collection-saved-views.js';
import {t} from '../i18n/index.js';
import {loadTemplates} from '../ui/templates.js';
import {chevronDownIcon, closeIcon, successIcon} from '../ui/action-icons.js';

import {normalizeTableColumns} from '../domain/collection-table-columns.js';

const renderTemplate = await loadTemplates('collection/home.html');

/**
 * Manages collection view presets, persistence, and preset selection.
 * @param {!Object} options Controller dependencies.
 * @return {!Object} Public controller actions and presentation.
 */
export function createSavedViewsController({state, columnSelection, personalColumns, refresh, home, showModal, closeModal, confirmModal, updatePageUrl, registerEditor, send = request, notify = toast}) {
  let pending = false;
  let dialogEdit = null;
  const createMutation = singleEditorSave(async () => await saveCurrentView() === true);
  const renameMutation = singleEditorSave(async () => await confirmRenameView() === true);

  /**
   * Registers the actual name field and shared persistence operation.
   * @param {{save: () => Promise<boolean>, pending: () => Promise<boolean>|null}} mutation Naming operation.
   */
  function protectName(mutation) {
    if (!registerEditor) return;
    const input = /** @type {HTMLInputElement} */ (document.querySelector('[data-view-name]'));
    if (!input) return;
    registerEditor({
      /**
       * Compares the entered name with its initial value.
       * @return {boolean} Whether the name has changed.
       */
      isDirty: () => input.value !== input.defaultValue,
      ...mutation,
      /** Closing the naming dialog drops its transient candidate. */
      discard: () => {dialogEdit = null;},
    });
  }

  /**
   * Reads the currently stored collection views from settings.
   * @return {import('../../../shared/collection-saved-views.js').SavedView[]} Current presets, or an empty list before collection data is loaded.
   */
  const savedViews = () => state.collection?.settings?.savedViews || [];

  /**
   * Captures the current collection filters, sorting and display configuration for saving.
   * @return {import('../../../shared/collection-saved-views.js').SavedViewConfig} Current filter and display configuration, without a preset name or ID.
   */
  function captureView() {
    return {
      filters: {
        search: state.search,
        status: state.status,
        completion: state.completion,
        distillery: state.distillery,
        rating: state.rating,
        volumeType: state.volumeType,
        ...(Object.keys(state.overviewFilters || {}).length ? {overviewFilters: normalizeOverviewFilters(state.overviewFilters)} : {}),
        ...(Object.keys(state.properties || {}).length ? {properties: {...state.properties}} : {}),
        flavorCriteria: normalizeFlavorCriteria(state.flavorCriteria || []),
        profileMissing: !!state.profileMissing,
        profilePresent: !!state.profilePresent,
        tags: [...(state.tags || [])], tagMatch: state.tagMatch || 'all', tagScope: state.tagScope || 'both', tagsMissing: !!state.tagsMissing,
      },
      display: {
        sort: state.sort, view: state.view, mode: state.overviewMode,
        columns: {
          bottlings: [...columnSelection.bottlings],
          bottles: [...columnSelection.bottles],
        },
      },
    };
  }

  /**
   * Persists the candidate list using its original edit revision. A response
   * lost after commit is reconciled by reading the current settings, never by
   * blindly resending the write. The selection changes only after confirmation.
   * @param {import('../../../shared/collection-saved-views.js').SavedView[]} views Candidate presets.
   * @param {string|undefined} revision Validator captured with the original list.
   * @param {() => void} committed Applies the confirmed local selection and closes the originating dialog.
   * @return {Promise<boolean>} True only for a confirmed write.
   */
  async function storeViews(views, revision, committed) {
    if (pending) return false;
    pending = true;
    const modal = state.modal;
    const auth = state.auth;
    const controls = Array.from(/** @type {NodeListOf<HTMLInputElement|HTMLButtonElement>} */ (document.querySelectorAll('#modal-root input, #modal-root button')));
    const enabled = controls.filter(control => !control.disabled);
    enabled.forEach(control => {control.disabled = true;});
    let settings;
    try {
      const normalized = normalizeSavedViews(views);
      try {
        settings = await send('/api/settings/saved-views', {method: 'PUT', headers: editCondition(revision), body: JSON.stringify({views: normalized})});
      } catch (error) {
        // A transport failure (or a 412 on retry after a lost response) is
        // ambiguous. Verify the complete intended list before treating it as
        // committed. A different list must not be overwritten automatically.
        if (state.auth !== auth) return false;
        try {
          const latest = (await send('/api/collection/settings')).settings;
          if (JSON.stringify(normalizeSavedViews(latest.savedViews || [])) === JSON.stringify(normalized)) settings = latest;
        } catch { /* Preserve the original mutation error. */ }
        if (!settings) throw error;
      }
      // From this point the write is confirmed, even if publishing or
      // refreshing the new view fails. Never report it as an uncommitted write.
      if (state.auth !== auth) return true;
      try {
        if (state.collection) state.collection.settings = settings;
        if (state.page === 'home' && state.modal === modal) committed();
        await refresh('collection');
        if (state.auth === auth && state.page === 'home') home();
      } catch {notify(t('ui.errors.savedButRefreshFailed'), true);}
      return true;
    } catch (error) {
      if (state.auth === auth) notify(error.message, true);
      return false;
    } finally {
      pending = false;
      enabled.forEach(control => {if (control.isConnected) control.disabled = false;});
    }
  }

  /**
   * Captures a fixed baseline for one naming dialog, including its creation ID.
   * Retrying a failed creation cannot generate a second ID for the same draft.
   * @param {string} id New or existing view identifier.
   */
  function captureDialogEdit(id) {
    dialogEdit = {id, modal: state.modal, revision: state.collection?.settings?.editRevision, views: structuredClone(savedViews())};
  }

  /**
   * Opens the dialog for saving the current collection view under a name.
   */
  function openSaveView() {
    showModal(
      t('collection.saved.saveTitle'),
      renderTemplate('collectionSaveViewDialog', {
        name: t('collection.saved.name'),
        closeModalButton: actionButton({
          icon: closeIcon,
          label: t('common.actions.cancel'),
          action: 'close-modal',
        }),
        collectionViewSaveConfirmButton: actionButton({
          icon: successIcon,
          label: t('common.actions.save'),
          action: 'collection-view-save-confirm',
          variant: 'primary',
        }),
      }),
      false
    );
    captureDialogEdit(globalThis.crypto?.randomUUID?.() || `view-${Date.now()}`);
    protectName(createMutation);
  }

  /**
   * Persists current view to its backing store.
   * @return {!Promise<*>} Completion of creating the named saved collection view.
   */
  async function saveCurrentView() {
    const field = /** @type {HTMLInputElement|null} */ (document.querySelector('[data-view-name]'));
    if (!field?.reportValidity() || !field.value.trim()) return;
    if (pending || !dialogEdit || dialogEdit.modal !== state.modal) return;
    const {id, views: baseline, revision} = dialogEdit;
    const views = [...baseline, {
      id, name: field.value.trim(), ...captureView(),
    }];
    if (views.length > 40) return notify(t('collection.saved.limit'), true);
    return storeViews(views, revision, () => {
      state.activeSavedViewId = id;
      dialogEdit = null;
      closeModal();
    });
  }

  /**
   * Replaces the active saved view's settings with the current collection view.
   * @return {!Promise<*>} Completion of the saved-view update.
   */
  async function updateCurrentView() {
    const id = state.activeSavedViewId;
    if (!savedViews().some(view => view.id === id)) return;
    return storeViews(savedViews().map(view => view.id === id ? {...view, ...captureView()} : view), state.collection?.settings?.editRevision, () => {});
  }

  /**
   * Opens the rename dialog for the active saved view.
   */
  function renameCurrentView() {
    const item = savedViews().find(view => view.id === state.activeSavedViewId);
    if (!item) return;
    showModal(
      t('collection.saved.rename'),
      renderTemplate('collectionSaveViewDialog2', {
        name: item.name,
        closeModalButton: actionButton({
          icon: closeIcon,
          label: t('common.actions.cancel'),
          action: 'close-modal',
        }),
        collectionViewRenameConfirmButton: actionButton({
          icon: successIcon,
          label: t('common.actions.save'),
          action: 'collection-view-rename-confirm',
          variant: 'primary',
        }),
      }),
      false
    );
    captureDialogEdit(item.id);
    protectName(renameMutation);
  }

  /**
   * Validates the new name and persists it for the active saved view.
   * @return {!Promise<*>} Completion of the saved-view rename.
   */
  async function confirmRenameView() {
    const name = /** @type {HTMLInputElement|null} */ (document.querySelector('[data-view-name]'));
    if (!name?.reportValidity() || !name.value.trim()) return;
    if (pending || !dialogEdit || dialogEdit.modal !== state.modal) return;
    const {id, views, revision} = dialogEdit;
    if (!views.some(view => view.id === id)) return;
    return storeViews(views.map(view => view.id === id ? {...view, name: name.value.trim()} : view), revision, () => {
      dialogEdit = null;
      closeModal();
    });
  }

  /**
   * Removes or resets current view.
   * @return {!Promise<*>} Completion of deleting the active saved collection view.
   */
  async function deleteCurrentView() {
    const id = state.activeSavedViewId;
    const baseline = savedViews();
    const revision = state.collection?.settings?.editRevision;
    const item = baseline.find(view => view.id === id);
    if (pending || !item || !(await confirmModal(
      t('collection.saved.delete'),
      t('collection.saved.deleteConfirm', {name: item.name}),
      t('common.actions.delete')
    ))) return;
    return storeViews(baseline.filter(view => view.id !== id), revision, () => {
      if (state.activeSavedViewId === id) resetStandardView();
    });
  }

  /**
   * Applies the selected saved view, or resets to the standard view when no ID is supplied.
   *
   * @param {*} id Identifier of the affected record.
   */
  function applySavedView(id) {
    if (!id) {resetStandardView(); return;}
    const item = savedViews().find(view => view.id === id);
    if (!item) {resetStandardView(); return;}
    for (const field of ['search', 'status', 'completion', 'distillery',
      'rating', 'volumeType']) state[field] = item.filters[field];
    state.properties = {...item.filters.properties};
    state.overviewFilters = normalizeOverviewFilters(item.filters.overviewFilters);
    state.flavorCriteria = normalizeFlavorCriteria(item.filters.flavorCriteria);
    state.profileMissing = !!item.filters.profileMissing;
    state.profilePresent = !!item.filters.profilePresent;
    state.tags = [...(item.filters.tags || [])]; state.tagMatch = item.filters.tagMatch || 'all'; state.tagScope = item.filters.tagScope || 'both'; state.tagsMissing = !!item.filters.tagsMissing;
    state.sort = item.display.sort;
    state.view = item.display.view;
    state.overviewMode = item.display.mode;
    for (const mode of ['bottlings', 'bottles']) columnSelection[mode] = normalizeTableColumns(mode, item.display.columns[mode]);
    state.activeSavedViewId = id;
    state.pageNumber = 1;
    updatePageUrl(true);
    home();
  }

  /**
   * Removes or resets standard view.
   */
  function resetStandardView() {
    for (const field of ['status', 'completion', 'distillery', 'rating',
      'volumeType']) state[field] = 'all';
    state.properties = {};
    state.overviewFilters = {};
    state.search = ''; state.sort = 'name'; state.flavorCriteria = [];
    state.profileMissing = false; state.profilePresent = false;
    state.tags = []; state.tagMatch = 'all'; state.tagScope = 'both'; state.tagsMissing = false;
    state.activeSavedViewId = null; state.pageNumber = 1;
    state.view = state.personalCollectionView || 'cards';
    state.overviewMode = state.personalCollectionMode || 'bottlings';
    for (const mode of ['bottlings', 'bottles']) columnSelection[mode] = [...personalColumns[mode]];
    updatePageUrl(true);
    home();
  }

  /**
   * Serializes active view changed data to JSON.
   * @return {boolean} True if the current collection preferences differ from the saved view.
   */
  function activeViewChanged() {
    const saved = savedViews().find(item => item.id === state.activeSavedViewId);
    if (!saved) return false;
    const current = captureView();
    const {overviewFilters: currentOverview = {}, properties: currentProperties = {}, ...currentFilters} = current.filters;
    const {overviewFilters: savedOverview = {}, properties: savedProperties = {}, ...savedFilters} = saved.filters;
    if (Object.keys({...currentOverview, ...savedOverview}).some(key => JSON.stringify(currentOverview[key]) !== JSON.stringify(savedOverview[key]))) return true;
    if (Object.keys({...currentProperties, ...savedProperties}).some(key => currentProperties[key] !== savedProperties[key])) return true;
    return JSON.stringify(currentFilters) !==
      JSON.stringify({
        ...savedFilters, profilePresent: !!saved.filters.profilePresent,
        tags: saved.filters.tags || [], tagMatch: saved.filters.tagMatch || 'all', tagScope: saved.filters.tagScope || 'both', tagsMissing: !!saved.filters.tagsMissing,
      }) ||
      JSON.stringify(current.display) !== JSON.stringify(saved.display);
  }

  /**
   * Prepares saved collection views and actions reflecting the current selection and changes.
   * @return {!import('../ui/render-plan.js').RenderPlan} Saved collection views and actions reflecting the current selection and changes.
   */
  function savedViewsMenuHtml() {
    const current = savedViews().find(item => item.id === state.activeSavedViewId);
    const dirty = current && activeViewChanged();
    const label = current?.name || t('collection.saved.standard');
    const bookmark = renderTemplate('bookmarkSvg');
    return renderTemplate('collectionSavedViews', {
      title: t('collection.saved.title'),
      label: label,
      bookmark: bookmark,
      view: t('collection.saved.view'),
      activeViewLabel: label,
      collectionSavedDirty: dirty ? renderTemplate('collectionSavedDirty', {changed: t('collection.saved.changed'), }) : '',
      chevronDownIcon: chevronDownIcon('collection-menu-chevron'),
      ariaLabel: t('collection.saved.title'),
      content: !current ? ' is-active' : '',
      standard: t('collection.saved.standard'),
      savedViews: composeMarkup(savedViews().map(view =>
        renderTemplate('collectionSavedItem', {
          id: current?.id === view.id ? ' is-active' : '',
          savedViewId: view.id,
          name: view.name,
        }))),
      save: t('collection.saved.save'),
      collectionViewUpdate: current ?
        renderTemplate('collectionViewUpdate', {
          update: t('collection.saved.update'),
          rename: t('collection.saved.rename'),
          delete: t('collection.saved.delete'),
        }) : '',
    });
  }

  return {openSaveView, saveCurrentView: createMutation.save, updateCurrentView, renameCurrentView, confirmRenameView: renameMutation.save, deleteCurrentView, applySavedView, savedViewsMenuHtml};
}
