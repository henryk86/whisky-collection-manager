import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {BOTTLING_PROPERTIES, bottlingPropertyToken} from '../../shared/bottling-properties.js';
import {normalizeBottle, normalizeBottling} from '../../server/domain/normalization.js';
import {migrateCollectionToCurrent} from '../../server/storage/migrations.js';
import {serializeCollectionFiles, loadCollectionFiles, recoverCollectionTransaction} from '../../server/storage/collection-files.js';
import {normalizeImportPayload} from '../../public/js/features/import/payload.js';
import {collectionOverviewEntries} from '../../public/js/domain/collection-overview.js';
import {normalizeSavedViews} from '../../shared/collection-saved-views.js';

const attributes = record => Object.fromEntries(BOTTLING_PROPERTIES.map(key => [key, record[key] ?? null]));

const payload = fields => ({version: 2, source: 'external', fields: {name: 'Example', ...fields}});

const collection = bottlings => ({schemaVersion: 12, nextInventoryNumber: 1, distilleries: [], reservedInventoryNumbers: [], externalTastings: [], tastingFlights: [], bottlings});

const release = (id, fields = {}) => ({id, name: id, distilleryIds: [], bottles: [], tastings: [], ...fields});

test('all independent property states validate on create, update and reload', () => {
  for (const key of BOTTLING_PROPERTIES) {
    const initial = normalizeBottling({name: 'Release'});
    assert.equal(initial[key], null);
    for (const state of [true, false, null]) {
      const next = normalizeBottling({[key]: state}, initial);
      assert.equal(next[key], state);
      assert.equal(normalizeBottling({name: 'Renamed'}, next)[key], state);
      const document = collection([release('x', next)]);
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wcm-properties-'));
      try {
        for (const [file, contents] of Object.entries(serializeCollectionFiles(document))) fs.writeFileSync(path.join(dir, file), contents);
        assert.equal(loadCollectionFiles(dir).collection.bottlings[0][key], state);
      } finally {fs.rmSync(dir, {recursive: true, force: true});}
    }
    for (const invalid of ['false', '', 0, 1, [], {}]) {
      assert.throws(() => normalizeBottling({name: 'Release', [key]: invalid}));
      assert.throws(() => migrateCollectionToCurrent(collection([release('x', {[key]: invalid})])));
      assert.throws(() => normalizeImportPayload(payload({[key]: invalid})));
    }
  }
});

test('legacy schema 9 and current missing fields remain unknown; explicit values survive JSON', () => {
  const legacy = collection([release('old')]);
  legacy.schemaVersion = 9;
  assert.deepEqual(attributes(migrateCollectionToCurrent(legacy).collection.bottlings[0]), attributes({}));
  const values = {coloured: false, chillFiltered: true, caskStrength: null, singleCask: false, coreRange: true};
  const snapshot = collection([release('x', values)]);
  assert.deepEqual(attributes(migrateCollectionToCurrent(JSON.parse(JSON.stringify(snapshot))).collection.bottlings[0]), values);
});

test('generic import preserves false and null, ignores absent and unrelated boolean fields', () => {
  const values = {coloured: false, chillFiltered: true, caskStrength: null, singleCask: false, coreRange: true};
  assert.deepEqual(attributes(normalizeImportPayload(payload(values)).fields), values);
  const partial = normalizeImportPayload(payload({coloured: false, unrelated: true})).fields;
  assert.equal(partial.coloured, false);
  assert.equal(Object.hasOwn(partial, 'chillFiltered'), false);
  assert.equal(Object.hasOwn(partial, 'unrelated'), false);
});

test('combined release filters operate independently in both collection modes', () => {
  const a = release('A', {coloured: false, chillFiltered: false, caskStrength: true, singleCask: false, bottles: [{id: 'a', status: 'closed'}]});
  const b = release('B', {coloured: true, chillFiltered: false, caskStrength: true, singleCask: true, bottles: [{id: 'b', status: 'open'}]});
  const c = release('C', {abv: 65, caskNumber: '123', bottles: [{id: 'c', status: 'closed'}]});
  const data = collection([a, b, c]);
  for (const mode of ['bottlings', 'bottles']) {
    const ids = options => collectionOverviewEntries(data, {mode, ...options}).map(entry => entry.bottling.id);
    for (const key of BOTTLING_PROPERTIES) {
      for (const token of ['true', 'false', 'unknown']) {
        assert.deepEqual(ids({properties: {[key]: token}}), [a, b, c].filter(item => bottlingPropertyToken(item[key]) === token).map(item => item.id));
      }
    }
    assert.deepEqual(ids({properties: {coloured: 'false', chillFiltered: 'false', caskStrength: 'true', singleCask: 'false'}, status: 'closed'}), ['A']);
    assert.deepEqual(ids({properties: {caskStrength: 'unknown', singleCask: 'unknown'}}), ['C']);
  }
});

