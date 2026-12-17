/** Independent release-level attributes; missing values are equivalent to null. */
export const BOTTLING_PROPERTIES = Object.freeze(['coloured', 'chillFiltered', 'caskStrength', 'singleCask', 'coreRange']);

/**
 * Accepts only actual boolean values, null or a missing optional field.
 * @param {*} value Untrusted release attribute.
 * @return {boolean} Whether the attribute can be represented without coercion.
 */
export function validBottlingProperty(value) {
  return value == null || typeof value === 'boolean';
}

/**
 * Maps a release attribute to its string-valued form and filter representation.
 * @param {*} value Stored release attribute.
 * @return {string} True, false or unknown selection token.
 */
export function bottlingPropertyToken(value) {
  return value === true ? 'true' : value === false ? 'false' : 'unknown';
}

/**
 * Check calendar precision without rolling invalid days into another month.
 * @param {*} value Untrusted ISO date.
 * @return {boolean} Whether the value is a real calendar date.
 */
export function validDistillationDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000-')) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

/**
 * Validate calendar years, rather than accepting arbitrary numeric values.
 * @param {*} value Untrusted year.
 * @return {boolean} Whether the value is a supported calendar year.
 */
export function validDistillationYear(value) {
  return Number.isInteger(value) && value >= 1 && value <= 9999;
}

/**
 * Read exact dates, with fallback for historical records and external subjects.
 * @param {{distillationDates?: string[], distillationDate?: string|null}} subject Release metadata.
 * @return {string[]} Sorted unique exact dates.
 */
export function distillationDatesOf(subject) {
  const dates = Array.isArray(subject.distillationDates) ? subject.distillationDates : [subject.distillationDate];
  return [...new Set(dates.filter(validDistillationDate))].sort();
}

/**
 * Read all known calendar years, including years derived from exact dates.
 * @param {{distillationYears?: number[], distillationYear?: number|null, distillationDates?: string[], distillationDate?: string|null}} subject Release metadata.
 * @return {number[]} Sorted unique years.
 */
export function distillationYearsOf(subject) {
  const years = Array.isArray(subject.distillationYears) ? subject.distillationYears : [subject.distillationYear];
  return [...new Set([...years.filter(validDistillationYear), ...distillationDatesOf(subject).map(date => Number(date.slice(0, 4)))])].sort((a, b) => a - b);
}

/**
 * Read years for which no exact date is known.
 * @param {Parameters<typeof distillationYearsOf>[0]} subject Release metadata.
 * @return {number[]} Distillation years not represented by an exact date.
 */
export function distillationYearOnlyOf(subject) {
  const datedYears = new Set(distillationDatesOf(subject).map(date => Number(date.slice(0, 4))));
  return distillationYearsOf(subject).filter(year => !datedYears.has(year));
}

/**
 * Preserve year-only precision and show exact dates without repeating their years.
 * @param {Parameters<typeof distillationYearsOf>[0]} subject Release metadata.
 * @param {((date: string) => string|null|undefined)=} formatDate Optional localized date formatter; otherwise retain ISO dates.
 * @return {string} Chronological list of dates and uncovered years.
 */
export function distillationPeriodText(subject, formatDate) {
  const dates = distillationDatesOf(subject);
  const years = distillationYearOnlyOf(subject);
  return [...dates, ...years.map(year => String(year).padStart(4, '0'))].sort().map(value => formatDate && value.length === 10 ? formatDate(value) : value).join(', ');
}

/**
 * Recognizes supplied metadata suitable for display in release and inventory views.
 *
 * @param {unknown} value Candidate metadata value.
 * @return {boolean} True for finite numbers and nonblank strings other than dash placeholders.
 */
export function hasBottlingDetail(value) {
  if (value == null) return false;
  if (typeof value === 'number') return Number.isFinite(value);
  if (typeof value === 'string') return value.trim().length > 0 && value.trim() !== '–' && value.trim() !== '-';
  return false;
}
