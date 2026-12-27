import {closeIcon, deleteIcon, locationIcon, plusIcon, successIcon} from '../ui/action-icons.js';
import {validPhotoDisplayMaxSide} from '../../../shared/photo-images.js';
import {composeMarkup} from '../ui/render-plan.js';
import {replaceContent} from '../ui/dom-renderer.js';
import {textInput, bindInputSuggestions} from '../ui/fields.js';
import {actionButton} from '../ui/buttons.js';
import {t} from '../i18n/index.js';
import {locationFor} from '../domain/distillery-map.js';
import {saveWarehouseRenderPreference} from '../domain/warehouse-render-preferences.js';
import {query} from '../ui/dom.js';
import {request, editCondition} from '../api.js';
import {toast} from '../ui/notifications.js';
import {loadTemplates} from '../ui/templates.js';
import {suggestSingleDistilleryComposition} from './forms/composition.js';

const renderTemplate = await loadTemplates('settings/settings-controller.html');

/**
 * Settings workflows use app dialogs instead of blocking browser
 * prompt/confirm.
 *
 * @param {!Object} options Optional configuration for the operation.
 * @return {!Object} Collection settings and distillery editing workflows.
 */
export function createSettingsController({state, action, closeModal,
  showModal, onDistilleryLocationChanged}) {
  /**
   * Opens the create or edit distillery dialog, preserving an underlying bottling form if present.
   *
   * @param {*=} id Identifier of the affected record.
   * @return {Promise<void>} Opens the current entry unless navigation or session changed.
   */
  async function promptDistillery(id = null) {
    const route = [state.page, state.selected, state.modal, state.auth];
    let current = null;
    if (id) {
      try {current = await request(`/api/distilleries/${encodeURIComponent(id)}`);}
      catch (error) {toast(error.message, true); return;}
      if (route[0] !== state.page || route[1] !== state.selected || route[2] !== state.modal || route[3] !== state.auth) return;
    }
    if (id && !current) return toast(t("features.errors.distilleryNotFound"), true);
    const nested = Boolean(query('#bottling-form') && state.modal);
    const sites = (state.page === 'settings' ? state.settingsResource : state.page === 'map' ? state.mapResource : state.collection)?.distilleries || [];
    const regions = [...new Set(sites.map(site => site.region?.trim()).filter(Boolean))].sort();
    const coordinates = current ? locationFor(current) : null;
    showModal(
      id ? t("features.distilleries.edit") : t("forms.bottling.newDistillery"),
      renderTemplate('distilleryForm', {
        id: id || '',
        name: current?.name || '',
        country: current?.country || '',
        region: textInput(t('home.extended.region'), 'region', current?.region || '', {
          maxlength: 100, autocomplete: 'off', suggestions: regions.length ? regions : undefined,
        }),
        content: composeMarkup([
          ["active", t("map.status.active")],
          ["closed", t("home.status.closed")],
          ["reopened", t("map.status.reopened")],
          ["unknown", t("features.distilleries.unknownStatus")],
        ].map(([value, label]) =>
          renderTemplate('promptDistilleryOption', {
            value: value,
            unknownAttributes: (current?.status || "unknown") === value ? {"selected": true} : {},
            label: label,
          }))),
        latitude: current?.latitude ?? coordinates?.lat ?? '',
        longitude: current?.longitude ?? coordinates?.lon ?? '',
        findDistilleryLocationButton: actionButton({
          icon: locationIcon,
          label: t("features.map.searchOpenStreetMap"),
          action: 'find-distillery-location',
        }),
        closeModalButton: actionButton({
          icon: closeIcon,
          label: t("common.actions.cancel"),
          action: 'close-modal',
        }),
        actionButton: actionButton({icon: id ? successIcon : plusIcon, variant: 'primary', type: 'submit', label: id ? t("common.actions.save") : t("features.common.create")}),
      }),
      false,
      nested
    );
    const form = /** @type {HTMLFormElement|null} */ (query('#distillery-form'));
    if (form) bindInputSuggestions(form);
    if (form && current?.editRevision) form.dataset.editRevision = current.editRevision;
    /** @type {HTMLElement} */ (query('#distillery-name'))?.focus();
  }

  /**
   * Updates distillery for settings controller.
   *
   * @param {!KeyboardEvent} event Event that triggered the handler.
   * @return {Promise<boolean|void>} Confirmed mutation or failed validation.
   */
  async function saveDistillery(event) {
    event.preventDefault();
    const form = /** @type {HTMLFormElement} */ (event.target);
    const name = /** @type {HTMLInputElement} */ (form.querySelector('[name="name"]')).value.trim();
    const id = form.dataset.id;
    const previousDistillery = id ? (state.settingsResource || state.mapResource || state.collection).distilleries.find(entry => entry.id === id) : null;
    const previousLocation = previousDistillery ? locationFor(previousDistillery) : null;
    const status = /** @type {HTMLSelectElement} */ (form.elements.namedItem('status')).value;
    const country = /** @type {HTMLInputElement} */ (form.elements.namedItem('country')).value.trim();
    const region = /** @type {HTMLInputElement} */ (form.elements.namedItem('region')).value.trim();
    if (!name) return toast(t("features.validation.distilleryNameRequired"), true);
    const rawLat = /** @type {HTMLInputElement} */ (form.elements.namedItem('latitude')).value.trim().replace(',', '.');
    const rawLon = /** @type {HTMLInputElement} */ (form.elements.namedItem('longitude')).value.trim().replace(',', '.');
    if ((rawLat === '') !== (rawLon === '')) return toast(t("features.validation.coordinatesBothOrNone"), true);
    const latitude = rawLat === '' ? null : Number(rawLat);
    const longitude = rawLon === '' ? null : Number(rawLon);
    if ((rawLat && !Number.isFinite(latitude)) || (rawLon && !Number.isFinite(longitude)) ||
      (latitude !== null && Math.abs(latitude) > 90) || (longitude !== null && Math.abs(longitude) > 180)) {
      return toast(t("features.validation.invalidCoordinates"), true);
    }
    const submit = /** @type {HTMLButtonElement} */ (form.querySelector('[type="submit"]'));
    if (submit.disabled) return;
    submit.disabled = true;
    const saved = await action(async () => request(
      id ? `/api/distilleries/${encodeURIComponent(id)}` : '/api/distilleries',
      {
        method: id ? 'PATCH' : 'POST',
        ...(id ? {headers: editCondition(form.dataset.editRevision)} : {}),
        body: JSON.stringify({name, status, country, region, latitude, longitude}),
      }
    ));
    if (!saved.ok) {submit.disabled = false; return;}
    closeModal();
    const updatedLocation = locationFor(saved.value);
    if (updatedLocation && (!previousLocation || previousLocation.lat !== updatedLocation.lat || previousLocation.lon !== updatedLocation.lon)) {
      onDistilleryLocationChanged?.(saved.value.id);
    }
    // Creating a new distillery from an open bottling form must preserve all
    // unsaved fields and files and select the new distillery in that form.
    const parentForm = query('#bottling-form');
    if (!id && parentForm) {
      const options = parentForm.querySelector('.distillery-options');
      if (options && ![...options.querySelectorAll('input[name="distilleryIds"]')].some((/** @type {HTMLInputElement} */ input) => input.value === saved.value.id)) {
        const label = document.createElement('label');
        label.className = 'distillery-option';
        replaceContent(label, renderTemplate('saveDistilleryInput', {
          id: saved.value.id,
          name: saved.value.name,
        }));
        const matching = [...options.querySelectorAll('.distillery-option')].find(option =>
          option.querySelector('span').textContent.localeCompare(saved.value.name, 'de') > 0);
        options.insertBefore(label, matching || null);
        suggestSingleDistilleryComposition(/** @type {!HTMLFormElement} */(parentForm));
      }
    }
    toast(id ? t("features.notifications.distillerySaved") : t("features.notifications.distilleryCreated"));
    return true;
  }

  /**
   * Retrieves distillery location for settings controller.
   *
   * @return {!Promise<void>} Completion of the distillery-location search and result display.
   */
  async function findDistilleryLocation() {
    const name = /** @type {HTMLInputElement} */ (query('#distillery-name'))?.value.trim();
    if (!name) return toast(t("features.validation.distilleryNameRequiredForSearch"), true);
    const output = /** @type {HTMLElement & {_candidates?: Array<{name: string, latitude: number, longitude: number, country: string}>}} */ (query('#distillery-location-results'));
    const button = /** @type {HTMLButtonElement} */ (query('[data-act="find-distillery-location"]'));
    if (!output || !button) return;
    button.disabled = true;
    replaceContent(output, renderTemplate('hint'));
    try {
      const matches = await request('/api/map/find-distillery', {method: 'POST', body: JSON.stringify({name})});
      replaceContent(output, matches.length ?
        renderTemplate('hint2', {
          matches: composeMarkup(matches.map((candidate, index) =>
            renderTemplate(
              'applyDistilleryLocation',
              {
                index: index,
                name: candidate.name,
                toFixed: candidate.latitude.toFixed(5),
                longitude: candidate.longitude.toFixed(5),
              }
            ))),
        }) :
        renderTemplate('hint3'));
      output._candidates = matches;
    } catch (error) {
      output.textContent = error.message;
    } finally {
      button.disabled = false;
    }
  }

  /**
   * Copies coordinates from the chosen location-search result into the distillery form.
   *
   * @param {*} button Button control involved in the interaction.
   */
  function applyDistilleryLocation(button) {
    const output = /** @type {HTMLElement & {_candidates?: Array<{name: string, latitude: number, longitude: number, country: string}>}} */ (query('#distillery-location-results'));
    const item = output?._candidates?.[Number(button.dataset.index)];
    if (!item) return;
    /** @type {HTMLInputElement} */ (query('#distillery-latitude')).value = String(item.latitude);
    /** @type {HTMLInputElement} */ (query('#distillery-longitude')).value = String(item.longitude);
    if (item.country) /** @type {HTMLInputElement} */ (query('#distillery-country')).value = item.country;
    replaceContent(output, renderTemplate('hint4'));
  }

  /**
   * Updates collection settings for settings controller.
   *
   * @param {!Event} event Event that triggered the handler.
   * @return {Promise<boolean|void>} Confirmed mutation or failed validation.
   */
  async function saveCollectionSettings(event) {
    event.preventDefault();
    const field = /** @type {HTMLInputElement} */ (/** @type {HTMLFormElement} */ (event.target).elements.namedItem('establishedYear'));
    const raw = String(field.value).trim();
    const year = raw === '' ? null : Number(raw);
    if (raw !== '' && (!/^\d{4}$/.test(raw) || !Number.isSafeInteger(year) || year < 1600 || year > new Date().getFullYear())) {
      return toast(t("features.validation.invalidFoundingYear"), true);
    }
    const button = /** @type {HTMLButtonElement} */ (/** @type {Element} */ (event.target).querySelector('[type="submit"]'));
    if (button.disabled) return;
    button.disabled = true;
    const form = /** @type {HTMLFormElement} */ (event.target);
    const saved = await action(async () => {
      const updated = await request('/api/settings', {
        method: 'PATCH', headers: editCondition(form.dataset.editRevision), body: JSON.stringify({establishedYear: year}),
      });
      delete form.dataset.editDirty;
      return updated;
    }, {scope: 'collection'});
    if (!saved.ok) {button.disabled = false; return;}
    toast(year === null ? t("features.notifications.foundingYearRemoved") : t("features.notifications.foundingYearSaved"));
    return true;
  }

  /**
   * Persists ordered photo automation preferences without changing other settings.
   * @param {!Event} event Submitted photo automation form.
   * @return {Promise<boolean|void>} Confirmed mutation or failed validation.
   */
  async function savePhotoAutomation(event) {
    event.preventDefault();
    const form = /** @type {HTMLFormElement} */ (event.target);
    const button = /** @type {HTMLButtonElement} */ (form.querySelector('[type="submit"]'));
    if (button.disabled) return;
    const raw = /** @type {HTMLInputElement} */ (form.elements.namedItem('photoMaxSide')).value.trim();
    const photoMaxSide = raw === '' ? null : Number(raw);
    if (photoMaxSide !== null && (!Number.isSafeInteger(photoMaxSide) || photoMaxSide < 1)) {
      toast(t('settings.photoAutomation.invalidMaxSide'), true);
      return;
    }
    const photoDisplayMaxSide = Number(/** @type {HTMLInputElement} */ (form.elements.namedItem('photoDisplayMaxSide')).value);
    if (!validPhotoDisplayMaxSide(photoDisplayMaxSide)) {
      toast(t('settings.photoAutomation.invalidDisplayMaxSide'), true);
      return;
    }
    button.disabled = true;
    const cutout = /** @type {HTMLInputElement} */ (form.elements.namedItem('cutout')).checked;
    const photoAutomation = {
      cutout,
      adjustments: /** @type {HTMLInputElement} */ (form.elements.namedItem('adjustments')).checked,
    };
    try {
      const saved = await action(async () => {
        const updated = await request('/api/settings', {
          method: 'PATCH', headers: editCondition(form.dataset.editRevision), body: JSON.stringify({photoAutomation, photoMaxSide, photoDisplayMaxSide}),
        });
        delete form.dataset.editDirty;
        return updated;
      }, {scope: 'collection'});
      if (saved.ok) toast(t('settings.photoAutomation.saved'));
      return saved.ok;
    } finally {
      button.disabled = false;
    }
  }

  /**
   * Saves the complete category set using the current settings revision.
   * @param {!Array<{id?: string, name: string}>} categories New category definitions.
   * @return {!Promise<boolean>} True when the collection accepted the update.
   */
  async function persistCategories(categories) {
    const settings = (state.settingsResource || state.collection)?.settings || {};
    const saved = await action(() => request('/api/settings/categories', {
      method: 'PUT', headers: editCondition(settings.editRevision),
      body: JSON.stringify({categories}),
    }), {scope: 'collection'});
    if (!saved.ok) return false;
    toast(t('settings.categories.saved'));
    return true;
  }

  /**
   * Opens the shared create/edit dialog for an optional category.
   * The category list remains read-only, matching distillery management.
   * @param {string=} id Stable category ID when editing.
   * @return {void} Opens the category form with its current persisted name.
   */
  function promptCategory(id = '') {
    const categories = (state.settingsResource || state.collection)?.settings?.customCategories || [];
    const current = id ? categories.find(category => category.id === id) : null;
    if (id && !current) return toast(t('settings.categories.invalid'), true);
    showModal(
      id ? t('settings.categories.editTitle') : t('settings.categories.addTitle'),
      renderTemplate('customCategoryForm', {
        id, name: current?.name || '',
        removeButton: id ? actionButton({icon: deleteIcon, variant: 'destructive',
          action: 'remove-category', label: t('common.actions.remove'), data: {id}}) : '',
        cancelButton: actionButton({icon: closeIcon, action: 'close-modal', label: t('common.actions.cancel')}),
        saveButton: actionButton({icon: id ? successIcon : plusIcon, variant: 'primary', type: 'submit',
          label: id ? t('common.actions.save') : t('features.common.create')}),
      }), false, Boolean(state.modal)
    );
    /** @type {HTMLInputElement|null} */ (query('#custom-category-name'))?.focus();
  }

  /**
   * Creates or renames a category using the same dialog submission flow as
   * distilleries, preserving stable IDs of existing entries.
   * @param {!Event} event Submitted category form.
   * @return {!Promise<boolean>} True only after successful persistence.
   */
  async function saveCategoryForm(event) {
    event.preventDefault();
    const form = /** @type {HTMLFormElement} */ (event.target);
    const input = /** @type {HTMLInputElement} */ (form.elements.namedItem('name'));
    const name = input.value.trim();
    if (name.length < 2 || name.length > 80) {
      toast(t('settings.categories.invalid'), true);
      return false;
    }
    const existing = (state.settingsResource || state.collection)?.settings?.customCategories || [];
    const id = form.dataset.id;
    if (id && !existing.some(category => category.id === id)) return false;
    const categories = id ? existing.map(category => category.id === id ? {...category, name} : category) :
      [...existing, {name}];
    const saved = await persistCategories(categories);
    if (saved) closeModal();
    return saved;
  }

  /**
   * Removes an optional category after the shared deletion confirmation.
   * The server rejects deletion when a bottling still uses the category.
   * @param {!HTMLElement} button Delete action in the edit dialog.
   * @return {!Promise<boolean>} True only after successful persistence.
   */
  async function removeCategory(button) {
    const existing = (state.settingsResource || state.collection)?.settings?.customCategories || [];
    const id = button.dataset.id;
    if (!existing.some(category => category.id === id)) return false;
    return persistCategories(existing.filter(category => category.id !== id));
  }

  return {
    saveWarehouseRenderPreference,
    savePhotoAutomation,
    promptDistillery,
    saveDistillery,
    findDistilleryLocation,
    applyDistilleryLocation,
    saveCollectionSettings,
    promptCategory,
    saveCategoryForm,
    removeCategory,
  };
}
