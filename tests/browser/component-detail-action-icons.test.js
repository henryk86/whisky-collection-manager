import {domElements, domText, domMatches, domIndex, domContains, domScope, assertDom, visibleComponentPage} from './component-dom.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {initializeLanguage} from '../../public/js/i18n/index.js';
import {renderBottleMediaFields, renderBottlePhotoList, renderBottlePhotos} from '../../public/js/ui/bottle-photos.js';
import {renderPhotoTiles} from '../../public/js/ui/bottle-attachments.js';
import {shelfPanel} from '../../public/js/views/warehouse-presentation.js';
import {createDetailView} from '../../public/js/views/detail.js';
import {createBottleForm} from '../../public/js/features/forms/bottle.js';
import {createBottlingForm} from '../../public/js/features/forms/bottling.js';
import {createSelectors} from '../../public/js/domain/selectors.js';
import {composeMarkup} from '../../public/js/ui/render-plan.js';
import {collectionFixture} from '../helpers/fixtures.js';
import {inventoryScanIcon, editIcon, deleteIcon, cameraIcon} from '../../public/js/ui/action-icons.js';

/**
 * Selects the rendered action button for native DOM assertions.
 *
 * @param {*} html Captured render content to inspect.
 * @param {*} action Operation or action callback to invoke.
 * @return {*} Result computed from the supplied inputs.
 */
function button(html, action) {
  return domScope(html, `button[data-act="${action}"]`);
}

/**
 * Validates the detail markup state and rejects invalid inputs.
 *
 * @param {!Object=} options Options controlling the operation.
 * @return {import('../../public/js/ui/render-plan.js').RenderContent} Captured detail view plan used to inspect action icons.
 */
function detailMarkup({photos = [], warehouse = null} = {}) {
  const originalDocument = globalThis.document;
  globalThis.document = {
    /**
     * Simulates an element query with no matches.
     * @return {Array<never>} Empty match list; the simulated root has no matching elements.
     */
    querySelectorAll: () => [],
  };
  try {
    let html = '';
    createDetailView({
      state: {
        selected: 'bottling-a',
        warehouse,
        collection: {
          bottlings: [{
            id: 'bottling-a', name: 'Example Whisky',
            bottles: [],
          }],
        },
      },
      selectors: {
        /**
         * Derives the bottles result from the supplied values.
         * @return {!Array<*>} Resulting entries in their output order.
         */
        bottles: () => [{
          id: 'physical-a', inventoryNumber: '001', status: 'closed',
          photos, files: [{id: 'file-a', name: 'Beleg.pdf', size: 1234}],
        }],
        /**
         * Simulates a bottling without a cover photo.
         * @return {string} Empty path to exercise the no-photo state.
         */
        coverPhoto: () => '',
        /**
         * Omits distillery labels for this test.
         * @return {string} Empty label; no distillery name is supplied by this fixture.
         */
        distilleryNames: () => '',
      },
      /**
       * Captures the rendered page in the fixture for later assertions.
       *
       * @param {import('../../public/js/ui/render-plan.js').RenderContent} markup Page content passed by the view.
       */
      shell: markup => {html = markup;},
      /**
       * Reports the navigate error condition.
       */
      navigate: () => {throw Error('Unexpected navigation');},
      /**
       * Derives the action result from the supplied values.
       *
       * @param {*} fn Function called during this operation.
       * @return {!Promise<*>} Promise for the asynchronous operation.
       */
      action: async fn => fn(),
    })();
    return html;
  } finally {
    if (originalDocument === undefined) delete globalThis.document;
    else globalThis.document = originalDocument;
  }
}

test(
  'the physical-bottle edit dialog uses the same scanner SVG as the header',
  async () => {
    const owner = {id: 'bottling-a', name: 'Example Whisky'};
    const form = createBottleForm({
      state: {collection: {bottlings: [owner]}},
      selectors: {
        /**
         * Omits distillery labels for this test.
         * @return {string} Empty label; no distillery name is supplied by this fixture.
         */
        distilleryNames: () => '',
      },
    })({id: 'physical-a'}, owner.id);
    const scan = button(form, 'scan-into-bottle');
    assert.ok(await domContains(scan, inventoryScanIcon));
    await assertDom(scan, "span", {text: "Etikett scannen"});
    assert.equal((/▣/.test(await domText(scan)) || await domMatches(scan, "text")), false);
  }
);

