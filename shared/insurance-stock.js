/**
 * Determines whether a physical bottle belongs to the selected insurance scope.
 * @param {import('./types.js').Bottle} bottle Physical inventory record.
 * @param {boolean} includeSamples Whether samples are included.
 * @return {boolean} True for eligible nonempty stock.
 */
export function eligible(bottle, includeSamples) {
  return ['closed', 'open'].includes(bottle.status) && (includeSamples || bottle.volumeType !== 'sample');
}

/**
 * Counts eligible stock for both insurance scopes without loading media or storage.
 * @param {import('./types.js').Collection|null} collection Current collection.
 * @return {{standard: number, all: number}} Available counts for the scope switch.
 */
export function countInsuranceStock(collection) {
  let standard = 0, all = 0;
  for (const bottling of collection?.bottlings || []) for (const bottle of bottling.bottles || []) {
    if (eligible(bottle, true)) all++;
    if (eligible(bottle, false)) standard++;
  }
  return {standard, all};
}
