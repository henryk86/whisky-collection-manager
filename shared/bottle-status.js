/** Stable physical bottle status identifiers. */
export const BOTTLE_STATUS = Object.freeze({CLOSED: 'closed', OPEN: 'open', EMPTY: 'empty'});
/** Canonical physical inventory statuses in their display and sorting order. */
export const BOTTLE_STATUS_DEFINITIONS = Object.freeze({
  [BOTTLE_STATUS.CLOSED]: Object.freeze({key: 'home.status.closed'}),
  [BOTTLE_STATUS.OPEN]: Object.freeze({key: 'analytics.inventory.openedStatus'}),
  [BOTTLE_STATUS.EMPTY]: Object.freeze({key: 'home.status.empty'}),
});
export const BOTTLE_STATUSES = Object.freeze(Object.keys(BOTTLE_STATUS_DEFINITIONS));

/** Stable physical bottle types, independent of the interface language. */
export const VOLUME_TYPE = Object.freeze({STANDARD: 'standard', SAMPLE: 'sample'});
/**
 * Recognizes only canonical physical bottle statuses, not inherited properties.
 * @param {unknown} value Candidate status from stored data or user input.
 * @return {value is keyof typeof BOTTLE_STATUS_DEFINITIONS} Whether the status is supported.
 */
export function isBottleStatus(value) {
  return typeof value === 'string' && Object.hasOwn(BOTTLE_STATUS_DEFINITIONS, value);
}

/** Canonical whisky categories and the additional Gin/New Make bottling types, keyed by stable IDs. */
export const WHISKY_TYPE_LABELS = Object.freeze({
  single_malt: 'Single Malt Scotch Whisky',
  single_grain: 'Single Grain Scotch Whisky',
  blended_malt: 'Blended Malt Scotch Whisky',
  blended_grain: 'Blended Grain Scotch Whisky',
  blended_scotch: 'Blended Scotch Whisky',
  new_make: 'New Make',
  gin: 'Gin',
});
