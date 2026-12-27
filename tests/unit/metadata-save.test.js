import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {editRevision} from '../../server/domain/edit-revision.js';
import {collectionMetadata} from '../../server/domain/bottling-metadata.js';
import {withMutationTracking} from '../../server/domain/mutation-tracker.js';
import {applyResourceDelta} from '../../shared/resource-delta.js';

test('queued metadata writes isolate the edited branch and retain the complete collection contract', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wcm-metadata-'));
  t.after(() => fs.rmSync(root, {recursive: true, force: true}));
  process.env.WHISKY_DATA_DIR = root;
  const store = await import('../../server/storage/collection-store.js');
  const {createBottling, updateBottling} = await import('../../server/services/bottlings.js');
  const {createBottle, updateBottle} = await import('../../server/services/bottles.js');
  store.initialize();
  const {bottling, bottle} = await createBottling({name: 'Malt', abv: 46, firstBottle: {inventoryNumber: '000001'}});
  const sibling = await createBottle({bottlingId: bottling.id, inventoryNumber: '000002'});
  await createBottling({name: 'Other', firstBottle: {inventoryNumber: '000003', tags: ['Gift']}});
  await store.change(data => {
    data.bottlings[0].bottles[1].photos = Array.from({length: 4}, (_, i) => ({
      id: 'photo-' + i, path: `images/${sibling.id}/${i}.jpg`,
      ...(i ? {cutout: {path: `images/${sibling.id}/${i}.png`, selected: true, model: 'u2netp-v1'}} : {source: 'whiskybase'}),
    }));
  });

  await t.test('both edits avoid full clones, preserve siblings, and expose detached results and deltas', async sub => {
    const before = store.read();
    const ids = [before.distilleries[0].id];
    const clone = sub.mock.method(globalThis, 'structuredClone');
    const {value: release, updates: [first]} = await withMutationTracking(() =>
      updateBottling(bottling.id, {abv: 47, distilleryIds: ids, tags: ['gift']}));
    const {value: physical, updates: [second]} = await withMutationTracking(() =>
      updateBottle(sibling.id, {inventoryNumber: '000050', tags: ['GIFT']}));
    const fullCopies = clone.mock.calls.filter(({arguments: [data]}) => data?.bottlings || data?.id === before.bottlings[1].id);
    clone.mock.restore();
    assert.equal(fullCopies.length, 0);
    const after = store.read();
    assert.equal(first.after, second.before);
    assert.deepEqual(applyResourceDelta(applyResourceDelta(collectionMetadata(before), first.delta), second.delta), collectionMetadata(after));
    assert.deepEqual(after.bottlings[0].bottles[0], before.bottlings[0].bottles[0]);
    assert.deepEqual(after.bottlings[1], before.bottlings[1]);
    assert.deepEqual(physical.photos, before.bottlings[0].bottles[1].photos);
    assert.deepEqual(physical.tags, ['Gift']);
    assert.deepEqual(release.tags, ['Gift']);
    assert.equal(after.nextInventoryNumber, 51);
    assert.ok(after.reservedInventoryNumbers.includes('000050'));
    assert.ok(after.reservedInventoryNumbers.includes('000002'));
    ids.length = 0;
    release.bottles[1].photos.length = 0;
    physical.photos[1].cutout.selected = false;
    second.delta.arrays.bottlings.upsert[0].bottles.length = 0;
    assert.deepEqual(store.read(), after);
  });

  await t.test('global validation and failed publication cannot leak inventory reservations', async sub => {
    const before = store.read();
    const etag = store.collectionETag();
    await assert.rejects(updateBottle(bottle.id, {inventoryNumber: '000003'}), {status: 409});
    await assert.rejects(updateBottling(bottling.id, {distilleryIds: ['missing']}), {status: 400});
    assert.equal(store.collectionETag(), etag);
    assert.deepEqual(store.read(), before);
    const rename = sub.mock.method(fs, 'renameSync', () => {throw Object.assign(Error('no space'), {code: 'ENOSPC'});});
    await assert.rejects(updateBottle(bottle.id, {inventoryNumber: '000099'}), {code: 'ENOSPC'});
    rename.mock.restore();
    assert.deepEqual(store.read(), before);
  });

  await t.test('queued edits recheck revisions, merge independent changes and survive reload', async () => {
    const current = store.read().bottlings[0];
    const expected = editRevision(current.bottles[0]);
    const results = await Promise.allSettled([
      updateBottle(bottle.id, {inventoryNumber: '000099'}, expected),
      updateBottle(bottle.id, {inventoryNumber: '000100'}, expected),
      updateBottling(bottling.id, {abv: 48}, editRevision(current)),
      updateBottling(bottling.id, {abv: 49}, editRevision(current)),
    ]);
    assert.deepEqual(results.map(item => item.reason?.status || item.status), ['fulfilled', 412, 'fulfilled', 412]);
    const committed = store.read();
    assert.equal(committed.bottlings[0].abv, 48);
    assert.equal(committed.bottlings[0].bottles[0].inventoryNumber, '000099');
    assert.equal(committed.nextInventoryNumber, 100);
    assert.ok(!committed.reservedInventoryNumbers.includes('000100'));
    store.invalidateCollectionCache();
    assert.deepEqual(store.read(), committed);
  });
});
