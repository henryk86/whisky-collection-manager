import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {startTestServer, requestJson} from '../helpers/server.js';

const image = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAABgAAAAqCAIAAAAmpwwJAAAALUlEQVR4nO3MMQ0AMAgAsDFn2MAG/hNMwNcKaGT12/BXFpFIJBKJRCKRSHQSDaMuAWIphFaeAAAAAElFTkSuQmCC', 'base64');
const receipt = Buffer.from('%PDF-1.4\nEvidence fixture\n%%EOF\n');
const report = Buffer.from('%PDF-1.4\nInsurance report\n%%EOF\n');

/** Reads the ZIP64 directory and retrieves stored bytes using its actual offsets. */
function zipEntries(bytes) {
  const locator = bytes.length - 42;
  assert.equal(bytes.readUInt32LE(locator), 0x07064b50);
  const end = Number(bytes.readBigUInt64LE(locator + 8));
  const count = Number(bytes.readBigUInt64LE(end + 32));
  let offset = Number(bytes.readBigUInt64LE(end + 48));
  const result = new Map();
  for (let i = 0; i < count; i++) {
    assert.equal(bytes.readUInt32LE(offset), 0x02014b50);
    const length = bytes.readUInt16LE(offset + 28), extra = bytes.readUInt16LE(offset + 30);
    const name = bytes.subarray(offset + 46, offset + 46 + length).toString('utf8');
    const size = Number(bytes.readBigUInt64LE(offset + 46 + length + 4));
    const local = Number(bytes.readBigUInt64LE(offset + 46 + length + 20));
    const start = local + 30 + bytes.readUInt16LE(local + 26) + bytes.readUInt16LE(local + 28);
    result.set(name, bytes.subarray(start, start + size));
    offset += 46 + length + extra + bytes.readUInt16LE(offset + 32);
  }
  return result;
}

/** Gets fresh snapshot validators for the binary report upload. */
async function headers(base) {
  const collection = await fetch(`${base}/api/collection`);
  const warehouse = await fetch(`${base}/api/warehouse`);
  await collection.json();
  await warehouse.json();
  return {
    'Content-Type': 'application/pdf',
    'X-WCM-Collection-ETag': collection.headers.get('etag'),
    'X-WCM-Warehouse-ETag': warehouse.headers.get('x-wcm-store-etag'),
    'X-WCM-Insurance-Timestamp': '2026-11-29T20:00:00.000Z',
    'X-WCM-Insurance-Language': 'de',
  };
}

/** Stages the report for a one-use native download. */
async function prepare(base, scope, snapshot, body = report) {
  return fetch(`${base}/api/insurance/export/${scope}`, {method: 'POST', headers: snapshot, body});
}

