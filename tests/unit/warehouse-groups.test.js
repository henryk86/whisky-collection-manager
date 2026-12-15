import test from 'node:test';
import assert from 'node:assert/strict';
import {createWarehouseFurnitureSelection} from '../../public/js/views/warehouse-furniture-selection-controller.js';
import {warehouseGroupBounds} from '../../public/js/ui/warehouse-three-scene.js';

test('group visibility is batched, focus switches keep the original snapshot, and leaving restores it', () => {
  const room = {id: 'room', groups: [{id: 'g1'}, {id: 'g2'}, {id: 'empty'}], furniture: [{id: 'a', groupId: 'g1'}, {id: 'b', groupId: 'g1'}, {id: 'c', groupId: 'g2'}, {id: 'd'}]};
  const state = {warehouseHiddenFurnitureIds: ['a', 'external'], warehousePlanZoom: 150, warehousePlanCorner: 'se'};
  const updates = [], frames = [];
  let restored = 0;
  const view = createWarehouseFurnitureSelection({state, currentRoom: () => room, setSceneVisibilities: changes => updates.push(changes), focusGroup: (ids, zoom) => frames.push([ids, zoom]), clearGroupFocus: () => {restored++;}});
  view.toggleGroupVisibility('g1');
  assert.deepEqual(updates, [[['b', false]]]);
  view.toggleGroupVisibility('g1');
  assert.deepEqual(updates[1], [['a', true], ['b', true]]);
  view.toggleFurnitureVisibility('a');
  assert.deepEqual(new Set(state.warehouseHiddenFurnitureIds), new Set(['a', 'external']));
  view.toggleGroupFocus('g1');
  assert.equal(state.warehouseFocusedGroupId, 'g1');
  assert.equal(state.warehousePlanZoom, 100);
  assert.deepEqual(new Set(state.warehouseHiddenFurnitureIds), new Set(['c', 'd', 'external']));
  assert.deepEqual(updates.at(-1), [['a', true], ['c', false], ['d', false]]);
  view.toggleGroupFocus('g2');
  assert.equal(restored, 0);
  assert.deepEqual(frames, [[['a', 'b'], 150], [['c'], 150]]);
  assert.deepEqual(new Set(state.warehouseHiddenFurnitureIds), new Set(['a', 'b', 'd', 'external']));
  state.warehousePlanZoom = 200; state.warehousePlanCorner = 'nw';
  view.endGroupFocus();
  assert.equal(restored, 1);
  assert.equal(state.warehouseFocusedGroupId, null);
  assert.equal(state.warehousePlanZoom, 150); assert.equal(state.warehousePlanCorner, 'se');
  assert.deepEqual(new Set(state.warehouseHiddenFurnitureIds), new Set(['a', 'external']));
  view.toggleGroupFocus('empty'); assert.equal(state.warehouseFocusedGroupId, null);
  view.toggleGroupFocus('g1'); view.prepareGroupFocus(room, false);
  assert.equal(restored, 2);
  assert.deepEqual(new Set(state.warehouseHiddenFurnitureIds), new Set(['a', 'external']));
});

test('group bounds include all selected parts at their physical position and height only', () => {
  const objects = [
    {id: 'a', parts: [{center: [1, 1, 2], size: [2, 2, 1]}]},
    {id: 'b', parts: [{center: [4, 3, 5], size: [1, 2, 2]}]},
    {id: 'outside', parts: [{center: [20, 20, 20], size: [10, 10, 10]}]},
  ];
  assert.deepEqual(warehouseGroupBounds(objects, ['a', 'b']), {min: [0, 0, 1.5], max: [4.5, 4, 6]});
  assert.equal(warehouseGroupBounds(objects, []), null);
  assert.equal(warehouseGroupBounds(objects, ['missing']), null);
});
