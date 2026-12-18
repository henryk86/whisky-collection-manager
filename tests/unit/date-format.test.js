import test from 'node:test';
import assert from 'node:assert/strict';
import {initializeLanguage} from '../../public/js/i18n/index.js';
import {formatDate} from '../../public/js/ui/format.js';

test('calendar dates use the application language and do not shift in other time zones', async () => {
  const previousLocation = globalThis.location;
  const previousTimeZone = process.env.TZ;
  const fetchLocale = async () => ({ok: true, json: async () => ({de: 'Deutsch', en: 'English'})});
  try {
    for (const [language, expected] of [['de', '02.03.2026'], ['en', '02 MAR 2026']]) {
      globalThis.location = {search: `?lang=${language}`};
      assert.equal(await initializeLanguage(fetchLocale), language);
      for (const zone of ['UTC', 'America/Los_Angeles', 'Pacific/Auckland']) {
        process.env.TZ = zone;
        assert.equal(formatDate('2026-03-02'), expected);
        assert.equal(formatDate(null), '–');
        assert.equal(formatDate(''), '–');
      }
    }
  } finally {
    if (previousTimeZone === undefined) delete process.env.TZ;
    else process.env.TZ = previousTimeZone;
    globalThis.location = {search: '?lang=de'};
    await initializeLanguage(fetchLocale);
    if (previousLocation === undefined) delete globalThis.location;
    else globalThis.location = previousLocation;
  }
});


test('display formatters agree on dates, timestamps, fractional quantities and monetary amounts', async () => {
  const {localizedDate, localizedDateTime, localizedNumber, localizedMoney} = await import('../../shared/display-format.js');
  assert.equal(localizedDate('2026-09-02', 'de'), '02.09.2026');
  assert.equal(localizedDate('2026-09-02', 'en'), '02 SEP 2026');
  assert.equal(localizedDate('0001-01-02', 'de'), '02.01.0001');
  assert.equal(localizedDate('0001-01-02', 'en'), '02 JAN 0001');
  assert.equal(localizedDateTime('2026-03-02T13:15:12Z', 'de', 'UTC'), '02.03.2026, 13:15:12');
  assert.match(localizedDateTime('2026-03-02T13:15:12Z', 'en', 'UTC'), /^02 MAR 2026, /);
  assert.equal(localizedDate('invalid', 'en'), '–');
  assert.equal(localizedNumber(1234.56789, 'de'), '1.234,56789');
  assert.equal(localizedNumber(1234.56789, 'en'), '1,234.56789');
  assert.equal(localizedMoney(1234.5, 'de', 'GBP'), '1.234,50 GBP');
  assert.equal(localizedMoney(1234.5, 'en', 'GBP'), '1,234.50 GBP');
  assert.equal(localizedMoney(0, 'en', 'EUR'), '0.00 EUR');
});


test('partial dates retain stored precision in both supported languages', async () => {
  const {localizedPartialDate} = await import('../../shared/display-format.js');
  for (const language of ['de', 'en']) {
    assert.equal(localizedPartialDate('2020', language), '2020');
    assert.equal(localizedPartialDate('2020-12-18', language), language === 'de' ? '18.12.2020' : '18 DEC 2020');
  }
  assert.equal(localizedPartialDate('2020-12', 'de'), 'Dezember 2020');
  assert.equal(localizedPartialDate('2020-12', 'en'), 'December 2020');
});
