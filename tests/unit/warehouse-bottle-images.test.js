import test from 'node:test';
import assert from 'node:assert/strict';
import {projectedWarehouseBottles} from '../../shared/warehouse-bottle-projection.js';
import {warehouse3DGeometry, furnitureFront, furnitureFootprint} from '../../public/js/domain/warehouse-3d-model.js';
import {createWarehouseBottleImages, warehouseBottleGeometry} from '../../public/js/ui/warehouse-bottle-images.js';

const tick = () => new Promise(resolve => setImmediate(resolve));

const part = (path = null) => ({center: [1, 0.3, 1], size: [0.12, 0.26, 0.12], cutoutPhotoPath: path});

function fixture() {
  const requests = [];
  class Geometry {
    constructor(...args) {this.args = args; this.disposed = 0;}

    dispose() {this.disposed++;}
  }
  class Material extends Geometry {}
  class TextureLoader {
    loadAsync(url) {return new Promise((resolve, reject) => requests.push({url, resolve, reject}));}
  }
  const THREE = {
    TextureLoader, PlaneGeometry: Geometry, LatheGeometry: Geometry, MeshBasicMaterial: Material,
    Vector2: class {constructor(x, y) {this.x = x; this.y = y;}},
    Vector3: class {}, SRGBColorSpace: 'srgb', DoubleSide: 2,
  };
  const mesh = (visible = true) => ({geometry: new Geometry(), material: {}, position: {y: 0.3}, rotation: {}, visible});

  const texture = (width = 120, height = 240) => ({image: {width, height}, disposed: 0, dispose() {this.disposed++;}});
  return {THREE, requests, mesh, texture};
}

test('warehouse projection retains the existing cover and prioritizes selected and retained cutouts over transparent image candidates', () => {
  const original = {path: 'images/a/original.jpg'};
  const cutout = {path: 'images/a/second.jpg', cutout: {selected: true, path: 'images/a/cutout.png',
    adjustment: {sourcePath: 'images/a/cutout.png', path: 'images/a/adjusted.png'}}};
  const bottles = projectedWarehouseBottles({bottlings: [{id: 'release', name: 'Release', bottles: [
    {id: 'a', photos: [original, cutout]},
    {id: 'b', photos: [{...cutout, cutout: {...cutout.cutout, selected: false}}]},
    {id: 'c', photos: []},
    {id: 'd', photos: [{path: 'images/d/opaque.jpg'}, {path: 'images/d/image.png'}, {path: 'images/d/image.webp'}]},
  ]}]});
  assert.equal(bottles[0].photoPath, original.path);
  assert.deepEqual(bottles[0].cutoutPhotoCandidates, [
    {path: cutout.cutout.adjustment.path, requireAlpha: false},
    {path: cutout.cutout.path, requireAlpha: false},
  ]);
  assert.deepEqual(bottles[1].cutoutPhotoCandidates, bottles[0].cutoutPhotoCandidates);
  assert.equal(bottles[1].photoPath, cutout.path);
  assert.deepEqual(bottles[2].cutoutPhotoCandidates, []);
  assert.deepEqual(bottles[3].cutoutPhotoCandidates, [
    {path: 'images/d/image.png', requireAlpha: true},
    {path: 'images/d/image.webp', requireAlpha: true},
  ]);
});

