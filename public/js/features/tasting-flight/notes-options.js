/** Maximum number of handwritten note fields per page, or zero for glass sheet only. */
export const NOTES_DENSITIES = Object.freeze([1, 2, 3, 4, 6]);

/**
 * Splits the original serving order into consecutive groups; the last sheet
 * can be less densely occupied and never contains a phantom sample.
 * @param {number} count Flight size, one to six.
 * @param {number} density Requested maximum occupancy; zero disables notes.
 * @return {number[][]} Groups of zero-based sample indices.
 */
export function notePageGroups(count, density) {
  if (!Number.isInteger(count) || count < 1 || count > 6 || (density !== 0 && !NOTES_DENSITIES.includes(density))) throw new RangeError('Invalid tasting notes pagination');
  if (!density) return [];
  return Array.from({length: Math.ceil(count / density)}, (_, page) =>
    Array.from({length: Math.min(density, count - page * density)}, (_, index) => page * density + index));
}
