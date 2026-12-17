import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {writeReadableZip, inspectReadableZip} from '../../shared/backup-zip.js';
import {validatePreview} from '../../server/storage/restore-validation.js';
import {loadCollectionFiles} from '../../server/storage/collection-files.js';
import {startTestServer} from '../helpers/server.js';

test('cask contracts: bundle, full cask, guarded partial receipt, retry, document and inventory independence', async () => {
  const ctx = await startTestServer();
  const root = '/api/cask-participations';
  const send = async (path, method = 'GET', body, revision) => {
    const response = await fetch(ctx.base + path, {method, headers: {...(body ? {'Content-Type': 'application/json'} : {}), ...(revision ? {'If-Match': revision} : {})}, body: body ? JSON.stringify(body) : undefined});
    return {status: response.status, data: await response.json()};
  };
  try {
    const created = await send(root, 'POST', {name: 'Bundle', provider: 'Club', price: 250, currency: 'EUR'});
    assert.equal(created.status, 201, JSON.stringify(created.data));
    const url = root + '/' + created.data.id;
    const current = async () => (await send(root)).data.contracts.find(item => item.id === created.data.id);
    let revision = (await current()).revision;
    const first = await send(url + '/positions', 'POST', {name: 'Cask A', kind: 'bottles', expected: 2, phase: 'maturing', expectedOn: '2026-12'}, revision);
    assert.equal(first.status, 201, JSON.stringify(first.data));
    const position = first.data.positions[0];
    assert.equal((await send(url + '/positions', 'POST', {name: 'Cask B', kind: 'full', expectedOn: '2029', phase: 'maturing'}, revision)).status, 412);
    revision = (await current()).revision;
    const second = await send(url + '/positions', 'POST', {name: 'Cask B', kind: 'full', expectedOn: '2029', phase: 'maturing'}, revision);
    assert.equal(second.status, 201, JSON.stringify(second.data));
    assert.equal(second.data.positions[1].percent, 100);
    assert.equal(second.data.positions[1].expected, null);
    const collection = async () => (await send('/api/collection')).data;
    assert.equal((await collection()).bottlings.length, 0);
    assert.equal(Object.hasOwn(await collection(), 'caskParticipations'), false);
    const delivery = url + '/positions/' + position.id + '/deliveries';
    revision = (await current()).revision;
    const input = {name: 'Cask A release', count: 1, price: 20, volumeMl: 700, creationId: crypto.randomUUID()};
    const received = await send(delivery, 'POST', input, revision);
    assert.equal(received.status, 201, JSON.stringify(received.data));
    assert.deepEqual((await send(delivery, 'POST', input, revision)).data, received.data);
    assert.equal((await collection()).bottlings[0].bottles.length, 1);
    revision = (await current()).revision;
    assert.equal((await send(delivery, 'POST', {bottlingId: received.data.bottlingId, count: 2}, revision)).status, 400);
    assert.equal((await send(delivery, 'POST', {bottlingId: received.data.bottlingId, count: 1}, revision)).status, 201);
    const bottles = (await collection()).bottlings[0].bottles;
    assert.equal(bottles.length, 2);
    assert.equal(new Set(bottles.map(item => item.inventoryNumber)).size, 2);
    revision = (await current()).revision;
    const beforeDocuments = revision;
    const document = await send(url + '/files', 'POST', {filename: 'certificate.txt', data: 'data:text/plain;base64,Y2VydGlmaWNhdGU='}, revision);
    assert.equal(document.status, 201, JSON.stringify(document.data));
    const download = await fetch(ctx.base + url + '/files/' + document.data.id);
    assert.equal(download.status, 200);
    assert.equal(await download.text(), 'certificate');
    const nonPdfPreview = await fetch(ctx.base + url + '/files/' + document.data.id + '/preview');
    assert.equal(nonPdfPreview.status, 415, 'text must not be embedded as a PDF');
    revision = (await current()).revision;
    const pdfBytes = Buffer.from('%PDF-1.4\n%%EOF\n');
    const pdf = await send(url + '/files', 'POST', {
      filename: 'certificate.pdf', data: 'data:application/pdf;base64,' + pdfBytes.toString('base64'),
    }, revision);
    assert.equal(pdf.status, 201, JSON.stringify(pdf.data));
    const pdfPreview = await fetch(ctx.base + url + '/files/' + pdf.data.id + '/preview');
    assert.equal(pdfPreview.status, 200);
    assert.match(pdfPreview.headers.get('content-type'), /application\/pdf/);
    assert.deepEqual(Buffer.from(await pdfPreview.arrayBuffer()), pdfBytes);
    assert.equal((await current()).positions[0].deliveries.length, 2);
    const snapshot = await current();
    await ctx.restart(() => {
      const archive = path.join(ctx.dir, 'backups', 'cask.zip');
      const extracted = path.join(ctx.dir, 'cask-extracted');
      const password = 'cask-backup-test-password';
      writeReadableZip(ctx.dir, archive, password);
      inspectReadableZip(archive, extracted, password);
      assert.equal(validatePreview(extracted).bottles, 2);
      const restored = loadCollectionFiles(path.join(extracted, 'data')).collection.caskParticipations[0];
      assert.deepEqual(restored.positions, snapshot.positions);
      assert.deepEqual(restored.files, snapshot.files);
      fs.writeFileSync(path.join(extracted, document.data.path), 'modified');
      assert.throws(() => validatePreview(extracted), {status: 400});
    });
    assert.equal((await current()).positions[0].deliveries.length, 2);
    const removed = await send(url + '/files/' + pdf.data.id, 'DELETE', undefined, (await current()).revision);
    assert.equal(removed.status, 200);
    assert.equal((await current()).files.length, 1);
    assert.equal((await fetch(ctx.base + url + '/files/' + pdf.data.id + '/preview')).status, 404);
    assert.equal((await send(url, 'DELETE', undefined, beforeDocuments)).status, 412);
    assert.equal((await send(url, 'DELETE', undefined, (await current()).revision)).status, 200);
    assert.equal((await collection()).bottlings[0].bottles.length, 2);
    assert.equal((await send(root)).data.contracts.length, 0);
  } finally {await ctx.stop();}
});