test('insurance export streams original photos, receipts, manifest and PDF; excludes samples', async () => {
  const ctx = await startTestServer();
  try {
    const created = await requestJson(ctx.base, '/api/bottlings', 'POST', {name: 'Archive Whisky', subtitle: 'Edition', firstBottle: {inventoryNumber: '000321'}});
    assert.equal(created.status, 201);
    const id = created.data.bottle.id;
    const own = await requestJson(ctx.base, `/api/bottles/${id}/photos`, 'POST', {image: `data:image/png;base64,${image.toString('base64')}`});
    assert.equal(own.status, 201);
    const doc = await requestJson(ctx.base, `/api/bottles/${id}/files`, 'POST', {filename: 'Rechnung.pdf', data: `data:application/pdf;base64,${receipt.toString('base64')}`});
    assert.equal(doc.status, 201);
    assert.equal((await requestJson(ctx.base, `/api/bottles/${id}/files/${doc.data.id}`, 'PATCH', {purchaseEvidence: true})).status, 200);
    const sample = await requestJson(ctx.base, '/api/bottles', 'POST', {bottlingId: created.data.bottling.id, inventoryNumber: '000322', volumeType: 'sample', volumeMl: 30});
    assert.equal(sample.status, 201);
    const snapshot = await headers(ctx.base);
    const staged = await prepare(ctx.base, 'standard', snapshot);
    assert.equal(staged.status, 201, await staged.clone().text());
    const {id: token, name} = await staged.json();
    assert.equal(name, 'WCM-versicherung-2026-11-29.zip');
    assert.equal((await prepare(ctx.base, 'standard', snapshot)).status, 409);
    const discarded = await fetch(`${ctx.base}/api/insurance/export/${token}`, {method: 'DELETE', headers: {Origin: ctx.base}});
    assert.equal(discarded.status, 200);
    assert.equal((await fetch(`${ctx.base}/api/insurance/export/${token}`)).status, 404);
    const replacement = await prepare(ctx.base, 'standard', snapshot);
    assert.equal(replacement.status, 201);
    const {id: replacementId} = await replacement.json();
    const response = await fetch(`${ctx.base}/api/insurance/export/${replacementId}`);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('x-accel-buffering'), 'no');
    assert.equal(response.headers.get('cache-control'), 'no-store');
    const bytes = Buffer.from(await response.arrayBuffer());
    assert.equal(bytes.length, Number(response.headers.get('content-length')));
    const entries = zipEntries(bytes);
    const manifest = JSON.parse(entries.get('manifest.json').toString());
    assert.equal(manifest.bottles.length, 1);
    assert.equal(manifest.bottles[0].name, 'Archive Whisky · Edition');
    assert.equal(manifest.bottles[0].documents[0].purchaseEvidence, true);
    assert.deepEqual(entries.get(manifest.bottles[0].photos[0]), image);
    assert.deepEqual(entries.get(manifest.bottles[0].documents[0].name), receipt);
    assert.equal(manifest.report, 'Versicherungsdokumentation.pdf');
    assert.equal(manifest.bottles[0].directory, '000321 - Archive Whisky · Edition');
    assert.equal(manifest.bottles[0].photos[0], '000321 - Archive Whisky · Edition/Fotos/000321 - Archive Whisky · Edition - 01.png');
    assert.equal(manifest.bottles[0].documents[0].name, '000321 - Archive Whisky · Edition/Dokumente/Rechnung.pdf');
    assert.deepEqual(entries.get(manifest.report), report);
    assert.equal(entries.size, 4);
    assert.equal((await fetch(`${ctx.base}/api/insurance/export/${token}`)).status, 404);
    assert.equal(fs.readdirSync(path.join(ctx.dir, 'backups')).filter(name => name.startsWith('.insurance-report-')).length, 0);
    const all = await prepare(ctx.base, 'all', await headers(ctx.base));
    assert.equal(all.status, 201);
    const allResponse = await fetch(`${ctx.base}/api/insurance/export/${(await all.json()).id}`);
    const allManifest = JSON.parse(zipEntries(Buffer.from(await allResponse.arrayBuffer())).get('manifest.json').toString());
    assert.equal(allManifest.bottles.length, 2);
    assert.equal(allManifest.bottles.find(bottle => bottle.inventoryNumber === '000322').directory, null);
  } finally {await ctx.stop();}
});

