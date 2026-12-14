/**
 * Formats complete calendar dates at export boundaries without timezone shifts.
 * English exports use an explicit month name rather than ambiguous numeric dates.
 * @param {string} language Selected application locale.
 * @return {Intl.DateTimeFormat} UTC calendar-date formatter for the export.
 */
export function exportDateFormatter(language) {
  const english = /^en(?:-|$)/u.test(language);
  return new Intl.DateTimeFormat(english ? 'en-GB' : language, {day: '2-digit', month: english ? 'short' : '2-digit', year: 'numeric', timeZone: 'UTC'});
}
