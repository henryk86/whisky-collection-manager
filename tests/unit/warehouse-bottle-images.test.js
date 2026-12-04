import test from 'node:test';
import assert from 'node:assert/strict';
import {estimateWarehouseBottleSize, packWarehouseBottles, WAREHOUSE_BOTTLE_PADDING} from '../../public/js/domain/warehouse-bottle-shape.js';
import {warehouseBottleSilhouette} from '../../shared/warehouse-bottle-contour.js';
import {projectedWarehouseBottles} from '../../shared/warehouse-bottle-projection.js';
import {warehouse3DGeometry, furnitureFront, furnitureFootprint} from '../../public/js/domain/warehouse-3d-model.js';
import {createWarehouseBottleImages, warehouseBottleGeometry, warehouseBottlePriority, warehouseTextureSide} from '../../public/js/ui/warehouse-bottle-images.js';

const tick = () => new Promise(resolve => setImmediate(resolve));

const part = (path = null) => ({center: [1, 0.3, 1], size: [0.12, 0.26, 0.12], cutoutPhotoPath: path});

// Minimal canvas double with real alpha coordinates and crop/resize mapping.
const originalDocument = globalThis.document;
test.beforeEach(() => {
  globalThis.document = {
    createElement() {
      const canvas = {width: 0, height: 0, alphaAt: () => 0};
      canvas.getContext = () => ({
        drawImage(source, ...args) {
          const [sx, sy, sw, sh, dx, dy, dw, dh] = args.length === 4 ? [0, 0, source.width, source.height, ...args] : args;
          canvas.alphaAt = (x, y) => x < dx || y < dy || x >= dx + dw || y >= dy + dh ? 0 :
            (source.alphaAt?.(Math.floor(sx + (x - dx + 0.5) * sw / dw), Math.floor(sy + (y - dy + 0.5) * sh / dh)) ?? 255);
        },
        getImageData(x, y, width, height) {
          const data = new Uint8ClampedArray(width * height * 4);
          for (let row = 0; row < height; row++) for (let col = 0; col < width; col++) {
            data[(row * width + col) * 4 + 3] = canvas.alphaAt(x + col, y + row);
          }
          return {data};
        },
      });
      return canvas;
    },
  };
});
test.afterEach(() => {
  if (originalDocument === undefined) delete globalThis.document;
  else globalThis.document = originalDocument;
});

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
  const mesh = (visible = true) => ({geometry: new Geometry(), material: {}, position: {y: 0.3}, rotation: {}, visible,
    scale: {x: 0.1, y: 0.26, z: 0.1, set(x, y, z) {Object.assign(this, {x, y, z});},
      clone() {return {x: this.x, y: this.y, z: this.z};}, copy(value) {this.set(value.x, value.y, value.z);}}});

  const texture = (width = 120, height = 240, alphaAt = () => 255) => ({image: {width, height, alphaAt}, disposed: 0, dispose() {this.disposed++;}});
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
    assert.equal(open.length, 35);
    assert.equal(new Set(open.map(p => p.bottleId)).size, open.length);
    assert.equal(open[0].cutoutPhotoPath, bottles[0].cutoutPhotoPath);
    assert.ok(open[0].size[1] < open[1].size[1]);
    const {normal} = furnitureFront(furniture);
    assert.ok(new Set(open.map(p => (p.center[0] * normal[0] + p.center[2] * normal[1]).toFixed(5))).size > 1);
    for (const p of open) {
      assert.ok(p.center[0] - p.size[0] / 2 >= furniture.x);
      assert.ok(p.center[0] + p.size[0] / 2 <= furniture.x + footprint.width);
      assert.ok(p.center[2] - p.size[2] / 2 >= furniture.y);
      assert.ok(p.center[2] + p.size[2] / 2 <= furniture.y + footprint.depth);
      assert.ok(p.center[1] - p.size[1] / 2 >= furniture.elevation);
      assert.ok(p.center[1] + p.size[1] / 2 <= furniture.elevation + furniture.itemHeight);
    }
    furniture.shelves[0].front = 'glass';
    assert.equal(parts().length, 35);
    furniture.shelves[0].front = 'door';
    assert.equal(parts().length, 0);
    furniture.shelves[0].front = 'open';
    furniture.shelves[0].capacity = 0;
    assert.equal(parts().length, 0);
  }
});

