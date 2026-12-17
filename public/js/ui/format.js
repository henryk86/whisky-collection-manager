import {currentLanguage, formatNumber} from '../i18n/index.js';
/**
 * Encodes an application-relative stored image path for display.
 *
 * @param {?string} p Stored relative image path, or no path.
 * @return {string} Root-relative URI or empty text if the path is absent.
 */
export const imageUrl = p => p ? `/${encodeURI(p)}` : '';

/**
 * Requests a derived photo for ordinary viewing, not editing or exports.
 * @param {?string} p Stored relative path.
 * @param {'display'|'thumb'=} variant Display variant.
 * @return {string} Local image URI.
 */
export const displayImageUrl = (p, variant = 'display') => p?.startsWith('images/') ? `${imageUrl(p)}?variant=${variant}` : imageUrl(p);

/**
 * Formats missing scalar values as a dash and escapes other values.
 *
 * @param {*} n Display value; null, undefined and empty text indicate missing data.
 * @return {string} Literal display value or the missing-value dash.
 */
export const formatValue = n => n == null || n === '' ? '–' : String(n ?? '');

/**
 * Formats a date in the current application language. German uses two-digit
 * days and months; English uses a day-first date with an uppercase month name.
 * ISO calendar dates retain their recorded day in every time zone.
 *
 * @param {string|number|Date|null|undefined} val Date value; falsy values indicate missing dates.
 * @return {string} Localized date or the missing-value dash.
 */
export function formatDate(val) {
  if (!val) return '–';
  const date = new Date(val);
  const language = currentLanguage();
  const calendarDate = typeof val === 'string' && /^\d{4}-\d{2}-\d{2}$/u.test(val);
  /** @type {Intl.DateTimeFormatOptions} */
  const options = calendarDate ? {timeZone: 'UTC'} : {};
  if (language === 'en') {
    return date.toLocaleDateString('en-GB', {...options, day: '2-digit', month: 'short', year: 'numeric'}).toUpperCase();
  }
  if (language === 'de') {
    return date.toLocaleDateString(language, {...options, day: '2-digit', month: '2-digit', year: 'numeric'});
  }
  return date.toLocaleDateString(language, options);
}


/**
 * Formats a mebibyte count in the active application language. The
 * caller supplies the appropriate unit label (for example MiB in backup progress).
 * @param {number} bytes Byte count.
 * @return {string} Localized number with up to one decimal place.
 */
export const formatMiB = bytes => formatNumber(bytes / 1024 ** 2, {maximumFractionDigits: 1});

/**
 * Formats document sizes using the existing KB/MB labels and rounding.
 * @param {number} bytes File length in bytes.
 * @return {string} Localized file size, or empty text for a non-finite value.
 */
export function formatFileSize(bytes) {
  if (!Number.isFinite(bytes)) return '';
  return bytes >= 1024 ** 2
    ? `${formatMiB(bytes)} MB`
    : `${formatNumber(Math.max(1, Math.ceil(bytes / 1024)))} KB`;
}
