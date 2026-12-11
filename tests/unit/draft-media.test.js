import test from 'node:test';
import assert from 'node:assert/strict';
import {applyDraftPhotoEdit, newCreationId, persistDraftMedia} from '../../public/js/features/forms/media-selection.js';
import {sessionRevision} from '../../public/js/api.js';

test('draft photo editing uses independent reversible variants and stable UUIDs', () => {
  const ids = new Set(Array.from({length: 100}, newCreationId));
  assert.equal(ids.size, 100);
  for (const id of ids) assert.match(id, /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/);
  const photo = {path: 'blob:original'};
  applyDraftPhotoEdit(photo, 'adjustments', 'PUT', {image: 'original-edit', settings: {contrast: 12}});
  applyDraftPhotoEdit(photo, 'cutout', 'PUT', {image: 'cutout', adjustment: {image: 'cutout-edit', settings: {contrast: 20}}});
  applyDraftPhotoEdit(photo, 'cutout', 'PATCH', {selected: false});
  assert.equal(photo.adjustment.path, 'original-edit');
  assert.equal(photo.cutout.adjustment.path, 'cutout-edit');
  applyDraftPhotoEdit(photo, 'adjustments', 'DELETE');
  assert.equal(photo.adjustment, undefined);
  assert.equal(photo.cutout.adjustment.path, 'cutout-edit');
  applyDraftPhotoEdit(photo, 'cutout', 'DELETE');
  assert.deepEqual(photo, {path: 'blob:original'});
});

test('partial save retries only unconfirmed originals, derivatives and documents with the same IDs', async () => {
  const originalFetch = globalThis.fetch;
  const originalReader = globalThis.FileReader;
  const calls = [];
  const blob = new File(['image'], 'photo.png', {type: 'image/png'});
  const first = {id: newCreationId(), name: 'first', prepared: blob};
  const second = {id: newCreationId(), name: 'second', prepared: blob, adjustment: {path: 'data:image/png;base64,YQ==', settings: {contrast: 1}}};
  const file = {id: newCreationId(), name: 'receipt.txt', file: new File(['receipt'], 'receipt.txt', {type: 'text/plain'}), purchaseEvidence: true};
  const draft = {photos: [first, second], files: [file], controller: new AbortController(), session: sessionRevision()};
  let fail = 'original';
  globalThis.FileReader = class {
    readAsDataURL(value) {value.arrayBuffer().then(buffer => {this.result = `data:${value.type};base64,${Buffer.from(buffer).toString('base64')}`; this.onload();});}
  };
  globalThis.fetch = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({url: String(url), body});
    if (body.creationId === second.id && fail === 'original') {fail = 'derivative'; throw Error('lost original response');}
    if (String(url).endsWith('/adjustments') && fail === 'derivative') {fail = 'file'; throw Error('lost derivative response');}
    if (body.creationId === file.id && fail === 'file') {fail = null; throw Error('lost document response');}
    return new Response(JSON.stringify({id: body.creationId}), {status: 200, headers: {'Content-Type': 'application/json'}});
  };
  try {
    await assert.rejects(persistDraftMedia(draft, 'bottle'), /second/);
    assert.equal(first.done, true);
    assert.equal(second.locked, true);
    await assert.rejects(persistDraftMedia(draft, 'bottle'), /second/);
    assert.equal(second.uploaded.id, second.id);
    await assert.rejects(persistDraftMedia(draft, 'bottle'), /receipt/);
    assert.equal(second.done, true);
    await persistDraftMedia(draft, 'bottle');
    assert.equal(file.done, true);
    assert.deepEqual(calls.filter(call => call.body.creationId).map(call => call.body.creationId), [first.id, second.id, second.id, file.id, file.id]);
    assert.equal(calls.filter(call => call.url.endsWith('/adjustments')).length, 2);
    assert.equal(calls.at(-1).body.purchaseEvidence, true);
    const count = calls.length;
    await persistDraftMedia(draft, 'bottle');
    assert.equal(calls.length, count);
  } finally {
    globalThis.fetch = originalFetch;
    globalThis.FileReader = originalReader;
  }
});