// Synthetic silhouettes with a neck and cylindrical body, independently of image resolution.
function shape(width, height, margin = 0, scale = 1) {
  const w = (width + margin * 2) * scale, h = (height + margin * 2) * scale;
  const pixels = new Uint8ClampedArray(w * h * 4);
  for (let y = margin * scale; y < (margin + height) * scale; y++) {
    const span = (y < (margin + height * 0.25) * scale ? width / 2 : width) * scale;
    for (let x = (w - span) / 2; x < (w + span) / 2; x++) pixels[(y * w + x) * 4 + 3] = 255;
  }
  return warehouseBottleSilhouette(pixels, w, h);
}

test('silhouette dimensions are independent of transparent margins and pixel resolution', () => {
  const broad = shape(80, 200);
  const narrow = shape(48, 200);
  const size = estimateWarehouseBottleSize({volumeMl: 700}, broad);
  const slim = estimateWarehouseBottleSize({volumeMl: 700}, narrow);
  for (const other of [shape(80, 200, 30), shape(80, 200, 10, 2)]) {
    const dimensions = estimateWarehouseBottleSize({volumeMl: 700}, other);
    for (const key of ['width', 'height', 'depth']) assert.ok(Math.abs(dimensions[key] - size[key]) < 1e-10);
  }
  assert.ok(slim.width < size.width && slim.height > size.height);
  assert.ok(Math.abs(size.width / size.height - 0.4) < 1e-10);
  assert.ok(Math.abs(slim.width / slim.height - 0.24) < 1e-10);
  assert.ok(Math.abs(estimateWarehouseBottleSize({volumeMl: 87.5}, broad).height - size.height / 2) < 1e-10);
});

test('variable bottle rows retain dimensions, 5 mm padding per side and physical shelf bounds', () => {
  const bottles = Array.from({length: 80}, (_, i) => ({id: `b${i}`, volumeMl: 700}));
  const warehouse = {bottles, assignments: Object.fromEntries(bottles.map(b => [b.id, 's']))};
  const original = structuredClone(warehouse);
  const broad = shape(80, 200), narrow = shape(48, 200);
  const contours = silhouette => new Map(bottles.map(b => [b.id, silhouette]));
  for (const rotation of [0, 90, 180, 270]) {
    const furniture = {id: 'f', type: 'regal', x: 1, y: 1, width: 0.65, depth: 0.36, itemHeight: 0.5,
      rotation, shelves: [{id: 's', capacity: 80}]};
    const room = {width: 4, height: 4, furniture: [furniture]};
    const parts = silhouette => warehouse3DGeometry(room, warehouse, null, contours(silhouette)).objects[0].parts.filter(p => p.role === 'bottle');
    const wide = parts(broad), slim = parts(narrow);
    assert.ok(slim.length > wide.length);
    for (const group of [wide, slim]) {
      assert.equal(new Set(group.map(p => p.bottleId)).size, group.length);
      const a = group[0], b = group[1];
      assert.ok(Math.abs(Math.hypot(a.center[0] - b.center[0], a.center[2] - b.center[2]) - a.size[0] - 2 * WAREHOUSE_BOTTLE_PADDING) < 1e-9);
      for (const [i, a] of group.entries()) for (const b of group.slice(i + 1)) {
        assert.ok(Math.abs(a.center[0] - b.center[0]) + 1e-9 >= (a.size[0] + b.size[0]) / 2 + 2 * WAREHOUSE_BOTTLE_PADDING ||
          Math.abs(a.center[2] - b.center[2]) + 1e-9 >= (a.size[2] + b.size[2]) / 2 + 2 * WAREHOUSE_BOTTLE_PADDING);
      }
    }
  }
  assert.deepEqual(warehouse, original);
});

test('mixed rows use the actual individual width and depth with fixed padding', () => {
  const entries = [{bottle: {id: 'wide'}, size: {width: 0.1, height: 0.23, depth: 0.1}},
    {bottle: {id: 'slim'}, size: {width: 0.08, height: 0.32, depth: 0.08}}];
  const [a, b] = packWarehouseBottles(entries, 0.25, 0.3, 0.5);
  assert.ok(Math.abs(b.along - a.along - 0.1) < 1e-9);
  assert.equal(a.height, 0.23);
  assert.equal(b.height, 0.32);
  const [short] = packWarehouseBottles(entries.slice(1), 0.25, 0.3, 0.16);
  assert.equal(short.height, 0.16);
  assert.equal(short.width, 0.04);
  assert.equal(short.depth, 0.04);
});

