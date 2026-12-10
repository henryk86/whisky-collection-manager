import test from 'node:test';
import assert from 'node:assert/strict';
import german from '../../public/locales/de.json' with {type: 'json'};
import english from '../../public/locales/en.json' with {type: 'json'};
import {createTranslator} from '../../public/js/i18n/index.js';
import {flightSheetSample, flightSheetSubjects, flightSheetModel} from '../../public/js/features/tasting-flight/model.js';
import {glassCenters, layoutFlightSheet, MM, PAGE_WIDTH, RADIUS, CLEARANCE, HEADER_RULE, FOOTER_RULE, PRINT, textBounds} from '../../public/js/features/tasting-flight/layout.js';
import {TextPdf} from '../../public/js/features/insurance/pdf.js';

const subjects = [
  {id: 'b1', name: 'Double Barrel Macallan / Laphroaig DL', caskType: 'Bourbon and Sherry Casks', ageYears: 10, abv: 46, distillationYear: 2008},
  {id: 'b2', name: 'Big Peat 15th Anniversary', subtitle: 'Limited Edition', caskType: 'Sherry Butt', abv: 50, bottlingYear: 2024},
  {id: 'b3', name: 'Big Peat 1992 - The Gold Edition DL', subtitle: 'The Vintage Series', caskType: 'Fresh & Refill Bourbon Barrel', ageYears: 25, abv: 52.1, distillationYear: 1992, bottlingYear: 2017},
  {id: 'b4', name: 'Black Bottle Blended Scotch Whisky', caskType: 'Bourbon Casks', abv: 40, releaseYear: 2020},
  {id: 'b5', name: 'Islay South Coast 12-year-old BW', caskType: '1 Oloroso Sherry Butt + 3 Bourbon Barrels', ageYears: 12, abv: 56.2, distillationDate: '2012-02-01', bottlingDate: '2024-06-08'},
  {id: 'b6', name: 'Kilchoman 03-year-old', subtitle: '100% Islay - Inaugural Release', caskType: 'Oloroso Sherry Butts', ageYears: 3, abv: 50, bottlingYear: 2011},
];
const de = createTranslator(german, english, 'de');
const en = createTranslator(english, english, 'en');
const samples = subjects.map(subject => flightSheetSample(subject, de, 'de'));
const measure = (text, size) => Array.from(text).length * size * 0.53;

test('sheet metadata is localized, optional and never derives age or confuses release and bottling years', () => {
  assert.deepEqual(samples.map(s => s.years), ['Destilliert 2008', 'Abgefüllt 2024', 'Dest. 1992 · Abgef. 2017', '', 'Dest. 2012 · Abgef. 2024', 'Abgefüllt 2011']);
  assert.equal(samples[2].facts, '25 Jahre - 52,1 % Vol.');
  assert.equal(samples[1].facts, '50 % Vol.');
  assert.equal(samples[2].title, subjects[2].name);
  assert.equal(samples[2].subtitle, subjects[2].subtitle);
  assert.equal(flightSheetSample({name: 'Age only', ageYears: 1}, de, 'de').facts, '1 Jahr');
  assert.equal(flightSheetSample({name: 'Unknown', releaseYear: 2026}, de, 'de').years, '');
  assert.equal(flightSheetSample({name: 'Unknown', distillationYear: 2011, bottlingYear: 2020}, de, 'de').facts, '');
  assert.equal(flightSheetSample(subjects[2], en, 'en').facts, '25 years - 52.1% ABV');
  assert.equal(flightSheetSample(subjects[2], en, 'en').years, 'Dist. 1992 · Bott. 2017');
});

