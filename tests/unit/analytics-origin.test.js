import test from 'node:test';
import assert from 'node:assert/strict';
import {bottlingOrigins, countryId} from '../../public/js/domain/distillery-origin.js';
import {analyzeCollection, analyticsFilterOptions, filterAnalyticsCollection} from '../../public/js/domain/analytics.js';
import {bottlingDetails} from '../../public/js/domain/bottling-details.js';

const sites = [
  {id: 'ard', name: 'Ardbeg', country: 'Schottland', region: 'Islay'},
  {id: 'lag', name: 'Lagavulin', country: 'Scotland', region: 'Islay'},
  {id: 'other', name: 'Other Site', country: 'Germany', region: 'Bayern'},
];

/**
 * Derives the entry result from the supplied values.
 *
 * @param {*} id Identifier of the affected record.
 * @param {*} distilleryIds Value used by this operation.
 * @param {*} bottler Value used by this operation.
 * @param {string=} country Value used by this operation.
 * @return {!Array<*>} Resulting entries in their output order.
 */
const entry = (id, distilleryIds, bottler, country = '') => ({
  id, name: id, distilleryIds, bottler, country,
  bottles: [{
    id: id + '-b', status: 'closed', volumeType: 'standard',
    volumeMl: 700,
  }],
});

test(
  'country is sourced from destilleries, not inconsistent bottling fields',
  () => {
    const b = entry('single', ['ard'], 'Distillery Bottling', 'USA');
    assert.deepEqual(bottlingOrigins(b, sites), {countries: ['scotland'], regions: ['Islay']});
    assert.equal(countryId('UK'), 'united_kingdom'); // UK cannot mean Scotland by itself
    const detail = Object.fromEntries(bottlingDetails(b, () => 'Ardbeg', sites).map(([k, v]) => [k, v]));
    assert.equal(detail['detail.facts.labelCountry'], 'Schottland');
    assert.equal(detail['detail.facts.labelRegion'], 'Islay');
  }
);

test(
  'a blend has unique origin countries and regions, even with two distilleries on Islay',
  () => {
    const b = entry('blend', ['ard', 'lag', 'other'], 'Independent Bottler', 'France');
    assert.deepEqual(
      bottlingOrigins(b, sites),
      {countries: ['scotland', 'germany'], regions: ['Islay', 'Bayern']}
    );
    const c = {distilleries: sites, bottlings: [b]};
    const analysis = analyzeCollection(c);
    assert.equal(analysis.provenance.byCountry.reduce((sum, row) => sum + row.count, 0), 2);
    assert.equal(analysis.provenance.byRegion.reduce((sum, row) => sum + row.count, 0), 2);
    assert.deepEqual(analyticsFilterOptions(c).countries, ['germany', 'scotland']);
    assert.equal(filterAnalyticsCollection(c, {country: 'Schottland'}).bottles.length, 1);
    assert.equal(filterAnalyticsCollection(c, {country: 'Deutschland'}).bottles.length, 1);
    assert.equal(filterAnalyticsCollection(c, {country: 'USA'}).bottles.length, 0);
  }
);

test(
  'Distillery Bottling counts as original bottling (case and whitespace insensitive)',
  () => {
    const c = {
      distilleries: sites, bottlings: [
        entry('original', ['ard'], '  DISTILLERY   BOTTLING '),
        entry('named', ['lag'], 'Lagavulin'),
        entry('independent', ['ard'], 'Signatory Vintage'),
        entry('unknown', ['ard'], ''),
      ],
    };
    const result = analyzeCollection(c).provenance.byBottler;
    assert.equal(result.find(row => row.name === 'original').count, 2);
    assert.equal(result.find(row => row.name === 'other_bottler').count, 1);
    assert.equal(result.find(row => row.name === 'unspecified').count, 1);
  }
);

test('country aliases share one canonical value and translation key in both languages', async () => {
  const {countryTranslationKey} = await import('../../public/js/domain/countries.js');
  const {parseRoute} = await import('../../public/js/navigation/routes.js');
  const {readFileSync} = await import('node:fs');
  const de = JSON.parse(readFileSync(new URL('../../public/locales/de.json', import.meta.url), 'utf8'));
  const en = JSON.parse(readFileSync(new URL('../../public/locales/en.json', import.meta.url), 'utf8'));
  for (const [key, german] of Object.entries(de).filter(([key]) => key.startsWith('countries.'))) {
    const id = key.slice('countries.'.length).replace(/[A-Z]/g, letter => '_' + letter.toLowerCase());
    assert.equal(countryId(german), id);
    assert.equal(countryId(en[key]), id);
    assert.equal(countryId(id), id);
    assert.equal(countryTranslationKey(german.toLocaleLowerCase('de')), key);
    assert.equal(countryTranslationKey(en[key]), key);
  }
  assert.equal(countryId('  gB  '), 'united_kingdom');
  assert.equal(countryId('Faroe Islands'), 'faroe_islands');
  assert.equal(countryId('FO'), 'faroe_islands');
  assert.equal(countryId('  constructor  '), 'constructor');
  assert.equal(countryTranslationKey('constructor'), undefined);
  assert.equal(countryId(null), '');
  const collection = {distilleries: sites, bottlings: [entry('x', ['ard'], '')]};
  assert.equal(filterAnalyticsCollection(collection, {country: 'scotland'}).bottles.length, 1);
  assert.equal(parseRoute('?view=analysis&country=scotland').filters.country, 'scotland');
  assert.equal(parseRoute('?view=analysis&country=Kanada').filters.country, 'canada');
});


test('legacy country URLs and unknown country filters match canonical IDs without changing data', async () => {
  const {parseRoute, routeUrl} = await import('../../public/js/navigation/routes.js');
  const c = {distilleries: sites, bottlings: [entry('x', ['ard'], ''), entry('y', [], '')]};
  for (const country of ['Schottland', 'Scotland', 'scotland']) {
    assert.equal(filterAnalyticsCollection(c, {country}).bottles.length, 1);
    assert.equal(parseRoute(routeUrl('analytics', 'origins', {country}).split('?')[1]).filters.country, 'scotland');
  }
  for (const country of ['Unbekannt', 'Unknown', 'unknown']) {
    assert.equal(filterAnalyticsCollection(c, {country}).bottles[0].id, 'y-b');
    assert.equal(parseRoute('?view=analysis&country=' + country).filters.country, 'unknown');
  }
});
