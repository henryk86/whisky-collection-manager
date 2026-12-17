import test from 'node:test';
import assert from 'node:assert/strict';
import {domText, domElements} from './component-dom.js';
import {initializeLanguage, t} from '../../public/js/i18n/index.js';
import {collectionTableCell, collectionCardRating} from '../../public/js/views/collection-presentation.js';
import {createBottlePreviewFacts} from '../../public/js/views/models/warehouse-details.js';
import {bottlingDetails} from '../../public/js/domain/bottling-details.js';
import {detailField, detailGrid} from '../../public/js/ui/content.js';
import {composeMarkup} from '../../public/js/ui/render-plan.js';
import {money} from '../../public/js/views/analytics-components.js';

test('collection, warehouse, tastings and financial display agree without formatting identifiers or stored dates', async () => {
  const previous = globalThis.location;
  const fetchLocale = async () => ({ok: true, json: async () => ({de: 'Deutsch', en: 'English'})});
  const bottling = {name: 'Release', releaseYear: 2026, abv: 46.5, distillationDates: ['2011-03-02'], bottlingDate: '2026-03-02', tastings: [{rating: 89.5, tastedOn: '2026-03-02'}]};
  const bottle = {id: 'b1', number: '000123', inventoryNumber: '000123', status: 'closed', volumeType: 'standard', purchasePrice: 1234.5, currency: 'GBP', purchaseDate: '2026-03-02', volumeMl: 700};
  const before = structuredClone({bottling, bottle});
  try {
    for (const [language, date, oldDate, price, abv, score] of [
      ['de', '02.03.2026', '02.03.2011', '1.234,50 GBP', '46,5', '89,5'],
      ['en', '02 MAR 2026', '02 MAR 2011', '1,234.50 GBP', '46.5', '89.5'],
    ]) {
      globalThis.location = {search: `?lang=${language}`};
      await initializeLanguage(fetchLocale);
      const model = {bottling, bottle, displayedBottles: [bottle], score: 89.5, price: {value: bottle.purchasePrice, currency: bottle.currency}, updated: bottle.purchaseDate, tasted: bottle.purchaseDate};
      for (const [column, text] of [['purchaseDate', date], ['updated', date], ['tasted', date], ['price', price], ['abv', `${abv} %`], ['year', '2026'], ['inventory', '#000123']]) {
        assert.equal((await domText(collectionTableCell(column, model))).trim(), text);
      }
      const rating = await domElements(collectionCardRating(bottling), '[title]');
      assert.ok(rating.some(item => item.attributes.title.includes(score)));
      const facts = Object.fromEntries(bottlingDetails(bottling, () => ''));
      assert.equal(facts['forms.bottling.distillationDates'], oldDate);
      assert.equal(facts['forms.bottling.bottlingDate'], date);
      const preview = createBottlePreviewFacts({rooms: [], assignments: {}}, bottle, bottling, bottle);
      const rendered = detailGrid(composeMarkup(preview.map(([label, value]) => detailField({label, value}))), {tag: 'dl'});
      const text = await domText(rendered);
      for (const value of [date, price, abv, score, '000123', '2026']) assert.ok(text.includes(value), value);
      assert.equal(money(bottle.purchasePrice, bottle.currency), price);
      assert.equal(t('home.facts.years', {count: 1234}), language === 'de' ? '1.234 Jahre' : '1,234 years');
      assert.deepEqual({bottling, bottle}, before);
    }
  } finally {
    globalThis.location = {search: '?lang=de'};
    await initializeLanguage(fetchLocale);
    if (previous === undefined) delete globalThis.location;
    else globalThis.location = previous;
  }
});
