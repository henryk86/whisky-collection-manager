import test from 'node:test';
import assert from 'node:assert/strict';
import {BOTTLE_STATUSES, BOTTLE_STATUS_DEFINITIONS, bottleStatusLabels, isBottleStatus} from '../../shared/bottle-status.js';
import {bottleStatusOptions, bottleStatusText, bottleStatusValuesByLabel, bottleStatusKeysByLabel} from '../../public/js/domain/labels.js';
import {initializeLanguage, t} from '../../public/js/i18n/index.js';
import german from '../../public/locales/de.json' with {type: 'json'};
import registry from '../../public/locales/index.json' with {type: 'json'};
import {bottlingDistilleryIds} from '../../shared/bottling-distilleries.js';
import {createSelectors} from '../../public/js/domain/selectors.js';
import {bottlingOrigins} from '../../public/js/domain/distillery-origin.js';
import {matchingBottlingSites} from '../../public/js/domain/bottling-map-focus.js';
import {availableOverviewDistilleries, collectionOverviewEntries} from '../../public/js/domain/collection-overview.js';
import {analyzeCollection} from '../../public/js/domain/analytics.js';

test('physical status definitions preserve stored values, German category names and localized options', async () => {
  assert.deepEqual(BOTTLE_STATUSES, ['closed', 'open', 'empty']);
  assert.deepEqual(bottleStatusLabels, {closed: 'Geschlossen', open: 'Geöffnet', empty: 'Leer'});
  for (const status of BOTTLE_STATUSES) {
    assert.equal(isBottleStatus(status), true);
    assert.equal(german[BOTTLE_STATUS_DEFINITIONS[status].key], bottleStatusLabels[status]);
    assert.equal(bottleStatusValuesByLabel[bottleStatusLabels[status]], status);
    assert.equal(bottleStatusKeysByLabel[bottleStatusLabels[status]], BOTTLE_STATUS_DEFINITIONS[status].key);
  }
  for (const invalid of ['all', 'unknown', '', 'constructor', '__proto__', null, 0]) {
    assert.equal(isBottleStatus(invalid), false);
    assert.equal(bottleStatusText(invalid, ''), '');
  }
  const previous = globalThis.location;
  try {
    for (const [language, labels] of [['de', ['Geschlossen', 'Geöffnet', 'Leer']], ['en', ['Closed', 'Opened', 'Empty']]]) {
      globalThis.location = {search: `?lang=${language}`};
      await initializeLanguage(async () => ({ok: true, json: async () => registry}));
      assert.deepEqual(bottleStatusOptions(), BOTTLE_STATUSES.map((status, i) => [status, labels[i]]));
      assert.equal(bottleStatusText('unknown'), t('features.distilleries.unknownStatus'));
      assert.deepEqual(analyzeCollection({distilleries: [], bottlings: [{id: 'a', name: 'Release', bottles: BOTTLE_STATUSES.map((status, i) => ({id: String(i), status}))}]}).inventory.status.map(row => row.name).sort(), ['Geöffnet', 'Geschlossen', 'Leer'].sort());
    }
  } finally {
    if (previous === undefined) delete globalThis.location; else globalThis.location = previous;
  }
});

test('contributor matching deduplicates IDs without replacing an explicit empty list or changing records', () => {
  const distilleries = [{id: 'a', name: 'A', country: 'Scotland', region: 'Islay'}, {id: 'b', name: 'B', country: 'Germany'}];
  const bottling = {id: 'release', name: 'Blend', distilleryId: 'legacy', distilleryIds: ['b', 'a', 'b', null, 4, '', '  ', 'unlisted'], bottles: [{id: 'bottle', status: 'closed'}]};
  const before = structuredClone(bottling);
  const collection = {distilleries, bottlings: [bottling]};
  const expected = ['b', 'a', 'unlisted'];
  const selectors = createSelectors({collection});
  assert.deepEqual(bottlingDistilleryIds(bottling), expected);
  assert.deepEqual(selectors.distilleryIds(bottling), expected);
  assert.equal(selectors.distilleryNames(bottling), 'B, A, Unbekannte Destillerie');
  assert.deepEqual(bottlingOrigins(bottling, distilleries), {countries: ['Deutschland', 'Schottland'], regions: ['Islay']});
  assert.deepEqual(matchingBottlingSites(bottling, distilleries).map(site => site.id), ['a', 'b']);
  assert.deepEqual(availableOverviewDistilleries(collection).map(site => site.id), ['a', 'b']);
  assert.equal(collectionOverviewEntries(collection, {distillery: 'b'}).length, 1);
  assert.equal(collectionOverviewEntries(collection, {distillery: 'legacy'}).length, 0);
  assert.equal(analyzeCollection(collection).provenance.byDistilleryBottles.find(row => row.id === 'b')?.bottles, 1);
  assert.deepEqual(bottlingDistilleryIds({distilleryIds: [], distilleryId: 'legacy'}), []);
  assert.deepEqual(bottlingDistilleryIds({distilleryId: 'a'}), ['a']);
  assert.deepEqual(bottlingDistilleryIds(null), []);
  assert.deepEqual(bottling, before);
});