test('cask contracts: partial metadata edits and unknown whole-cask yield can be completed explicitly', async () => {
  const ctx = await startTestServer();
  const root = '/api/cask-participations';
  try {
    const created = await fetch(ctx.base + root, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({name: 'Own cask', provider: 'Distillery'})});
    assert.equal(created.status, 201);
    const contract = await created.json();
    const id = root + '/' + contract.id;
    const write = async (suffix, method, data) => {
      const current = (await (await fetch(ctx.base + root)).json()).contracts[0];
      const result = await fetch(ctx.base + id + suffix, {method, headers: {'Content-Type': 'application/json', 'If-Match': current.revision}, body: JSON.stringify(data)});
      return {status: result.status, data: await result.json()};
    };
    const edit = await write('', 'PATCH', {notes: 'Cask certificate', positions: []});
    assert.equal(edit.status, 200);
    assert.equal(edit.data.name, 'Own cask');
    assert.equal(edit.data.provider, 'Distillery');
    const invalid = await write('/positions', 'POST', {name: 'Invalid share', kind: 'fraction', percent: 100, phase: 'maturing'});
    assert.equal(invalid.status, 400);
    const whole = await write('/positions', 'POST', {name: 'Cask', kind: 'full', phase: 'maturing'});
    assert.equal(whole.status, 201);
    const pos = '/positions/' + whole.data.positions[0].id;
    const receipt = await write(pos + '/deliveries', 'POST', {name: 'Release', count: 3});
    assert.equal(receipt.status, 201, JSON.stringify(receipt.data));
    const completed = await write(pos, 'PATCH', {phase: 'completed', deliveries: []});
    assert.equal(completed.status, 200);
    assert.equal(completed.data.positions[0].expected, null);
    assert.equal(completed.data.positions[0].deliveries[0].bottleIds.length, 3);
    assert.equal((await write(pos + '/deliveries', 'POST', {bottlingId: receipt.data.bottlingId, count: 1})).status, 400);
  } finally {await ctx.stop();}
});

test('cask document uploads are idempotent when a successful server response is lost', async () => {
  const ctx = await startTestServer();
  const root = '/api/cask-participations';
  try {
    const created = await fetch(ctx.base + root, {method: 'POST', headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({name: 'Unconfirmed files', currency: 'EUR'})});
    assert.equal(created.status, 201);
    const id = (await created.json()).id;
    const latest = async () => (await (await fetch(ctx.base + root)).json()).contracts.find(entry => entry.id === id);
    const initial = (await latest()).revision;
    const filename = 'invoice.txt';
    const creationId = crypto.randomUUID();
    const payload = JSON.stringify({filename, data: 'data:text/plain;base64,SGVsbG8=', creationId});
    const post = revision => fetch(ctx.base + `${root}/${id}/files`, {method: 'POST',
      headers: {'Content-Type': 'application/json', 'If-Match': revision}, body: payload});
    const first = await post(initial);
    assert.equal(first.status, 201);
    const firstFile = await first.json();
    // The client may have lost the 201 reply. The original validator and
    // creation ID must not create another file or return a conflict.
    const retry = await post(initial);
    assert.equal(retry.status, 201);
    assert.deepEqual(await retry.json(), firstFile);
    const saved = await latest();
    assert.equal(saved.files.length, 1);
    assert.equal(saved.files[0].id, creationId);
    assert.equal((await fetch(ctx.base + `${root}/${id}/files/${creationId}`)).status, 200);
  } finally {await ctx.stop();}
});
