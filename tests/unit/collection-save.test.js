import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {collectionMetadata, editableBottlingMetadata} from '../../server/domain/bottling-metadata.js';
import {trackMutation, withMutationTracking} from '../../server/domain/mutation-tracker.js';
import {resourceDelta, applyResourceDelta} from '../../shared/resource-delta.js';

test('ABV edits derive validators only for the changed release and reconstruct the full response', async t => {
  const before = {
    schemaVersion: 14, settings: {establishedYear: null}, distilleries: [], externalTastings: [], tastingFlights: [],
    bottlings: Array.from({length: 580}, (_, i) => ({
      id: String(i), name: 'Malt', subtitle: String(i), abv: 46, bottles: [{id: 'b-' + i}], tastings: [{id: 't-' + i}],
    })),
  };
  const after = structuredClone(before);
  after.bottlings[302].abv = 47;
  const hash = t.mock.method(crypto, 'createHash');
  editableBottlingMetadata(after.bottlings[302]);
  const perRelease = hash.mock.callCount();
  hash.mock.resetCalls();
  const {updates: [{delta}]} = await withMutationTracking(() => trackMutation('collection', before, after, 'old', 'new'));
  assert.equal(hash.mock.callCount(), perRelease);
  hash.mock.restore();
  assert.deepEqual(delta, resourceDelta('collection', collectionMetadata(before), collectionMetadata(after)));
  assert.deepEqual(applyResourceDelta(collectionMetadata(before), delta), collectionMetadata(after));
});

test('mixed changes preserve derived fields, removals, ordering and private cask boundaries', async () => {
  const before = {
    schemaVersion: 14, settings: {establishedYear: null}, distilleries: [], externalTastings: [], tastingFlights: [],
    bottlings: ['a', 'b', 'c'].map(id => ({id, name: id, bottles: [], tastings: []})),
  };
  const after = structuredClone(before);
  after.bottlings.shift();
  after.bottlings.reverse();
  after.settings.establishedYear = 2001;
  after.externalTastings.push({id: 'e', bottling: {name: 'Malt', subtitle: 'Reserve'}});
  after.tastingFlights.push({id: 'f', name: 'Flight'});
  after.caskParticipations = [{id: 'private'}];
  const {updates: [{delta}]} = await withMutationTracking(() => trackMutation('collection', before, after, 'old', 'new'));
  assert.deepEqual(delta, resourceDelta('collection', collectionMetadata(before), collectionMetadata(after)));
  assert.deepEqual(applyResourceDelta(collectionMetadata(before), delta), collectionMetadata(after));
});

test('warm writes serialize the core once and discard stale baselines after replacement and write errors', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wcm-save-'));
  t.after(() => fs.rmSync(root, {recursive: true, force: true}));
  process.env.WHISKY_DATA_DIR = root;
  const store = await import('../../server/storage/collection-store.js');
  const file = path.join(root, 'data', 'collection.json');
  store.initialize();
  const stringify = t.mock.method(JSON, 'stringify');
  await store.change(data => {data.nextInventoryNumber = 2;});
  const cores = stringify.mock.calls.filter(({arguments: [value, , indent]}) => value?.bottlings && indent === 2);
  stringify.mock.restore();
  assert.equal(cores.length, 1);
  const original = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(original.nextInventoryNumber, 2);
  const revision = store.collectionETag();
  await assert.rejects(store.change(data => {data.nextInventoryNumber = -1;}));
  assert.equal(store.collectionETag(), revision);
  fs.writeFileSync(file + '.new', JSON.stringify({...original, nextInventoryNumber: 3}));
  fs.renameSync(file + '.new', file);
  await store.change(data => {
    assert.equal(data.nextInventoryNumber, 3);
    data.nextInventoryNumber = 2;
  });
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).nextInventoryNumber, 2);
  const rename = t.mock.method(fs, 'renameSync', () => {throw Object.assign(Error('no space'), {code: 'ENOSPC'});});
  await assert.rejects(store.change(data => {data.nextInventoryNumber = 4;}), {code: 'ENOSPC'});
  rename.mock.restore();
  assert.equal(store.read().nextInventoryNumber, 2);
  await store.change(data => {data.nextInventoryNumber = 4;});
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).nextInventoryNumber, 4);
});