test('narrow cutouts retain their aspect ratio at full height', async () => {
  const {THREE, requests, mesh, texture} = fixture();
  const model = createWarehouseBottleImages(THREE);
  const picture = mesh();
  model.register(picture, part('images/a/cutout.png'));
  model.loadVisible(() => {});
  requests[0].resolve(texture(60, 240));
  await tick();
  assert.deepEqual(picture.geometry.args, [0.065, 0.26]);
  assert.equal(picture.position.y, 0.3);
  assert.deepEqual([picture.scale.x, picture.scale.y, picture.scale.z], [1, 1, 1]);
  model.dispose();
  assert.deepEqual([picture.scale.x, picture.scale.y, picture.scale.z], [0.1, 0.26, 0.1]);
});

test('transparent margins are cropped without changing the visible aspect, base or source', async () => {
  const {THREE, requests, mesh, texture} = fixture();
  const model = createWarehouseBottleImages(THREE);
  const padded = mesh(), tight = mesh();
  model.register(padded, part('images/a/padded.png'));
  model.register(tight, part('images/a/tight.png'));
  model.loadVisible(() => {});
  const image = texture(240, 240, (x, y) => x >= 48 && x < 108 && y >= 24 && y < 224 ? 255 : 10);
  const source = image.image;
  requests[0].resolve(image);
  requests[1].resolve(texture(60, 200));
  await tick();
  assert.deepEqual([image.image.width, image.image.height], [60, 200]);
  assert.notEqual(image.image, source);
  assert.deepEqual([source.width, source.height], [240, 240]);
  assert.deepEqual(padded.geometry.args, tight.geometry.args);
  assert.deepEqual(padded.geometry.args, [0.078, 0.26]);
  assert.equal(padded.position.y, 0.3);
  model.dispose();
});

test('wide silhouettes scale proportionally and remain grounded, empty textures fall back', async () => {
  const {THREE, requests, mesh, texture} = fixture();
  const model = createWarehouseBottleImages(THREE);
  const wide = mesh(), empty = mesh();
  model.register(wide, part('images/a/wide.png'));
  model.register(empty, part('images/a/empty.png'));
  model.loadVisible(() => {});
  requests[0].resolve(texture(240, 240, (x, y) => x >= 24 && x < 144 && y >= 20 && y < 220 ? 255 : 0));
  const blank = texture(240, 240, () => 0);
  requests[1].resolve(blank);
  await tick();
  const [width, height] = wide.geometry.args;
  assert.ok(Math.abs(width - 0.12) < 1e-9);
  assert.ok(Math.abs(height - 0.2) < 1e-9);
  assert.ok(Math.abs(width / height - 0.6) < 1e-9);
  assert.ok(Math.abs(wide.position.y - height / 2 - (0.3 - 0.13)) < 1e-9);
  assert.equal(model.hasImage(empty), false);
  assert.equal(blank.disposed, 1);
  model.dispose();
});

test('short shelf scales a padded bottle proportionally and keeps its base on the board', async () => {
  const warehouse = {bottles: [{id: 'b', cutoutPhotoPath: 'images/a/cutout.png'}], assignments: {b: 's'}};
  const {THREE, requests, mesh, texture} = fixture();
  const model = createWarehouseBottleImages(THREE);
  const slots = [0.5, 0.18].map(itemHeight => {
    const furniture = {id: 'f', type: 'regal', x: 1, y: 1, width: 0.65, depth: 0.33, itemHeight,
      shelves: [{id: 's', capacity: 1}]};
    const room = {width: 4, height: 4, furniture: [furniture]};
    return warehouse3DGeometry(room, warehouse, null, new Map([['b', shape(60, 200)]])).objects[0].parts.find(p => p.role === 'bottle');
  });
  const pictures = slots.map(slot => {
    const picture = mesh();
    model.register(picture, slot);
    return picture;
  });
  model.loadVisible(() => {});
  requests[0].resolve(texture(240, 240, (x, y) => x >= 60 && x < 120 && y >= 20 && y < 220 ? 255 : 0));
  await tick();
  const [normal, short] = pictures.map(picture => picture.geometry.args);
  assert.ok(Math.abs(normal[1] - slots[0].size[1]) < 1e-9);
  assert.ok(short[1] < normal[1]);
  assert.equal(short[1], slots[1].size[1]);
  assert.ok(Math.abs(short[0] / short[1] - normal[0] / normal[1]) < 1e-9);
  for (const [i, picture] of pictures.entries()) {
    const slot = slots[i];
    const bottom = slot.center[1] - slot.size[1] / 2;
    assert.ok(Math.abs(picture.position.y - picture.geometry.args[1] / 2 - bottom) < 1e-9);
    assert.ok(picture.position.y + picture.geometry.args[1] / 2 <= bottom + slot.size[1] + 1e-9);
  }
  model.dispose();
});