test('assigned bottles occupy several bounded rows in rotated open and glass compartments, never behind opaque fronts', () => {
  const bottles = Array.from({length: 35}, (_, i) => ({id: `b${i}`, volumeType: i === 0 ? 'sample' : 'standard', cutoutPhotoPath: `images/b${i}/cutout.png`}));
  const warehouse = {bottles, assignments: Object.fromEntries(bottles.map(b => [b.id, 's']))};
  for (const rotation of [0, 90, 180, 270]) {
    const furniture = {id: 'f', type: 'regal', x: 1, y: 1, width: 1.5, depth: 0.6, itemHeight: 0.5,
      rotation, elevation: 0.2, shelves: [{id: 's', capacity: 35}]};
    const footprint = furnitureFootprint(furniture);
    const room = {width: 4, height: 4, furniture: [furniture]};
    const parts = () => warehouse3DGeometry(room, warehouse).objects[0].parts.filter(p => p.role === 'bottle');
    const open = parts();
    assert.equal(open.length, 24);
    assert.equal(new Set(open.map(p => p.bottleId)).size, open.length);
    assert.equal(open[0].cutoutPhotoPath, bottles[0].cutoutPhotoPath);
    assert.ok(open[0].size[1] < open[1].size[1]);
    const {normal} = furnitureFront(furniture);
    assert.equal(new Set(open.map(p => (p.center[0] * normal[0] + p.center[2] * normal[1]).toFixed(5))).size, 3);
    for (const p of open) {
      assert.ok(p.center[0] - p.size[0] / 2 >= furniture.x);
      assert.ok(p.center[0] + p.size[0] / 2 <= furniture.x + footprint.width);
      assert.ok(p.center[2] - p.size[2] / 2 >= furniture.y);
      assert.ok(p.center[2] + p.size[2] / 2 <= furniture.y + footprint.depth);
      assert.ok(p.center[1] - p.size[1] / 2 >= furniture.elevation);
      assert.ok(p.center[1] + p.size[1] / 2 <= furniture.elevation + furniture.itemHeight);
    }
    furniture.shelves[0].front = 'glass';
    assert.equal(parts().length, 24);
    furniture.shelves[0].front = 'door';
    assert.equal(parts().length, 0);
    furniture.shelves[0].front = 'open';
    furniture.shelves[0].capacity = 0;
    assert.equal(parts().length, 0);
  }
});

test('small shelves display only fitting slots and never invent bottles', () => {
  const furniture = {id: 'f', type: 'regal', x: 0, y: 0, width: 0.25, depth: 0.18, itemHeight: 0.18,
    shelves: [{id: 's', capacity: 10}]};
  const room = {width: 2, height: 2, furniture: [furniture]};
  const bottles = Array.from({length: 10}, (_, i) => ({id: `b${i}`}));
  const warehouse = {bottles, assignments: Object.fromEntries(bottles.map(b => [b.id, 's']))};
  const parts = () => warehouse3DGeometry(room, warehouse).objects[0].parts.filter(p => p.role === 'bottle');
  assert.equal(parts().length, 1);
  assert.ok(parts()[0].size[1] < furniture.itemHeight);
  warehouse.assignments = {unknown: 's'};
  assert.equal(parts().length, 0);
});

test('fallback has a bottle silhouette rather than a box and fits its allocated dimensions', () => {
  const {THREE} = fixture();
  const geometry = warehouseBottleGeometry(THREE, [0.12, 0.26, 0.12]);
  const [profile, segments] = geometry.args;
  assert.equal(segments, 10);
  assert.equal(profile[0].x, 0);
  assert.equal(profile.at(-1).x, 0);
  assert.ok(profile.some(point => point.x > 0.04 && point.y < 0));
  assert.ok(profile.some(point => point.x < 0.02 && point.y > 0));
  assert.equal(Math.max(...profile.map(point => point.y)), 0.13);
  assert.equal(Math.min(...profile.map(point => point.y)), -0.13);
});

test('cutouts load progressively, reuse textures, preserve aspect and base, and retain fallback after errors', async () => {
  const {THREE, requests, mesh, texture} = fixture();
  const model = createWarehouseBottleImages(THREE);
  const first = mesh(), second = mesh(), missing = mesh(), hidden = mesh(false), unpictured = mesh();
  const firstGeo = first.geometry, missingGeo = missing.geometry;
  model.register(first, part('images/a/cutout.png'));
  model.register(second, part('images/a/cutout.png'));
  model.register(missing, part('images/b/missing.png'));
  model.register(hidden, part('images/c/cutout.png'));
  model.register(unpictured, part('https://example.invalid/photo.png'));
  let redraws = 0;
  model.loadVisible(() => redraws++);
  assert.deepEqual(requests.map(r => r.url), ['/images/a/cutout.png?variant=thumb', '/images/b/missing.png?variant=thumb']);
  const image = texture();
  requests[0].resolve(image);
  requests[1].reject(new Error('missing'));
  await tick();
  assert.equal(firstGeo.disposed, 1);
  assert.equal(first.material, second.material);
  assert.equal(first.material.args[0].map, image);
  assert.ok(first.material.args[0].alphaTest > 0);
  assert.equal(image.colorSpace, 'srgb');
  assert.deepEqual(first.geometry.args, [0.12, 0.24]);
  assert.ok(Math.abs(first.position.y - 0.29) < 1e-8);
  assert.equal(missing.geometry, missingGeo);
  assert.equal(model.hasImage(missing), false);
  assert.equal(model.hasImage(first), true);
  assert.equal(redraws, 1);
  model.faceCamera({getWorldDirection: () => ({x: -1, z: 0})});
  assert.equal(first.rotation.y, Math.PI / 2);
  hidden.visible = true;
  model.loadVisible(() => redraws++);
  assert.equal(requests.length, 3);
  const late = texture();
  model.dispose();
  requests[2].resolve(late);
  await tick();
  assert.equal(image.disposed, 1);
  assert.equal(first.material.disposed, 1);
  assert.equal(late.disposed, 1);
  assert.equal(redraws, 1);
  assert.equal(model.hasImage(hidden), false);
});

