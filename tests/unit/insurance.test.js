import test from 'node:test';
import assert from 'node:assert/strict';
import {insuranceInventory, insuranceEvidencePaths} from '../../public/js/domain/insurance.js';
import {crc32} from 'node:zlib';
import {planEvidenceZip, streamEvidenceZip} from '../../server/exports/insurance-zip.js';
import {exportLocalization} from '../../server/exports/localization.js';
import {TextPdf, wrapReportText} from '../../public/js/features/insurance/pdf.js';

const bottle = (id, overrides = {}) => ({id, inventoryNumber: id, volumeType: 'standard', status: 'closed', purchasePrice: 10, currency: 'EUR', purchaseDate: '2026-01-01', ...overrides});

test('insurance: only current stock, personal photos, designated evidence and known currency count', () => {
  const collection = {
    bottlings: [{
      id: 'release', name: 'Whisky', bottles: [
        bottle('001', {photos: [{path: 'own.jpg'}], files: [{purchaseEvidence: true}]}),
        bottle('002', {status: 'open', purchasePrice: null, photos: [{path: 'catalog.jpg', source: 'whiskybase'}, {path: 'reference.jpg', source: 'external'}], files: [{name: 'invoice.pdf'}]}),
        bottle('003', {purchasePrice: 0, currency: 'GBP'}),
        bottle('004', {status: 'empty'}),
        bottle('005', {volumeType: 'sample'}),
        bottle('006', {currency: ''}),
      ],
    }],
  };
  const warehouse = {rooms: [{name: 'Room', furniture: [{name: 'Cabinet', shelves: [{id: 'shelf', name: 'Shelf'}]}]}], assignments: {'001': 'shelf', '002': 'missing'}};
  const snapshot = structuredClone(collection);
  const data = insuranceInventory(collection, warehouse);
  assert.deepEqual(data.rows.map(row => row.bottle.id), ['001', '002', '003', '006']);
  assert.equal(data.complete, 1);
  assert.equal(data.open, 1);
  assert.equal(data.closed, 3);
  assert.deepEqual(data.totals, [['EUR', 10], ['GBP', 0]]);
  assert.deepEqual(data.rows[1].checks, {number: true, price: false, date: true, photo: false, receipt: false, location: false});
  assert.equal(data.rows[0].place.label, 'Room / Cabinet / Shelf');
  assert.equal(insuranceInventory(collection, warehouse, true).rows.length, 5);
  assert.deepEqual(insuranceInventory(collection, warehouse, false, false).rows.map(row => row.bottle.id), ['001', '003', '006']);
  assert.deepEqual(collection, snapshot);
  assert.equal(insuranceInventory(null, null).rows.length, 0);
});

test('insurance ZIP64 preserves original bytes, CRC, UTF-8 names and directory offsets', async () => {
  const original = Buffer.from([0, 1, 2, 255, 0]);
  const name = 'documents/abc/Beleg-ä.pdf';
  const plan = planEvidenceZip([{name, bytes: original, size: original.length}]);
  assert.throws(() => planEvidenceZip([{name, size: 0}, {name, size: 0}]));
  assert.throws(() => planEvidenceZip([{name: '../private', size: 0}]));
  const chunks = [];
  for await (const chunk of streamEvidenceZip(plan, () => {})) chunks.push(chunk);
  const bytes = Buffer.concat(chunks);
  assert.equal(bytes.length, plan.size);
  assert.equal(bytes.readUInt32LE(0), 0x04034b50);
  assert.equal(bytes.readUInt16LE(6), 0x0808);
  const length = bytes.readUInt16LE(26), extra = bytes.readUInt16LE(28);
  assert.equal(bytes.subarray(30, 30 + length).toString(), name);
  const start = 30 + length + extra;
  assert.deepEqual(bytes.subarray(start, start + original.length), original);
  const descriptor = start + original.length;
  assert.equal(bytes.readUInt32LE(descriptor), 0x08074b50);
  assert.equal(bytes.readUInt32LE(descriptor + 4), crc32(original));
  assert.equal(bytes.readBigUInt64LE(descriptor + 8), BigInt(original.length));
  const locator = bytes.length - 42;
  assert.equal(bytes.readUInt32LE(locator), 0x07064b50);
  const end64 = Number(bytes.readBigUInt64LE(locator + 8));
  assert.equal(bytes.readUInt32LE(end64), 0x06064b50);
  assert.equal(bytes.readBigUInt64LE(end64 + 32), 1n);
  const central = Number(bytes.readBigUInt64LE(end64 + 48));
  assert.equal(central, plan.directoryOffset);
  assert.equal(bytes.readUInt32LE(central), 0x02014b50);
  assert.equal(bytes.readUInt32LE(central + 16), crc32(original));
  assert.equal(bytes.readBigUInt64LE(central + 46 + length + 20), 0n);
  assert.equal(bytes.readUInt32LE(bytes.length - 22), 0x06054b50);
});

