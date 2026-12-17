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
