/** @fileoverview Canonical analytics country values and their display translation keys. */

// German and English input aliases keep existing saved views and filter URLs valid.
export const COUNTRY = Object.freeze({SCOTLAND: 'scotland', UNKNOWN: 'unknown'});
const definitions = [
  {id: COUNTRY.SCOTLAND, key: 'countries.scotland', aliases: ['Schottland', 'scotland']},
  {id: 'united_kingdom', key: 'countries.unitedKingdom', aliases: ['Vereinigtes Königreich', 'united kingdom', 'uk', 'gb']},
  {id: 'germany', key: 'countries.germany', aliases: ['Deutschland', 'germany']},
  {id: 'ireland', key: 'countries.ireland', aliases: ['Irland', 'ireland']},
  {id: 'northern_ireland', key: 'countries.northernIreland', aliases: ['Nordirland', 'northern ireland']},
  {id: 'united_states', key: 'countries.unitedStates', aliases: ['USA', 'united states']},
  {id: 'mexico', key: 'countries.mexico', aliases: ['Mexiko', 'mexico']},
  {id: 'sweden', key: 'countries.sweden', aliases: ['Schweden', 'sweden']},
  {id: 'canada', key: 'countries.canada', aliases: ['Kanada', 'canada']},
  {id: 'india', key: 'countries.india', aliases: ['Indien', 'india']},
  {id: 'australia', key: 'countries.australia', aliases: ['Australien', 'australia']},
  {id: 'france', key: 'countries.france', aliases: ['Frankreich', 'france']},
  {id: 'belgium', key: 'countries.belgium', aliases: ['Belgien', 'belgium']},
  {id: 'new_zealand', key: 'countries.newZealand', aliases: ['Neuseeland', 'new zealand']},
  {id: 'spain', key: 'countries.spain', aliases: ['Spanien', 'spain']},
  {id: 'iceland', key: 'countries.iceland', aliases: ['Island', 'iceland']},
  {id: 'faroe_islands', key: 'countries.faroeIslands', aliases: ['Färöer', 'Färöer-Inseln', 'Faroe Islands', 'Faroe Islands (the)', 'FO']},
  {id: 'czechia', key: 'countries.czechia', aliases: ['Tschechien', 'czechia']},
  {id: 'south_korea', key: 'countries.southKorea', aliases: ['Südkorea', 'south korea']},
  {id: 'poland', key: 'countries.poland', aliases: ['Polen', 'poland']},
  {id: 'switzerland', key: 'countries.switzerland', aliases: ['Schweiz', 'switzerland']},
  {id: 'norway', key: 'countries.norway', aliases: ['Norwegen', 'norway']},
  {id: 'italy', key: 'countries.italy', aliases: ['Italien', 'italy']},
  {id: 'denmark', key: 'countries.denmark', aliases: ['Dänemark', 'denmark']},
  {id: 'south_africa', key: 'countries.southAfrica', aliases: ['Südafrika', 'south africa']},
  {id: 'brazil', key: 'countries.brazil', aliases: ['Brasilien', 'brazil']},
  {id: 'netherlands', key: 'countries.netherlands', aliases: ['Niederlande', 'netherlands']},
  {id: 'finland', key: 'countries.finland', aliases: ['Finnland', 'finland']},
  {id: 'wales', key: 'countries.wales', aliases: ['Wales']},
  {id: 'england', key: 'countries.england', aliases: ['England']},
  {id: 'japan', key: 'countries.japan', aliases: ['Japan']},
  {id: 'taiwan', key: 'countries.taiwan', aliases: ['Taiwan']},
  {id: 'china', key: 'countries.china', aliases: ['China']},
  {id: COUNTRY.UNKNOWN, key: 'analytics.category.unknown', aliases: ['Unbekannt']},
];
const countries = new Map(definitions.flatMap(country =>
  [country.id, ...country.aliases].map(name => [name.toLocaleLowerCase('en'), country])));

/**
 * Resolves a country alias to the language-independent country identifier.
 * Unknown user-provided names remain intact apart from surrounding whitespace.
 * @param {unknown} value Candidate country name.
 * @return {string} Canonical country value or the trimmed unknown name.
 */
export function countryId(value) {
  const name = typeof value === 'string' ? value.trim() : '';
  return countries.get(name.toLocaleLowerCase('en'))?.id ?? name;
}

/**
 * Looks up the display translation for a known country or alias.
 * @param {unknown} value Candidate country name.
 * @return {string|undefined} Locale key, absent for an unknown country.
 */
export function countryTranslationKey(value) {
  return countries.get(countryId(value).toLocaleLowerCase('en'))?.key;
}

/**
 * Normalizes an analytics country filter, accepting legacy missing-country labels.
 * @param {unknown} value Candidate country filter.
 * @return {string} Canonical country filter or all.
 */
export function analyticsCountryId(value) {
  return countryId(value) || 'all';
}
