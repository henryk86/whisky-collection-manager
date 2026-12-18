import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {migrateCollectionToCurrent} from '../../server/storage/migrations.js';
import {serializeCollectionFiles, loadCollectionFiles, recoverCollectionTransaction, writeCollectionFiles}
  from '../../server/storage/collection-files.js';

// A real-world participation with two distinct bottle entitlements and
// approximate dates must remain intact when moving from schema 12 to 13.
const participation = {
  name: 'Finglassie',
  provider: 'The Caskhound',
  reference: '15809',
  acquiredOn: '2023-10-02',
  price: 88,
  currency: 'EUR',
  notes: '',
  id: '42efa1d7-1c22-4d44-a4e1-d54962a12c1c',
  positions: [
    {
      name: 'Finglassie 12.2020 - Abfüllung 2026 - 6 Jahre alt',
      kind: 'bottles', percent: null, expected: 2, phase: 'maturing',
      distilleryId: '1f36490a-7994-50d1-aa63-eda2a5b0fb87',
      caskNumber: '', caskType: '1st Fill Red Wine Barrique (Spanish Wine)',
      distilledOn: '2020-12', expectedOn: '2026-12', bottledOn: '',
      price: null, volume: null, fill: null, fillAbv: 63.4, storage: '', notes: '',
      id: 'e8a9bfa4-694e-4d53-91d3-bea7fd7aabe9', deliveries: [],
    },
    {
      name: 'Finglassie 12.2020 - Abfüllung 2029 - 9 Jahre',
      kind: 'bottles', percent: null, expected: 2, phase: 'maturing',
      distilleryId: '1f36490a-7994-50d1-aa63-eda2a5b0fb87',
      caskNumber: '', caskType: '1st Fill Red Wine Barrique (Spanish Wine)',
      distilledOn: '2020-12', expectedOn: '2029-12', bottledOn: '',
      price: null, volume: null, fill: null, fillAbv: 63.4, storage: '', notes: '',
      id: 'c6310e19-5a23-41ef-814f-507fc07c312a', deliveries: [],
    },
  ],
  files: [],
};

const legacy = {
  schemaVersion: 12,
  nextInventoryNumber: 1,
  reservedInventoryNumbers: [],
  settings: {establishedYear: null},
  distilleries: [{id: '1f36490a-7994-50d1-aa63-eda2a5b0fb87', name: 'Finglassie'}],
  bottlings: [],
  externalTastings: [],
  tastingFlights: [],
  caskParticipations: [participation],
};

test('schema 12 to 13 preserves existing cask participations without mutating source', () => {
  const before = structuredClone(legacy);
  const upgraded = migrateCollectionToCurrent(legacy);
  assert.equal(upgraded.changed, true);
  assert.equal(upgraded.collection.schemaVersion, 13);
  assert.deepEqual(upgraded.collection.caskParticipations, legacy.caskParticipations);
  assert.deepEqual({...upgraded.collection, schemaVersion: 12}, legacy);
  assert.deepEqual(legacy, before);
  assert.equal(migrateCollectionToCurrent(upgraded.collection).changed, false);
  assert.throws(() => migrateCollectionToCurrent({...legacy, schemaVersion: 14}), {status: 400});
});

test('schema 12 split storage and interrupted journal replay preserve both cask positions', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'wcm-cask-schema13-'));
  try {
    for (const [filename, content] of Object.entries(serializeCollectionFiles(legacy, 12))) {
      fs.writeFileSync(path.join(directory, filename), content);
    }
    fs.writeFileSync(path.join(directory, '.collection-transaction.json'), JSON.stringify({version: 1, collection: legacy}));
    assert.equal(recoverCollectionTransaction(directory), 'complete');
    const result = loadCollectionFiles(directory);
    assert.equal(result.changed, true);
    assert.deepEqual(JSON.parse(result.legacySnapshot), legacy);
    assert.deepEqual(result.collection.caskParticipations, [participation]);
    assert.equal(result.collection.schemaVersion, 13);
    assert.equal(writeCollectionFiles(directory, result.collection), 'complete');
    assert.deepEqual(loadCollectionFiles(directory).collection, result.collection);
    assert.equal(loadCollectionFiles(directory).changed, false);
  } finally {fs.rmSync(directory, {recursive: true, force: true});}
});

test('schema 12 without casks stays without casks when migrated to 13', () => {
  const without = structuredClone(legacy);
  delete without.caskParticipations;
  const upgraded = migrateCollectionToCurrent(without).collection;
  assert.equal(Object.hasOwn(upgraded, 'caskParticipations'), false);
  assert.equal(upgraded.schemaVersion, 13);
});
