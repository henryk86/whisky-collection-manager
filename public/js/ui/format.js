import {localizedDate, localizedDateTime, localizedMoney, localizedPartialDate} from '../../../shared/display-format.js';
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
 * Displays a date using the active locale.
 * @param {string|number|Date|null|undefined} val Calendar date or timestamp.
 * @return {string} Localized date or dash.
 */
export const formatDate = val => localizedDate(val, currentLanguage());

/**
 * Displays a calendar value without inventing a day for partial dates.
 * @param {string|null|undefined} value ISO year, month, or date.
 * @return {string} Localized calendar text with the original precision.
 */
export const formatPartialDate = value => localizedPartialDate(value, currentLanguage());

/**
 * Displays a timestamp using the active locale.
 * @param {string|number|Date|null|undefined} val Timestamp.
 * @param {string=} timeZone Optional timezone.
 * @param {boolean=} seconds Whether to include seconds.
 * @return {string} Localized timestamp or dash.
 */
export const formatDateTime = (val, timeZone, seconds) => localizedDateTime(val, currentLanguage(), timeZone, seconds);

/**
 * Displays an amount with two decimals and a trailing currency code.
 * @param {number} val Amount.
 * @param {string} currency Currency code or empty text if unknown.
 * @return {string} Localized monetary amount.
 */
export const formatMoney = (val, currency) => localizedMoney(val, currentLanguage(), currency);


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