test('sheet membership follows the plan or recorded order without losing unresolved positions', () => {
  const collection = {bottlings: subjects.map((b, i) => ({...b, tastings: [{id: `t${i + 1}`}]})), externalTastings: [{id: 'external', bottling: {name: 'Outside collection', abv: 48}}]};
  const planned = {name: 'Flight', date: '2026-12-08', phase: 'planned', planItems: [{bottlingId: 'b3'}, {bottlingId: 'b1'}], tastingIds: []};
  assert.deepEqual(flightSheetSubjects(collection, planned).map(b => b.id), ['b3', 'b1']);
  assert.deepEqual(flightSheetSubjects(collection, {...planned, phase: 'completed', tastingIds: ['t1']}).map(b => b.id), ['b3', 'b1']);
  assert.equal(flightSheetSubjects(collection, {...planned, planItems: [{bottlingId: 'missing'}]}), null);
  assert.equal(flightSheetSubjects(collection, {...planned, planItems: [], tastingIds: []}), null);
  const recorded = {...planned, phase: undefined, planItems: [], tastingIds: ['t2', 'external', 't1']};
  assert.deepEqual(flightSheetSubjects(collection, recorded).map(b => b.name), [subjects[1].name, 'Outside collection', subjects[0].name]);
  assert.equal(flightSheetSubjects(collection, {...recorded, tastingIds: ['t2', 'missing']}), null);
  assert.equal(flightSheetSubjects(collection, {...recorded, tastingIds: ['t1', 't2', 't3', 't4', 't5', 't6', 'external']}), null);
  const model = flightSheetModel(collection, planned);
  assert.equal(model.date, '08.12.2026');
  assert.equal(model.count, '2 Proben');
});

test('approved 1–6 glass arcs stay symmetric with constant spacing and a centered collision-free list', () => {
  for (let count = 1; count <= 6; count++) {
    const centers = glassCenters(count);
    const layout = layoutFlightSheet(samples.slice(0, count), measure);
    assert.ok(layout, `layout for ${count} glasses`);
    assert.equal(layout.glasses.length, count);
    assert.ok(Math.abs((layout.listBounds.top - layout.available.top) - (layout.available.bottom - layout.listBounds.bottom)) < 0.001);
    assert.ok(layout.listBounds.bottom <= FOOTER_RULE - CLEARANCE);
    assert.ok(Math.abs(layout.listBounds.left + layout.listBounds.right - PAGE_WIDTH) < 0.01);
    for (const [i, center] of centers.entries()) {
      assert.ok(Math.abs(center.x + centers[count - i - 1].x - PAGE_WIDTH) < 0.001);
      assert.ok(Math.abs(center.y - centers[count - i - 1].y) < 0.001);
      assert.ok(center.y - RADIUS > HEADER_RULE);
      assert.ok(center.y + RADIUS < FOOTER_RULE);
      assert.equal(layout.glasses[i].number.text, String(i + 1).padStart(2, '0'));
      if (i > 0) assert.ok(Math.abs(Math.hypot(center.x - centers[i - 1].x, center.y - centers[i - 1].y) - 68.5 * MM) < 0.001);
      const box = layout.listBounds;
      assert.ok(Math.hypot(Math.max(box.left - center.x, center.x - box.right, 0), Math.max(box.top - center.y, center.y - box.bottom, 0)) - RADIUS >= CLEARANCE);
      for (const line of layout.glasses[i].lines) {
        const bounds = textBounds(line, measure);
        assert.ok([bounds.left, bounds.right].every(x => [bounds.top, bounds.bottom].every(y => Math.hypot(x - center.x, y - center.y) < RADIUS)));
      }
    }
  }
  assert.throws(() => glassCenters(0), RangeError);
  assert.throws(() => glassCenters(7), RangeError);
});

test('long identities wrap without truncation; names remain visible without optional metadata', () => {
  const sample = {title: 'A Very Long Single Cask Limited Edition Bottling from an Independent Bottler', subtitle: 'Selected for the twentieth anniversary release of the Whisky Collection', cask: '', facts: '', years: ''};
  const layout = layoutFlightSheet([sample, ...samples.slice(1)], measure);
  assert.ok(layout);
  assert.equal(layout.glasses[0].lines.map(line => line.text).join(' '), sample.title);
  assert.ok(layout.glasses[0].lines.every(line => line.serif && line.color === PRINT.navy));
  const lines = layout.list.filter(line => line.color === '#092039');
  assert.ok(lines.length > 6);
  assert.ok(lines.map(line => line.text).join(' ').startsWith(sample.title));
  assert.equal(layoutFlightSheet(Array.from({length: 6}, () => ({...sample, title: 'Unprintable '.repeat(1000)})), measure), null);
});

