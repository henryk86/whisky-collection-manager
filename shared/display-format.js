/** Formats user-facing values without altering persisted or machine-readable data. */

/**
 * Formats a date in the selected locale, keeping ISO calendar dates independent of the local timezone.
 * @param {string|number|Date|null|undefined} value Calendar date or timestamp.
 * @param {string} language Application locale.
 * @param {string=} timeZone Optional timezone for timestamps.
 * @return {string} Localized date or a dash for missing or invalid values.
 */
export function localizedDate(value, language, timeZone) {
  if (value == null || value === '') return '–';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '–';
  const english = /^en(?:-|$)/u.test(language);
  const calendar = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/u.test(value);
  const formatter = new Intl.DateTimeFormat(english ? 'en-GB' : language, {
    day: '2-digit', month: english ? 'short' : '2-digit', year: 'numeric',
    timeZone: calendar ? 'UTC' : timeZone,
  });
  if (english || /^de(?:-|$)/u.test(language)) {
    const parts = Object.fromEntries(formatter.formatToParts(date).map(({type, value}) => [type, value]));
    const year = parts.year.padStart(4, '0');
    return english ? `${parts.day} ${parts.month.slice(0, 3).toUpperCase()} ${year}` : `${parts.day}.${parts.month}.${year}`;
  }
  return formatter.format(date);
}

/**
 * Formats an ISO calendar date while preserving year-only and month-only precision.
 * Full dates retain the application's established German/English presentation.
 * @param {string|null|undefined} value Calendar year, year-month, or exact ISO date.
 * @param {string} language Application language.
 * @return {string} Localized calendar text or the missing-value marker.
 */
export function localizedPartialDate(value, language) {
  if (!value) return '–';
  if (/^\d{4}$/u.test(value)) return value;
  if (/^\d{4}-(0[1-9]|1[0-2])$/u.test(value)) {
    const date = new Date(`${value}-01T00:00:00Z`);
    const english = /^en(?:-|$)/u.test(language);
    return new Intl.DateTimeFormat(english ? 'en-GB' : language,
      {month: 'long', year: 'numeric', timeZone: 'UTC'}).format(date);
  }
  return localizedDate(value, language);
}

/**
 * Displays a timestamp with the same date format and a localized clock time.
 * @param {string|number|Date|null|undefined} value Timestamp.
 * @param {string} language Application locale.
 * @param {string=} timeZone Optional timezone.
 * @param {boolean=} seconds Whether to include seconds.
 * @return {string} Localized timestamp or a dash.
 */
export function localizedDateTime(value, language, timeZone, seconds = true) {
  const date = localizedDate(value, language, timeZone);
  return date === '–' ? date : `${date}, ${new Date(value).toLocaleTimeString(language, {
    hour: '2-digit', minute: '2-digit', second: seconds ? '2-digit' : undefined, timeZone,
  })}`;
}

/**
 * Formats a displayed quantity, retaining fractional precision unless a caller specifies rounding.
 * @param {number} value Numeric quantity.
 * @param {string} language Application locale.
 * @param {Intl.NumberFormatOptions=} options Optional precision and grouping settings.
 * @return {string} Localized number.
 */
export function localizedNumber(value, language, options = {}) {
  return new Intl.NumberFormat(language, {maximumFractionDigits: 20, ...options}).format(value);
}

/**
 * Displays monetary amounts with two decimals and a trailing currency code.
 * @param {number} value Amount, without conversion.
 * @param {string} language Application locale.
 * @param {string} currency Currency code or empty text if unknown.
 * @return {string} Localized monetary amount.
 */
export function localizedMoney(value, language, currency) {
  return `${localizedNumber(value, language, {minimumFractionDigits: 2, maximumFractionDigits: 2})}${currency ? ` ${currency}` : ''}`;
}