test('insurance ZIP64 layouts support 600 camera photos and offsets above 4 GiB', () => {
  const entries = Array.from({length: 600}, (_, i) => ({name: `photos/${i}.jpg`, size: 8 * 1024 * 1024}));
  const plan = planEvidenceZip(entries);
  assert.ok(plan.entries.at(-1).offset > 0xffffffff);
  assert.ok(plan.directoryOffset > 0xffffffff);
  assert.ok(plan.size > 600 * 8 * 1024 * 1024);
});

test('insurance ZIP64 does not complete an archive after a digest or snapshot mismatch', async () => {
  const bytes = Buffer.from('original');
  const wrongDigest = planEvidenceZip([{name: 'receipt.pdf', size: bytes.length, bytes, sha256: '0'.repeat(64)}]);
  await assert.rejects(async () => {
    for await (const _ of streamEvidenceZip(wrongDigest, () => {})) {}
  }, /verification failed/);
  const plan = planEvidenceZip([{name: 'receipt.pdf', size: bytes.length, bytes}]);
  const chunks = [];
  await assert.rejects(async () => {
    for await (const chunk of streamEvidenceZip(plan, () => {throw Error('changed');})) chunks.push(chunk);
  }, /changed/);
  assert.ok(Buffer.concat(chunks).length < plan.directoryOffset + plan.directorySize);
});

test('insurance PDF contains each page and byte-accurate cross-reference offsets', async () => {
  const pdf = new TextPdf();
  const measure = text => text.length * 12;

  const glyph = () => ({width: 8, height: 1, left: 0, bottom: 0, advance: 12, units: 26, mask: new Uint8Array([255])});
  pdf.text('Inventar 000123 – 42 € (Größe)', 70, 82, 26, true, measure, glyph);
  pdf.addPage();
  pdf.text('山崎', 70, 82, 26, false, measure, glyph);
  pdf.image(new Blob([new Uint8Array([255, 216, 255, 217])]), 1, 1, 70, 120, 200, 200);
  pdf.addPage();
  const bytes = Buffer.from(await pdf.finish().arrayBuffer());
  const text = bytes.toString('latin1');
  assert.match(text, /^%PDF-1\.4/);
  assert.match(text, /\/Count 2 /);
  assert.match(text, /<496e76656e746172203030303132332096203432208020284772f6df6529> Tj/);
  assert.match(text, /<01> <5c71>/);
  assert.match(text, /<01> <5d0e>/);
  assert.equal((text.match(/\/Subtype \/Image/g) || []).length, 1);
  const offset = Number(text.match(/startxref\n(\d+)/)[1]);
  assert.equal(text.slice(offset, offset + 4), 'xref');
  const lines = text.slice(offset).split('\n');
  const count = Number(lines[1].split(' ')[1]);
  for (let id = 1; id < count; id++) {
    const position = Number(lines[id + 2].slice(0, 10));
    assert.equal(text.slice(position, position + `${id} 0 obj`.length), `${id} 0 obj`);
  }
});


test('insurance PDF uses native serif text, print colors and a shared logo image across pages', async () => {
  const pdf = new TextPdf();
  const logo = pdf.registerImage(new Blob([new Uint8Array([255, 216, 255, 217])]), 1, 1);
  const measure = text => text.length * 12;

  const glyph = () => ({width: 8, height: 1, left: 0, bottom: 0, advance: 12, units: 26, mask: new Uint8Array([255])});
  for (let page = 0; page < 2; page++) {
    pdf.placeImage(logo, 84, 36, 112, 112);
    pdf.rect(84, 150, 1072, 3, '#bd9862');
    pdf.rect(84, 192, 520, 160, '', '#e4e1da');
    pdf.text('Sammlungsinventar', 84, 220, 54, false, measure, glyph, true, '#102c4b');
    pdf.addPage();
  }
  const text = Buffer.from(await pdf.finish().arrayBuffer()).toString('latin1');
  assert.match(text, /\/BaseFont \/Times-Roman/);
  assert.match(text, /0\.7412 0\.5961 0\.3843 rg/);
  assert.match(text, /0\.8941 0\.8824 0\.8549 RG/);
  assert.match(text, /0\.0627 0\.1725 0\.2941 rg BT \/F5/);
  assert.equal((text.match(/\/Subtype \/Image/g) || []).length, 1);
  assert.equal((text.match(new RegExp(`/Im${logo} Do`, 'g')) || []).length, 2);
  assert.match(text, /\/Count 2 /);
});

test('insurance report wraps at words and retains long unbroken identifiers', () => {
  assert.deepEqual(wrapReportText('Word one word two', 8, value => value.length), ['Word one', 'word two']);
  assert.deepEqual(wrapReportText('A 123456789012345 B', 8, value => value.length), ['A', '12345678', '9012345', 'B']);
});


