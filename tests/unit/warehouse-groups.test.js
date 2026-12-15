import test from 'node:test';
import assert from 'node:assert/strict';
import {createWarehouseFurnitureSelection} from '../../public/js/views/warehouse-furniture-selection-controller.js';
import {groupCameraDirection} from '../../public/js/domain/warehouse-3d-model.js';
import {frameWarehouseCamera, warehouseGroupBounds} from '../../public/js/ui/warehouse-three-scene.js';

test('group visibility is batched, focus switches keep the original snapshot, and leaving restores it', () => {
  const room = {id: 'room', groups: [{id: 'g1'}, {id: 'g2'}, {id: 'empty'}], furniture: [{id: 'a', groupId: 'g1'}, {id: 'b', groupId: 'g1'}, {id: 'c', groupId: 'g2'}, {id: 'd'}]};
  const state = {warehouseHiddenFurnitureIds: ['a', 'external'], warehousePlanZoom: 150, warehousePlanCorner: 'se'};
  const updates = [], frames = [];
  let restored = 0;
  const view = createWarehouseFurnitureSelection({state, currentRoom: () => room, setSceneVisibilities: changes => updates.push(changes), focusGroup: (ids, zoom, corner) => frames.push([ids, zoom, corner]), clearGroupFocus: () => {restored++;}});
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
  assert.equal(state.warehouseGroupManualCorner, false);
  for (const corner of ['se', 'sw', 'nw', 'ne']) {
    assert.equal(view.selectCameraCorner(corner), true, 'including the already selected corner');
    assert.equal(state.warehouseGroupManualCorner, true);
    assert.equal(state.warehousePlanCorner, corner);
    assert.equal(state.warehouseFocusedGroupId, 'g1');
    assert.deepEqual(new Set(state.warehouseHiddenFurnitureIds), new Set(['c', 'd', 'external']));
    view.prepareGroupFocus(room, true);
    assert.equal(state.warehouseGroupManualCorner, true, 'retained across rendering');
  }
  assert.equal(view.selectCameraCorner('invalid'), false);
  assert.equal(state.warehousePlanCorner, 'ne');
  view.toggleGroupFocus('g2');
  assert.equal(state.warehouseGroupManualCorner, false, 'new group uses its automatic front');
  assert.equal(restored, 0);
  assert.deepEqual(frames, [[['a', 'b'], 150, 'se'], [['c'], 150, 'se']]);
  assert.deepEqual(new Set(state.warehouseHiddenFurnitureIds), new Set(['a', 'b', 'd', 'external']));
  state.warehousePlanZoom = 200; view.selectCameraCorner('nw');
  view.endGroupFocus();
  assert.equal(restored, 1);
  assert.equal(state.warehouseFocusedGroupId, null);
  assert.equal(state.warehouseGroupManualCorner, false);
  assert.equal(state.warehousePlanZoom, 150); assert.equal(state.warehousePlanCorner, 'se');
  assert.deepEqual(new Set(state.warehouseHiddenFurnitureIds), new Set(['a', 'external']));
  view.toggleGroupFocus('empty'); assert.equal(state.warehouseFocusedGroupId, null);
  assert.equal(view.selectCameraCorner('se'), true);
  assert.equal(state.warehouseGroupManualCorner, false, 'normal overview has no override');
  view.toggleGroupFocus('g1');
  assert.equal(state.warehouseGroupManualCorner, false);
  view.selectCameraCorner('sw'); view.prepareGroupFocus(room, false);
  assert.equal(state.warehouseGroupManualCorner, false);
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


test('group camera faces each physical front, independent of the selected room corner', () => {
  for (const [rotation, expected] of [[0, [0, 1]], [90, [-1, 0]], [180, [0, -1]], [270, [1, 0]]]) {
    for (const corner of ['nw', 'ne', 'se', 'sw']) {
      assert.deepEqual(groupCameraDirection([{rotation}, {rotation}], corner), expected);
    }
  }
  assert.deepEqual(groupCameraDirection([{}]), [0, 1]);
  assert.equal(groupCameraDirection([]), null);
});

test('mixed group fronts choose a common direction and favour the majority when fronts oppose', () => {
  const diagonal = groupCameraDirection([{rotation: 0}, {rotation: 90}], 'ne');
  assert.ok(Math.abs(diagonal[0] + Math.SQRT1_2) < 1e-10);
  assert.ok(Math.abs(diagonal[1] - Math.SQRT1_2) < 1e-10);
  const weighted = groupCameraDirection([{rotation: 0}, {rotation: 0}, {rotation: 90}]);
  assert.ok(weighted[0] < 0 && weighted[1] > 0);
  assert.ok(Math.abs(weighted[1] / -weighted[0] - 2) < 1e-10);
  assert.deepEqual(groupCameraDirection([{rotation: 0}, {rotation: 180}, {rotation: 180}], 'se'), [0, -1]);
  const opposing = [{rotation: 90}, {rotation: 270}];
  assert.deepEqual(groupCameraDirection(opposing, 'nw'), [-1, 0]);
  assert.deepEqual(groupCameraDirection(opposing, 'se'), [1, 0]);
  assert.deepEqual(groupCameraDirection([...opposing].reverse(), 'se'), [1, 0]);
});

test('group projection uses the front direction at centre height and fits the entire group', async () => {
  const THREE = await import('three');
  const bounds = {min: [0.2, 0.1, 1], max: [5.7, 2.4, 2.5]};
  for (const furniture of [[{rotation: 0}], [{rotation: 90}], [{rotation: 180}], [{rotation: 270}], [{rotation: 0}, {rotation: 90}]]) {
    const direction = groupCameraDirection(furniture, 'ne');
    for (const aspect of [0.6, 1.8]) {
      const camera = new THREE.OrthographicCamera();
      const centre = frameWarehouseCamera(THREE, camera, 6, 5, 2.5, 'ne', aspect, 100, bounds, direction);
      assert.equal(camera.position.y, centre.y);
      assert.ok(camera.position.clone().sub(centre).normalize().distanceTo(new THREE.Vector3(direction[0], 0, direction[1])) < 1e-10);
      for (const x of [bounds.min[0], bounds.max[0]]) for (const y of [bounds.min[1], bounds.max[1]]) for (const z of [bounds.min[2], bounds.max[2]]) {
        const projected = new THREE.Vector3(x, y, z).project(camera);
        assert.ok([projected.x, projected.y, projected.z].every(value => Math.abs(value) <= 1), 'group fits the frustum');
      }
      const overview = frameWarehouseCamera(THREE, camera, 6, 5, 2.5, 'ne', aspect);
      assert.ok(camera.position.y > overview.y, 'ordinary room overview remains elevated');
      assert.ok(camera.position.x > overview.x && camera.position.z < overview.z);
    }
  }
});


test('manual corner projection frames the same group instead of the automatic front or entire room', async () => {
  const THREE = await import('three');
  const bounds = {min: [0.2, 0.1, 1], max: [5.7, 2.4, 2.5]};
  for (const [corner, sx, sz] of [['nw', -1, -1], ['ne', 1, -1], ['se', 1, 1], ['sw', -1, 1]]) {
    const camera = new THREE.OrthographicCamera();
    for (const aspect of [0.6, 1.8]) {
      const target = frameWarehouseCamera(THREE, camera, 8, 7, 3, corner, aspect, 100, bounds);
      assert.deepEqual(target.toArray(), bounds.min.map((value, axis) => (value + bounds.max[axis]) / 2));
      assert.equal(Math.sign(camera.position.x - target.x), sx);
      assert.equal(Math.sign(camera.position.z - target.z), sz);
      assert.ok(camera.position.y > target.y);
      for (const x of [bounds.min[0], bounds.max[0]]) for (const y of [bounds.min[1], bounds.max[1]]) for (const z of [bounds.min[2], bounds.max[2]]) {
        const projected = new THREE.Vector3(x, y, z).project(camera);
        assert.ok([projected.x, projected.y, projected.z].every(value => Math.abs(value) <= 1), 'group fits the corner view');
      }
    }
  }
});
