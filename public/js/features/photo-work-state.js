import {getBrowserStorage} from '../browser-storage.js';

/** Reads or updates one account-local photo marker without storing images or credentials.
 * @param {{user?: {id?: string}}} auth Active account.
 * @param {string} bottle Physical owner ID.
 * @param {string} photo Photo identifier.
 * @param {'failed'|'skip'|'neutral'} kind Browser-local preference.
 * @param {string=} value New marker or empty text to clear. Omission reads only.
 * @return {string} Stored marker or empty text when unavailable.
 */
export function markPhoto(auth, bottle, photo, kind, value) {
  const key = JSON.stringify(['wcm-photo', auth?.user?.id || 'guest', bottle, photo, kind]);
  try {
    const storage = getBrowserStorage();
    if (value) storage?.setItem(key, value);
    else if (value === '') storage?.removeItem(key);
    return storage?.getItem(key) || '';
  } catch {return '';}
}
