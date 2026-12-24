import test from 'node:test';
import assert from 'node:assert/strict';
import {CAPTURE_FIELDS, STANDARD_CAPTURE_PROFILE, newCaptureProfile, normalizeCaptureProfiles} from '../../shared/capture-profiles.js';

test('capture profiles preserve the built-in paired standard workflow and use bottle-specific sample size', () => {
  assert.equal(STANDARD_CAPTURE_PROFILE.id, 'standard');
  assert.equal(STANDARD_CAPTURE_PROFILE.builtIn, true);
  const sample = newCaptureProfile();
  assert.equal(sample.target, 'sample');
  assert.equal(sample.queuePhotos, true);
  assert.equal(sample.fields.find(field => field.key === 'volumeMl').defaultValue, '50');
  assert.ok(CAPTURE_FIELDS.some(field => field.key === 'photo'));
  assert.ok(!sample.fields.some(field => field.key === 'bottlingVolumeMl'));
});

test('capture profile validation blocks unsupported fields, duplicate identifiers and malformed defaults', () => {
  const original = {...newCaptureProfile(), name: 'Samples'};
  const validated = normalizeCaptureProfiles([original]);
  assert.equal(validated[0].fields.length, original.fields.length);
  assert.notStrictEqual(validated[0], original);
  assert.throws(() => normalizeCaptureProfiles([original, original]), /Invalid/);
  assert.throws(() => normalizeCaptureProfiles([{...original, fields: [{key: 'systemCommand', required: false, remember: false, defaultValue: ''}]}]), /Invalid/);
  assert.throws(() => normalizeCaptureProfiles([{...original, fields: [{key: 'photo', required: true, remember: false, defaultValue: ''}]}]), /Invalid/);
  assert.throws(() => normalizeCaptureProfiles([{...original, fields: [{key: 'volumeMl', required: false, remember: false, defaultValue: '-10'}]}]), /Invalid/);
  const fixed = {...original, fields: [{key: 'volumeMl', required: true, remember: false, fixed: true, defaultValue: '50'}]};
  assert.equal(normalizeCaptureProfiles([fixed])[0].fields[0].fixed, true);
  assert.throws(() => normalizeCaptureProfiles([{...fixed, fields: [{...fixed.fields[0], defaultValue: ''}]}]), /Fixed/);
  assert.throws(() => normalizeCaptureProfiles([{...original, name: ''}]), /Invalid/);
  assert.throws(() => normalizeCaptureProfiles(Array(21).fill(original)), /Invalid/);
});


test('capture profiles expose editable release and bottle fields without confusing their volumes', () => {
  const keys = CAPTURE_FIELDS.map(field => field.key);
  assert.equal(new Set(keys).size, keys.length, 'field catalog must not contain duplicate keys');
  for (const key of ['caskNumber', 'caskType', 'ageYears', 'bottlingDate', 'whiskybaseUrl',
    'purchaseDate', 'bottleNumber', 'comment', 'nominalVolumeMl', 'volumeMl']) {
    assert.ok(keys.includes(key), `${key} should be available from Add field`);
  }
  assert.equal(CAPTURE_FIELDS.find(field => field.key === 'volumeMl').section, 'bottle');
  assert.equal(CAPTURE_FIELDS.find(field => field.key === 'nominalVolumeMl').section, 'bottling');
  const sample = newCaptureProfile();
  sample.name = 'Custom';
  sample.fields.push({key: 'caskNumber', required: false, remember: true, defaultValue: 'ABC-123'});
  assert.equal(normalizeCaptureProfiles([sample])[0].fields.at(-1).defaultValue, 'ABC-123');
  assert.throws(() => normalizeCaptureProfiles([{...sample, fields: [
    {key: 'caskStrength', required: false, remember: false, defaultValue: 'maybe'}]}]), /Invalid/);
});

test('capture profiles can configure a physical bottle shelf without adding a release field', () => {
  const profile = newCaptureProfile('12345678-1234-4234-8234-123456789abc');
  profile.name = 'Samples with storage';
  profile.fields.push({key: 'shelfId', required: false, remember: true, defaultValue: '', fixed: false});
  const normalized = normalizeCaptureProfiles([profile]);
  assert.equal(normalized[0].fields.at(-1).key, 'shelfId');
  assert.equal(CAPTURE_FIELDS.find(field => field.key === 'shelfId').section, 'bottle');
});
