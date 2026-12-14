/** @fileoverview Canonical analytics country values and their display translation keys. */

// Keep the German category values stable for existing filter URLs and stored data.
const definitions = [
  {label: 'Schottland', key: 'countries.scotland', aliases: ['scotland']},
  {label: 'Vereinigtes Königreich', key: 'countries.unitedKingdom', aliases: ['united kingdom', 'uk', 'gb']},
  {label: 'Deutschland', key: 'countries.germany', aliases: ['germany']},
  {label: 'Irland', key: 'countries.ireland', aliases: ['ireland']},
  {label: 'Nordirland', key: 'countries.northernIreland', aliases: ['northern ireland']},
  {label: 'USA', key: 'countries.unitedStates', aliases: ['united states']},
  {label: 'Mexiko', key: 'countries.mexico', aliases: ['mexico']},
  {label: 'Schweden', key: 'countries.sweden', aliases: ['sweden']},
  {label: 'Kanada', key: 'countries.canada', aliases: ['canada']},
  {label: 'Indien', key: 'countries.india', aliases: ['india']},
  {label: 'Australien', key: 'countries.australia', aliases: ['australia']},
  {label: 'Frankreich', key: 'countries.france', aliases: ['france']},
  {label: 'Belgien', key: 'countries.belgium', aliases: ['belgium']},
  {label: 'Neuseeland', key: 'countries.newZealand', aliases: ['new zealand']},
  {label: 'Spanien', key: 'countries.spain', aliases: ['spain']},
  {label: 'Island', key: 'countries.iceland', aliases: ['iceland']},
  {label: 'Tschechien', key: 'countries.czechia', aliases: ['czechia']},
  {label: 'Südkorea', key: 'countries.southKorea', aliases: ['south korea']},
  {label: 'Polen', key: 'countries.poland', aliases: ['poland']},
  {label: 'Schweiz', key: 'countries.switzerland', aliases: ['switzerland']},
  {label: 'Norwegen', key: 'countries.norway', aliases: ['norway']},
  {label: 'Italien', key: 'countries.italy', aliases: ['italy']},
  {label: 'Dänemark', key: 'countries.denmark', aliases: ['denmark']},
  {label: 'Südafrika', key: 'countries.southAfrica', aliases: ['south africa']},
  {label: 'Brasilien', key: 'countries.brazil', aliases: ['brazil']},
  {label: 'Niederlande', key: 'countries.netherlands', aliases: ['netherlands']},
  {label: 'Finnland', key: 'countries.finland', aliases: ['finland']},
  {label: 'Wales', key: 'countries.wales', aliases: []},
  {label: 'England', key: 'countries.england', aliases: []},
  {label: 'Japan', key: 'countries.japan', aliases: []},
  {label: 'Taiwan', key: 'countries.taiwan', aliases: []},
  {label: 'China', key: 'countries.china', aliases: []},
];
const countries = new Map(definitions.flatMap(country =>
  [country.label, ...country.aliases].map(name => [name.toLocaleLowerCase('en'), country])));

/**
 * Resolves a country alias to the existing, language-independent analytics value.
 * Unknown user-provided names remain intact apart from surrounding whitespace.
 * @param {unknown} value Candidate country name.
 * @return {string} Canonical country value or the trimmed unknown name.
 */
export function countryLabel(value) {
  const name = typeof value === 'string' ? value.trim() : '';
  return countries.get(name.toLocaleLowerCase('en'))?.label ?? name;
}

/**
 * Looks up the display translation for a known country or alias.
 * @param {unknown} value Candidate country name.
 * @return {string|undefined} Locale key, absent for an unknown country.
 */
export function countryTranslationKey(value) {
  return countries.get(countryLabel(value).toLocaleLowerCase('en'))?.key;
}