test(
  'the bottling and individual-bottle buttons show edit and delete SVGs before labels',
  async () => {
    const html = detailMarkup();
    for (const action of ['edit-bottling', 'edit-bottle']) {
      assert.ok(await domContains(button(html, action), editIcon), action);
      await assertDom(button(html, action), "svg + span", {text: "Bearbeiten"});
    }
    for (const action of ['delete-bottling', 'delete-bottle', 'delete-file']) {
      assert.ok(await domContains(button(html, action), deleteIcon), action);
      await assertDom(button(html, action), "svg + span", {text: "Löschen"});
    }
    assert.ok((await domElements(button(html, 'delete-file'), '[aria-label="Datei Beleg.pdf löschen"]')).length > 0);
  }
);

test(
  'physical-bottle detail offers direct Umlagern while the Lagerort fact stays labelled',
  async () => {
    const html = detailMarkup();
    const relocation = button(html, 'warehouse-assign');
    await assertDom(relocation, "button[data-id=\"physical-a\"]");
    await assertDom(relocation, "button", {text: "Umlagern"});
    await assertDom(relocation, "button", {text: "Lagerort"}, true);
  }
);

test(
  'a bottle storage-location link identifies the exact physical bottle',
  async () => {
    const warehouse = {
      rooms: [{
        id: 'room-a', name: 'Whiskyzimmer', furniture: [{
          id: 'furniture-a',
          name: 'Vitrine',
          shelves: [{id: 'shelf-a', name: 'Fach 2'}],
        }],
      }], assignments: {'physical-a': 'shelf-a'},
    };
    const link = button(detailMarkup({warehouse}), 'warehouse-focus');
    assert.ok((await domElements(link, '[data-id="shelf-a"]')).length > 0);
    assert.ok((await domElements(link, '[data-bottle-id="physical-a"]')).length > 0);
    assert.match(await domText(link), /Whiskyzimmer \/ Vitrine \/ Fach 2/);
    assert.equal((await domElements(detailMarkup(), '[data-act="warehouse-focus"]')).length, 0, 'a bottle without a known location must not present a location link');
  }
);

test(
  'the redundant photo ownership note is absent from the detail page',
  async () => {
    assert.doesNotMatch(await domText(detailMarkup()), /Fotos gehören jeweils einer physischen Flasche/);
  }
);

test(
  'photo editor uses only the shared pencil icon, with an accessible tooltip like the cutout button',
  async () => {
    const html = detailMarkup({photos: [{id: 'photo-a', path: 'bottle.webp'}]});
    const edit = button(html, 'photo-editor-open');
    assert.equal((await domElements(html, '[data-act="cutout-open"]')).length, 0, 'no redundant second gallery button');
    assert.ok(await domContains(edit, editIcon), 'the existing pencil icon is reused');
    assert.ok((await domElements(edit, '[title="Flaschenbild bearbeiten"]')).length > 0);
    assert.ok((await domElements(edit, '[aria-label="Flaschenbild bearbeiten"]')).length > 0);
    assert.equal((new RegExp("Anpassen|Adjust").test(await domText(edit))), false);
  }
);

