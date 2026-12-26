import test from 'node:test';
import assert from 'node:assert/strict';
import {inflateRawSync, crc32} from 'node:zlib';
import {xlsx} from '../../server/exports/xlsx.js';
import {startTestServer, requestJson} from '../helpers/server.js';

// Read local ZIP entries independently of the workbook writer and check their CRCs.
function unzipWorkbook(bytes) {
  const parts = new Map();
  let offset = 0;
  while (bytes.readUInt32LE(offset) === 0x04034b50) {
    const size = bytes.readUInt32LE(offset + 18);
    const nameSize = bytes.readUInt16LE(offset + 26);
    const extraSize = bytes.readUInt16LE(offset + 28);
    const name = bytes.toString('utf8', offset + 30, offset + 30 + nameSize);
    const start = offset + 30 + nameSize + extraSize;
    assert.equal(bytes.readUInt16LE(offset + 8), 8);
    const data = inflateRawSync(bytes.subarray(start, start + size));
    assert.equal(data.length, bytes.readUInt32LE(offset + 22));
    assert.equal(crc32(data), bytes.readUInt32LE(offset + 14));
    parts.set(name, data.toString('utf8'));
    offset = start + size;
  }
  assert.equal(bytes.readUInt32LE(offset), 0x02014b50);
  return parts;
}

