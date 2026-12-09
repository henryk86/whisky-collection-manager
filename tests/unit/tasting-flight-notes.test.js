import test from 'node:test';
import assert from 'node:assert/strict';
import german from '../../public/locales/de.json' with {type: 'json'};
import english from '../../public/locales/en.json' with {type: 'json'};
import {FLAVOR_AXES} from '../../shared/flavor-profile.js';
import {notePageGroups, NOTES_DENSITIES} from '../../public/js/features/tasting-flight/notes-options.js';
import {layoutNotePages, NOTE_CLEARANCE, NOTES_HEADER_RULE, NOTES_FOOTER_RULE} from '../../public/js/features/tasting-flight/notes-layout.js';
import {MM, textBounds} from '../../public/js/features/tasting-flight/layout.js';
import {QR_SIZE} from '../../public/js/features/tasting-flight/qr.js';
import {TextPdf} from '../../public/js/features/insurance/pdf.js';

const samples = [
  {title: 'Double Barrel Macallan / Laphroaig DL', subtitle: ''},
  {title: 'Big Peat 1992 - The Gold Edition DL', subtitle: 'The Vintage Series'},
  {title: 'Kilchoman 03-year-old', subtitle: '100% Islay - Inaugural Release'},
  {title: 'Big Peat 15th Anniversary', subtitle: 'Limited Edition'},
  {title: 'Black Bottle Blended Scotch Whisky', subtitle: ''},
  {title: 'Islay South Coast 12-year-old BW', subtitle: ''},
].map(sample => ({...sample, cask: '', facts: '', years: ''}));
const measure = (value, size) => Array.from(value).length * size * 0.53;

const labelsFor = messages => ({
  axes: FLAVOR_AXES.map(axis => messages[`flavor.axis.${axis}`]),
  categories: ['nose', 'palate', 'finish'].map(key => messages[`forms.bottling.${key}`]),
  rating: messages['tasting.rating'],
  comment: messages['tasting.ratingComment'],
});

test('all supported note densities paginate without missing or repeating a sample', () => {
  assert.deepEqual(NOTES_DENSITIES, [1, 2, 3, 4, 6]);
  for (let count = 1; count <= 6; count++) {
    assert.deepEqual(notePageGroups(count, 0), []);
    for (const density of NOTES_DENSITIES) {
      const groups = notePageGroups(count, density);
      assert.equal(groups.length, Math.ceil(count / density));
      assert.deepEqual(groups.flat(), Array.from({length: count}, (_, i) => i));
      assert.ok(groups.every(group => group.length > 0 && group.length <= density));
    }
  }
  assert.deepEqual(notePageGroups(5, 3), [[0, 1, 2], [3, 4]]);
  assert.deepEqual(notePageGroups(6, 4), [[0, 1, 2, 3], [4, 5]]);
  for (const invalid of [-1, 5, 7, 1.5, NaN]) assert.throws(() => notePageGroups(6, invalid), RangeError);
  assert.throws(() => notePageGroups(0, 2), RangeError);
});

test('partially occupied note pages keep the chosen slot geometry and writing layout', () => {
  for (const messages of [german, english]) {
    const labels = labelsFor(messages);
    for (const density of NOTES_DENSITIES) {
      const repeated = Array.from({length: 6}, () => samples[2]);
      const reference = layoutNotePages(repeated.slice(0, density), density, measure, labels)[0];
      for (let count = 1; count <= 6; count++) {
        const pages = layoutNotePages(repeated.slice(0, count), density, measure, labels);
        assert.ok(pages);
        for (const page of pages) {
          for (const [slot, block] of page.blocks.entries()) {
            const expected = reference.blocks[slot];
            assert.deepEqual(block.bounds, expected.bounds, `${count} samples, density ${density}, slot ${slot}`);
            assert.equal(block.writingRows, expected.writingRows);
            assert.equal(block.radarRadius, expected.radarRadius);
            assert.deepEqual(block.radarBounds, expected.radarBounds);
            assert.equal(block.firstWritingTop, expected.firstWritingTop);
            assert.equal(block.lastWritingLine, expected.lastWritingLine);
            assert.equal(block.ratingTop, expected.ratingTop);
            assert.deepEqual(block.texts.slice(1), expected.texts.slice(1));
            assert.deepEqual(block.strokes, expected.strokes);
          }
        }
      }
    }
  }
});

