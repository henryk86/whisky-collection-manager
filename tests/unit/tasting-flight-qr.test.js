import test from 'node:test';
import assert from 'node:assert/strict';
import {flightSheetLinks, drawFlightQr, QR_SIZE} from '../../public/js/features/tasting-flight/qr.js';
import {parseRoute} from '../../public/js/navigation/routes.js';
import {TextPdf} from '../../public/js/features/insurance/pdf.js';
import {MM} from '../../public/js/features/tasting-flight/layout.js';

const base = 'https://whisky.example.test:8443/?view=tastings#old';
const collection = {
  bottlings: [{id: 'b1', tastings: [{id: 't1'}, {id: 't3'}]}, {id: 'b2', tastings: [{id: 't2'}]}],
  externalTastings: [{id: 'e1', bottling: {name: 'External'}}],
};
const route = url => parseRoute(new URL(url).search);

test('QR routes follow recorded membership and preserve the original flight context', () => {
  const links = flightSheetLinks(collection, {id: 'flight-1', tastingIds: ['e1', 't2', 't1']}, base);
  assert.equal(links.flightUrl, 'https://whisky.example.test:8443/?view=tasting-flight&flight=flight-1');
  assert.deepEqual(links.sampleUrls.map(route), [
    {page: 'external-tasting', selected: 'e1', tastingId: null, flightId: 'flight-1'},
    {page: 'tasting', selected: 'b2', tastingId: 't2', flightId: 'flight-1'},
    {page: 'tasting', selected: 'b1', tastingId: 't1', flightId: 'flight-1'},
  ]);
  assert.ok(links.sampleUrls.every(url => new URL(url).origin === new URL(base).origin));
});

test('planned links follow release order, never create new notes, and use the flight for missing or ambiguous notes', () => {
  const planItems = [{bottlingId: 'b2'}, {bottlingId: 'b1'}];
  const planned = {id: 'flight-1', planItems, tastingIds: []};
  let links = flightSheetLinks(collection, planned, base);
  assert.deepEqual(links.sampleUrls, [links.flightUrl, links.flightUrl]);
  links = flightSheetLinks(collection, {...planned, tastingIds: ['t1']}, base);
  assert.equal(links.sampleUrls[0], links.flightUrl);
  assert.equal(route(links.sampleUrls[1]).tastingId, 't1');
  links = flightSheetLinks(collection, {...planned, tastingIds: ['t3', 't2', 't1']}, base);
  assert.equal(route(links.sampleUrls[0]).tastingId, 't2');
  assert.equal(links.sampleUrls[1], links.flightUrl);
});

test('QRs use a twelve millimeter square and black vector modules on white, with page-local clickable URI annotations', async () => {
  const url = 'https://whisky.example.test/?view=tasting-flight&flight=flight-1';
  assert.equal(QR_SIZE, 12 * MM);
  const pdf = new TextPdf('landscape');
  drawFlightQr(pdf, url, 100, 10);
  pdf.addPage();
  pdf.setPointPage('portrait');
  drawFlightQr(pdf, url, 100, 100);
  pdf.addPage();
  pdf.addPage();
  const text = await pdf.finish().text();
  assert.equal((text.match(/\/Subtype \/Link/g) || []).length, 2);
  assert.equal((text.match(/\/Annots \[/g) || []).length, 2);
  assert.equal((text.match(/0\.0000 0\.0000 0\.0000 rg/g) || []).length, 2);
  assert.equal((text.match(/1\.0000 1\.0000 1\.0000 rg/g) || []).length, 2);
  assert.doesNotMatch(text, /0\.5216 0\.3725 0\.1882 rg/);
  assert.ok(text.includes(`/URI <${Buffer.from(url).toString('hex')}>`));
  assert.throws(() => new TextPdf().link('javascript:alert(1)', 0, 0, 20, 20), /Invalid PDF link/);
  assert.throws(() => new TextPdf().link('https://user:pass@example.test/', 0, 0, 20, 20), /Invalid PDF link/);
});
