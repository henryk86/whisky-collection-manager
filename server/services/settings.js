import {requireEditRevision, editableRecord} from '../domain/edit-revision.js';
import {validPhotoDisplayMaxSide} from '../../shared/photo-images.js';
/**
 * Collection-wide preferences are stored in settings.json and its full backups.
 */
import {change} from '../storage/collection-store.js';
import {assert} from '../domain/errors.js';
import {validPhotoAutomation, validPhotoMaxSide} from '../domain/validation.js';
import {normalizeSavedViews} from '../../shared/collection-saved-views.js';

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
