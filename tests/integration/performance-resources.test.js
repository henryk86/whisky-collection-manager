import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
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
    assert.equal((await fetch(ctx.base + prefix + 'shared/photo-images.js')).status, 200);
    assert.equal((await fetch(ctx.base + prefix + 'public/templates/app.html')).status, 200);
    assert.equal((await fetch(ctx.base + prefix + 'public/images/private.png')).status, 404);
    assert.equal((await fetch(ctx.base + '/build/' + '0'.repeat(64) + '/public/app.js')).status, 404);
    assert.equal((await fetch(ctx.base + '/app.js')).headers.get('cache-control'), 'no-cache');
  } finally {await ctx.stop();}
});

test('photo variants are private derived WebP and leave originals unchanged', async t => {
  let png;
  try {
    png = execFileSync(process.platform === 'win32' ? 'magick' : 'convert', ['-size', '640x320', 'xc:gold', 'png:-']);
  } catch {t.skip('ImageMagick unavailable'); return;}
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
    assert.deepEqual(Buffer.from(await (await fetch(url)).arrayBuffer()), png);
    assert.equal((await fetch(url + '?variant=thumb', {headers: {'If-None-Match': image.headers.get('etag')}})).status, 304);
  } finally {await ctx.stop();}
});
