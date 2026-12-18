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
    let revision = (await current()).editRevision;
    const first = await send(url + '/positions', 'POST', {name: 'Cask A', kind: 'bottles', expected: 2, phase: 'maturing', expectedOn: '2026-12'}, revision);
    assert.equal(first.status, 201, JSON.stringify(first.data));
    const position = first.data.positions[0];
    const second = await send(url + '/positions', 'POST', {name: 'Cask B', kind: 'full', expectedOn: '2029', phase: 'maturing'}, revision);
    assert.equal((await current()).editRevision, revision, 'independent new position must not invalidate parent metadata');
    assert.equal(second.status, 201, JSON.stringify(second.data));
    assert.equal(second.data.positions[1].percent, 100);
    assert.equal(second.data.positions[1].expected, null);
    const collection = async () => (await send('/api/collection')).data;
    assert.equal((await collection()).bottlings.length, 0);
    assert.equal(Object.hasOwn(await collection(), 'caskParticipations'), false);
    const delivery = url + '/positions/' + position.id + '/deliveries';
    revision = (await current()).positions[0].editRevision;
    const input = {name: 'Cask A release', date: '2026-12-17', count: 1, price: 20, volumeMl: 700, creationId: crypto.randomUUID()};
    const received = await send(delivery, 'POST', input, revision);
    assert.equal(received.status, 201, JSON.stringify(received.data));
    assert.deepEqual((await send(delivery, 'POST', input, revision)).data, received.data);
    assert.equal((await collection()).bottlings[0].bottles.length, 1);
    revision = (await current()).positions[0].editRevision;
    assert.equal((await send(delivery, 'POST', {bottlingId: received.data.bottlingId, date: '2026-12-17', count: 2}, revision)).status, 400);
    assert.equal((await send(delivery, 'POST', {bottlingId: received.data.bottlingId, date: '2026-12-18', count: 1}, revision)).status, 201);
    assert.equal((await current()).positions[0].deliveries[0].date, '2026-12-17');
    assert.equal((await current()).positions[0].deliveries[1].date, '2026-12-18');
    const bottles = (await collection()).bottlings[0].bottles;
    assert.equal(bottles.length, 2);
    assert.equal(new Set(bottles.map(item => item.inventoryNumber)).size, 2);
    revision = (await current()).editRevision;
    const beforeDocuments = (await current()).deleteRevision;
    const document = await send(url + '/files', 'POST', {filename: 'certificate.txt', data: 'data:text/plain;base64,Y2VydGlmaWNhdGU='}, revision);
    assert.equal(document.status, 201, JSON.stringify(document.data));
    const download = await fetch(ctx.base + url + '/files/' + document.data.id);
    assert.equal(download.status, 200);
    assert.equal(await download.text(), 'certificate');
    const nonPdfPreview = await fetch(ctx.base + url + '/files/' + document.data.id + '/preview');
    assert.equal(nonPdfPreview.status, 415, 'text must not be embedded as a PDF');
    revision = (await current()).editRevision;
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
      assert.deepEqual(restored.positions, snapshot.positions.map(({editRevision, deleteRevision, ...position}) => position));
      assert.deepEqual(restored.files, snapshot.files.map(({deleteRevision, ...file}) => file));
      fs.writeFileSync(path.join(extracted, document.data.path), 'modified');
      assert.throws(() => validatePreview(extracted), {status: 400});
    });
    assert.equal((await current()).positions[0].deliveries.length, 2);
    const removed = await send(url + '/files/' + pdf.data.id, 'DELETE', undefined, (await current()).deleteRevision);
    assert.equal(removed.status, 200);
    assert.equal((await current()).files.length, 1);
    assert.equal((await fetch(ctx.base + url + '/files/' + pdf.data.id + '/preview')).status, 404);
    assert.equal((await send(url, 'DELETE', undefined, beforeDocuments)).status, 412);
    const positionRevision = (await current()).positions[0].deleteRevision;
    const protectedPosition = await send(url + '/positions/' + position.id, 'DELETE', undefined, positionRevision);
    assert.equal(protectedPosition.status, 409);
    assert.equal(protectedPosition.data.errorCode, 'api.errors.caskHasDeliveries');
    const protectedContract = await send(url, 'DELETE', undefined, (await current()).deleteRevision);
    assert.equal(protectedContract.status, 409);
    assert.equal(protectedContract.data.errorCode, 'api.errors.caskHasDeliveries');
    assert.equal((await current()).positions[0].deliveries.length, 2);
    assert.equal((await collection()).bottlings[0].bottles.length, 2);
    assert.equal((await send(root)).data.contracts.length, 1);
  } finally {await ctx.stop();}
});