test(
  'physical bottle layout uses the first sorted photo as a large preview and preserves every gallery action',
  async () => {
    const html = detailMarkup({
      photos: [
        {
          id: 'second-first',
          path: 'bottle-first.webp',
          source: 'whiskybase',
          cutout: {path: 'cutout-first.webp'},
        },
        {id: 'original-second', path: 'bottle-second.webp', source: 'external'},
      ],
    });
    const card = domScope(html, "#bottle-physical-a");
    await assertDom(card, "[class=\"bottle-entry-main-photo\"][data-act=\"open-photo\"][data-bottle-photo-preview=\"physical-a\"]");
    assert.ok((await domElements(card, '[class="bottle-entry-visual"]')).length > 0);
    assert.ok((await domElements(card, '[class="bottle-entry-head"]')).length > 0);
    assert.ok((await domElements(card, '[class="bottle-entry-facts"]')).length > 0);
    await assertDom(html, ".bottle-entry-list > .bottle.bottle-entry", {}, false, 'bottle cards must not be wrapped in an additional panel');
    await assertDom(html, ".panel > .bottle.bottle-entry", {}, true, 'no nested panel around the physical-bottle card');
    await assertDom(card, "[class=\"bottle-entry-data-title\"]", {"text": new RegExp("Flaschendaten")});
    assert.ok((await domElements(card, '[class="bottle-entry-gallery"]')).length > 0);
    await assertDom(card, "h4", {"text": new RegExp("^Fotos \\(2\\)$")});
    assert.ok((await domElements(card, '[class="bottle-photo-add-actions"]')).length > 0);
    assert.ok((await domElements(card, '[class="bottle-documents"]')).length > 0);
    assert.ok(await domIndex(card, '.bottle-entry-visual') < await domIndex(card, '.bottle-entry-content'));
    assert.ok(await domIndex(card, '.bottle-entry-content') < await domIndex(card, '.bottle-entry-gallery'));
    assert.ok(await domIndex(card, '.bottle-entry-gallery') < await domIndex(card, '.bottle-documents'));
    assert.ok(await domIndex(card, '.bottle-entry-visual') < await domIndex(card, '[data-photo-list="physical-a"]'));
    assert.equal((await domElements(card, '[data-photo-list="physical-a"]')).length, 1);
    assert.equal((await domElements(card, '[data-photo-tile]')).length, 2);
    assert.equal((await domElements(card, '[data-act="photo-editor-open"]')).length, 2);
    assert.equal((await domElements(card, '[data-act="delete-photo"]')).length, 2);
    assert.equal((await domElements(card, '[data-photo-drag]')).length, 2);
    assert.equal((await domElements(card, '[data-act="move-photo"]')).length, 4);
    assert.equal((await domElements(card, '[data-bottle-photos="physical-a"]')).length, 2);
    const camera = domScope(card, 'label.photo-capture');
    const [icon] = await domElements(camera, 'svg.ui-symbol');
    assert.equal(icon.attributes['aria-hidden'], 'true');
    assert.deepEqual((await domElements(camera, 'svg path, svg circle')).map(node => node.attributes),
      (await domElements(cameraIcon, 'svg path, svg circle')).map(node => node.attributes));
    await assertDom(camera, '.add-action-label', {text: /Foto aufnehmen/});
    assert.equal((await domElements(camera, 'input[type="file"][capture="environment"][data-bottle-photos="physical-a"]')).length, 1);
    assert.equal((await domElements(card, '[data-bottle-files="physical-a"]')).length, 1);
    await assertDom(card, ".bottle-main-source", {text: /WB/});
    await assertDom(card, ".photo-source", {text: /REF/});
    await assertDom(card, ".bottle-main-cutout");
    assert.ok(
      await domIndex(card, '[src*="bottle-first.webp"]') < await domIndex(card, '[data-photo-list="physical-a"]'),
      'first sorted photo is in preview'
    );
  }
);

test(
  'without an image the physical bottle card expands and still offers uploads and documents',
  async () => {
    const html = detailMarkup();
    await assertDom(html, '.bottle-entry.without-photos');
    assert.equal((await domElements(html, '[class="bottle-entry-visual"]')).length, 0);
    assert.equal((await domElements(html, '[class="bottle-entry-main-photo"]')).length, 0);
    assert.ok((await domElements(html, '[class="bottle-entry-gallery"]')).length > 0);
    assert.ok((await domElements(html, '[class="bottle-photo-add-actions"]')).length > 0);
    await assertDom(html, "[class=\"bottle-entry-data-title\"]", {"text": new RegExp("Flaschendaten")});
    assert.ok((await domElements(html, '[data-bottle-photos="physical-a"]')).length > 0);
    assert.ok((await domElements(html, '[data-bottle-files="physical-a"]')).length > 0);
    assert.ok((await domElements(html, '[data-act="edit-bottle"]')).length > 0);
    assert.ok((await domElements(html, '[data-act="delete-bottle"]')).length > 0);
  }
);