test('saved property filters are optional and reject invalid keys or states', () => {
  const view = {id: 'v', name: 'Properties', filters: {search: '', status: 'all', completion: 'all', distillery: 'all', rating: 'all', volumeType: 'all', flavorCriteria: [], profileMissing: false}, display: {sort: 'name', view: 'cards', mode: 'bottlings', columns: {bottlings: ['name'], bottles: ['name']}}};
  assert.deepEqual(normalizeSavedViews([view]), [view]);
  view.filters.properties = {coloured: 'false', caskStrength: 'unknown', singleCask: 'all'};
  assert.deepEqual(normalizeSavedViews([view])[0].filters.properties, {coloured: 'false', caskStrength: 'unknown'});
  for (const properties of [{invalid: 'true'}, {coloured: false}, {singleCask: 'invalid'}, null]) {
    view.filters.properties = properties;
    assert.throws(() => normalizeSavedViews([view]));
  }
});


test('schema 10 split files and unfinished journal preserve metadata during migration to 12', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wcm-schema11-'));
  try {
    const snapshot = collection([release('old', {subtitle: 'Series', bottles: [{id: 'b', inventoryNumber: '0123', status: 'closed', volumeType: 'standard'}]})]);
    const legacy = {...snapshot, schemaVersion: 10};
    for (const [file, contents] of Object.entries(serializeCollectionFiles(snapshot, 10))) fs.writeFileSync(path.join(dir, file), contents);
    fs.writeFileSync(path.join(dir, '.collection-transaction.json'), JSON.stringify({version: 1, collection: legacy}));
    recoverCollectionTransaction(dir);
    const migrated = loadCollectionFiles(dir);
    assert.equal(migrated.changed, true);
    assert.deepEqual(migrated.collection, snapshot);
    assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'externalTastings.json'))).schemaVersion, 2);
    assert.equal(migrateCollectionToCurrent({...snapshot, schemaVersion: 12}).changed, false);
    assert.throws(() => migrateCollectionToCurrent({...snapshot, schemaVersion: 13}));
  } finally {fs.rmSync(dir, {recursive: true, force: true});}
});

test('additional metadata remains independent, validates input and excludes physical bottle number from external import', () => {
  const initial = normalizeBottling({name: 'Release', subtitle: 'Series', label: ' Red Label ', bottledFor: 'Importer', market: 'Germany', coreRange: true});
  assert.equal(initial.label, 'Red Label');
  assert.equal(initial.subtitle, 'Series');
  assert.equal(normalizeBottling({label: ''}, initial).label, null);
  assert.equal(normalizeBottling({name: 'Updated'}, initial).bottledFor, 'Importer');
  for (const key of ['label', 'bottledFor', 'market']) {
    for (const value of [42, {}, 'x'.repeat(181)]) {
      assert.throws(() => normalizeBottling({[key]: value}, initial));
      assert.throws(() => normalizeImportPayload(payload({[key]: value})));
    }
  }
  const bottle = normalizeBottle({bottleNumber: ' 0042/A ', inventoryNumber: 'INV-1'});
  assert.equal(bottle.bottleNumber, '0042/A');
  assert.equal(normalizeBottle({status: 'open'}, bottle).bottleNumber, '0042/A');
  assert.throws(() => normalizeBottle({bottleNumber: 42}));
  const {fields} = normalizeImportPayload(payload({label: 'Red Label', bottledFor: 'Importer', market: 'Germany', coreRange: false, bottleNumber: '0042/A'}));
  assert.deepEqual(fields, {name: 'Example', label: 'Red Label', bottledFor: 'Importer', market: 'Germany', coreRange: false});
  assert.equal(Object.hasOwn(normalizeImportPayload(payload({})).fields, 'coreRange'), false);
  const data = collection([release('A', {...initial, name: 'Release', bottles: [{id: 'a', status: 'closed', bottleNumber: '0042/A'}]}), release('B', {market: 'Japan', coreRange: false, bottles: [{id: 'b', status: 'closed'}]})]);
  for (const mode of ['bottlings', 'bottles']) {
    const ids = options => collectionOverviewEntries(data, {mode, ...options}).map(entry => entry.bottling.id);
    assert.deepEqual(ids({search: '0042/A'}), ['A']);
    assert.deepEqual(ids({search: 'Red Label'}), ['A']);
    assert.deepEqual(ids({overviewFilters: {market: ['Germany'], bottledFor: ['Importer'], label: ['Red Label']}, properties: {coreRange: 'true'}}), ['A']);
    assert.deepEqual(ids({properties: {coreRange: 'false'}}), ['B']);
  }
});
