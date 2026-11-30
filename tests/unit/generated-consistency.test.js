import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {seeded} from '../helpers/quality-fixtures.js';
import {resourceDelta, applyResourceDelta} from '../../shared/resource-delta.js';
import {editRevision, deleteRevision, requireDeleteRevision} from '../../server/domain/edit-revision.js';
import {COLLECTION_FILES, CollectionCommitError, writeCollectionFiles, recoverCollectionTransaction, loadCollectionFiles, hasCollectionTransaction} from '../../server/storage/collection-files.js';
import {normalizeStandaloneTasting} from '../../shared/standalone-tastings.js';

const seeds = [1, 0x1234, 0xdecafbad, 0x7fffffff];
const base = () => ({schemaVersion: 10, nextInventoryNumber: 1, reservedInventoryNumbers: [], distilleries: [], bottlings: [], settings: {establishedYear: null}, externalTastings: [], tastingFlights: []});

for (const seed of seeds) test(`generated resource deltas and validators round-trip (seed ${seed})`, () => {
  const random = seeded(seed);
  let previous = base();
  for (let step = 0; step < 100; step++) {
    const next = structuredClone(previous);
    next.nextInventoryNumber++;
    next.settings.establishedYear = 1800 + random(226);
    const index = random(next.distilleries.length + 1);
    if (index === next.distilleries.length) next.distilleries.push({id: `d-${step}`, name: `Site ${step}`});
    else if (random(3) === 0) next.distilleries.splice(index, 1);
    else next.distilleries[index].name = `Site ${step}`;
    if (random(2)) next.distilleries.reverse();
    const snapshot = structuredClone(previous);
    const delta = resourceDelta('collection', previous, next);
    assert.deepEqual(applyResourceDelta(previous, delta), next, `step ${step}`);
    assert.deepEqual(previous, snapshot, 'no mutation of the baseline');
    const record = {id: 'bottle', comment: `note-${random(100)}`, photos: [{id: `photo-${step}`, path: `images/${step}.png`}], updatedAt: String(step)};
    const independent = {...record, photos: [...record.photos, {id: `new-${step}`, path: 'new.png'}], updatedAt: `${step}-changed`};
    assert.equal(editRevision(record), editRevision(independent));
    assert.notEqual(deleteRevision(record), deleteRevision(independent));
    assert.equal(deleteRevision(record), deleteRevision(Object.fromEntries(Object.entries(record).reverse())));
    assert.throws(() => requireDeleteRevision(independent, deleteRevision(record)), {status: 412});
    requireDeleteRevision(independent, deleteRevision(independent));
    previous = next;
  }
});

for (const seed of seeds) test(`generated multi-file failures recover the complete snapshot (seed ${seed})`, t => {
  const random = seeded(seed);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wcm-generated-'));
  const rename = fs.renameSync;
  let fault = null;
  t.mock.method(fs, 'renameSync', (from, to) => {
    if (fault === path.basename(to)) throw Object.assign(new Error('generated ENOSPC'), {code: 'ENOSPC'});
    return rename(from, to);
  });
  try {
    let previous = base();
    writeCollectionFiles(root, previous);
    // Visit every sidecar in a seed-dependent order and exercise repeated recovery.
    const targets = [...COLLECTION_FILES, '.collection-transaction.json'];
    for (let step = 0; targets.length; step++) {
      const stamp = '2026-11-15T12:00:00.000Z';
      const tasting = {id: `t-${step}`, createdAt: stamp, updatedAt: stamp, ...normalizeStandaloneTasting({bottling: {name: `Release ${step}`}, tastedOn: '2026-11-15', rating: 60 + random(41)})};
      const flight = {id: `f-${step}`, name: `Flight ${step}`, date: '2026-11-15', notes: '', tastingIds: [tasting.id], createdAt: stamp, updatedAt: stamp};
      const next = {...previous, nextInventoryNumber: previous.nextInventoryNumber + 1, settings: {establishedYear: 1900 + step}, distilleries: [{id: `site-${step}`, name: `Site ${step}`}], externalTastings: [tasting], tastingFlights: [flight]};
      [fault] = targets.splice(random(targets.length), 1);
      const beforePublication = fault === '.collection-transaction.json';
      if (beforePublication) {
        assert.throws(() => writeCollectionFiles(root, next, previous), {code: 'ENOSPC'});
        assert.equal(hasCollectionTransaction(root), false);
        assert.deepEqual(loadCollectionFiles(root).collection, previous);
      } else {
        assert.throws(() => writeCollectionFiles(root, next, previous), CollectionCommitError);
        assert.equal(hasCollectionTransaction(root), true);
        assert.throws(() => loadCollectionFiles(root), /Unfinished collection transaction/);
      }
      fault = null;
      if (beforePublication) writeCollectionFiles(root, next, previous);
      else recoverCollectionTransaction(root);
      recoverCollectionTransaction(root);
      assert.equal(hasCollectionTransaction(root), false);
      assert.deepEqual(loadCollectionFiles(root).collection, next, `step ${step}`);
      previous = next;
    }
  } finally {fault = null; fs.rmSync(root, {recursive: true, force: true});}
});