test('bottle actions, split controls and uploads keep the common 44px geometry', async () => {
  const page = await visibleComponentPage(detailMarkup({photos: [{id: 'photo-a', path: 'bottle.webp'}]}));
  try {
    for (const width of [320, 390, 768, 1024, 1440]) {
      await page.setViewportSize({width, height: 900});
      for (const theme of ['light', 'dark']) {
        await page.evaluate(value => {document.documentElement.dataset.theme = value;}, theme);
        const metrics = await page.locator('#bottle-physical-a').evaluate(card => {
          const controls = [...card.querySelectorAll('.bottle-entry-actions > .btn, .bottle-entry-actions .ds-split-button > .btn, .document-download, button[data-act="mark-purchase-evidence"], button[data-act="delete-file"], .ds-file-action')];
          return {
            controls: controls.map(node => ({name: node.textContent.trim() || node.getAttribute('aria-label'), height: node.getBoundingClientRect().height, shared: node.matches('.ds-button, .ds-file-action')})),
            overflow: card.scrollWidth - card.clientWidth,
            special: [...card.querySelectorAll('[data-act="photo-editor-open"], [data-act="move-photo"]')].map(node => node.getBoundingClientRect().height),
          };
        });
        assert.equal(metrics.controls.length, 10, 'all expected regular controls present');
        for (const control of metrics.controls) {
          assert.ok(control.shared, control.name);
          assert.ok(control.height >= 43.9, `${width}/${theme}: ${control.name} = ${control.height}px`);
        }
        assert.ok(metrics.overflow <= 1, `${width}/${theme}: bottle card overflows`);
        assert.ok(metrics.special.length >= 3);
        assert.ok(metrics.special.some(height => height < 44), 'compact gallery tools remain compact');
      }
    }
    // The native input remains keyboard-focusable, even though its visible
    // activation surface is the shared upload label.
    const input = page.locator('#bottle-physical-a [data-bottle-files]');
    await input.focus();
    assert.equal(await input.evaluate(node => document.activeElement === node), true);
    if (process.env.WCM_BUTTON_SCREENSHOT) {
      await page.locator('#bottle-physical-a').screenshot({path: process.env.WCM_BUTTON_SCREENSHOT, animations: 'disabled'});
    }
  } finally {
    await page.locator('#component-layout').evaluate(node => node.remove());
  }
});


test('photo, camera and document controls share one surface in detail and both bottle editors', async () => {
  const state = {collection: collectionFixture()};
  const selectors = createSelectors(state);
  const owner = state.collection.bottlings[0];
  const bottle = createBottleForm({state, selectors})(owner.bottles[0], owner.id);
  const first = createBottlingForm({state, selectors})();
  const page = await visibleComponentPage(composeMarkup(detailMarkup(), bottle, first));
  try {
    assert.equal(await page.locator('#bottle-form [data-draft-media]').count(), 2);
    assert.equal(await page.locator('#bottling-form [data-draft-media]').count(), 2);
    assert.equal(await page.locator('#bottle-form [data-draft-media]').nth(1).getAttribute('aria-label'), 'Dateien & Nachweise');
    assert.equal(await page.locator('#bottling-form [data-draft-media]').nth(1).getAttribute('aria-label'), 'Dateien & Nachweise dieser ersten Flasche');
    assert.equal(await page.locator('#bottle-form input[name="photos"][multiple]').count(), 1);
    assert.equal(await page.locator('#bottle-form input[name="photoCapture"][capture="environment"][accept="image/*"]').count(), 1);
    assert.equal(await page.locator('#bottle-form input[name="documents"][multiple]').count(), 1);
    assert.equal(await page.locator('#bottling-form input[name="firstPhotos"][multiple]').count(), 1);
    assert.equal(await page.locator('#bottling-form input[name="firstPhotoCapture"][capture="environment"][accept="image/*"]').count(), 1);
    assert.equal(await page.locator('#bottling-form input[name="firstFiles"][multiple]').count(), 1);
    assert.equal(await page.locator('form input[data-bottle-photos], form input[data-bottle-files]').count(), 0, 'editor selection must not trigger immediate detail upload');
    assert.equal(await page.locator('form [data-act="clear-draft-media"]:visible').count(), 0);
    for (const width of [320, 390, 768, 1024, 1440]) {
      await page.setViewportSize({width, height: 900});
      for (const theme of ['light', 'dark']) {
        await page.evaluate(value => {document.documentElement.dataset.theme = value;}, theme);
        const controls = page.locator('#component-layout .ds-file-action');
        const surfaces = await controls.evaluateAll(nodes => nodes.map(node => {
          const css = getComputedStyle(node);
          return {border: css.border, radius: css.borderRadius, background: css.backgroundColor, color: css.color, fontWeight: css.fontWeight, height: node.getBoundingClientRect().height};
        }));
        assert.equal(surfaces.length, 9);
        for (const surface of surfaces) {
          assert.match(surface.border, /^1px dashed /);
          assert.equal(surface.height, 44);
          assert.deepEqual(surface, surfaces[0], `${width}/${theme}: uniform upload control surface`);
        }
        // Both pointer hover and native keyboard focus must target the visible label.
        const hoverSurfaces = [];
        for (const control of await controls.all()) {
          await control.hover();
          hoverSurfaces.push(await control.evaluate(node => getComputedStyle(node).backgroundColor));
        }
        assert.ok(hoverSurfaces.every(color => color === hoverSurfaces[0]));
        assert.notEqual(hoverSurfaces[0], surfaces[0].background);
        await page.keyboard.press('Tab');
        for (const control of await controls.all()) {
          await control.locator('input').focus();
          const focus = await control.evaluate(node => ({style: getComputedStyle(node).outlineStyle, width: getComputedStyle(node).outlineWidth}));
          assert.deepEqual(focus, {style: 'solid', width: '2px'});
        }
        await page.evaluate(() => document.activeElement?.blur());
        await page.mouse.move(0, 0);
      }
    }
  } finally {
    await page.locator('#component-layout').evaluate(node => node.remove());
  }
});


