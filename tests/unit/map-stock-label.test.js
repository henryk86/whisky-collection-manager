import test from 'node:test';
import assert from 'node:assert/strict';
import {createTranslator, initializeLanguage} from '../../public/js/i18n/index.js';
import {mapStockLabel} from '../../public/js/features/map/stock-label.js';
import de from '../../public/locales/de.json' with {type: 'json'};
import en from '../../public/locales/en.json' with {type: 'json'};

test('map stock labels distinguish bottles, open claims and mixed inventory in both languages', async () => {
  const fixtures = [
    [1, 0, '1 Flasche', '1 bottle'],
    [4, 0, '4 Flaschen', '4 bottles'],
    [1, 1, '1 offener Anspruch', '1 outstanding entitlement'],
    [3, 3, '3 offene Ansprüche', '3 outstanding entitlements'],
    [3, 1, '2 Flaschen · 1 offener Anspruch', '2 bottles · 1 outstanding entitlement'],
    [5, 3, '2 Flaschen · 3 offene Ansprüche', '2 bottles · 3 outstanding entitlements'],
  ];
  // Check real production locale strings, not hand-written test translations.
  for (const [locale, catalog, offset] of [['de', de, 2], ['en', en, 3]]) {
    const translate = createTranslator(catalog, en, locale);
    for (const [total, open, german, english] of fixtures) {
      const physical = total - open;
      const message = [physical && translate('map.stock.bottles', {count: physical}),
        open && translate('map.stock.claims', {count: open})].filter(Boolean).join(' · ');
      assert.equal(message, offset === 2 ? german : english);
    }
  }
  const previous = globalThis.location;
  try {
    globalThis.location = {search: '?lang=de'};
    await initializeLanguage(async url => ({ok: true, json: async () => url === '/locales/en.json' ? en : de}));
    assert.equal(mapStockLabel(3, 1), '2 Flaschen · 1 offener Anspruch');
  } finally {
    if (previous === undefined) delete globalThis.location;
    else globalThis.location = previous;
  }
});
