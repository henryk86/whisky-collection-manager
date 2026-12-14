import test from 'node:test';
import assert from 'node:assert/strict';
import {collectionOverviewEntries} from '../../public/js/domain/collection-overview.js';
import {overviewCaskGroups, extraColumnValue} from '../../public/js/domain/collection-extra-fields.js';
import {OVERVIEW_FILTERS, normalizeOverviewFilters} from '../../shared/collection-overview-filters.js';
import {normalizeSavedViews} from '../../shared/collection-saved-views.js';
import {TABLE_COLUMNS, DEFAULT_TABLE_COLUMNS} from '../../public/js/domain/collection-table-columns.js';

const collection = {distilleries: [{id: 'd', name: 'Islay Distillery', country: 'Scotland', region: 'Islay'}], bottlings: [
  {id: 'mix', name: 'Mixed', distilleryIds: ['d'], caskType: '1 Oloroso Sherry Butt + 3 Bourbon Barrels', ageYears: 12, abv: 52, releaseYear: 2020, bottles: [
    {id: 'a', status: 'open', volumeType: 'sample', volumeMl: 50, purchasePrice: 20, currency: 'EUR', merchant: 'A'},
    {id: 'b', status: 'closed', volumeType: 'standard', volumeMl: 700, purchasePrice: 100, currency: 'GBP', merchant: 'B'},
  ]},
  {id: 'port', name: 'Port', caskType: 'Ruby Port Finish', ageYears: 16, abv: 48, releaseYear: 2022, bottles: [{id: 'c', status: 'closed', volumeMl: 700, currency: 'EUR', purchasePrice: 120, merchant: 'A'}]},
  {id: 'unknown', name: 'Unknown', caskType: 'Refill Hogshead', bottles: []},
]};

test('cask groups use the tasting classifier, recognize mixed casks and keep unknown separate', () => {
  assert.deepEqual(new Set(overviewCaskGroups(collection.bottlings[0].caskType)), new Set(['sherry', 'bourbon']));
  assert.deepEqual(overviewCaskGroups('Ruby Port Finish'), ['port']);
  assert.deepEqual(overviewCaskGroups('Refill Hogshead'), ['unknown']);
  assert.deepEqual(overviewCaskGroups(''), ['unknown']);
  assert.deepEqual(collectionOverviewEntries(collection, {overviewFilters: {caskGroups: ['bourbon', 'port']}}).map(e => e.bottling.id), ['mix', 'port']);
  assert.deepEqual(collectionOverviewEntries(collection, {mode: 'bottles', overviewFilters: {caskGroups: ['bourbon', 'sherry']}}).map(e => e.bottle.id), ['a', 'b']);
  assert.deepEqual(collectionOverviewEntries(collection, {overviewFilters: {caskGroups: ['bourbon', 'port'], age: ['15', '']}}).map(e => e.bottling.id), ['port']);
  assert.deepEqual(collectionOverviewEntries(collection, {overviewFilters: {caskGroups: ['unknown']}}).map(e => e.bottling.id), ['unknown']);
});

test('inventory criteria in both modes require the same physical bottle', () => {
  const overviewFilters = {merchant: ['A'], currency: ['GBP'], purchasePrice: ['50', '150']};
  for (const mode of ['bottles', 'bottlings']) assert.equal(collectionOverviewEntries(collection, {mode, overviewFilters}).length, 0);
  assert.deepEqual(collectionOverviewEntries(collection, {status: 'closed', overviewFilters: {merchant: ['A'], currency: ['EUR'], purchasePrice: ['50', '150']}}).map(e => e.bottling.id), ['port']);
  assert.equal(collectionOverviewEntries(collection, {overviewFilters: {volumeMl: ['700', '50']}}).length, 2);
});

test('filter persistence validates bounds, canonicalizes choices and excludes column-only fields', () => {
  const filters = normalizeOverviewFilters({caskGroups: ['sherry', 'bourbon', 'sherry'], age: ['12', ''], releaseYear: ['2020', '2024']});
  assert.deepEqual(filters, {caskGroups: ['bourbon', 'sherry'], age: ['12', '']});
  assert.equal(Object.hasOwn(OVERVIEW_FILTERS, 'releaseYear'), false);
  const saved = {id: 'a', name: 'Casks', filters: {search: '', status: 'all', completion: 'all', distillery: 'all', rating: 'all', volumeType: 'all', flavorCriteria: [], profileMissing: false, overviewFilters: filters}, display: {sort: 'caskTypeFieldAsc', view: 'table', mode: 'bottlings', columns: {bottlings: ['name', 'caskType'], bottles: ['name', 'storage']}}};
  assert.deepEqual(normalizeSavedViews([saved])[0], saved);
  assert.throws(() => normalizeOverviewFilters({age: ['18', '12']}));
  assert.deepEqual(normalizeOverviewFilters({releaseYear: ['2024', '2020']}), {});
  const legacy = {...saved, filters: {...saved.filters, overviewFilters: {...filters, releaseYear: ['2020', '2024']}}};
  assert.deepEqual(normalizeSavedViews([legacy])[0], saved);
  assert.deepEqual(collectionOverviewEntries(collection, {overviewFilters: {releaseYear: ['2200', '2200']}}).map(e => e.bottling.id), ['mix', 'port', 'unknown']);
  assert.throws(() => normalizeOverviewFilters({purchasePrice: ['0', '100']}));
  for (const field of ['storage', 'caskNumber']) {
    assert.equal(Object.hasOwn(OVERVIEW_FILTERS, field), false);
    assert.throws(() => normalizeOverviewFilters({[field]: ['x']}));
    assert.ok(TABLE_COLUMNS.bottles.some(column => column.id === field));
  }
  for (const mode of ['bottlings', 'bottles']) assert.ok(DEFAULT_TABLE_COLUMNS[mode].includes('caskType'));
  assert.equal(extraColumnValue('caskType', collection.bottlings[0], null, collection), collection.bottlings[0].caskType);
  assert.equal(extraColumnValue('country', collection.bottlings[0], null, collection), 'Schottland');
  assert.deepEqual(collectionOverviewEntries(collection, {sort: 'caskTypeFieldAsc'}).map(e => e.bottling.id), ['mix', 'unknown', 'port']);
});


test('saved country filters accept the historical German value and new canonical IDs', () => {
  for (const country of ['Schottland', 'Scotland', 'scotland']) {
    assert.deepEqual(collectionOverviewEntries(collection, {overviewFilters: {country: [country]}}).map(e => e.bottling.id), ['mix']);
  }
});