test('localized notes retain all axes, handwriting space and measured clearance for every occupancy', () => {
  for (const messages of [german, english]) {
    const labels = labelsFor(messages);
    for (let count = 1; count <= 6; count++) {
      for (const density of NOTES_DENSITIES) {
        const pages = layoutNotePages(samples.slice(0, count), density, measure, labels);
        assert.ok(pages, `layout for ${count} samples at density ${density}`);
        assert.deepEqual(pages.map(page => page.blocks.map(block => block.sampleIndex)), notePageGroups(count, density));
        for (const page of pages) for (const block of page.blocks) {
          assert.ok(block.bounds.top >= NOTES_HEADER_RULE);
          assert.ok(block.bounds.bottom <= NOTES_FOOTER_RULE);
          assert.ok(block.ratingTop - block.lastWritingLine >= NOTE_CLEARANCE - 0.001);
          assert.ok(block.radarBounds.bottom + NOTE_CLEARANCE <= block.bounds.bottom + 0.001);
          const writing = block.texts.filter(line => labels.categories.includes(line.text));
          assert.equal(writing.length, 3);
          const score = block.texts.find(line => line.text === labels.rating);
          assert.ok(score);
          assert.ok(textBounds(score, measure).top >= block.lastWritingLine + NOTE_CLEARANCE - 0.001);
          const compact = block.bounds.right - block.bounds.left < 100 * MM;
          if (compact) assert.ok(block.firstWritingTop - block.radarBounds.bottom >= NOTE_CLEARANCE - 0.001);
          else {
            assert.ok(textBounds(score, measure).right < block.radarBounds.left);
            const ruled = block.strokes.filter(stroke => stroke.color === '#c8c8c2' && stroke.y1 === stroke.y2 && stroke.y1 <= block.lastWritingLine + 0.001);
            assert.ok(ruled.every(stroke => stroke.x2 + NOTE_CLEARANCE <= block.radarBounds.left + 0.001));
          }
          assert.ok(labels.axes.every(axis => block.texts.some(line => line.text === axis)));
          assert.ok(['0', '2', '4', '6', '8', '10'].every(score => block.texts.some(line => line.text === score)));
          assert.equal(block.texts[0].text, String(block.sampleIndex + 1).padStart(2, '0'));
          assert.equal(block.strokes.filter(stroke => stroke.color === '#bd9862').length, FLAVOR_AXES.length);
          assert.ok(block.radarRadius >= 14 * MM);
        }
      }
    }
    assert.deepEqual(layoutNotePages(samples, 0, measure, labels), []);
  }
});

test('long identities wrap on compact note pages, and impossible content fails safely', () => {
  const long = {...samples[0], title: 'Double Barrel Macallan / Laphroaig DL - Special Anniversary Edition', subtitle: 'Selected for the anniversary'};
  const pages = layoutNotePages([long, ...samples.slice(1)], 6, measure, labelsFor(german));
  assert.ok(pages);
  const block = pages[0].blocks[0];
  assert.ok(block.texts.filter(line => line.serif && line.color === '#092039').length > 1);
  assert.equal(block.texts.filter(line => line.serif && line.color === '#092039').map(line => line.text).join(' '), long.title);
  assert.equal(layoutNotePages([{...long, title: 'Long '.repeat(1000)}], 1, measure, labelsFor(german)), null);
});

test('PDF page writer mixes exact A4 orientations and native ruled lines without changing legacy report pages', async () => {
  const pdf = new TextPdf('landscape');
  pdf.addPage();
  pdf.setPointPage('portrait');
  pdf.line(30, 40, 100, 40, '#bd9862', 0.5);
  assert.throws(() => pdf.setPointPage('landscape'));
  pdf.addPage();
  pdf.addPage();
  const result = await pdf.finish().text();
  assert.equal((result.match(/\/MediaBox \[0 0 841\.89 595\.28\]/g) || []).length, 1);
  assert.equal((result.match(/\/MediaBox \[0 0 595\.28 841\.89\]/g) || []).length, 2);
  assert.match(result, /\/Count 3\b/);
  assert.match(result, /30\.000 801\.890 m 100\.000 801\.890 l S/);
});


test('optional QR squares fit the note headings without consuming the writing or radar areas', () => {
  for (const messages of [german, english]) {
    const labels = labelsFor(messages);
    for (let count = 1; count <= 6; count++) {
      for (const density of NOTES_DENSITIES) {
        const pages = layoutNotePages(samples.slice(0, count), density, measure, labels, true);
        assert.ok(pages, `QR layout for ${count} samples at density ${density}`);
        assert.deepEqual(pages.map(page => page.blocks.map(block => block.sampleIndex)), notePageGroups(count, density));
        for (const page of pages) for (const block of page.blocks) {
          const qr = block.qrBounds;
          assert.ok(Math.abs(qr.right - qr.left - QR_SIZE) < 0.001);
          assert.ok(Math.abs(qr.bottom - qr.top - QR_SIZE) < 0.001);
          assert.equal(qr.right, block.bounds.right);
          assert.ok(qr.top >= block.bounds.top && qr.bottom <= block.bounds.bottom);
          assert.ok(qr.bottom < block.radarBounds.top || qr.left > block.radarBounds.right);
          for (const value of block.texts) {
            const box = textBounds(value, measure);
            assert.ok(box.right <= qr.left || box.left >= qr.right || box.bottom <= qr.top || box.top >= qr.bottom);
          }
          assert.equal(block.writingRows, {1: 6, 2: 4, 3: 2, 4: 2, 6: 1}[density]);
          assert.ok(block.ratingTop - block.lastWritingLine >= NOTE_CLEARANCE - 0.001);
          assert.ok(block.radarRadius >= 14 * MM);
        }
        const without = layoutNotePages(samples.slice(0, count), density, measure, labels);
        assert.ok(without.every(page => page.blocks.every(block => !block.qrBounds)));
      }
    }
  }
});
