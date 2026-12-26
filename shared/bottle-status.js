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
  single_malt_whisky: 'Single Malt Whisky',
  blended_whisky: 'Blended Whisky',
  single_pot_still_irish: 'Single Pot Still Irish Whiskey',
  single_malt_irish: 'Single Malt Irish Whiskey',
  blended_irish: 'Blended Irish Whiskey',
  bourbon: 'Bourbon Whiskey',
  rye: 'Rye Whiskey',
  wheat_whiskey: 'Wheat Whiskey',
  corn_whiskey: 'Corn Whiskey',
  tennessee: 'Tennessee Whiskey',
  canadian: 'Canadian Whisky',
  japanese_single_malt: 'Japanese Single Malt Whisky',
  japanese_blended: 'Japanese Blended Whisky',
  new_make: 'New Make',
  gin: 'Gin',
});

/**
 * Determines whether a physical bottle belongs to the selected insurance scope.
 * @param {import('./types.js').Bottle} bottle Physical inventory record.
 * @param {boolean} includeSamples Whether samples are included.
 * @param {boolean=} includeOpen Whether opened bottles are included.
 * @return {boolean} True for eligible nonempty stock.
 */
export function eligible(bottle, includeSamples, includeOpen = true) {
  return (bottle.status === 'closed' || (includeOpen && bottle.status === 'open')) && (includeSamples || bottle.volumeType !== 'sample');
}

/**
 * Counts eligible stock for both insurance scopes without loading media or storage.
 * @param {import('./types.js').Collection|null} collection Current collection.
 * @return {{standard: number, all: number, standardClosed: number, allClosed: number}} Available counts for the scope switch.
 */
export function countInsuranceStock(collection) {
  let standard = 0, all = 0, standardClosed = 0, allClosed = 0;
  for (const bottling of collection?.bottlings || []) for (const bottle of bottling.bottles || []) {
    if (eligible(bottle, true)) all++;
    if (eligible(bottle, false)) standard++;
    if (eligible(bottle, true, false)) allClosed++;
    if (eligible(bottle, false, false)) standardClosed++;
  }
  return {standard, all, standardClosed, allClosed};
}
