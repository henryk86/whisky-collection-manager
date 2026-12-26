import test from 'node:test';
import assert from 'node:assert/strict';
import {mergeCaptureProfile} from '../../shared/capture-profile-merge.js';

const field = (key, defaultValue = '') => ({key, defaultValue, required: false, remember: false});
const base = {id: '11111111-1111-4111-8111-111111111111', name: 'Before', target: 'sample', queuePhotos: true,
  fields: [field('name'), field('abv'), field('volumeMl')]};

test('capture profiles: three-way merge keeps disjoint field options and additions', () => {
  const mine = structuredClone(base), remote = structuredClone(base);
  mine.name = 'Local';
  mine.fields[1].defaultValue = '46';
  remote.fields[1].required = true;
  remote.fields.push(field('merchant'));
  const result = mergeCaptureProfile(base, mine, remote);
  assert.deepEqual(result.conflicts, []);
  assert.equal(result.merged.name, 'Local');
  assert.deepEqual(result.merged.fields[1], {...mine.fields[1], required: true});
  assert.deepEqual(result.merged.fields.map(item => item.key), ['name', 'abv', 'volumeMl', 'merchant']);
});

test('capture profiles: same-field and divergent ordering conflicts cannot be silently merged', () => {
  const mine = structuredClone(base), remote = structuredClone(base);
  mine.fields[1].defaultValue = '46';
  remote.fields[1].defaultValue = '55';
  assert.deepEqual(mergeCaptureProfile(base, mine, remote).conflicts, ['fields.abv.defaultValue']);
  mine.fields = [mine.fields[2], mine.fields[0], mine.fields[1]];
  remote.fields = [remote.fields[1], remote.fields[0], remote.fields[2]];
  assert.ok(mergeCaptureProfile(base, mine, remote).conflicts.includes('fields.order'));
});

test('capture profiles: deletes and new profiles require explicit decisions only when overlapping', () => {
  const mine = structuredClone(base), remote = structuredClone(base);
  mine.fields = mine.fields.filter(item => item.key !== 'abv');
  remote.fields[1].defaultValue = '50';
  assert.deepEqual(mergeCaptureProfile(base, mine, remote).conflicts, ['fields.abv']);
  assert.deepEqual(mergeCaptureProfile(base, mine, null).conflicts, ['deleted']);
  assert.deepEqual(mergeCaptureProfile(null, mine, null).merged, mine);
  assert.deepEqual(mergeCaptureProfile(null, mine, base).conflicts, ['id']);
});
