import test from 'node:test';
import assert from 'node:assert/strict';
import {numberInputOptions, validCaptureFieldValue, validCollectionNumber, validCollectionDate} from '../../shared/collection-field-rules.js';
import {normalizeCaptureProfiles} from '../../shared/capture-profiles.js';
import {normalizeBottling, normalizeBottle} from '../../server/domain/normalization.js';

const sample = {id: '11111111-1111-4111-8111-111111111111', name: 'Values', target: 'sample', queuePhotos: true,
  fields: [{key: 'name', required: true, remember: false, defaultValue: ''}]};

/**
 * Produces one configured profile containing a fixed value at the existing trust boundary.
 * @param {string} key Whitelisted field identifier.
 * @param {string} defaultValue Untrusted fixed field value.
 * @return {Object} Profile request payload.
 */
function fixedProfile(key, defaultValue) {
  return {...sample, fields: [...sample.fields, {key, required: false, remember: false, fixed: true, defaultValue}]};
}

test('number boundaries and browser step are shared between capture fields and collection writes', () => {
  assert.deepEqual(numberInputOptions('volumeMl'), {type: 'number', min: 0.000001, max: 100000, step: 'any'});
  assert.deepEqual(numberInputOptions('abv'), {type: 'number', min: 0, max: 100, step: '0.01'});
  for (const [key, valid, invalid] of [
    ['abv', [0, 40.55, 100], [-1, 100.01, 500, 48.123]],
    ['volumeMl', [0.5, 50, 100000], [0, -0.5, 100000.1]],
    ['nominalVolumeMl', [0.5, 700], [0, -1, 100001]],
    ['distillationYear', [1, 2026, 9999], [0, 10000, 2026.5]],
    ['bottlingYear', [1, 2026], [0, 2026.25]],
    ['ageYears', [0, 18], [-1, 18.5]],
    ['limitedEditionCount', [0, 450], [-1, 2.5]],
    ['purchasePrice', [0, 19.99], [-1, 19.999]],
  ]) {
    for (const value of valid) assert.equal(validCollectionNumber(key, value), true, `${key}: ${value}`);
    for (const value of invalid) assert.equal(validCollectionNumber(key, value), false, `${key}: ${value}`);
  }
  assert.equal(validCollectionNumber('abv', '40'), false, 'new bottling writes require numeric types');
});

test('capture fixed values reject impossible dates, out-of-range numbers and unsupported enum tokens', () => {
  for (const [key, value] of [
    ['abv', '500'], ['volumeMl', '0'], ['volumeMl', '100001'], ['ageYears', '3.5'],
    ['purchaseDate', '2026-99-99'], ['bottlingDate', '2026-02-29'], ['openedAt', '1500-01-01'],
    ['status', 'used'], ['compositionComplete', 'maybe'], ['whiskybaseId', 'not-an-id'],
    ['whiskybaseUrl', 'https://example.org/whisky/1'],
  ]) {
    assert.throws(() => normalizeCaptureProfiles([fixedProfile(key, value)]), TypeError, `${key}: ${value}`);
  }
  assert.equal(normalizeCaptureProfiles([fixedProfile('volumeMl', '0.5')])[0].fields.at(-1).defaultValue, '0.5');
  assert.equal(normalizeCaptureProfiles([fixedProfile('purchaseDate', '2024-02-29')])[0].fields.at(-1).defaultValue, '2024-02-29');
  assert.equal(validCaptureFieldValue({key: 'abv', type: 'number'}, '500'), false);
  assert.equal(validCaptureFieldValue({key: 'abv', type: 'number'}, '40.5'), true);
  assert.equal(validCaptureFieldValue({key: 'volumeMl', type: 'number'}, '5e-1'), true);
  assert.equal(validCollectionDate('emptiedAt', '2026-02-29'), false);
  assert.equal(validCollectionDate('emptiedAt', '2024-02-29'), true);
});

test('two-decimal amounts are accepted at every realistic magnitude', () => {
  for (const amount of [0.29, 0.1 + 0.2, 99999.99, 1048780.84, 1234567.89, 98765432.1, 1234567890.12]) {
    assert.equal(validCollectionNumber('purchasePrice', amount), true, String(amount));
  }
  for (let cents = 100_000_001; cents < 1_000_000_000; cents += 987_653) {
    assert.equal(validCollectionNumber('purchasePrice', cents / 100), true, String(cents / 100));
  }
  for (const amount of [1.005, 33.333, 1234567.891, 98765432.105]) {
    assert.equal(validCollectionNumber('purchasePrice', amount), false, String(amount));
  }
});

test('collection server rejects invalid newly written values but preserves old numbers on unrelated updates', () => {
  for (const value of [500, 100.01, -1, 46.555]) {
    assert.throws(() => normalizeBottling({name: 'Example', abv: value}), {status: 400}, `abv: ${value}`);
  }
  for (const value of [0, -1, 100001]) assert.throws(() => normalizeBottling({name: 'Example', volumeMl: value}), {status: 400});
  for (const value of [2026.5, 10000]) assert.throws(() => normalizeBottling({name: 'Example', releaseYear: value}), {status: 400});
  assert.throws(() => normalizeBottling({name: 'Example', bottlingDate: '2026-02-30'}), {status: 400});
  assert.equal(normalizeBottling({name: 'Example', abv: 40.5, volumeMl: 700}).abv, 40.5);
  assert.equal(normalizeBottling({name: 'Renamed'}, {name: 'Old', abv: 500}).abv, 500,
    'legacy ABV is not revalidated on an unrelated metadata update');
  assert.equal(normalizeBottling({name: 'Old', abv: 50.55}, {name: 'Old', abv: 500}).abv, 50.55,
    'legacy invalid metadata can be repaired');

  assert.equal(normalizeBottle({volumeMl: 0.5, status: 'closed'}).volumeMl, 0.5);
  assert.throws(() => normalizeBottle({volumeMl: 0}), {status: 400});
  assert.throws(() => normalizeBottle({purchaseDate: '2026-99-99'}), {status: 400});
  assert.throws(() => normalizeBottle({openedAt: '2026-02-30'}), {status: 400});
  assert.throws(() => normalizeBottle({status: 'missing'}), {status: 400});
  assert.equal(normalizeBottle({status: 'open'}, {status: 'closed', volumeMl: 0.0000001}).volumeMl, 0.0000001,
    'legacy positive volumes remain editable without rewriting the volume');
  assert.equal(normalizeBottle({status: 'open'}, {status: 'closed', purchaseDate: '2026-99-99'}).purchaseDate,
    '2026-99-99', 'legacy purchase dates are not revalidated on unrelated edits');
});
