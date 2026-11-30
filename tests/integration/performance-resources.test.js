import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import fs from 'node:fs';
import path from 'node:path';
import {startTestServer, requestJson} from '../helpers/server.js';

test('detail and storage endpoints return only the selected bottling', async () => {
  const ctx = await startTestServer();
  try {
    const {base} = ctx;
    const first = await requestJson(base, '/api/bottlings', 'POST', {name: 'Selected', firstBottle: {inventoryNumber: '000101'}});
    const second = await requestJson(base, '/api/bottlings', 'POST', {name: 'Other', firstBottle: {inventoryNumber: '000102'}});
    assert.equal(first.status, 201);
    assert.equal(second.status, 201);
    const endpoint = `/api/bottlings/${first.data.bottling.id}`;
    const detail = await requestJson(base, endpoint);
    assert.equal(detail.status, 200);
    assert.equal(detail.data.bottling.id, first.data.bottling.id);
    assert.deepEqual(detail.data.bottling.bottles.map(b => b.id), [first.data.bottle.id]);
    assert.ok(!JSON.stringify(detail.data).includes(second.data.bottling.id));
    assert.deepEqual((await requestJson(base, `${endpoint}/storage`)).data, {[first.data.bottle.id]: null});
    assert.equal((await requestJson(base, '/api/bottlings/nonexistent')).status, 404);
  } finally {await ctx.stop();}
});

test('build assets are immutable, entry point and unversioned files revalidate', async () => {
  const ctx = await startTestServer();
  try {
    const index = await fetch(ctx.base + '/');
    assert.equal(index.headers.get('cache-control'), 'no-cache');
    const match = (await index.text()).match(/src="(\/build\/[0-9a-f]{64}\/public\/app\.js)"/);
    assert.ok(match);
    const script = await fetch(ctx.base + match[1]);
    assert.equal(script.status, 200);
    assert.match(script.headers.get('cache-control'), /immutable/);
    const cached = await fetch(ctx.base + match[1], {headers: {'If-None-Match': script.headers.get('etag')}});
    assert.equal(cached.status, 304);
    const prefix = match[1].replace('public/app.js', '');
    const identity = await fetch(ctx.base + '/build/current');
    assert.equal(identity.headers.get('cache-control'), 'no-store');
    assert.equal(await identity.text(), prefix);
    const blobs = fs.readdirSync(path.join(ctx.dir, '.wcm-build-cache'));
    assert.ok(blobs.some(name => name.endsWith('.asset')));
    assert.equal((await fetch(ctx.base + '/.wcm-build-cache/' + blobs[0])).status, 404);
    assert.equal((await fetch(ctx.base + prefix + 'shared/photo-images.js')).status, 200);
    assert.equal((await fetch(ctx.base + prefix + 'public/templates/app.html')).status, 200);
    assert.equal((await fetch(ctx.base + prefix + 'public/images/private.png')).status, 404);
    assert.equal((await fetch(ctx.base + '/build/' + '0'.repeat(64) + '/public/app.js')).status, 404);
    assert.equal((await fetch(ctx.base + '/app.js')).headers.get('cache-control'), 'no-cache');
  } finally {await ctx.stop();}
});

test('photo variants are private derived WebP and leave originals unchanged', async () => {
  const png = await sharp({create: {width: 640, height: 320, channels: 4, background: {r: 230, g: 180, b: 0, alpha: 0.5}}}).png().toBuffer();
  const ctx = await startTestServer();
  try {
    const created = await requestJson(ctx.base, '/api/bottlings', 'POST', {name: 'Photo', firstBottle: {inventoryNumber: '000103'}});
    const upload = await requestJson(ctx.base, `/api/bottles/${created.data.bottle.id}/photos`, 'POST', {image: `data:image/png;base64,${png.toString('base64')}`});
    assert.equal(upload.status, 201);
    const url = ctx.base + '/' + upload.data.path;
    const image = await fetch(url + '?variant=thumb');
    assert.equal(image.headers.get('content-type'), 'image/webp');
    assert.equal(image.headers.get('cache-control'), 'private, no-cache');
    const bytes = Buffer.from(await image.arrayBuffer());
    assert.equal(bytes.toString('ascii', 8, 12), 'WEBP');
    const metadata = await sharp(bytes).metadata();
    assert.deepEqual([metadata.width, metadata.height, metadata.hasAlpha], [480, 240, true]);
    assert.deepEqual(Buffer.from(await (await fetch(url)).arrayBuffer()), png);
    const files = fs.readdirSync(path.join(ctx.dir, '.wcm-photo-cache'));
    const cachedFile = files.find(file => file.endsWith('.webp') && fs.readFileSync(path.join(ctx.dir, '.wcm-photo-cache', file)).equals(bytes));
    assert.ok(cachedFile);
    assert.equal((await fetch(ctx.base + '/.wcm-photo-cache/' + cachedFile)).status, 404);
    assert.equal((await fetch(url + '?variant=thumb', {headers: {'If-None-Match': image.headers.get('etag')}})).status, 304);
  } finally {await ctx.stop();}
});

