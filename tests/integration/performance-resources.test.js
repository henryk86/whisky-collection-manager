import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import crypto from 'node:crypto';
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
    const logo = await fetch(ctx.base + prefix + 'public/assets/logo.svg');
    assert.equal(logo.status, 200);
    assert.equal(logo.headers.get('content-type'), 'image/svg+xml');
    assert.match(logo.headers.get('cache-control'), /immutable/);
    assert.deepEqual(Buffer.from(await logo.arrayBuffer()), fs.readFileSync('public/assets/logo.svg'));
    const appIcon = await fetch(ctx.base + prefix + 'public/assets/app-icon.svg');
    assert.equal(appIcon.status, 200);
    assert.equal(appIcon.headers.get('content-type'), 'image/svg+xml');
    assert.match(appIcon.headers.get('cache-control'), /immutable/);
    assert.deepEqual(Buffer.from(await appIcon.arrayBuffer()), fs.readFileSync('public/assets/app-icon.svg'));
    const cachedIcon = await fetch(ctx.base + prefix + 'public/assets/app-icon.svg', {headers: {'If-None-Match': appIcon.headers.get('etag')}});
    assert.equal(cachedIcon.status, 304);
    assert.equal((await fetch(ctx.base + prefix + 'public/assets/logo-original.svg')).status, 404);
    assert.equal((await fetch(ctx.base + prefix + 'public/images/private.png')).status, 404);
    assert.equal((await fetch(ctx.base + '/build/' + '0'.repeat(64) + '/public/app.js')).status, 404);
    assert.equal((await fetch(ctx.base + '/app.js')).headers.get('cache-control'), 'no-cache');
  } finally {await ctx.stop();}
});

test('versioned locale responses preserve every translation and fit the decoded startup budget', async t => {
  const ctx = await startTestServer({prepareAssets: true});
  try {
    const prefix = await (await fetch(ctx.base + '/build/current')).text();
    let total = 0;
    for (const name of ['de.json', 'en.json', 'index.json']) {
      const source = fs.readFileSync(`public/locales/${name}`, 'utf8');
      const url = ctx.base + prefix + `public/locales/${name}`;
      const response = await fetch(url, {headers: {'Accept-Encoding': 'identity'}});
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('content-type'), 'application/json; charset=utf-8');
      assert.match(response.headers.get('cache-control'), /immutable/);
      const bytes = Buffer.from(await response.arrayBuffer());
      total += bytes.length;
      assert.deepEqual(JSON.parse(bytes.toString('utf8')), JSON.parse(source));
      assert.equal(Number(response.headers.get('content-length')), bytes.length);
      assert.equal(response.headers.get('etag'), `"${crypto.createHash('sha256').update(bytes).digest('hex')}"`);
      const cached = await fetch(url, {headers: {'Accept-Encoding': 'identity', 'If-None-Match': response.headers.get('etag')}});
      assert.equal(cached.status, 304);
      const encoded = await fetch(url, {headers: {'Accept-Encoding': 'gzip'}});
      assert.equal(encoded.status, 200);
      assert.deepEqual(Buffer.from(await encoded.arrayBuffer()), bytes);
      assert.equal(fs.readFileSync(`public/locales/${name}`, 'utf8'), source);
    }
    t.diagnostic(`Decoded locale bytes: ${total}/408000`);
    assert.ok(total <= 408000, `locales decoded bytes: ${total}/408000`);
  } finally {await ctx.stop();}
});