test('delivery dates reject invalid calendar values and empty dates without changing inventory', async () => {
  const ctx = await startTestServer();
  const root = '/api/cask-participations';
  const send = async (url, method, body) => {
    const response = await fetch(ctx.base + url, {method, headers: body ? {'Content-Type': 'application/json'} : {},
      body: body ? JSON.stringify(body) : undefined});
    return {status: response.status, data: await response.json()};
  };
  try {
    const contract = (await send(root, 'POST', {name: 'Dated deliveries'})).data;
    const url = `${root}/${contract.id}`;
    const entry = (await send(`${url}/positions`, 'POST',
      {name: 'Valid position', kind: 'bottles', expected: 2, phase: 'maturing'})).data.positions[0];
    const endpoint = `${url}/positions/${entry.id}/deliveries`;
    for (const date of ['', '2026-02-29', '2026-13-01', '2026-12', 'tomorrow']) {
      const result = await send(endpoint, 'POST', {name: 'Test bottling', count: 1, ...(date === undefined ? {} : {date})});
      assert.equal(result.status, 400, String(date));
      assert.equal(result.data.errorCode, 'api.errors.invalidCaskDeliveryDate');
    }
    const accepted = await send(endpoint, 'POST', {name: 'Test bottling', count: 1, date: '2024-02-29'});
    assert.equal(accepted.status, 201);
    assert.equal(accepted.data.date, '2024-02-29');
    const legacy = await send(endpoint, 'POST', {bottlingId: accepted.data.bottlingId, count: 1});
    assert.equal(legacy.status, 201, 'legacy API clients may still omit a date');
    assert.match(legacy.data.date, /^\d{4}-\d{2}-\d{2}$/);
    const current = (await send(root, 'GET')).data.contracts[0];
    assert.equal(current.positions[0].deliveries.length, 2);
    assert.equal((await send('/api/collection', 'GET')).data.bottlings[0].bottles.length, 2);
    const emptyPosition = (await send(`${url}/positions`, 'POST',
      {name: 'Unreceived position', kind: 'bottles', expected: 1, phase: 'maturing'})).data.positions[1];
    assert.equal((await send(`${url}/positions/${emptyPosition.id}`, 'DELETE')).status, 200,
      'positions without deliveries remain removable');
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
      const result = await fetch(ctx.base + id + suffix, {method, headers: {'Content-Type': 'application/json', 'If-Match': suffix.includes('/positions/') ? current.positions[0].editRevision : current.editRevision}, body: JSON.stringify(data)});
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
    const receipt = await write(pos + '/deliveries', 'POST', {name: 'Release', date: '2026-12-18', count: 3});
    assert.equal(receipt.status, 201, JSON.stringify(receipt.data));
    const completed = await write(pos, 'PATCH', {phase: 'completed', deliveries: []});
    assert.equal(completed.status, 200);
    assert.equal(completed.data.positions[0].expected, null);
    assert.equal(completed.data.positions[0].deliveries[0].bottleIds.length, 3);
    assert.equal((await write(pos + '/deliveries', 'POST', {bottlingId: receipt.data.bottlingId, date: '2026-12-18', count: 1})).status, 400);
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
    const initial = (await latest()).editRevision;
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

test('cask metadata and different positions accept independent concurrent edits and optional validators', async () => {
  const ctx = await startTestServer();
  const root = '/api/cask-participations';
  const send = async (url, method = 'GET', body, revision) => {
    const response = await fetch(ctx.base + url, {method,
      headers: {...(body ? {'Content-Type': 'application/json'} : {}), ...(revision ? {'If-Match': revision} : {})},
      body: body ? JSON.stringify(body) : undefined});
    return {status: response.status, data: await response.json()};
  };
  try {
    const contract = (await send(root, 'POST', {name: 'Independent edits', currency: 'EUR'})).data;
    const url = `${root}/${contract.id}`;
    assert.equal((await send(`${url}/positions`, 'POST', {name: '2026', kind: 'bottles', expected: 2, phase: 'maturing'})).status, 201);
    assert.equal((await send(`${url}/positions`, 'POST', {name: '2029', kind: 'bottles', expected: 2, phase: 'maturing'})).status, 201);
    const current = async () => (await send(root)).data.contracts.find(entry => entry.id === contract.id);
    const snapshot = await current();
    const [first, second] = snapshot.positions;
    assert.equal((await send(`${url}/positions/${first.id}`, 'PATCH', {notes: 'First editor'}, first.editRevision)).status, 200);
    assert.equal((await send(`${url}/positions/${second.id}`, 'PATCH', {notes: 'Second editor'}, second.editRevision)).status, 200);
    assert.equal((await send(`${url}/positions/${first.id}`, 'PATCH', {notes: 'Stale'}, first.editRevision)).status, 412);
    assert.equal((await send(`${url}/files`, 'POST', {filename: 'proof.txt', data: 'data:text/plain;base64,SGVsbG8='}, snapshot.editRevision)).status, 201);
    assert.equal((await send(url, 'PATCH', {notes: 'Metadata after upload'}, `"unrelated", ${snapshot.editRevision}`)).status, 200);
    assert.equal((await send(url, 'PATCH', {provider: 'Legacy without ETag'})).status, 200);
    assert.equal((await send(url, 'PATCH', {reference: 'Wrong ETag'}, '"unrelated"')).status, 412);
    assert.deepEqual((await current()).positions.map(item => item.notes), ['First editor', 'Second editor']);
  } finally {await ctx.stop();}
});

test('cask and bottling IDs can coincide across types with separate document paths', async () => {
  const ctx = await startTestServer();
  const root = '/api/cask-participations';
  const send = async (url, method, data) => {
    const response = await fetch(ctx.base + url, {method, headers: {'Content-Type': 'application/json'},
      body: JSON.stringify(data)});
    return {status: response.status, data: await response.json()};
  };
  try {
    const collision = crypto.randomUUID();
    const first = await send(root, 'POST', {name: 'Share', creationId: collision});
    assert.equal(first.status, 201);
    const release = await send('/api/bottlings', 'POST', {name: 'Independent release', creationId: collision});
    assert.equal(release.status, 201, JSON.stringify(release.data));
    const reverse = await send(root, 'POST', {name: 'Another share', creationId: release.data.bottling.id});
    assert.equal(reverse.status, 201, JSON.stringify(reverse.data));
    const uploaded = await send(`${root}/${collision}/files`, 'POST',
      {filename: 'proof.txt', data: 'data:text/plain;base64,SGVsbG8='});
    assert.equal(uploaded.status, 201, JSON.stringify(uploaded.data));
    assert.match(uploaded.data.path, /^documents\/cask-/);
  } finally {await ctx.stop();}
});

test('map projection exposes limited cask facts and counts deliveries only in physical stock', async () => {
  const ctx = await startTestServer();
  const send = async (url, method = 'GET', body) => {
    const response = await fetch(ctx.base + url, {method,
      headers: body ? {'Content-Type': 'application/json'} : {},
      body: body ? JSON.stringify(body) : undefined});
    return {status: response.status, data: await response.json()};
  };
  try {
    const distillery = (await send('/api/distilleries', 'POST', {name: 'Finglassie', latitude: 55.8, longitude: -6.4})).data;
    const contract = (await send('/api/cask-participations', 'POST',
      {name: 'Finglassie bundle', provider: 'Test Club', currency: 'EUR', notes: 'Private notes'})).data;
    const path = `/api/cask-participations/${contract.id}`;
    const position = (await send(`${path}/positions`, 'POST',
      {name: 'Release 2026', kind: 'bottles', expected: 2, phase: 'maturing', distilleryId: distillery.id})).data.positions[0];
    const second = await send(`${path}/positions`, 'POST',
      {name: 'Release 2029', kind: 'bottles', expected: 2, phase: 'maturing', distilleryId: distillery.id});
    assert.equal(second.status, 201);
    let projection = (await send('/api/collection/map')).data;
    assert.equal(projection.caskParticipations[0].positions.length, 2);
    assert.equal(projection.caskParticipations[0].positions[0].received, 0);
    assert.equal(JSON.stringify(projection).includes('Private notes'), false);
    assert.equal((await send(`${path}/positions/${position.id}/deliveries`, 'POST',
      {name: 'Release 2026', date: '2026-12-18', count: 2})).status, 201);
    projection = (await send('/api/collection/map')).data;
    assert.equal(projection.caskParticipations[0].positions[0].received, 2);
    assert.equal(projection.bottlings.some(item => item.bottleCount === 2), true);
    const {buildDistilleryMap} = await import('../../public/js/domain/distillery-map.js');
    const site = buildDistilleryMap(projection).located.find(item => item.id === distillery.id);
    assert.equal(site.openEntitlements, 2);
    assert.equal(site.bottleCount, 4);
  } finally {await ctx.stop();}
});

test('participation cover reuses a stored image document, validates its role and survives persistence', async () => {
  const ctx = await startTestServer();
  const root = '/api/cask-participations';
  const send = async (url, method = 'GET', body) => {
    const response = await fetch(ctx.base + url, {method, headers: body ? {'Content-Type': 'application/json'} : {},
      body: body ? JSON.stringify(body) : undefined});
    return {status: response.status, data: await response.json()};
  };
  try {
    const created = await send(root, 'POST', {name: 'Certificate participation'});
    assert.equal(created.status, 201);
    const url = `${root}/${created.data.id}`;
    const png = Buffer.from('89504e470d0a1a0a0000000d4948445200000002000000020802000000fdd49a730000001649444154789c63fcffff3f030303130303030303030024060301fc35de9b0000000049454e44ae426082', 'hex');
    const image = await send(`${url}/files`, 'POST', {filename: 'certificate.png', data: `data:image/png;base64,${png.toString('base64')}`});
    assert.equal(image.status, 201, JSON.stringify(image.data));
    const pdf = await send(`${url}/files`, 'POST', {filename: 'invoice.pdf', data: 'data:application/pdf;base64,' + Buffer.from('%PDF-1.4\n%%EOF\n').toString('base64')});
    assert.equal(pdf.status, 201);
    assert.equal((await send(`${url}/files/${pdf.data.id}`, 'PATCH', {role: 'primaryImage'})).status, 400);
    assert.equal((await send(`${url}/files/${image.data.id}`, 'PATCH', {role: 'primaryImage'})).status, 200);
    let contract = (await send(root)).data.contracts[0];
    assert.equal(contract.files.find(file => file.id === image.data.id).role, 'primaryImage');
    assert.equal(contract.files.find(file => file.id === pdf.data.id).role, undefined);
    const preview = await fetch(ctx.base + `${url}/files/${image.data.id}/image`);
    assert.equal(preview.status, 200);
    assert.equal(preview.headers.get('content-type'), 'image/png');
    assert.deepEqual(Buffer.from(await preview.arrayBuffer()), png);
    assert.equal((await fetch(ctx.base + `${url}/files/${pdf.data.id}/image`)).status, 404);
    const stored = loadCollectionFiles(path.join(ctx.dir, 'data')).collection.caskParticipations?.[0];
    assert.equal(stored?.files.find(file => file.id === image.data.id).role, 'primaryImage');
    assert.equal((await send(`${url}/files/${image.data.id}`, 'PATCH', {role: null})).status, 200);
    assert.equal((await fetch(ctx.base + `${url}/files/${image.data.id}/image`)).status, 404);
    contract = (await send(root)).data.contracts[0];
    assert.equal(contract.files.filter(file => file.role === 'primaryImage').length, 0);
  } finally {await ctx.stop();}
});
