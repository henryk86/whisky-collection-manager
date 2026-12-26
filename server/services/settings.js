import crypto from 'node:crypto';
import {customCategoryProblem} from '../../shared/custom-categories.js';
import {requireEditRevision, editableRecord} from '../domain/edit-revision.js';
import {validPhotoDisplayMaxSide} from '../../shared/photo-images.js';
/**
 * Collection-wide preferences are stored in settings.json and its full backups.
 */
import {change} from '../storage/collection-store.js';
import {assert} from '../domain/errors.js';
import {validPhotoAutomation, validPhotoMaxSide} from '../domain/validation.js';
import {normalizeSavedViews} from '../../shared/collection-saved-views.js';
import {requireCaptureProfileStore} from '../storage/capture-profile-store.js';
import {captureProfilesUseCategories} from '../../shared/capture-profile-references.js';

/**
 * Updates settings for settings.
 *
 * @param {*} input Input to process.
 * @param {string=} expected Optional validator captured when editing began.
 * @return {!Promise<!Object>} Persisted collection settings.
 */
export async function updateSettings(input, expected) {
  assert(
    input !== null && typeof input === 'object' && !Array.isArray(input) &&
      (Object.keys(input).length === 1 && Object.hasOwn(input, 'establishedYear') ||
      Object.keys(input).length > 0 && Object.keys(input).every(key => key === 'photoAutomation' || key === 'photoMaxSide' || key === 'photoDisplayMaxSide')),
    'Ungültige Sammlungseinstellungen', 400, 'api.errors.invalidCollectionSettings'
  );
  if (!Object.hasOwn(input, 'establishedYear')) {
    const preferences = {};
    if (Object.hasOwn(input, 'photoAutomation')) {
      assert(validPhotoAutomation(input.photoAutomation), 'Ungültige Sammlungseinstellungen', 400, 'api.errors.invalidCollectionSettings');
      preferences.photoAutomation = {...input.photoAutomation};
    }
    if (Object.hasOwn(input, 'photoMaxSide')) {
      assert(validPhotoMaxSide(input.photoMaxSide), 'Ungültige Sammlungseinstellungen', 400, 'api.errors.invalidCollectionSettings');
      preferences.photoMaxSide = input.photoMaxSide;
    }
    if (Object.hasOwn(input, 'photoDisplayMaxSide')) {
      assert(validPhotoDisplayMaxSide(input.photoDisplayMaxSide), 'Ungültige Sammlungseinstellungen', 400, 'api.errors.invalidCollectionSettings');
      preferences.photoDisplayMaxSide = input.photoDisplayMaxSide;
    }
    return change(collection => {
      requireEditRevision(collection.settings || {}, expected);
      collection.settings = {...collection.settings, ...preferences};
      return collection.settings;
    });
  }
  const year = input.establishedYear;
  assert(
    year === null || (Number.isSafeInteger(year) && year >= 1600 && year <= new Date().getFullYear()),
    'Gründungsjahr muss zwischen 1600 und dem aktuellen Jahr liegen',
    400,
    "api.errors.foundingYearMustBeBetween1600AndTheCurrentYear"
  );
  return change(collection => {
    requireEditRevision(collection.settings || {}, expected);
    collection.settings = {...collection.settings, establishedYear: year};
    return collection.settings;
  });
}

/**
 * Saved collection views live in settings.json; validated and backed up with
 * it.
 *
 * @param {*} input Input to process.
 * @param {string=} expected Optional validator captured when editing began.
 * @return {!Promise<(undefined|!Object)>} Updated collection settings containing the normalized saved views.
 */
export async function updateSavedViews(input, expected) {
  assert(
    input && typeof input === 'object' && !Array.isArray(input) && Object.keys(input).length === 1 && Object.hasOwn(input, 'views'),
    'Ungültige gespeicherte Ansichten',
    400,
    'api.errors.invalidCollectionSettings'
  );
  let views;
  try {views = normalizeSavedViews(input.views);}
  catch {
    assert(false, 'Ungültige gespeicherte Ansichten', 400, 'api.errors.invalidCollectionSettings');
  }
  return change(collection => {
    requireEditRevision(collection.settings || {}, expected);
    collection.settings = {...collection.settings, savedViews: views};
    return editableRecord(collection.settings);
  });
}

/**
 * Replaces the optional categories without invalidating existing bottlings.
 * A category that is still in use must retain its stable identifier.
 * @param {*} input Requested category definitions.
 * @param {string=} expected Optional settings edit validator.
 * @return {!Promise<!Object>} Updated settings with a fresh edit validator.
 */
export async function updateCategories(input, expected) {
  const categories = Array.isArray(input?.categories) ? input.categories.map(category =>
    category && typeof category === 'object' && !Object.hasOwn(category, 'id') &&
      Object.keys(category).length === 1 && typeof category.name === 'string' ?
      {id: `custom_${crypto.randomUUID()}`, name: category.name} : category) : null;
  assert(input && typeof input === 'object' && !Array.isArray(input) &&
    Object.keys(input).length === 1,
  'Ungültige Kategorien', 400, 'api.errors.invalidCollectionSettings');
  const problem = customCategoryProblem(categories);
  assert(problem !== 'invalid', 'Ungültige Kategorien', 400, 'api.errors.invalidCollectionSettings');
  assert(problem !== 'duplicate', 'Kategoriename bereits vergeben', 409, 'api.errors.categoryNameTaken');
  return change(collection => {
    requireEditRevision(collection.settings || {}, expected);
    const old = collection.settings?.customCategories || [];
    const requestedIds = new Set(categories.map(category => category.id));
    const removed = new Set(old.filter(category => !requestedIds.has(category.id)).map(category => category.id));
    const referencedInViews = (collection.settings?.savedViews || []).some(view =>
      (view.filters?.overviewFilters?.whiskyType || []).some(id => removed.has(id)));
    const referencedInProfiles = removed.size > 0 &&
      captureProfilesUseCategories(requireCaptureProfileStore().profilesByUser, removed);
    assert(!referencedInViews && !collection.bottlings.some(bottling => removed.has(bottling.whiskyType)) && !referencedInProfiles,
      'Kategorie wird noch verwendet', 409, 'api.errors.categoryStillUsed');
    const oldIds = new Set(old.map(category => category.id));
    assert(categories.every(category => oldIds.has(category.id) || !collection.bottlings.some(bottling => bottling.whiskyType === category.id)),
      'Ungültige Kategorie-ID', 400, 'api.errors.invalidCollectionSettings');
    collection.settings = {...collection.settings, customCategories: categories.map(category => ({...category}))};
    return editableRecord(collection.settings);
  });
}
