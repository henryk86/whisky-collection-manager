import {test} from 'node:test';
import assert from 'node:assert/strict';
import {freeCameraDirection, moveFreeCamera, createWarehouseFreeCamera} from '../../public/js/ui/warehouse-free-camera.js';
import {warehouseBottlePriority, warehouseBottleOccluded} from '../../public/js/ui/warehouse-bottle-images.js';

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, `${a} != ${b}`);

test('free view rotates independently and supports horizontal and vertical translation', () => {
  const position = [2, 1.5, 3];
  const [x, y, z] = freeCameraDirection(Math.PI / 2, Math.PI / 4);
  near(x, Math.SQRT1_2); near(y, Math.SQRT1_2); near(z, 0);
  const forward = moveFreeCamera(position, Math.PI / 2, new Set(['forward']), 1);
  near(forward[0], 3); near(forward[1], 1.5); near(forward[2], 3);
  assert.deepEqual(moveFreeCamera(position, 0, new Set(['up']), 1), [2, 2.5, 3]);
  assert.deepEqual(moveFreeCamera(position, 0, new Set(['left']), 1), [1, 1.5, 3]);
  const diagonal = moveFreeCamera(position, 0, new Set(['forward', 'right', 'up']), 1);
  near(Math.hypot(...diagonal.map((v, i) => v - position[i])), 1);
  assert.deepEqual(position, [2, 1.5, 3]);
});

test('perspective texture priority uses depth and only occluders between bottle and camera', () => {
  const part = {center: [0, 0, 0], size: [0.1, 0.3, 0.1]};
  const bounds = {min: [-1, -1, 2], max: [1, 1, 3]};
  assert.equal(warehouseBottleOccluded(part, [0, 0, 1], [bounds], [0, 0, 1]), false);
  assert.equal(warehouseBottleOccluded(part, [0, 0, 1], [bounds], [0, 0, 4]), true);
  class Vector3 {
    project(camera) {return {x: 0, y: 0, z: (camera.far + camera.near - 2 * camera.far * camera.near / camera.depth) / (camera.far - camera.near)};}
  }
  const camera = {isPerspectiveCamera: true, fov: 60, zoom: 1, near: 0.025, far: 1000, depth: 1};
  const rank = () => warehouseBottlePriority({Vector3}, part, camera, 800, false, false);
  const close = rank(); camera.depth = 4;
  near(close.pixels / rank().pixels, 4);
  camera.depth = -1; assert.equal(rank(), null);
});

test('free navigation scopes keyboard input, retains pose and cancels animation on disposal', () => {
  const previous = Object.fromEntries(['window', 'document', 'requestAnimationFrame', 'cancelAnimationFrame'].map(k => [k, globalThis[k]]));
  const frames = new Map(); let counter = 0;
  globalThis.window = new EventTarget(); globalThis.document = new EventTarget();
  globalThis.requestAnimationFrame = cb => {frames.set(++counter, cb); return counter;};
  globalThis.cancelAnimationFrame = id => frames.delete(id);
  class Vector3 {
    constructor(x, y, z) {this.set(x, y, z);}

    set(x, y, z) {Object.assign(this, {x, y, z});}
  }
  const canvas = new EventTarget();
  const camera = {position: new Vector3(0, 0, 0), lookAt() {}, updateProjectionMatrix() {}};
  const nav = createWarehouseFreeCamera({Vector3}, camera, canvas, null, () => {});
  const press = (type, code) => canvas.dispatchEvent(Object.assign(new Event(type, {cancelable: true}), {code}));

  const frame = timestamp => {const [id, cb] = frames.entries().next().value; frames.delete(id); cb(timestamp);};
  try {
    press('keydown', 'KeyW'); assert.equal(frames.size, 0);
    nav.activate({position: [2, 1.5, 3], yaw: 0, pitch: 0, zoom: 1});
    press('keydown', 'KeyW'); frame(100); frame(150);
    assert.ok(nav.pose().position[2] < 3);
    press('keyup', 'KeyW'); frame(200); assert.equal(frames.size, 0);
    press('keydown', 'KeyE'); frame(250); frame(300);
    assert.ok(nav.pose().position[1] > 1.5);
    nav.dispose(); assert.equal(frames.size, 0);
    press('keydown', 'KeyW'); assert.equal(frames.size, 0);
  } finally {
    nav.dispose();
    for (const [k, value] of Object.entries(previous)) {if (value === undefined) delete globalThis[k]; else globalThis[k] = value;}
  }
});
