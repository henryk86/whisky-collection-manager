import {getBrowserStorage} from '../browser-storage.js';

export const WAREHOUSE_RENDER_KEY = 'wcm-warehouse-render';
export const WAREHOUSE_TEXTURE_LIMITS = [24, 48, 96, 192, 384, 0];
export const WAREHOUSE_TEXTURE_SIDES = [128, 256, 512, 1024];
export const WAREHOUSE_BOTTLE_FOOTPRINTS = [8, 10, 12, 15];
export const DEFAULT_WAREHOUSE_BOTTLE_FOOTPRINT = 10;

/**
 * Validates device-local rendering preferences; zero removes the count limit,
 * not the independent GPU memory safeguard.
 * @param {*=} value Stored preference object.
 * @return {{limit: number, side: number, dynamic: boolean, footprintCm: number}} Normalized preferences.
 */
export function normalizeWarehouseRenderPreferences(value) {
  return {
    limit: WAREHOUSE_TEXTURE_LIMITS.includes(value?.limit) ? value.limit : 96,
    side: WAREHOUSE_TEXTURE_SIDES.includes(value?.side) ? value.side : 256,
    dynamic: value?.dynamic !== false,
    footprintCm: WAREHOUSE_BOTTLE_FOOTPRINTS.includes(value?.footprintCm) ?
      value.footprintCm : DEFAULT_WAREHOUSE_BOTTLE_FOOTPRINT,
  };
}

/**
 * Reads device-local preferences, falling back when storage is denied or malformed.
 * @param {Storage=} storage Optional storage adapter.
 * @return {{limit: number, side: number, dynamic: boolean, footprintCm: number}} Effective preferences.
 */
export function getWarehouseRenderPreferences(storage = getBrowserStorage()) {
  try {return normalizeWarehouseRenderPreferences(JSON.parse(storage?.getItem(WAREHOUSE_RENDER_KEY) || 'null'));}
  catch {return normalizeWarehouseRenderPreferences();}
}

/**
 * Saves one rendering preference without modifying the collection data.
 * @param {string} key Preference field.
 * @param {*} value New value from the settings control.
 * @param {Storage=} storage Optional storage adapter.
 * @return {boolean} Whether persistent storage was updated.
 */
export function saveWarehouseRenderPreference(key, value, storage = getBrowserStorage()) {
  if (!storage || !['limit', 'side', 'dynamic', 'footprintCm'].includes(key)) return false;
  try {
    const next = normalizeWarehouseRenderPreferences({...getWarehouseRenderPreferences(storage), [key]: value});
    storage.setItem(WAREHOUSE_RENDER_KEY, JSON.stringify(next));
    return true;
  } catch {return false;}
}