test('production-style startup prepares its build before HTTP readiness and reuses the manifest after restart', async t => {
  const ctx = await startTestServer({prepareAssets: true});
  try {
    const manifestFile = path.join(ctx.dir, '.wcm-build-cache', 'manifest-v1.json');
    assert.ok(fs.existsSync(manifestFile), 'asset preparation precedes the first HTTP request');
    const first = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
    assert.ok(Object.keys(first.entries).length > 100);
    const index = await fetch(ctx.base + '/build/current');
    const prefix = await index.text();
    await ctx.restart();
    const second = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
    assert.deepEqual(second, first);
    assert.equal(await (await fetch(ctx.base + '/build/current')).text(), prefix);
    t.diagnostic(`Validated ${Object.keys(second.entries).length} persistent build manifest entries before HTTP readiness.`);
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
    assert.ok(files.some(name => name.endsWith('.ref')));
    // A fresh Node process must find the persistent thumbnail without opening
    // the original raster. Any accidental read of that file fails this probe.
    const original = path.join(ctx.dir, upload.data.path);
    const linked = path.join(ctx.dir, 'backup-photo-link');
    fs.linkSync(original, linked);
    for (const phase of ['linked', 'unlinked']) {
      if (phase === 'unlinked') fs.unlinkSync(linked);
      execFileSync(process.execPath, ['--input-type=module', '-e', `
      import fs from 'node:fs/promises';
      import assert from 'node:assert/strict';
      const file = process.argv[1];
      const readFile = fs.readFile;
      fs.readFile = async (...args) => {
        assert.notEqual(String(args[0]), file, 'persistent hit must not read its source');
        return readFile(...args);
      };
      const {getPhotoVariant} = await import('./server/http/photo-variants.js');
      const asset = await getPhotoVariant(file, 'thumb');
      assert.equal(asset?.type, 'image/webp');
      assert.equal(asset.bytes.toString('base64'), process.argv[2]);
      `, original, bytes.toString('base64')], {env: {...process.env, WHISKY_DATA_DIR: ctx.dir}, timeout: 15000});
    }
    assert.equal((await fetch(ctx.base + '/.wcm-photo-cache/' + cachedFile)).status, 404);
    assert.equal((await fetch(url + '?variant=thumb', {headers: {'If-None-Match': image.headers.get('etag')}})).status, 304);
    const replacement = await sharp({create: {width: 320, height: 640, channels: 4, background: {r: 12, g: 34, b: 56, alpha: 0.5}}}).png().toBuffer();
    fs.writeFileSync(original + '.replacement', replacement);
    fs.renameSync(original + '.replacement', original);
    const changed = await fetch(url + '?variant=thumb', {headers: {'If-None-Match': image.headers.get('etag')}});
    assert.equal(changed.status, 200);
    assert.notEqual(changed.headers.get('etag'), image.headers.get('etag'));
    const dimensions = await sharp(Buffer.from(await changed.arrayBuffer())).metadata();
    assert.deepEqual([dimensions.width, dimensions.height], [240, 480]);
  } finally {await ctx.stop();}
});

test('visual photo fixture survives both WebP variants without pixel artifacts', async () => {
  const converter = fileURLToPath(new URL('../../server/http/photo-converter.js', import.meta.url));
  const png = fs.readFileSync(new URL('../fixtures/visual-photo-reference.png', import.meta.url));
  const source = await sharp(png).raw().toBuffer({resolveWithObject: true});
  assert.deepEqual([source.info.width, source.info.height, source.info.channels], [120, 180, 3]);
  assert.ok(source.data.equals(Buffer.alloc(120 * 180 * 3, Buffer.from([165, 150, 130]))),
    'Visual photo fixture must have a uniform color');
  for (const side of [480, 1600]) {
    const converted = execFileSync(process.execPath, [converter, 'png', String(side)], {input: png, timeout: 15000});
    const metadata = await sharp(converted).metadata();
    assert.deepEqual([metadata.format, metadata.width, metadata.height], ['webp', 120, 180]);
    assert.ok((await sharp(converted).raw().toBuffer()).equals(source.data),
      `Visual photo variant at ${side} px must remain pixel-exact to the fixture`);
  }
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
    assert.deepEqual(Object.keys(settings).sort(), ['distilleries', 'insuranceCounts', 'settings', 'tags']);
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
