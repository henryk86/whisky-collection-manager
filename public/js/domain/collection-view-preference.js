import {getBrowserStorage} from '../browser-storage.js';
import {DEFAULT_PAGE_SIZE, PAGE_SIZE_OPTIONS} from './pagination.js';

/** Per-browser preference for how the collection overview is displayed. */
export const COLLECTION_VIEW_STORAGE_KEY = 'whisky-collection-view';

/**
 * Retrieves collection view preference for collection view preference.
 *
 * @param {*=} storage Storage adapter used to load or save preferences.
 * @return {(string)} Text assembled for the caller.
 */
export function getCollectionViewPreference(storage) {
  try {
    const source = storage === undefined ? getBrowserStorage() : storage;
    return source?.getItem(COLLECTION_VIEW_STORAGE_KEY) === 'table' ? 'table' : 'cards';
  } catch {
    return 'cards';
  }
}

/**
 * Updates collection view preference for collection view preference.
 *
 * @param {*} view Requested collection presentation, accepted only for cards or table.
 * @param {*=} storage Storage adapter used to load or save preferences.
 * @return {boolean} True if the collection view preference was saved successfully.
 */
export function saveCollectionViewPreference(view, storage) {
  if (view !== 'cards' && view !== 'table') return false;
  try {
    const target = storage === undefined ? getBrowserStorage() : storage;
    if (!target) return false;
    target.setItem(COLLECTION_VIEW_STORAGE_KEY, view);
    return true;
  } catch {
    return false;
  }
}

/** Personal collection unit; independent of the currently applied saved view. */
export const COLLECTION_MODE_STORAGE_KEY = 'whisky-collection-mode';

/**
 * Loads the browser's preferred collection unit independently of preset selection.
 * @param {Storage=} storage Storage adapter, defaulting to browser storage.
 * @return {'bottlings'|'bottles'} The personal collection unit.
 */
export function getCollectionModePreference(storage = getBrowserStorage()) {
  try {return storage?.getItem(COLLECTION_MODE_STORAGE_KEY) === 'bottles' ? 'bottles' : 'bottlings';}
  catch {return 'bottlings';}
}

/**
 * Saves the collection unit selected in the personal standard view.
 * @param {string} mode Selected collection unit.
 * @param {Storage=} storage Storage adapter, defaulting to browser storage.
 * @return {boolean} Whether the preference could be persisted.
 */
export function saveCollectionModePreference(mode, storage = getBrowserStorage()) {
  if (!['bottles', 'bottlings'].includes(mode) || !storage) return false;
  try {storage.setItem(COLLECTION_MODE_STORAGE_KEY, mode); return true;}
  catch {return false;}
}

/** Per-browser display preference; never store it in collection.json. */
export const PAGE_SIZE_STORAGE_KEY = 'whisky-page-size';

/**
 * Accepts only a canonical numeric value from the supported page sizes.
 *
 * @param {*} value Stored preference or numeric input.
 * @return {?number} Supported page size, or null for obsolete or invalid input.
 */
function supportedPageSize(value) {
  const number = Number(value);
  return String(number) === String(value) && PAGE_SIZE_OPTIONS.includes(number) ? number : null;
}

/**
 * Recover safely when storage is unavailable or contains an obsolete value.
 *
 * @param {*=} storage Storage adapter used to load or save preferences.
 * @return {number} Supported number of results per page, using the default if storage is invalid.
 */
export function getPageSizePreference(storage) {
  try {
    const source = storage === undefined ? getBrowserStorage() : storage;
    return supportedPageSize(source?.getItem(PAGE_SIZE_STORAGE_KEY)) ?? DEFAULT_PAGE_SIZE;
  } catch {
    return DEFAULT_PAGE_SIZE;
  }
}

/**
 * Persist only values that can also be selected in the UI.
 *
 * @param {*} value Input value to process.
 * @param {*=} storage Storage adapter used to load or save preferences.
 * @return {boolean} True if the supported page-size preference was stored.
 */
export function savePageSizePreference(value, storage) {
  const size = supportedPageSize(value);
  if (size === null) return false;
  try {
    const source = storage === undefined ? getBrowserStorage() : storage;
    if (!source) return false;
    source.setItem(PAGE_SIZE_STORAGE_KEY, String(size));
    return true;
  } catch {
    return false;
  }
}
