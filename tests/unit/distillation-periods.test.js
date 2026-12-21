import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {serializeCollectionFiles, loadCollectionFiles, recoverCollectionTransaction} from '../../server/storage/collection-files.js';
import {localizedDate} from '../../shared/display-format.js';
import {distillationYearsOf, distillationDatesOf, distillationPeriodText} from '../../shared/bottling-properties.js';
import {normalizeBottling} from '../../server/domain/normalization.js';
import {migrateCollectionToCurrent} from '../../server/storage/migrations.js';
import {normalizeImportPayload} from '../../public/js/features/import/payload.js';
import {matchesOverviewFields, extraColumnValue} from '../../public/js/domain/collection-extra-fields.js';
import {analyzeCollection} from '../../public/js/domain/analytics.js';
import {bottlingDetails} from '../../public/js/domain/bottling-details.js';
import {mapBottlingFacts} from '../../public/js/domain/map-bottling-meta.js';

const legacy = {schemaVersion: 11, nextInventoryNumber: 1, reservedInventoryNumbers: [], distilleries: [], externalTastings: [], tastingFlights: [], bottlings: [
  {id: 'legacy', name: 'Legacy', distilleryIds: [], bottles: [], tastings: [], distillationYear: 2005, distillationDate: '2005-04-03'},
  {id: 'year', name: 'Year', distilleryIds: [], bottles: [], tastings: [], distillationYear: 2011},
  {id: 'unknown', name: 'Unknown', distilleryIds: [], bottles: [], tastings: []},
]};

test('schema 11 migration preserves years, exact dates and unknown precision without changing the source', () => {
  const before = structuredClone(legacy);
  const {collection, changed} = migrateCollectionToCurrent(legacy);
  assert.equal(changed, true);
  assert.equal(collection.schemaVersion, 14);
  assert.deepEqual(collection.bottlings[0].distillationYears, [2005]);
  assert.deepEqual(collection.bottlings[0].distillationDates, ['2005-04-03']);
  assert.deepEqual(collection.bottlings[1].distillationYears, [2011]);
  assert.deepEqual(collection.bottlings[1].distillationDates, []);
  assert.deepEqual(collection.bottlings[2], legacy.bottlings[2]);
  assert.deepEqual(legacy, before);
  assert.equal(migrateCollectionToCurrent(collection).changed, false);
});

test('multiple years and exact dates are deduplicated, sorted and never replaced by a single legacy write', () => {
  const release = normalizeBottling({name: 'Blend', distillationYears: [2014, 2011, 2014], distillationDates: ['2012-06-08', '2012-02-29', '2012-02-29']});
  assert.deepEqual(release.distillationYears, [2011, 2012, 2014]);
  assert.deepEqual(release.distillationDates, ['2012-02-29', '2012-06-08']);
  assert.equal(release.distillationYear, null);
  assert.equal(release.distillationDate, null);
  assert.equal(distillationPeriodText(release), '2011, 2012-02-29, 2012-06-08, 2014');
  assert.equal(distillationPeriodText(release, value => localizedDate(value, 'de')), '2011, 29.02.2012, 08.06.2012, 2014');
  assert.deepEqual(normalizeBottling({name: 'Renamed'}, release).distillationYears, release.distillationYears);
  assert.throws(() => normalizeBottling({distillationYear: 2010}, release));
  assert.throws(() => normalizeBottling({distillationDate: '2010-01-01'}, release));
  for (const fields of [{distillationYears: [2011.5]}, {distillationYears: ['2011']}, {distillationDates: ['2013-02-29']}, {distillationYears: null}, {distillationDates: '2012-01-01'}, {distillationYears: [0]}]) {
    assert.throws(() => normalizeBottling(fields, release));
  }
  const cleared = normalizeBottling({distillationYears: [], distillationDates: []}, release);
  assert.deepEqual(cleared.distillationYears, []);
  assert.deepEqual(cleared.distillationDates, []);
  const exact = normalizeBottling({name: 'Exact', distillationDates: ['2012-02-29']});
  assert.equal(exact.distillationYear, 2012);
  assert.equal(exact.distillationDate, '2012-02-29');
});

test('old and new import payloads retain precision, filters match any year, analysis counts each release once', () => {
  const payload = fields => normalizeImportPayload({version: 2, source: 'external', fields: {name: 'Blend', ...fields}}).fields;
  assert.deepEqual(payload({distillationYear: 2011}), {name: 'Blend', distillationYears: [2011]});
  assert.deepEqual(payload({distillationDate: '2012-02-29'}), {name: 'Blend', distillationYears: [2012], distillationDates: ['2012-02-29']});
  assert.deepEqual(payload({distillationYears: [2011, 2012], distillationDates: ['2012-02-29']}), {name: 'Blend', distillationYears: [2011, 2012], distillationDates: ['2012-02-29']});
  assert.deepEqual(payload({distillationYears: [], distillationDates: []}), {name: 'Blend'});
  assert.throws(() => payload({distillationYears: ['2011']}));
  const release = {...legacy.bottlings[0], ...normalizeBottling({name: 'Blend', distillationYears: [2011, 2012], distillationDates: ['2012-02-29']})};
  const collection = {...legacy, schemaVersion: 14, bottlings: [{...release, bottles: [{id: 'one', status: 'closed', volumeType: 'standard', volumeMl: 700}]}]};
  for (const year of ['2011', '2012']) assert.equal(matchesOverviewFields({distillationYear: [year, year]}, false, release, null, collection), true);
  assert.equal(matchesOverviewFields({distillationYear: ['2013', '2013']}, false, release, null, collection), false);
  assert.equal(extraColumnValue('distillationYear', release, null, collection), '2011, 2012');
  assert.deepEqual(distillationYearsOf(release), [2011, 2012]);
  assert.deepEqual(distillationDatesOf(release), ['2012-02-29']);
  assert.equal(bottlingDetails(release, () => '').find(([key]) => key === 'forms.bottling.distillationDates')[1], '2011, 29.02.2012');
  assert.match(mapBottlingFacts(release), /Dest\. 2011, 2012/);
  assert.deepEqual(analyzeCollection(collection).profile.distillationYears, [{name: '2011, 2012', count: 1}]);
});


test('unfinished schema 11 journal is replayed before the original logical data is migrated', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'wcm-vintage-'));
  try {
    for (const [file, contents] of Object.entries(serializeCollectionFiles(legacy, 11))) fs.writeFileSync(path.join(directory, file), contents);
    fs.writeFileSync(path.join(directory, '.collection-transaction.json'), JSON.stringify({version: 1, collection: legacy}));
    recoverCollectionTransaction(directory);
    const migrated = loadCollectionFiles(directory);
    assert.equal(migrated.changed, true);
    assert.deepEqual(JSON.parse(migrated.legacySnapshot), legacy);
    assert.deepEqual(migrated.collection.bottlings[0].distillationDates, ['2005-04-03']);
    assert.equal(JSON.parse(fs.readFileSync(path.join(directory, 'externalTastings.json'))).schemaVersion, 2);
  } finally {fs.rmSync(directory, {recursive: true, force: true});}
});
