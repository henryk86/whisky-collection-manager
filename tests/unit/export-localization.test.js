import test from 'node:test';
import assert from 'node:assert/strict';
import {exportLocalization} from '../../server/exports/localization.js';
import {exportDateFormatter} from '../../shared/export-date.js';
import {initializeLanguage} from '../../public/js/i18n/index.js';
import {flightSheetModel} from '../../public/js/features/tasting-flight/model.js';

test('export dates are unambiguous in English and unchanged in German', () => {
  const de = exportLocalization('de');
  const en = exportLocalization('en');
  assert.equal(de.date('2001-03-04'), '04.03.2001');
  assert.equal(en.date('2001-03-04'), '04 Mar 2001');
  assert.equal(en.date('2001-04-03'), '03 Apr 2001');
  assert.equal(en.date('2012-02-29'), '29 Feb 2012');
  assert.equal(exportDateFormatter('en').format(new Date('2001-03-04T00:00:00Z')), en.date('2001-03-04'));
  assert.equal(de.number(42.5), '42,5');
  assert.equal(en.number(42.5), '42.5');
  assert.equal(en.language, 'en');
  for (const value of ['2001', '2001-02-29', '0000-01-01', '', null, undefined]) {
    assert.equal(de.date(value), value);
    assert.equal(en.date(value), value);
  }
  for (const language of [null, 'fr', '../../package']) {
    const fallback = exportLocalization(language);
    assert.equal(fallback.language, 'de');
    assert.equal(fallback.date('2001-03-04'), '04.03.2001');
  }
});


test('printable flight uses the same unambiguous date in the selected language', async () => {
  const previous = globalThis.location;
  const load = async () => ({ok: true, json: async () => ({de: 'Deutsch', en: 'English'})});
  const collection = {bottlings: [{id: 'b1', name: 'Release'}]};
  const flight = {name: 'Flight', date: '2001-03-04', planItems: [{bottlingId: 'b1'}], tastingIds: []};
  try {
    for (const language of ['de', 'en']) {
      globalThis.location = {search: `?lang=${language}`};
      await initializeLanguage(load);
      assert.equal(flightSheetModel(collection, flight).date, exportLocalization(language).date(flight.date));
    }
  } finally {
    if (previous === undefined) delete globalThis.location;
    else globalThis.location = previous;
    await initializeLanguage(load);
  }
});