test('insurance PDF inserts completed index pages without renumbering object references', async () => {
  const pdf = new TextPdf();
  for (let i = 0; i < 6; i++) pdf.addPage();
  const [summary, detail1, detail2, detail3, index1, index2] = pdf.pages;
  pdf.moveTrailingPages(1, 2);
  assert.deepEqual(pdf.pages, [summary, index1, index2, detail1, detail2, detail3]);
  assert.throws(() => pdf.moveTrailingPages(7, 2));
  const text = await pdf.finish().text();
  assert.ok(text.includes(`/Count 6 /Kids [${pdf.pages.map(id => `${id} 0 R`).join(' ')}]`));
});


test('insurance evidence paths preserve inventory numbers, original extensions and readable document names', () => {
  const rows = [
    {name: 'Ardbeg 10 Years', bottle: {id: 'uid-a', inventoryNumber: '000001'}, photos: [{path: 'images/uid-a/a.jpg'}, {path: 'images/uid-a/b.PNG'}], files: [{name: 'Rechnung.pdf'}, {name: 'rechnung.PDF'}]},
    {name: 'Lagavulin 16 Years', bottle: {id: 'uid-b'}, photos: [{path: 'images/uid-b/c.png'}], files: []},
    {name: 'Lagavulin 16 Years', bottle: {id: 'uid-c', inventoryNumber: '  '}, photos: [{path: 'images/uid-c/d.webp'}], files: []},
    {name: 'Empty evidence', bottle: {id: 'uid-d'}, photos: [], files: []},
  ];
  const {reportName, paths} = insuranceEvidencePaths(rows, exportLocalization('de').t);
  assert.equal(reportName, 'Versicherungsdokumentation.pdf');
  assert.deepEqual(paths.get('uid-a'), {
    directory: '000001 - Ardbeg 10 Years',
    photos: ['000001 - Ardbeg 10 Years/Fotos/000001 - Ardbeg 10 Years - 01.jpg', '000001 - Ardbeg 10 Years/Fotos/000001 - Ardbeg 10 Years - 02.PNG'],
    documents: ['000001 - Ardbeg 10 Years/Dokumente/Rechnung.pdf', '000001 - Ardbeg 10 Years/Dokumente/rechnung (2).PDF'],
  });
  assert.equal(paths.get('uid-b').directory, 'Lagavulin 16 Years');
  assert.equal(paths.get('uid-c').directory, 'Lagavulin 16 Years (2)');
  assert.deepEqual(paths.get('uid-c').photos, ['Lagavulin 16 Years (2)/Fotos/Lagavulin 16 Years (2) - 01.webp']);
  assert.equal(paths.has('uid-d'), false);
  assert.deepEqual(insuranceEvidencePaths([...rows].reverse(), exportLocalization('de').t).paths, paths);
  const english = insuranceEvidencePaths(rows, exportLocalization('en').t);
  assert.equal(english.reportName, 'Insurance-documentation.pdf');
  assert.equal(english.paths.get('uid-a').photos[0], '000001 - Ardbeg 10 Years/Photos/000001 - Ardbeg 10 Years - 01.jpg');
  assert.equal(english.paths.get('uid-a').documents[0], '000001 - Ardbeg 10 Years/Documents/Rechnung.pdf');
});

test('insurance evidence paths handle portable names, truncation and normalized collisions', () => {
  const rows = ['manifest.json', 'Versicherungsdokumentation.pdf', 'CON', 'con', '../A\\B:*?<>|', 'Größe', 'Gro\u0308ße', '山崎'.repeat(100), '山崎'.repeat(100) + 'B'].map((name, i) => ({
    name, bottle: {id: String(i)}, photos: [{path: 'images/x/one.png'}], files: [{name: 'NUL.pdf'}, {name: '../Rechnung.pdf'}, {name: '山崎'.repeat(100) + '.pdf'}],
  }));
  const {paths} = insuranceEvidencePaths(rows, exportLocalization('de').t);
  const values = [...paths.values()];
  assert.equal(values[0].directory, 'manifest.json (2)');
  assert.equal(values[1].directory, 'Versicherungsdokumentation.pdf (2)');
  assert.equal(values[2].directory, '_CON');
  assert.equal(values[3].directory, '_con (2)');
  assert.equal(values[6].directory, 'Größe (2)');
  assert.equal(new Set(values.map(value => value.directory.normalize('NFKC').toUpperCase())).size, rows.length);
  for (const value of values) {
    assert.ok(Buffer.byteLength(value.directory) <= 88);
    for (const name of [...value.photos, ...value.documents]) {
      assert.equal(name.split('/').length, 3);
      assert.ok(Buffer.byteLength(name) <= 210);
      for (const component of name.split('/')) {
        assert.doesNotMatch(component, /[<>:"\\|?*]|[. ]$/u);
        assert.notEqual(component, '..');
      }
    }
    assert.ok(value.documents[0].endsWith('/_NUL.pdf'));
    assert.ok(value.documents[2].endsWith('.pdf'));
  }
});
