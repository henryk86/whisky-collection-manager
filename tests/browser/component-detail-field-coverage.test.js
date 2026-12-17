import {domText, assertDom, domElements, assertDomOrder} from './component-dom.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createDetailView} from '../../public/js/views/detail.js';
import {initializeLanguage} from '../../public/js/i18n/index.js';
import {bottlingDetails} from '../../public/js/domain/bottling-details.js';

/**
 * Renders the detail field coverage.test state.
 *
 * @param {!Object=} options Optional configuration for the operation.
 * @return {import('../../public/js/ui/render-plan.js').RenderContent} Captured detail view plan used to inspect metadata fields.
 */
function render({bottlingFields = {}, bottleFields = {}, cover = ''} = {}) {
  const previousDocument = globalThis.document;
  globalThis.document = {
    /**
     * Simulates an element query with no matches.
     * @return {Array<never>} Empty match list; the simulated root has no matching elements.
     */
    querySelectorAll: () => [],
  };
  try {
    let html = '';
    const bottling = {
      id: 'bottling-1', name: 'Testabfüllung', completionStatus: 'complete',
      distilleryIds: [], ...bottlingFields,
    };
    const bottle = {
      id: 'physical-1', inventoryNumber: '000043', volumeType: 'standard',
      status: 'open', photos: [], files: [], ...bottleFields,
    };
    createDetailView({
      state: {
        selected: bottling.id,
        collection: {bottlings: [bottling], distilleries: []},
      },
      selectors: {
        /**
         * Derives the bottles result from the supplied values.
         * @return {!Array<*>} Resulting entries in their output order.
         */
        bottles: () => [bottle],
        /**
         * Supplies the fixture cover or the no-photo state.
         * @return {string} Cover path, possibly empty.
         */
        coverPhoto: () => cover,
        /**
         * Omits distillery labels for this test.
         * @return {string} Empty label; no distillery name is supplied by this fixture.
         */
        distilleryNames: () => '',
      },
      /**
       * Captures the rendered page in the fixture for later assertions.
       *
       * @param {import('../../public/js/ui/render-plan.js').RenderContent} value Page content passed by the view.
       */
      shell: value => {html = value;},
      /**
       * Reports the navigate error condition.
       */
      navigate: () => {throw new Error('Unexpected navigation');},
      /**
       * Derives the action result from the supplied values.
       *
       * @param {function(...*): *} handler Handler called for the event.
       * @return {!Promise<*>} Promise for the asynchronous operation.
       */
      action: async handler => handler(),
    })();
    return html;
  } finally {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  }
}

test(
  'bottling detail displays persisted editable metadata including Whiskybase ID',
  async () => {
    const html = render({
      bottlingFields: {
        whiskyType: 'single_malt',
        brand: 'Marke',
        bottler: 'Abfüller X',
        ageYears: 12,
        abv: 46,
        volumeMl: 700,
        releaseYear: 2011,
        distillationYear: 1999,
        bottlingYear: 2011,
        caskType: 'Bourbon',
        caskNumber: '77',
        limitedEditionCount: 200,
        whiskybaseId: 'WB-12345',
        whiskybaseUrl: 'https://www.whiskybase.com/whiskies/whisky/12345',
        description: 'Anmerkung zur Abfüllung',
      },
    });
    for (const value of [
      'Testabfüllung',
      'Marke',
      'Abfüller X',
      '12',
      '46',
      '700',
      '2011',
      '1999',
      'Bourbon',
      '77',
      '200',
      'WB-12345',
      'Anmerkung zur Abfüllung',
    ]) {
      assert.ok((await domText(html)).includes(value), `Bottling value ${value} must be shown`);
    }
    assert.match(await domText(html), /Whiskybase-ID/);
    const links = await domElements(html, '.detail-facts-heading a.detail-whiskybase-link');
    assert.equal(links.length, 1);
    assert.equal(links[0].text.trim(), 'Whiskybase');
    assert.equal(links[0].attributes['aria-label'], 'Whiskybase-Eintrag öffnen');
    assert.equal(links[0].attributes.href, 'https://www.whiskybase.com/whiskies/whisky/12345');
    assert.equal(links[0].attributes.target, '_blank');
    assert.equal(links[0].attributes.rel, 'noopener noreferrer');
  }
);