test('mobile attachment actions share equal half-width columns and keep the camera label', async () => {
  const originalLocation = globalThis.location;
  const fetchLocale = async url => ({ok: true, json: async () => JSON.parse(fs.readFileSync(new URL(`../../public${url}`, import.meta.url), 'utf8'))});
  const furniture = {id: 'f', name: 'Shelf', type: 'regal', width: 1, depth: .5, itemHeight: 1.5, rotation: 0, shelves: [{id: 's', name: 'Shelf 1'}]};
  const room = {id: 'r', name: 'Storage', width: 5, height: 4, furniture: [furniture]};
  const warehouse = {rooms: [room], bottles: [], assignments: {}};
  try {
    for (const [language, labels] of [['de', ['Fotos', 'Foto aufnehmen', 'Dateien', 'Fotos hinzufügen']], ['en', ['Photos', 'Take photo', 'Files', 'Add photos']]]) {
      globalThis.location = {search: `?lang=${language}`};
      assert.equal(await initializeLanguage(fetchLocale), language);
      const fixtures = [
        ['detail', detailMarkup(), true],
        ['bottle-editor', renderBottleMediaFields(), true],
        ['first-bottle', renderBottleMediaFields(true), true],
        ['quick-capture', renderBottlePhotos('active', ''), false],
        ['furniture', shelfPanel(warehouse, room, furniture, {managementOnly: true}), false],
      ];
      for (const [name, markup, documents] of fixtures) {
        const page = await visibleComponentPage(markup);
        const root = page.locator('#component-layout');
        try {
          if (name === 'quick-capture') await root.evaluate(node => node.classList.add('quick-capture-page'));
          for (const width of [320, 390, 600, 740, 741, 1360]) {
            await page.setViewportSize({width, height: 900});
            for (const theme of ['light', 'dark']) {
              await page.evaluate(value => {document.documentElement.dataset.theme = value;}, theme);
              const layout = await root.evaluate(node => {
                const row = node.querySelector('.bottle-photo-add-actions');
                const measure = label => {
                  const rect = label.getBoundingClientRect();
                  const content = label.querySelector('.add-action-label');
                  const range = document.createRange();
                  range.selectNodeContents(content);
                  const bounds = range.getBoundingClientRect();
                  const input = label.querySelector('input');
                  return {width: rect.width, height: rect.height, top: rect.top, left: rect.left, right: rect.right,
                    label: content.innerText.trim(), icons: label.querySelectorAll('svg').length,
                    input: input.type, multiple: input.multiple, capture: input.getAttribute('capture'),
                    fits: bounds.left >= rect.left - 1 && bounds.right <= rect.right + 1 && bounds.top >= rect.top - 1 && bounds.bottom <= rect.bottom + 1 && label.scrollWidth <= label.clientWidth + 1};
                };
                const documentAction = node.querySelector('.document-add');
                const parent = documentAction?.parentElement;
                return {width: row.getBoundingClientRect().width, gap: parseFloat(getComputedStyle(row).columnGap),
                  photos: [...row.querySelectorAll('label.ds-file-action')].map(measure),
                  document: documentAction ? {...measure(documentAction), available: parent.clientWidth - parseFloat(getComputedStyle(parent).paddingLeft) - parseFloat(getComputedStyle(parent).paddingRight)} : null,
                  overflow: document.documentElement.scrollWidth - innerWidth};
              });
              const context = `${language}/${name}/${theme}/${width}: ${JSON.stringify(layout)}`;
              assert.equal(layout.photos.length, 2, context);
              const [upload, camera] = layout.photos;
              assert.ok(upload.multiple && !camera.multiple && camera.capture === 'environment', context);
              assert.equal(camera.label, labels[1], context);
              assert.equal(Boolean(layout.document), documents, context);
              for (const control of [...layout.photos, ...(layout.document ? [layout.document] : [])]) {
                assert.ok(control.fits && control.icons === 1 && control.input === 'file' && Math.abs(control.height - 44) <= 1, context);
              }
              if (width <= 740) {
                const half = (layout.width - layout.gap) / 2;
                assert.equal(upload.label, labels[0], context);
                assert.ok(layout.photos.every(control => Math.abs(control.width - half) <= 1), context);
                assert.ok(Math.abs(upload.top - camera.top) <= 1 && Math.abs(upload.height - camera.height) <= 1, context);
                assert.ok(Math.abs(camera.left - upload.right - layout.gap) <= 1, context);
                if (layout.document) {
                  assert.equal(layout.document.label, labels[2], context);
                  assert.ok(Math.abs(layout.document.width - (layout.document.available - layout.gap) / 2) <= 1, context);
                }
              } else {
                assert.equal(upload.label, labels[3], context);
                assert.ok(upload.width < layout.width && camera.width < layout.width, context);
              }
              assert.ok(layout.overflow <= 1, context);
            }
          }
        } finally {
          await root.evaluate(node => node.remove());
        }
      }
    }
  } finally {
    globalThis.location = {search: '?lang=de'};
    await initializeLanguage(fetchLocale);
    if (originalLocation === undefined) delete globalThis.location;
    else globalThis.location = originalLocation;
  }
});