test('texture queue bounds the number of unique requests and pending loads', async () => {
  const {THREE, requests, mesh, texture} = fixture();
  const model = createWarehouseBottleImages(THREE);
  for (let i = 0; i < 55; i++) model.register(mesh(), part(`images/${i}/cutout.png`));
  model.loadVisible(() => {});
  assert.equal(requests.length, 2);
  const images = [];
  for (let i = 0; i < 48; i++) {
    assert.ok(requests.length <= i + 2);
    const image = texture();
    images.push(image);
    requests[i].resolve(image);
    await tick();
  }
  assert.equal(requests.length, 48);
  model.dispose();
  assert.ok(images.every(image => image.disposed === 1));
});


test('missing cutouts fall through to transparent images but opaque photos stay as geometry', async () => {
  const {THREE, requests, mesh, texture} = fixture();
  const model = createWarehouseBottleImages(THREE);
  const originalDocument = globalThis.document;
  globalThis.document = {
    createElement() {
      let image;
      return {width: 0, height: 0, getContext() {
        return {
          drawImage(source) {image = source;},
          getImageData(_x, _y, width, height) {
            const data = new Uint8ClampedArray(width * height * 4).fill(255);
            if (image.transparent) for (let i = 3; i < data.length / 2; i += 4) data[i] = 0;
            return {data};
          },
        };
      }};
    },
  };
  try {
    const first = mesh(), second = mesh();
    const missing = {path: 'images/a/missing.png', requireAlpha: false};
    const opaque = {path: 'images/a/opaque.png', requireAlpha: true};
    const transparent = {path: 'images/a/transparent.png', requireAlpha: true};
    model.register(first, {...part(), cutoutPhotoCandidates: [missing, opaque, transparent]});
    model.register(second, {...part(), cutoutPhotoCandidates: [opaque]});
    model.loadVisible(() => {});
    assert.equal(requests.length, 2);
    requests[0].reject(new Error('missing'));
    const opaqueTexture = texture();
    requests[1].resolve(opaqueTexture);
    await tick();
    assert.equal(opaqueTexture.disposed, 1);
    assert.equal(requests.length, 3);
    assert.equal(requests[2].url, '/images/a/transparent.png?variant=thumb');
    const cutout = texture();
    cutout.image.transparent = true;
    requests[2].resolve(cutout);
    await tick();
    assert.equal(model.hasImage(first), true);
    assert.equal(model.hasImage(second), false);
  } finally {
    model.dispose();
    if (originalDocument === undefined) delete globalThis.document;
    else globalThis.document = originalDocument;
  }
});

test('all twelve available images load rather than stopping after the first two requests', async () => {
  const {THREE, requests, mesh, texture} = fixture();
  const model = createWarehouseBottleImages(THREE);
  const meshes = Array.from({length: 12}, () => mesh());
  for (const [i, bottle] of meshes.entries()) model.register(bottle, {
    ...part(), cutoutPhotoCandidates: [{path: `images/${i}/cutout.png`, requireAlpha: false}],
  });
  model.loadVisible(() => {});
  for (let i = 0; i < 12; i++) {
    requests[i].resolve(texture());
    await tick();
  }
  assert.equal(requests.length, 12);
  assert.ok(meshes.every(bottle => model.hasImage(bottle)));
  model.dispose();
});