test('CSV and Excel share physical inventory rows; old JSON transfer routes are removed', async () => {
  const ctx = await startTestServer();
  try {
    const {base} = ctx;
    const created = await requestJson(base, '/api/bottlings', 'POST', {
      name: 'Whisky & 山崎', subtitle: 'Release <1>', label: 'Red Label', bottledFor: 'Club', market: 'DE', coreRange: true, distillationYears: [2011, 2012], distillationDates: ['2012-02-29', '2012-06-08'], firstBottle: {bottleNumber: '0042', inventoryNumber: '000123', purchasePrice: 42.5, currency: 'EUR', comment: '=1+1'},
    });
    assert.equal(created.status, 201);
    const bottlingId = created.data.bottling.id;
    assert.equal((await requestJson(base, '/api/bottles', 'POST', {bottlingId, inventoryNumber: '000124', volumeType: 'sample', volumeMl: 30})).status, 201);
    assert.equal((await requestJson(base, '/api/bottles', 'POST', {bottlingId, inventoryNumber: '000125', status: 'empty'})).status, 201);
    const csv = await fetch(base + '/api/export/csv');
    assert.equal(csv.status, 200);
    assert.match(csv.headers.get('content-disposition'), /\.csv/);
    const rows = (await csv.text()).split('\r\n').filter(Boolean);
    assert.equal(rows.length, 4);
    assert.match(rows[1], /"000123";"Geschlossen"/);
    assert.match(rows[1], /"42,5";"EUR"/);
    assert.match(rows[1], /"2011, 29.02.2012, 08.06.2012"/);
    assert.match(rows[1], /"'=1\+1"/);
    assert.match(rows[2], /"000124"/);
    assert.match(rows[3], /"000125";"Leer"/);
    const excel = await fetch(base + '/api/export/xlsx');
    assert.equal(excel.status, 200);
    assert.equal(excel.headers.get('content-type'), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    assert.match(excel.headers.get('content-disposition'), /\.xlsx/);
    const parts = unzipWorkbook(Buffer.from(await excel.arrayBuffer()));
    assert.equal(parts.size, 5);
    assert.match(parts.get('xl/workbook.xml'), /name="Sammlung"/);
    assert.match(parts.get('[Content_Types].xml'), /spreadsheetml\.sheet\.main\+xml/);
    const sheet = parts.get('xl/worksheets/sheet1.xml');
    assert.equal((sheet.match(/<row r=/g) || []).length, rows.length);
    assert.match(sheet, /<c r="A2" t="inlineStr"><is><t xml:space="preserve">000123<\/t>/);
    assert.match(sheet, /<c r="R2"><v>42\.5<\/v><\/c>/);
    assert.match(sheet, /Whisky &amp; 山崎/);
    assert.match(sheet, /2011, 29.02.2012, 08.06.2012/);
    assert.match(sheet, /Release &lt;1&gt;/);
    assert.match(sheet, />=1\+1<\/t>/);
    assert.doesNotMatch(sheet, /<f[ >]/);
    assert.match(sheet, /state="frozen"/);
    assert.match(sheet, /<c r="AJ2" t="inlineStr"><is><t xml:space="preserve">0042<\/t>/);
    assert.match(sheet, /Red Label/);
    assert.match(sheet, /<c r="AK2" t="b"><v>1<\/v><\/c>/);
    assert.match(sheet, /<autoFilter ref="A1:AK4"/);
    const englishCsv = await fetch(base + '/api/export/csv?lang=en');
    assert.match(englishCsv.headers.get('content-disposition'), /whisky-collection\.csv/);
    const englishRows = (await englishCsv.text()).split('\r\n');
    assert.match(englishRows[0], /"Inventory number";"Status";"Distilleries"/);
    assert.match(englishRows[1], /"000123";"Closed"/);
    assert.match(englishRows[1], /"42\.5";"EUR"/);
    assert.match(englishRows[1], /"2011, 29 FEB 2012, 08 JUN 2012"/);
    assert.match(englishRows[1], /"Standard bottle"/);
    assert.match(englishRows[1], /"Yes"$/);
    assert.match(englishRows[3], /"000125";"Empty"/);
    const englishExcel = await fetch(base + '/api/export/xlsx?lang=en');
    assert.match(englishExcel.headers.get('content-disposition'), /whisky-collection\.xlsx/);
    const englishParts = unzipWorkbook(Buffer.from(await englishExcel.arrayBuffer()));
    assert.match(englishParts.get('xl/workbook.xml'), /name="Collection"/);
    const englishSheet = englishParts.get('xl/worksheets/sheet1.xml');
    assert.match(englishSheet, />Inventory number<\/t>/);
    assert.match(englishSheet, />Closed<\/t>/);
    assert.match(englishSheet, /2011, 29 FEB 2012, 08 JUN 2012/);
    assert.match(englishSheet, /<c r="R2"><v>42\.5<\/v><\/c>/);
    assert.match(englishSheet, /<c r="AK2" t="b"><v>1<\/v><\/c>/);
    assert.match(englishSheet, /Whisky &amp; 山崎/);
    assert.match(await (await fetch(base + '/api/export/csv?lang=..%2F..%2Fpackage')).text(), /Inventarnummer/);
    assert.match(await (await fetch(base + '/api/export/csv?lang=de')).text(), /"42,5";"EUR"/);
    const settings = (await requestJson(base, '/api/collection/settings')).data;
    assert.deepEqual(settings.insuranceCounts, {standard: 1, all: 2, standardClosed: 1, allClosed: 2});
    assert.equal((await fetch(base + '/api/export/json')).status, 404);
    const before = (await requestJson(base, '/api/collection')).data;
    assert.equal((await requestJson(base, '/api/import/json', 'POST', before)).status, 404);
    assert.deepEqual((await requestJson(base, '/api/collection')).data, before);
  } finally {await ctx.stop();}
});


test('Excel text cells are limited before XML escaping without splitting Unicode pairs', () => {
  const suffix = '… [gekürzt]';
  const limit = 32767;
  const boundary = 'x'.repeat(limit - suffix.length - 1) + '🥃' + 'y'.repeat(20);
  const values = ['x'.repeat(limit - 1), 'x'.repeat(limit), 'x'.repeat(limit + 1), 'x'.repeat(40000), boundary,
    '&'.repeat(limit), '_x0001_' + String.fromCharCode(1) + '<>', 42, true, '=1+1'];
  const sheet = unzipWorkbook(xlsx([values], {sheetName: 'Sammlung', truncatedSuffix: suffix})).get('xl/worksheets/sheet1.xml');
  const texts = [...sheet.matchAll(/<t xml:space="preserve">(.*?)<\/t>/g)].map(match => match[1]);
  assert.deepEqual(texts.slice(0, 5), [values[0], values[1], 'x'.repeat(limit - suffix.length) + suffix,
    'x'.repeat(limit - suffix.length) + suffix, 'x'.repeat(limit - suffix.length - 1) + suffix]);
  assert.equal(texts[5], '&amp;'.repeat(limit));
  assert.equal(texts[6], '_x005F_x0001__x0001_&lt;&gt;');
  assert.equal(texts[7], '=1+1');
  assert.match(sheet, /<c r="H1"><v>42<\/v><\/c>/);
  assert.match(sheet, /<c r="I1" t="b"><v>1<\/v><\/c>/);
  assert.doesNotMatch(sheet, /<f[ >]/);
});


test('oversized Excel comment is marked without changing CSV or stored data', async () => {
  const ctx = await startTestServer();
  try {
    const comment = 'x'.repeat(40000);
    const created = await requestJson(ctx.base, '/api/bottlings', 'POST', {name: 'Long comment', firstBottle: {inventoryNumber: 'LONG-1', comment}});
    assert.equal(created.status, 201);
    const excel = await fetch(ctx.base + '/api/export/xlsx');
    assert.equal(excel.status, 200);
    const sheet = unzipWorkbook(Buffer.from(await excel.arrayBuffer())).get('xl/worksheets/sheet1.xml');
    const suffix = '… [gekürzt]';
    assert.equal(sheet.match(/<c r="U2" t="inlineStr"><is><t xml:space="preserve">(.*?)<\/t>/)?.[1], 'x'.repeat(32767 - suffix.length) + suffix);
    const english = await fetch(ctx.base + '/api/export/xlsx?lang=en');
    const englishSheet = unzipWorkbook(Buffer.from(await english.arrayBuffer())).get('xl/worksheets/sheet1.xml');
    assert.match(englishSheet, /… \[truncated\]/);
    const csv = await fetch(ctx.base + '/api/export/csv');
    assert.equal(csv.status, 200);
    assert.ok((await csv.text()).includes(`"${comment}"`));
    const stored = await requestJson(ctx.base, `/api/bottlings/${created.data.bottling.id}`);
    assert.equal(stored.data.bottling.bottles[0].comment, comment);
  } finally {await ctx.stop();}
});
