import test from 'node:test';
import assert from 'node:assert/strict';
import {compareEditFields} from '../../public/js/features/forms/values.js';
import {referencedPhotoPaths} from '../../server/http/photo-variants.js';

test('three-way edit comparison merges independent changes and identifies real conflicts', () => {
  const base = {name: 'Old', subtitle: null, abv: 46, distilleryIds: ['a', 'b']};
  const draft = {...base, name: 'Local', subtitle: 'Draft', distilleryIds: ['b', 'a']};
  const current = {...base, name: 'Remote', abv: 48};
  const {merged, changes} = compareEditFields(base, draft, current);
  assert.deepEqual(merged, {...draft, abv: 48});
  assert.deepEqual(changes, [{key: 'name', draft: 'Local', server: 'Remote', conflict: true}, {key: 'abv', draft: 46, server: 48, conflict: false}]);
});

test('photo prewarm only includes active image references in their owner directory', () => {
  const collection = {bottlings: [{bottles: [{id: 'bottle', photos: [
    {path: 'images/bottle/original.png', cutout: {path: 'images/bottle/cut.png', selected: true}},
    {path: 'images/bottle/second.jpg'}, {path: 'images/other/foreign.png'},
    {path: 'images/bottle/../unsafe.png'},
  ]}]}]};
  const warehouse = {rooms: [{furniture: [{id: 'cabinet', photos: [{path: 'images/cabinet/photo.webp'}]}]}]};
  assert.deepEqual(referencedPhotoPaths(collection, warehouse), ['images/bottle/cut.png', 'images/bottle/second.jpg', 'images/cabinet/photo.webp']);
  assert.deepEqual(referencedPhotoPaths(collection, warehouse, new Set(['cabinet'])), ['images/cabinet/photo.webp']);
});
