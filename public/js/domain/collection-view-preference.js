import {getBrowserStorage} from '../browser-storage.js';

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