test('small shelves display only fitting slots and never invent bottles', () => {
  const furniture = {id: 'f', type: 'regal', x: 0, y: 0, width: 0.25, depth: 0.18, itemHeight: 0.18,
    shelves: [{id: 's', capacity: 10}]};
  const room = {width: 2, height: 2, furniture: [furniture]};
  const bottles = Array.from({length: 10}, (_, i) => ({id: `b${i}`}));
  const warehouse = {bottles, assignments: Object.fromEntries(bottles.map(b => [b.id, 's']))};
  const parts = () => warehouse3DGeometry(room, warehouse).objects[0].parts.filter(p => p.role === 'bottle');
  assert.equal(parts().length, 8);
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

test('cutouts load progressively, reuse textures, preserve height and base, and retain fallback after errors', async () => {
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
  assert.equal(firstGeo.disposed, 0, 'fallback geometry must remain available for eviction');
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
  const picturedMaterial = first.material;
  model.dispose();
  requests[2].resolve(late);
  await tick();
  assert.equal(image.disposed, 1);
  assert.equal(picturedMaterial.disposed, 1);
  assert.equal(first.geometry, firstGeo);
  assert.equal(late.disposed, 1);
  assert.equal(redraws, 1);
  assert.equal(model.hasImage(hidden), false);
});

test('texture queue bounds the number of unique requests and pending loads', async () => {
  const {THREE, requests, mesh, texture} = fixture();
  const model = createWarehouseBottleImages(THREE, {limit: 48, dynamic: false});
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
    const cutout = texture(120, 240, (x, y) => y < 120 ? 0 : 255);
    requests[2].resolve(cutout);
    await tick();
    assert.equal(model.hasImage(first), true);
    assert.equal(model.hasImage(second), false);
  } finally {
    model.dispose();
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

test('camera changes evict no-longer-relevant textures and reload the new view without changing bottle positions', async () => {
  const {THREE, requests, mesh, texture} = fixture();
  const model = createWarehouseBottleImages(THREE, {limit: 24, side: 256});
  const bottles = Array.from({length: 48}, (_, i) => ({...mesh(), index: i}));
  const fallback = bottles.map(bottle => bottle.geometry);
  for (const [i, bottle] of bottles.entries()) model.register(bottle, part(`images/${i}/cutout.png`));
  let start = 0;
  const rank = ({mesh: bottle}) => bottle.index >= start && bottle.index < start + 24 ? {score: 100 - bottle.index, pixels: 200} : null;
  model.loadVisible(() => {}, rank);
  const images = [];
  for (let i = 0; i < 24; i++) {
    const image = texture();
    images.push(image);
    requests[i].resolve(image);
    await tick();
  }
  assert.ok(bottles.slice(0, 24).every(bottle => model.hasImage(bottle)));
  assert.ok(bottles.slice(24).every(bottle => !model.hasImage(bottle)));
  start = 24;
  model.loadVisible(() => {}, rank);
  assert.equal(requests.length, 26);
  for (let i = 24; i < 48; i++) {
    requests[i].resolve(texture());
    await tick();
  }
  assert.ok(bottles.slice(0, 24).every((bottle, i) => !model.hasImage(bottle) && bottle.geometry === fallback[i] && bottle.position.y === 0.3));
  assert.ok(bottles.slice(24).every(bottle => model.hasImage(bottle)));
  assert.ok(images.every(image => image.disposed === 1));
  assert.ok(fallback.every(geometry => geometry.disposed === 0));
  model.dispose();
});

test('camera movement suspends obsolete queue work; late requests do not display outside the new view', async () => {
  const {THREE, requests, mesh, texture} = fixture();
  const model = createWarehouseBottleImages(THREE, {limit: 24});
  const bottles = Array.from({length: 6}, (_, i) => ({...mesh(), index: i}));
  bottles.forEach((bottle, i) => model.register(bottle, part(`images/${i}/cutout.png`)));
  model.loadVisible(() => {}, ({mesh: bottle}) => bottle.index < 3 ? {score: 1, pixels: 200} : null);
  assert.equal(requests.length, 2);
  model.pause();
  requests[0].resolve(texture());
  requests[1].resolve(texture());
  await tick();
  assert.equal(requests.length, 2);
  assert.ok(bottles.every(bottle => !model.hasImage(bottle)));
  model.loadVisible(() => {}, ({mesh: bottle}) => bottle.index >= 3 ? {score: 1, pixels: 200} : null);
  assert.deepEqual(requests.slice(2).map(request => request.url), ['/images/3/cutout.png?variant=thumb', '/images/4/cutout.png?variant=thumb']);
  for (let i = 2; i < 5; i++) {requests[i].resolve(texture()); await tick();}
  assert.ok(bottles.slice(3).every(bottle => model.hasImage(bottle)));
  assert.ok(bottles.slice(0, 3).every(bottle => !model.hasImage(bottle)));
  model.dispose();
});

test('failed image candidates do not reduce the available texture count', async () => {
  const {THREE, requests, mesh, texture} = fixture();
  const model = createWarehouseBottleImages(THREE, {limit: 24, dynamic: false});
  const bottles = Array.from({length: 30}, () => mesh());
  bottles.forEach((bottle, i) => model.register(bottle, part(`images/${i}/cutout.png`)));
  model.loadVisible(() => {});
  for (let i = 0; i < 30; i++) {
    if (i < 6) requests[i].reject(new Error('missing')); else requests[i].resolve(texture());
    await tick();
  }
  assert.equal(bottles.filter(bottle => model.hasImage(bottle)).length, 24);
  model.dispose();
});

test('LOD follows projected size, keeps resolution across small movements, and respects the selected maximum', async () => {
  const {THREE, requests, mesh, texture} = fixture();
  const model = createWarehouseBottleImages(THREE, {limit: 24, side: 1024});
  const bottle = mesh();
  model.register(bottle, part('images/a/cutout.png'));
  try {
    model.loadVisible(() => {}, () => ({score: 1, pixels: 60}));
    const small = texture(120, 240);
    requests[0].resolve(small);
    await tick();
    assert.equal(small.image.height, 128);
    model.loadVisible(() => {}, () => ({score: 1, pixels: 110}));
    assert.equal(requests.length, 1, 'small movement must not replace the texture');
    model.loadVisible(() => {}, () => ({score: 1, pixels: 400}));
    assert.equal(requests[1].url, '/images/a/cutout.png?variant=display');
    const high = texture(800, 1600);
    requests[1].resolve(high);
    await tick();
    assert.equal(high.image.height, 1024);
    assert.equal(bottle.material.args[0].map, high);
    assert.equal(warehouseTextureSide(900, 256), 256);
    model.loadVisible(() => {}, () => ({score: 1, pixels: 60}));
    assert.equal(bottle.material.args[0].map, small, 'cached texture is reused on zoom out');
    assert.equal(requests.length, 2);
  } finally {
    model.dispose();
  }
});

test('orthographic camera ranking distinguishes front, outside and occluded bottles', () => {
  class Vector3 {
    constructor(x, y, z) {Object.assign(this, {x, y, z});}

    project(camera) {return {x: this.x, y: this.y, z: this.z * camera.direction / 100};}
  }
  const THREE = {Vector3};
  const camera = {zoom: 1, top: 2, bottom: -2, near: 0.1, far: 100, direction: 1};
  const front = {...part(), center: [0, 0, -1]}, back = {...part(), center: [0, 0, 1]};
  const score = candidate => warehouseBottlePriority(THREE, candidate, camera, 800, false, false)?.score;
  assert.ok(score(front) > score(back));
  camera.direction = -1;
  assert.ok(score(back) > score(front));
  assert.equal(score({...part(), center: [2, 0, 0]}), undefined);
  const occlusion = {direction: [0, 0, 1], boxes: [{min: [-1, -1, 0.5], max: [1, 1, 0.6]}]};
  assert.equal(warehouseBottlePriority(THREE, {...part(), center: [0, 0, 0]}, camera, 800, false, false, occlusion), null);
  occlusion.direction = [0, 0, -1];
  assert.ok(warehouseBottlePriority(THREE, {...part(), center: [0, 0, 0]}, camera, 800, false, false, occlusion));
});

test('no count limit still reserves bounded GPU memory for large textures', async () => {
  const {THREE, requests, mesh, texture} = fixture();
  const model = createWarehouseBottleImages(THREE, {limit: 0, side: 1024, dynamic: false});
  const bottles = Array.from({length: 30}, () => mesh());
  bottles.forEach((bottle, i) => model.register(bottle, part(`images/${i}/cutout.png`)));
  model.loadVisible(() => {});
  // Each 1024px RGBA texture reserves its worst-case size including mipmaps.
  // Rounding up each reservation means only 23 fit in the conservative budget.
  for (let i = 0; i < 23; i++) {requests[i].resolve(texture()); await tick();}
  assert.equal(requests.length, 23);
  assert.equal(bottles.filter(bottle => model.hasImage(bottle)).length, 23);
  model.dispose();
});