test(
  'bottle detail shows opening date, personal comment, type and all other stored bottle facts',
  async () => {
    const html = render({
      bottleFields: {
        volumeType: 'sample',
        volumeMl: 50,
        purchaseDate: '2025-02-12',
        openedAt: '2026-10-18',
        emptiedAt: '2026-11-20',
        purchasePrice: 9.95,
        currency: 'GBP',
        merchant: 'Händler Z',
        comment: 'Meine Notiz\nZweite Zeile <script>alert(1)</script>',
      },
    });
    await assertDom(html, "dt:has(+ dd)", {text: "Öffnungsdatum", nextText: new RegExp("^18\\.10\\.2026$")});
    await assertDom(html, "dt:has(+ dd)", {text: "Leerdatum", nextText: new RegExp("^20\\.11\\.2026$")});
    await assertDom(html, "dt", {text: "Persönlicher Kommentar"});
    assert.match(await domText(html), new RegExp("Meine Notiz\\nZweite Zeile <script>alert\\(1\\)<\\/script>"));
    await assertDom(html, "script", {text: "alert(1)"}, true);
    await assertDom(html, "dt:has(+ dd)", {text: "Flaschentyp", nextText: new RegExp("^Sample / Probeflasche$")});
    await assertDom(html, "dt:has(+ dd)", {text: "Kauf", nextText: new RegExp("^12\\.02\\.2025$")});
    await assertDom(html, "dt:has(+ dd)", {text: "Preis", nextText: new RegExp("^9,95 GBP$")});
    await assertDom(html, "dt:has(+ dd)", {text: "Händler", nextText: new RegExp("^Händler Z$")});
    await assertDom(html, "dt:has(+ dd)", {text: "Füllmenge", nextText: new RegExp("^50 ml$")});
    assert.match(await domText(html), /#000043/);
    assert.match(await domText(html), /Geöffnet/);
  }
);

test(
  'empty optional bottle fields are omitted; standard bottle type is still explicit',
  async () => {
    const html = render({
      bottleFields: {
        openedAt: '', comment: '  ',
        purchasePrice: null,
      },
    });
    await assertDom(html, "dt", {text: "Öffnungsdatum"}, true);
    await assertDom(html, "dt", {text: "Leerdatum"}, true);
    await assertDom(html, "dt", {text: "Persönlicher Kommentar"}, true);
    await assertDom(html, "dt:has(+ dd)", {text: "Flaschentyp", nextText: new RegExp("^Normale Flasche$")});
    await assertDom(html, "dt", {text: "Preis"}, true);
    assert.equal(bottlingDetails({whiskybaseId: '   ', distilleryIds: []}, () => '', []).length, 0);
  }
);

test('legacy unsafe or conflicting Whiskybase references are not displayed as links', async () => {
  for (const whiskybaseUrl of ['javascript:alert(1)', 'data:text/html,test', 'vbscript:msgbox(1)', 'https://evil.example/whiskies/whisky/123', 'https://whiskybase.com/whiskies/whisky/456']) {
    const html = render({bottlingFields: {whiskybaseUrl, whiskybaseId: '123'}});
    assert.equal((await domElements(html, '.detail-whiskybase-link, a[href*="whiskybase.com"]')).length, 0);
    assert.match(await domText(html), /Whiskybase-ID/);
  }
});


test('bottling tags are the final facts panel content and omitted when empty', async () => {
  const html = render({bottlingFields: {
    abv: 46, tags: ['Rarität', 'Sammlerstück'], description: 'Kommentar zur Abfüllung',
    whiskybaseUrl: 'https://www.whiskybase.com/whiskies/whisky/12345',
  }, bottleFields: {tags: ['Geschenk']}});
  await assertDomOrder(html, '.detail-facts-heading h3', '.detail-facts-heading .detail-whiskybase-link',
    '.detail-bottling-facts [data-ds-detail-grid]', '.detail-bottling-facts > p', '.detail-bottling-facts > .tag-list:last-child');
  assert.equal((await domElements(html, '.detail-bottling-section > .tag-list')).length, 0);
  assert.equal((await domElements(html, '.detail-bottling-facts > .tag-list .tag-origin-bottling')).length, 2);
  assert.equal((await domElements(html, '.bottle-entry .tag-list .tag-origin-bottle')).length, 1);
  assert.equal((await domElements(render(), '.detail-bottling-facts > .tag-list, .detail-whiskybase-link')).length, 0);
});


test('confirmed characteristics are system tags, ordered before stored tags and omitted when unknown', async () => {
  const confirmed = {coloured: false, chillFiltered: false, caskStrength: true, singleCask: true};
  const opposite = {coloured: true, chillFiltered: true, caskStrength: false, singleCask: false};
  const unknown = Object.fromEntries(Object.keys(confirmed).map(key => [key, null]));
  const labels = ['Ohne Farbstoff', 'Nicht kühlfiltriert', 'Fassstärke', 'Einzelfassabfüllung'];
  for (const [fields, expected] of [
    [confirmed, Object.keys(confirmed)],
    [opposite, []],
    [unknown, []],
    [{}, []],
    ...Object.keys(confirmed).map(key => [{...opposite, [key]: confirmed[key]}, [key]]),
  ]) {
    const html = render({bottlingFields: {...fields, abv: 46, tags: ['Favorit']}, cover: '/images/cover.png'});
    const chips = await domElements(html, '.detail-bottling-facts > .tag-list:last-child .tag-chip');
    assert.deepEqual(chips.slice(0, -1).map(item => item.attributes['data-system-tag']), expected);
    assert.deepEqual(chips.slice(0, -1).map(item => item.text.trim()), expected.map(key => labels[Object.keys(confirmed).indexOf(key)]));
    assert.equal(chips.at(-1).text.trim(), 'Favorit');
    assert.equal(chips.length, expected.length + 1);
    assert.equal((await domElements(html, '.hero-photo .tag-chip, .detail-bottling-facts [data-ds-detail-grid] [data-system-tag]')).length, 0);
    const icons = await domElements(html, '.tag-chip-system > svg[aria-hidden="true"]');
    assert.equal(icons.length, expected.length);
    assert.ok(icons.every(icon => icon.namespace === 'http://www.w3.org/2000/svg'));
    assert.equal((await domElements(html, '.detail-bottling-facts [data-ds-detail-field="fact"]')).length, 1);
    assert.equal((await domElements(html, '.detail-bottling-facts > .tag-list')).length, 1);
  }
  const noPhoto = render({bottlingFields: confirmed});
  assert.equal((await domElements(noPhoto, '.detail-bottling-facts > .tag-list:last-child .tag-chip-system')).length, 4);
  assert.equal((await domElements(noPhoto, '.hero-photo .image-placeholder')).length, 1);
  assert.equal((await domElements(render({bottlingFields: unknown}), '.detail-bottling-facts > .tag-list')).length, 0);
});

test('bottle detail formats prices and calendar dates in the active application language', async () => {
  const previousLocation = globalThis.location;
  const fetchLocale = async () => ({ok: true, json: async () => ({de: 'Deutsch', en: 'English'})});
  try {
    for (const [language, labels, dates, prices] of [
      ['de', ['Kauf', 'Öffnungsdatum', 'Leerdatum', 'Preis'], ['02.03.2026', '03.04.2026', '04.05.2026'], ['19,50 GBP', '0,00 EUR', '1.234,56 GBP']],
      ['en', ['Purchased', 'Opening date', 'Date emptied', 'Price'], ['02 MAR 2026', '03 APR 2026', '04 MAY 2026'], ['19.50 GBP', '0.00 EUR', '1,234.56 GBP']],
    ]) {
      globalThis.location = {search: `?lang=${language}`};
      assert.equal(await initializeLanguage(fetchLocale), language);
      for (const [index, purchasePrice] of [19.5, 0, 1234.56].entries()) {
        const html = render({bottleFields: {
          purchasePrice, currency: index === 1 ? undefined : 'GBP',
          purchaseDate: '2026-03-02', openedAt: '2026-04-03', emptiedAt: '2026-05-04',
        }});
        const fields = await domElements(html, '.bottle-entry-facts dt');
        const values = Object.fromEntries(fields.map(field => [field.text, field.nextText]));
        assert.deepEqual(labels.map(label => values[label]), [...dates, prices[index]]);
      }
    }
  } finally {
    globalThis.location = {search: '?lang=de'};
    await initializeLanguage(fetchLocale);
    if (previousLocation === undefined) delete globalThis.location;
    else globalThis.location = previousLocation;
  }
});
