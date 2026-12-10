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
