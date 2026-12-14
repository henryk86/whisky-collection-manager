/** Canonical physical inventory statuses in their display and sorting order. */
export const BOTTLE_STATUS_DEFINITIONS = Object.freeze({
  closed: Object.freeze({key: 'home.status.closed', label: 'Geschlossen'}),
  open: Object.freeze({key: 'analytics.inventory.openedStatus', label: 'Geöffnet'}),
  empty: Object.freeze({key: 'home.status.empty', label: 'Leer'}),
});
export const BOTTLE_STATUSES = Object.freeze(Object.keys(BOTTLE_STATUS_DEFINITIONS));

// The German category names are a compatibility contract for analytics and
// list exports; UI labels are translated using the corresponding catalog key.
export const bottleStatusLabels = Object.freeze(Object.fromEntries(BOTTLE_STATUSES.map(status => [status, BOTTLE_STATUS_DEFINITIONS[status].label])));

/**
 * Recognizes only canonical physical bottle statuses, not inherited properties.
 * @param {unknown} value Candidate status from stored data or user input.
 * @return {value is keyof typeof BOTTLE_STATUS_DEFINITIONS} Whether the status is supported.
 */
export function isBottleStatus(value) {
  return typeof value === 'string' && Object.hasOwn(BOTTLE_STATUS_DEFINITIONS, value);
}