test('photo converter applies orientation, never upscales and rejects other formats', async () => {
  const converter = fileURLToPath(new URL('../../server/http/photo-converter.js', import.meta.url));
  const jpeg = await sharp({create: {width: 80, height: 40, channels: 3, background: 'gold'}}).jpeg().withMetadata({orientation: 6}).toBuffer();
  const converted = execFileSync(process.execPath, [converter, 'jpeg', '480'], {input: jpeg, timeout: 15000});
  const metadata = await sharp(converted).metadata();
  assert.deepEqual([metadata.format, metadata.width, metadata.height], ['webp', 40, 80]);
  assert.equal(metadata.orientation, undefined);
  assert.equal(metadata.exif, undefined);
  assert.throws(() => execFileSync(process.execPath, [converter, 'png', '480'], {input: jpeg, timeout: 15000, stdio: ['pipe', 'pipe', 'pipe']}));
});

test('settings, map and warehouse projections omit unrelated collection records and lookup stays exact', async () => {
  const ctx = await startTestServer();
  try {
    const {base} = ctx;
    const initial = (await requestJson(base, '/api/collection')).data;
    const distilleryId = initial.distilleries[0].id;
    const created = await requestJson(base, '/api/bottlings', 'POST', {
      name: 'Projection Test', subtitle: 'Single cask', distilleryIds: [distilleryId], abv: 53.7,
      tags: ['Collectible'], firstBottle: {inventoryNumber: '000109', comment: 'Private preview comment'},
    });
    assert.equal(created.status, 201);
    const {bottling, bottle} = created.data;
    const settings = (await requestJson(base, '/api/collection/settings')).data;
    assert.deepEqual(Object.keys(settings).sort(), ['distilleries', 'settings', 'tags']);
    assert.equal(settings.distilleries.length, initial.distilleries.length);
    assert.ok(!JSON.stringify(settings).includes(bottle.id));
    const map = (await requestJson(base, '/api/collection/map')).data;
    assert.equal(map.bottlings[0].fullName, 'Projection Test · Single cask');
    assert.equal(map.bottlings[0].bottleCount, 1);
    assert.deepEqual(map.bottlings[0].distilleryIds, [distilleryId]);
    assert.equal(map.bottlings[0].bottles, undefined);
    assert.ok(!JSON.stringify(map).includes(bottle.id));
    const warehouse = (await requestJson(base, '/api/warehouse')).data;
    const preview = warehouse.bottles.find(entry => entry.id === bottle.id);
    assert.equal(preview.abv, 53.7);
    assert.equal(preview.rating, null);
    assert.equal(preview.comment, 'Private preview comment');
    assert.equal(preview.photos, undefined);
    assert.equal(preview.files, undefined);
    assert.deepEqual((await requestJson(base, '/api/bottles/lookup?number=000109')).data, {match: {bottlingId: bottling.id, bottleId: bottle.id}});
    assert.deepEqual((await requestJson(base, '/api/bottles/lookup?number=109')).data, {match: null});
    assert.equal((await requestJson(base, `/api/bottles/${bottle.id}`, 'PATCH', {inventoryNumber: '000110'})).status, 200);
    assert.deepEqual((await requestJson(base, '/api/bottles/lookup?number=000109')).data, {match: null});
    assert.deepEqual((await requestJson(base, '/api/bottles/lookup?number=000110')).data, {match: {bottlingId: bottling.id, bottleId: bottle.id}});
  } finally {await ctx.stop();}
});
