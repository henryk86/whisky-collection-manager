import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createWarehouseFullscreen} from '../../public/js/ui/warehouse-fullscreen.js';

// Model the Fullscreen API and its asynchronous events independently of WebGL.
function fixture(nativeEnabled) {
  const doc = new EventTarget();
  const createNode = () => Object.assign(new EventTarget(), {
    isConnected: true, parentElement: null, children: [],
    classList: {toggle() {}, remove() {}}, setAttribute() {}, querySelector: () => null,
  });
  const root = createNode();
  Object.assign(doc, {documentElement: root, fullscreenEnabled: nativeEnabled, fullscreenElement: null, querySelector: () => null});
  let requests = 0, exits = 0;
  root.requestFullscreen = async () => {requests++; doc.fullscreenElement = root; doc.dispatchEvent(new Event('fullscreenchange'));};
  doc.exitFullscreen = async () => {exits++; doc.fullscreenElement = null; doc.dispatchEvent(new Event('fullscreenchange'));};
  const controller = createWarehouseFullscreen(doc);
  const room = () => {
    const viewport = createNode(), button = createNode();
    viewport.querySelector = selector => selector === '[data-camera-fullscreen]' ? button : null;
    return {viewport, button};
  };
  return {doc, root, controller, room, counts: () => [requests, exits]};
}

test('native fullscreen survives same-room binding, but leaves when switching rooms', async () => {
  const f = fixture(true), first = f.room(), second = f.room();
  f.controller.bind(first.viewport, 'room1');
  first.button.dispatchEvent(new Event('click')); await Promise.resolve();
  assert.equal(f.doc.fullscreenElement, f.root);
  f.controller.bind(second.viewport, 'room1');
  assert.deepEqual(f.counts(), [1, 0]);
  first.button.dispatchEvent(new Event('click'));
  assert.deepEqual(f.counts(), [1, 0]);
  f.controller.bind(first.viewport, 'room2');
  assert.equal(f.doc.fullscreenElement, null);
  assert.deepEqual(f.counts(), [1, 1]);
  f.controller.bind(null);
});

test('closing a pending native request releases fullscreen when the request eventually succeeds', async () => {
  const f = fixture(true), first = f.room();
  let finish;
  f.root.requestFullscreen = () => new Promise(resolve => {finish = () => {f.doc.fullscreenElement = f.root; resolve();};});
  f.controller.bind(first.viewport, 'room');
  first.button.dispatchEvent(new Event('click'));
  f.controller.bind(null);
  finish(); await Promise.resolve();
  assert.equal(f.doc.fullscreenElement, null);
  assert.deepEqual(f.counts(), [0, 1]);
});

test('browser-initiated fullscreen exit clears ownership before subsequent toggles', async () => {
  const f = fixture(true), first = f.room();
  f.controller.bind(first.viewport, 'room');
  first.button.dispatchEvent(new Event('click')); await Promise.resolve();
  f.doc.fullscreenElement = null;
  f.doc.dispatchEvent(new Event('fullscreenchange'));
  first.button.dispatchEvent(new Event('click')); await Promise.resolve();
  assert.deepEqual(f.counts(), [2, 0]);
  f.controller.bind(null);
});

test('unavailable or rejected native fullscreen falls back without exiting unrelated fullscreen', async () => {
  const f = fixture(false), first = f.room();
  f.controller.bind(first.viewport, 'room');
  first.button.dispatchEvent(new Event('click'));
  f.controller.close();
  assert.deepEqual(f.counts(), [0, 0]);
  f.doc.fullscreenEnabled = true;
  f.root.requestFullscreen = async () => {throw new Error('denied');};
  first.button.dispatchEvent(new Event('click')); await Promise.resolve(); await Promise.resolve();
  f.controller.close();
  assert.deepEqual(f.counts(), [0, 0]);
  f.doc.fullscreenElement = {};
  first.button.dispatchEvent(new Event('click'));
  f.controller.bind(null);
  assert.ok(f.doc.fullscreenElement);
  assert.deepEqual(f.counts(), [0, 0]);
});

test('binding an unavailable or detached viewport does not mount fullscreen controls', () => {
  const f = fixture(false), first = f.room();
  f.controller.bind(first.viewport, 'room');
  first.button.dispatchEvent(new Event('click'));
  f.controller.bind({isConnected: true}, 'room');
  f.controller.bind({isConnected: false}, 'room');
  f.controller.bind(null);
  assert.deepEqual(f.counts(), [0, 0]);
});