test('insurance export rejects stale snapshots, missing media and non-PDF bodies and cleans staged reports', async () => {
  const ctx = await startTestServer();
  try {
    const original = await headers(ctx.base);
    const created = await requestJson(ctx.base, '/api/bottlings', 'POST', {name: 'New release'});
    assert.equal(created.status, 201);
    const stale = await prepare(ctx.base, 'standard', original);
    assert.equal(stale.status, 409);
    assert.equal((await stale.json()).errorCode, 'api.errors.insuranceSnapshotChanged');
    const invalid = await prepare(ctx.base, 'standard', await headers(ctx.base), Buffer.from('not a PDF'));
    assert.equal(invalid.status, 400);
    const staged = await prepare(ctx.base, 'standard', await headers(ctx.base));
    assert.equal(staged.status, 201);
    const {id} = await staged.json();
    await requestJson(ctx.base, '/api/bottlings', 'POST', {name: 'Another release'});
    assert.equal((await fetch(`${ctx.base}/api/insurance/export/${id}`)).status, 409);
    const added = await requestJson(ctx.base, `/api/bottles/${created.data.bottle.id}/photos`, 'POST', {image: `data:image/png;base64,${image.toString('base64')}`});
    assert.equal(added.status, 201);
    const current = (await requestJson(ctx.base, '/api/collection')).data;
    const photo = current.bottlings.find(b => b.id === created.data.bottling.id).bottles[0].photos[0];
    fs.unlinkSync(path.join(ctx.dir, photo.path));
    const missing = await prepare(ctx.base, 'standard', await headers(ctx.base));
    assert.equal(missing.status, 404);
    assert.equal(fs.readdirSync(path.join(ctx.dir, 'backups')).filter(name => name.startsWith('.insurance-report-')).length, 0);
  } finally {await ctx.stop();}
});

test('insurance ZIP allocates separate readable folders for unnumbered copies in both languages', async () => {
  const ctx = await startTestServer();
  try {
    const created = await requestJson(ctx.base, '/api/bottlings', 'POST', {name: 'Unnumbered Whisky', firstBottle: {inventoryNumber: ''}});
    assert.equal(created.status, 201);
    const second = await requestJson(ctx.base, '/api/bottles', 'POST', {bottlingId: created.data.bottling.id, inventoryNumber: ''});
    assert.equal(second.status, 201);
    for (const id of [created.data.bottle.id, second.data.id]) {
      assert.equal((await requestJson(ctx.base, `/api/bottles/${id}/photos`, 'POST', {image: `data:image/png;base64,${image.toString('base64')}`})).status, 201);
      assert.equal((await requestJson(ctx.base, `/api/bottles/${id}/files`, 'POST', {filename: 'Rechnung.pdf', data: `data:application/pdf;base64,${receipt.toString('base64')}`})).status, 201);
    }
    for (const language of ['de', 'en']) {
      const snapshot = await headers(ctx.base);
      snapshot['X-WCM-Insurance-Language'] = language;
      const staged = await prepare(ctx.base, 'standard', snapshot);
      assert.equal(staged.status, 201, await staged.clone().text());
      const {id, name} = await staged.json();
      assert.equal(name, `${language === 'de' ? 'WCM-versicherung' : 'WCM-insurance'}-2026-11-29.zip`);
      const response = await fetch(`${ctx.base}/api/insurance/export/${id}`);
      assert.equal(response.status, 200);
      assert.ok(response.headers.get('content-disposition').includes(name));
      const entries = zipEntries(Buffer.from(await response.arrayBuffer()));
      const manifest = JSON.parse(entries.get('manifest.json').toString());
      assert.equal(manifest.report, language === 'de' ? 'Versicherungsdokumentation.pdf' : 'Insurance-documentation.pdf');
      assert.deepEqual(manifest.bottles.map(bottle => bottle.directory).sort(), ['Unnumbered Whisky', 'Unnumbered Whisky (2)']);
      for (const bottle of manifest.bottles) {
        assert.ok(!bottle.inventoryNumber);
        assert.equal(bottle.photos[0], `${bottle.directory}/${language === 'de' ? 'Fotos' : 'Photos'}/${bottle.directory} - 01.png`);
        assert.equal(bottle.documents[0].name, `${bottle.directory}/${language === 'de' ? 'Dokumente' : 'Documents'}/Rechnung.pdf`);
        assert.deepEqual(entries.get(bottle.photos[0]), image);
        assert.deepEqual(entries.get(bottle.documents[0].name), receipt);
        assert.ok(!bottle.photos[0].includes(bottle.bottleId));
      }
      assert.deepEqual(entries.get(manifest.report), report);
      assert.equal(entries.size, 6);
    }
  } finally {await ctx.stop();}
});