test('photo remove glyphs stay centered in stored, draft and furniture galleries', async () => {
  const photos = [{id: 'photo-a', path: 'bottle.webp', name: 'bottle.webp', ready: true}];
  const furniture = {id: 'f', name: 'Shelf', type: 'regal', width: 1, depth: .5, itemHeight: 1.5, shelves: [{id: 's', name: 'Shelf 1'}], photos};
  const room = {id: 'r', name: 'Storage', width: 5, height: 4, furniture: [furniture]};
  const page = await visibleComponentPage(composeMarkup(
    detailMarkup({photos}), renderBottlePhotoList('draft', renderPhotoTiles('draft', photos, {draft: true}), true),
    shelfPanel({rooms: [room], bottles: [], assignments: {}}, room, furniture, {managementOnly: true})
  ));
  try {
    for (const width of [320, 390, 768, 1024, 1440]) {
      await page.setViewportSize({width, height: 900});
      for (const theme of ['light', 'dark']) {
        await page.evaluate(value => {document.documentElement.dataset.theme = value;}, theme);
        const metrics = await page.locator('#component-layout .photo-remove').evaluateAll(buttons => buttons.map(button => {
          const box = button.getBoundingClientRect();
          const icon = button.querySelector('svg').getBoundingClientRect();
          return {width: box.width, height: box.height, iconWidth: icon.width, iconHeight: icon.height,
            dx: (icon.left + icon.right - box.left - box.right) / 2,
            dy: (icon.top + icon.bottom - box.top - box.bottom) / 2};
        }));
        assert.equal(metrics.length, 3);
        for (const metric of metrics) {
          assert.ok([23, 26].includes(metric.width) && metric.width === metric.height, JSON.stringify(metric));
          assert.equal(metric.iconWidth, 16);
          assert.equal(metric.iconHeight, 16);
          assert.ok(Math.abs(metric.dx) <= .5 && Math.abs(metric.dy) <= .5, `${width}/${theme}: ${JSON.stringify(metric)}`);
        }
      }
    }
  } finally {
    await page.locator('#component-layout').evaluate(node => node.remove());
  }
});
