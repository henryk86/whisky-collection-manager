import test from 'node:test';
import assert from 'node:assert/strict';
import {captureEntryPayload} from '../../shared/capture-profile-entry.js';

const field = key => ({key, remember: key === 'merchant'});

test('capture entry payload separates physical bottle, bottling and warehouse values', () => {
  const profile = {target: 'sample', fields: ['name', 'abv', 'distilleryId', 'nominalVolumeMl', 'volumeMl',
    'purchasePrice', 'merchant', 'shelfId', 'chillFiltered', 'photo'].map(field)};
  const values = {name: 'Malt', abv: '46.5', distilleryId: 'distillery-a', nominalVolumeMl: '700',
    volumeMl: '0.5', purchasePrice: '12.3', merchant: 'Retailer', shelfId: 'shelf-a', chillFiltered: 'false'};
  const result = captureEntryPayload(profile, key => values[key] || '');
  assert.deepEqual(result, {
    bottleData: {volumeType: 'sample', status: 'closed', currency: 'EUR', volumeMl: 0.5,
      purchasePrice: 12.3, merchant: 'Retailer'},
    releaseData: {name: 'Malt', abv: 46.5, distilleryIds: ['distillery-a'], volumeMl: 700,
      chillFiltered: false},
    savedValues: {merchant: 'Retailer'}, shelfId: 'shelf-a',
  });
  assert.equal(Object.hasOwn(result.releaseData, 'shelfId'), false);
});

test('capture entry payload handles fixed values and remains pure', () => {
  const profile = {target: 'standard', fields: [field('name'), field('abv'), field('status'), field('currency')]};
  const values = Object.freeze({name: 'Untouched', abv: '0', status: 'open', currency: 'USD'});
  const payload = captureEntryPayload(profile, key => values[key] || '');
  assert.deepEqual(payload.bottleData, {volumeType: 'standard', status: 'open', currency: 'USD'});
  assert.deepEqual(payload.releaseData, {name: 'Untouched', abv: 0});
  assert.deepEqual(values, {name: 'Untouched', abv: '0', status: 'open', currency: 'USD'});
});