test('shared PDF writer supports exact landscape A4 without modifying the existing portrait format', async () => {
  const pdf = new TextPdf('landscape');
  pdf.circle(100, 200, RADIUS, '#bd9862', 1.05);
  pdf.addPage();
  const text = await pdf.finish().text();
  assert.match(text, /\/MediaBox \[0 0 841\.89 595\.28\]/);
  assert.match(text, /1\.05 w .* c h S Q/);
  assert.match(text, /q 1 0 0 1 0 0 cm/);
  const portrait = new TextPdf();
  portrait.addPage();
  assert.match(await portrait.finish().text(), /\/MediaBox \[0 0 595\.28 841\.89\]/);
});


test('glass identity resolves only a single distillery and removes only a leading name prefix', () => {
  const distilleries = [{id: 'kil', name: 'Kilchoman'}, {id: 'ard', name: 'Ardbeg'}];
  const cases = [
    [{name: 'Kilchoman Sanaig', distilleryIds: ['kil']}, 'KILCHOMAN', 'Sanaig'],
    [{name: 'KILCHOMAN Sanaig', distilleryIds: ['kil']}, 'KILCHOMAN', 'Sanaig'],
    [{name: 'Special Kilchoman Release', distilleryIds: ['kil']}, 'KILCHOMAN', 'Special Kilchoman Release'],
    [{name: 'Kilchoman', distilleryIds: ['kil']}, 'KILCHOMAN', 'Kilchoman'],
    [{name: 'Kilchoman Sanaig', distilleryId: 'kil'}, 'KILCHOMAN', 'Sanaig'],
    [{name: 'Kilchoman Blend', distilleryIds: ['kil', 'ard']}, '', 'Kilchoman Blend'],
    [{name: 'Kilchoman Blend', distilleryIds: ['kil', 'missing']}, '', 'Kilchoman Blend'],
    [{name: 'Kilchoman Blend', distilleryIds: []}, '', 'Kilchoman Blend'],
    [{name: 'Unknown', distilleryIds: ['missing']}, '', 'Unknown'],
    [{name: 'Kilchoman Sanaig', distillery: 'Kilchoman'}, 'KILCHOMAN', 'Sanaig'],
    [{name: 'Mixed', distillery: 'Kilchoman, Ardbeg'}, '', 'Mixed'],
    [{name: 'Unknown Release', distillery: 'Unknown'}, '', 'Unknown Release'],
  ];
  for (const [subject, expectedDistillery, expectedTitle] of cases) {
    const sample = flightSheetSample(subject, de, 'de', distilleries);
    assert.equal(sample.distillery, expectedDistillery);
    assert.equal(sample.circleTitle, expectedTitle);
    assert.equal(sample.title, subject.name);
  }
  const collection = {distilleries, bottlings: [{...cases[0][0], id: 'b1'}]};
  const flight = {name: 'Flight', date: '2026-12-10', planItems: [{bottlingId: 'b1'}], tastingIds: []};
  const model = flightSheetModel(collection, flight);
  const layout = layoutFlightSheet(model.samples, measure);
  assert.deepEqual(layout.glasses[0].lines.map(({text, size, serif, color}) => ({text, size, serif, color})), [
    {text: 'KILCHOMAN', size: 10.5, serif: false, color: PRINT.kicker},
    {text: 'Sanaig', size: 15, serif: true, color: PRINT.navy},
  ]);
  assert.ok(layout.list.some(line => line.text === 'Kilchoman Sanaig'));
});
