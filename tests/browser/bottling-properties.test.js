import test from 'node:test';
import assert from 'node:assert/strict';
import {requestJson} from '../helpers/server.js';
import {session, seed} from './support.js';
import fs from 'node:fs';

test('browser: create and edit independent three-state properties on desktop and mobile', async () => {
  await session(async ({page, open, base}) => {
    await open();
    for (const [index, width] of [1366, 390].entries()) {
      await page.setViewportSize({width, height: 900});
      await page.locator('header [data-act="new"]').click();
      if (index) {
        await page.locator('#new-bottle-choice-form').waitFor();
        await page.locator('[data-act="new-bottling-direct"]').click();
      }
      const form = page.locator('#bottling-form');
      await form.waitFor({state: 'visible'});
      const values = {coloured: 'false', chillFiltered: 'true', caskStrength: 'false', singleCask: 'true', coreRange: 'true'};
      const name = `Property creation ${index}`;
      await form.locator('[name="name"]').fill(name);
      await form.locator('[name="label"]').fill('Red Label');
      await form.locator('[name="bottledFor"]').fill('Example importer');
      await form.locator('[name="market"]').fill('Germany');
      await form.locator('[name="firstBottleNumber"]').fill('0042/A');
      for (const [key, value] of Object.entries(values)) await form.locator(`[name="${key}"]`).selectOption(value);
      await form.locator('button[type="submit"]').click();
      await page.locator('[data-act="edit-bottling"]').waitFor();
      const saved = (await requestJson(base, '/api/collection')).data.bottlings.find(item => item.name === name);
      for (const [key, value] of Object.entries(values)) assert.equal(saved[key], value === 'true');
      assert.equal(saved.label, 'Red Label');
      assert.equal(saved.bottledFor, 'Example importer');
      assert.equal(saved.market, 'Germany');
      assert.equal(saved.bottles[0].bottleNumber, '0042/A');
      await page.locator('[data-act="edit-bottling"]').click();
      for (const [key, value] of Object.entries(values)) assert.equal(await form.locator(`[name="${key}"]`).inputValue(), value);
      await form.locator('[name="coloured"]').selectOption('');
      await form.locator('[name="coreRange"]').selectOption('false');
      await form.locator('[name="market"]').fill('Japan');
      await form.locator('button[type="submit"]').click();
      await form.waitFor({state: 'hidden'});
      const edited = (await requestJson(base, '/api/collection')).data.bottlings.find(item => item.name === name);
      assert.equal(edited.coloured, null);
      assert.equal(edited.singleCask, true);
      assert.equal(edited.coreRange, false);
      assert.equal(edited.market, 'Japan');
      await page.locator('[data-act="edit-bottle"]').click();
      const bottleForm = page.locator('#bottle-form');
      assert.equal(await bottleForm.locator('[name="bottleNumber"]').inputValue(), '0042/A');
      await bottleForm.locator('[name="bottleNumber"]').fill('0007');
      await bottleForm.locator('button[type="submit"]').click();
      await bottleForm.waitFor({state: 'hidden'});
      const updated = (await requestJson(base, '/api/collection')).data.bottlings.find(item => item.name === name);
      assert.equal(updated.bottles[0].bottleNumber, '0007');
    }
  });
});


test('browser: confirmed characteristics use gold outlined system tags in the existing tag row', async () => {
  await session(async ({page, open, base}) => {
    const {bottling, bottle} = await seed(base, 'PROPERTY-LAYOUT');
    const png = fs.readFileSync(new URL('../fixtures/photo-import-reference.png', import.meta.url));
    assert.equal((await requestJson(base, `/api/bottles/${bottle.id}/photos`, 'POST', {
      image: `data:image/png;base64,${png.toString('base64')}`,
    })).status, 201);
    assert.equal((await requestJson(base, `/api/bottlings/${bottling.id}`, 'PATCH', {
      coloured: false, chillFiltered: false, caskStrength: true, singleCask: true, coreRange: true, tags: ['Favorit', 'Sammlung'],
    })).status, 200);
    for (const language of ['de', 'en']) {
      await open({query: `?bottling=${bottling.id}&lang=${language}`});
      const row = page.locator('.detail-bottling-facts > .tag-list:last-child');
      await row.waitFor();
      const expected = language === 'de' ?
        ['Ohne Farbstoff', 'Nicht kühlfiltriert', 'Fassstärke', 'Einzelfassabfüllung', 'Standardsortiment'] :
        ['Natural Colour', 'Non-chill-filtered', 'Cask Strength', 'Single Cask Whisky', 'Core range'];
      assert.deepEqual(await row.locator('.tag-chip .tag-name').allTextContents(), [...expected, 'Favorit', 'Sammlung']);
      assert.equal(await row.locator('.tag-chip-system').count(), 5);
      assert.equal(await page.locator('.hero-photo .tag-chip, .detail-bottling-section > .tag-list').count(), 0);
      for (const width of [320, 390, 768, 1440]) {
        await page.setViewportSize({width, height: 900});
        for (const theme of ['light', 'dark']) {
          await page.evaluate(value => {document.documentElement.dataset.theme = value;}, theme);
          const geometry = await row.evaluate(el => {
            const facts = el.parentElement;
            const frame = document.querySelector('.detail-summary-photo > .hero-photo');
            const system = el.querySelector('.tag-chip-system');
            const ordinary = el.querySelector('.tag-chip:not(.tag-chip-system)');
            const systemStyle = getComputedStyle(system);
            const ordinaryStyle = getComputedStyle(ordinary);
            const icons = Array.from(el.querySelectorAll('.tag-chip-system > svg'), svg => {
              const rect = svg.getBoundingClientRect();
              const view = svg.viewBox.baseVal;
              const bounds = svg.getBBox();
              const stroke = parseFloat(getComputedStyle(svg).strokeWidth);
              // Round caps and joins extend beyond the path's geometric bounds.
              const inset = Math.min(bounds.x - view.x, bounds.y - view.y,
                  view.x + view.width - bounds.x - bounds.width,
                  view.y + view.height - bounds.y - bounds.height) - stroke / 2;
              return {
                key: svg.parentElement.dataset.systemTag,
                width: rect.width, height: rect.height,
                viewWidth: view.width, viewHeight: view.height,
                stroke, inset,
                drawingWidth: bounds.width, drawingHeight: bounds.height,
              };
            });
            const rowBounds = el.getBoundingClientRect();
            const borderWidth = parseFloat(getComputedStyle(el).borderTopWidth);
            return {
              gapBeforeSeparator: rowBounds.top - el.previousElementSibling.getBoundingClientRect().bottom,
              gapAfterSeparator: system.getBoundingClientRect().top - rowBounds.top - borderWidth,
              fits: el.scrollWidth <= el.clientWidth + 1 && document.documentElement.scrollWidth <= innerWidth + 1,
              sameHeight: Math.abs(frame.getBoundingClientRect().height - facts.getBoundingClientRect().height) < 1.5,
              icons,
              systemBorder: systemStyle.borderTopColor, normalBorder: ordinaryStyle.borderTopColor,
              systemText: systemStyle.color, normalText: ordinaryStyle.color,
              sameShape: systemStyle.borderRadius === ordinaryStyle.borderRadius && systemStyle.fontSize === ordinaryStyle.fontSize && systemStyle.padding === ordinaryStyle.padding,
              background: systemStyle.backgroundColor, normalBackground: ordinaryStyle.backgroundColor,
              tagBorder: getComputedStyle(el).borderTopWidth,
              tagPadding: parseFloat(getComputedStyle(el).paddingTop),
            };
          });
          assert.ok(geometry.fits, JSON.stringify({language, width, theme, geometry}));
          if (width === 1440) assert.ok(geometry.sameHeight, 'desktop panels retain equal heights');
          assert.equal(geometry.icons.length, 5);
          assert.deepEqual(geometry.icons.filter(icon => icon.inset < 1.5), [],
              'all stroked paths must have a safe inset from the SVG viewport');
          for (const icon of geometry.icons) {
            assert.equal(icon.width, 16, icon.key);
            assert.equal(icon.height, 16, icon.key);
            assert.equal(icon.viewWidth, 24, icon.key);
            assert.equal(icon.viewHeight, 24, icon.key);
            assert.equal(icon.stroke, 1.7, icon.key);
            assert.ok(icon.drawingWidth >= 12 && icon.drawingHeight >= 16, `readable drawing at tag size: ${JSON.stringify(icon)}`);
          }
          assert.equal(geometry.systemBorder, theme === 'dark' ? 'rgb(201, 164, 107)' : 'rgb(189, 152, 98)');
          assert.equal(geometry.systemText, theme === 'dark' ? 'rgb(201, 164, 107)' : 'rgb(133, 95, 48)');
          assert.notEqual(geometry.systemBorder, geometry.normalBorder);
          assert.notEqual(geometry.systemText, geometry.normalText);
          assert.equal(geometry.background, geometry.normalBackground);
          assert.ok(geometry.sameShape);
          assert.equal(geometry.tagBorder, '1px');
          assert.equal(geometry.tagPadding, 16);
          assert.ok(Math.abs(geometry.gapBeforeSeparator - geometry.gapAfterSeparator) <= 1, JSON.stringify(geometry));
        }
      }
      await page.locator('.hero-photo-open').click();
      await page.locator('.photo-lightbox').waitFor();
      await page.locator('.dialog [data-act="close-modal"]').click();
    }
    const saved = (await requestJson(base, '/api/collection')).data.bottlings.find(item => item.id === bottling.id);
    assert.deepEqual(saved.tags, ['Favorit', 'Sammlung'], 'system labels must never become stored tags');
    assert.equal((await requestJson(base, `/api/bottlings/${bottling.id}`, 'PATCH', {tags: []})).status, 200);
    await open({query: `?bottling=${bottling.id}`});
    const row = page.locator('.detail-bottling-facts > .tag-list:last-child');
    await row.waitFor();
    assert.equal(await row.locator('.tag-chip-system').count(), 5);
    assert.equal(await row.locator('.tag-chip:not(.tag-chip-system)').count(), 0);
    assert.equal((await requestJson(base, `/api/bottlings/${bottling.id}`, 'PATCH', {
      coloured: null, chillFiltered: null, caskStrength: null, singleCask: null, coreRange: null,
    })).status, 200);
    await open({query: `?bottling=${bottling.id}`});
    await page.locator('.detail-bottling-facts').waitFor();
    assert.equal(await page.locator('.detail-bottling-facts > .tag-list').count(), 0);
  });
});


test('browser: card characteristics follow metadata with a conditional separator and inherit its colour', async () => {
  await session(async ({page, open, base}) => {
    const confirmed = {coloured: false, chillFiltered: false, caskStrength: true, singleCask: true, coreRange: true};
    const opposite = {coloured: true, chillFiltered: true, caskStrength: false, singleCask: false, coreRange: false};
    const unknown = {coloured: null, chillFiltered: null, caskStrength: null, singleCask: null, coreRange: null};
    const cases = [
      {name: 'A all', fields: confirmed, keys: Object.keys(confirmed), abv: 50, ageYears: 5},
      {name: 'B one', fields: {...unknown, singleCask: true}, keys: ['singleCask'], abv: 46},
      {name: 'C opposite', fields: opposite, keys: [], abv: 46},
      {name: 'D unknown', fields: unknown, keys: [], abv: 46},
      {name: 'E missing', fields: {}, keys: [], abv: 46},
      {name: 'F no metadata', fields: confirmed, keys: Object.keys(confirmed)},
      {name: 'G age only', fields: {...unknown, caskStrength: true}, keys: ['caskStrength'], ageYears: 5},
      {name: 'H empty', fields: unknown, keys: []},
    ];
    for (const [i, entry] of cases.entries()) {
      const created = await requestJson(base, '/api/bottlings', 'POST', {
        name: entry.name, ...entry.fields, abv: entry.abv, ageYears: entry.ageYears,
        tags: ['Favorit'], firstBottle: {inventoryNumber: `CARD-${i}`},
      });
      assert.equal(created.status, 201);
      entry.id = created.data.bottling.id;
    }
    for (const language of ['de', 'en']) {
      await open({query: `?lang=${language}`});
      await page.locator('.whisky-card').first().waitFor();
      for (const entry of cases) {
        const card = page.locator(`.whisky-card[data-id="${entry.id}"]`);
        const facts = card.locator('.card-facts');
        const icons = facts.locator('[data-bottling-characteristic]');
        const hasFacts = entry.abv != null || entry.ageYears != null;
        assert.equal(await facts.count(), hasFacts || entry.keys.length ? 1 : 0);
        assert.deepEqual(await icons.evaluateAll(nodes => nodes.map(node => node.dataset.bottlingCharacteristic)), entry.keys);
        assert.equal(await facts.locator('.card-characteristics-separator').count(), hasFacts && entry.keys.length ? 1 : 0);
        assert.equal(await facts.locator('.card-characteristics').count(), entry.keys.length ? 1 : 0);
        assert.equal(await card.locator('.tag-list .tag-chip').count(), 1);
        assert.equal(await card.locator('.tag-chip-system, .card-img [data-bottling-characteristic]').count(), 0);
        for (const icon of await icons.all()) {
          assert.equal(await icon.getAttribute('title'), await icon.getAttribute('aria-label'));
          assert.ok(await icon.getAttribute('aria-label'));
          assert.equal(await icon.locator('svg[aria-hidden="true"]').count(), 1);
        }
      }
      const all = page.locator(`.whisky-card[data-id="${cases[0].id}"] .card-facts`);
      assert.match(await all.textContent(), /50 % Vol\.\s*·\s*$/);
      assert.deepEqual(await all.locator('[data-bottling-characteristic]').evaluateAll(nodes => nodes.map(node => node.getAttribute('title'))), language === 'de' ?
        ['Ohne Farbstoff', 'Nicht kühlfiltriert', 'Fassstärke', 'Einzelfassabfüllung', 'Standardsortiment'] :
        ['Natural Colour', 'Non-chill-filtered', 'Cask Strength', 'Single Cask Whisky', 'Core range']);
      for (const width of [320, 390, 768, 1440]) {
        await page.setViewportSize({width, height: 900});
        for (const theme of ['light', 'dark']) {
          await page.evaluate(value => {document.documentElement.dataset.theme = value;}, theme);
          const geometry = await all.evaluate(el => {
            const group = el.querySelector('.card-characteristics');
            const groupBounds = group.getBoundingClientRect();
            const factsBounds = el.getBoundingClientRect();
            const color = getComputedStyle(el).color;
            return {
              fits: groupBounds.left >= factsBounds.left - 1 && groupBounds.right <= factsBounds.right + 1 && el.scrollWidth <= el.clientWidth + 1,
              inheritsColor: Array.from(group.querySelectorAll('svg')).every(svg => getComputedStyle(svg).color === color),
              sizes: Array.from(group.querySelectorAll('svg'), svg => [svg.getBoundingClientRect().width, svg.getBoundingClientRect().height]),
              unframed: Array.from(group.querySelectorAll('.card-characteristic')).every(icon => getComputedStyle(icon).borderTopWidth === '0px'),
            };
          });
          assert.ok(geometry.fits && geometry.inheritsColor && geometry.unframed, JSON.stringify({language, width, theme, geometry}));
          assert.deepEqual(geometry.sizes, Array(5).fill([14, 14]));
        }
      }
    }
  });
});


test('browser: characteristic column aligns confirmed icons and results controls use the 44px token', async () => {
  await session(async ({page, open, base}) => {
    const keys = ['coloured', 'chillFiltered', 'caskStrength', 'singleCask', 'coreRange'];
    const cases = [
      {name: 'A all', fields: {coloured: false, chillFiltered: false, caskStrength: true, singleCask: true, coreRange: true}, present: keys},
      {name: 'B sparse', fields: {coloured: true, chillFiltered: false, caskStrength: null, singleCask: true}, present: ['chillFiltered', 'singleCask']},
      {name: 'C opposite', fields: {coloured: true, chillFiltered: true, caskStrength: false, singleCask: false}, present: []},
      {name: 'D missing', fields: {}, present: []},
    ];
    for (const [index, entry] of cases.entries()) {
      const created = await requestJson(base, '/api/bottlings', 'POST', {
        name: entry.name, ...entry.fields, abv: 50, ageYears: 5,
        firstBottle: {inventoryNumber: `TABLE-PROPERTIES-${index}`},
      });
      assert.equal(created.status, 201);
      entry.id = created.data.bottling.id;
    }
    await open({query: '?lang=de'});
    await page.locator('[data-display-view="table"]').click();
    const header = page.locator('thead th[data-column="characteristics"]');
    const picker = page.locator('.collection-table-columns > summary');
    const choice = page.locator('[data-collection-column="characteristics"]');
    const controlSelectors = '.collection-mode-toggle, .collection-saved-menu > summary, .collection-filter-primary > *, .collection-table-columns > summary, #filter-sort, .collection-display-switch';
    const flight = page.locator('.collection-filter-primary > [data-act="toggle-collection-filters"] + [data-act="collection-flight-plan"]');
    assert.equal(await flight.count(), 1);
    assert.equal(await header.textContent(), 'Merkmale');
    assert.equal(await header.locator('button').count(), 0);
    for (const mode of ['bottlings', 'bottles']) {
      if (mode === 'bottles') await page.locator('[data-collection-mode="bottles"]').click();
      await header.waitFor();
      for (const entry of cases) {
        const slots = page.locator(`tbody tr[data-id="${entry.id}"] .table-characteristic-slot`);
        assert.equal(await slots.count(), 5);
        assert.deepEqual(await slots.evaluateAll(nodes => nodes.map(node => node.querySelector('[data-bottling-characteristic]')?.dataset.bottlingCharacteristic || null)), keys.map(key => entry.present.includes(key) ? key : null));
        for (const icon of await slots.locator('[data-bottling-characteristic]').all()) {
          assert.ok(await icon.getAttribute('aria-label'));
          assert.equal(await icon.getAttribute('title'), await icon.getAttribute('aria-label'));
          assert.equal(await icon.locator('svg[aria-hidden="true"]').count(), 1);
        }
      }
      for (const width of [320, 390, 768, 1440]) {
        await page.setViewportSize({width, height: 900});
        for (const theme of ['light', 'dark']) {
          await page.evaluate(value => {document.documentElement.dataset.theme = value;}, theme);
          const geometry = await page.locator('.table-characteristics').evaluateAll(groups => groups.map(group => {
            const bounds = group.getBoundingClientRect();
            const color = getComputedStyle(group).color;
            const slots = Array.from(group.children, slot => {
              const rect = slot.getBoundingClientRect();
              const svg = slot.querySelector('svg');
              return {
                x: rect.left - bounds.left, width: rect.width, height: rect.height,
                icon: svg ? {width: svg.getBoundingClientRect().width, height: svg.getBoundingClientRect().height, color: getComputedStyle(svg).color} : null,
              };
            });
            return {slots, color, width: bounds.width};
          }));
          assert.equal(geometry.length, cases.length);
          for (const group of geometry) {
            assert.equal(group.width, geometry[0].width);
            assert.deepEqual(group.slots.map(({x, width, height}) => ({x, width, height})), geometry[0].slots.map(({x, width, height}) => ({x, width, height})));
            for (const slot of group.slots) {
              assert.equal(slot.width, 14);
              assert.equal(slot.height, 14);
              if (slot.icon) assert.deepEqual(slot.icon, {width: 14, height: 14, color: group.color});
            }
          }
          const controls = await page.locator(controlSelectors).evaluateAll(elements => ({
            token: parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--ds-control-height')),
            heights: elements.map(element => element.getBoundingClientRect().height),
            pageFits: document.documentElement.scrollWidth <= innerWidth + 1,
          }));
          assert.equal(controls.token, 44);
          assert.deepEqual(controls.heights, [44, 44, 44, 44, 44, 44, 44, 44], JSON.stringify({mode, width, theme, controls}));
          const placement = await flight.evaluate(button => {
            const previous = button.previousElementSibling.getBoundingClientRect();
            const rect = button.getBoundingClientRect();
            const parent = button.parentElement.getBoundingClientRect();
            return {aligned: Math.abs(rect.top - previous.top) < 1, follows: rect.left >= previous.right, fits: rect.right <= parent.right + 1};
          });
          assert.ok(placement.aligned && placement.follows && placement.fits, JSON.stringify({mode, width, theme, placement}));
          assert.ok(controls.pageFits, 'the table scrolls within its own container');
        }
      }
      await picker.click();
      await choice.uncheck();
      assert.equal(await header.count(), 0);
      assert.equal(await page.locator('.table-characteristics').count(), 0);
      await choice.check();
      assert.equal(await header.count(), 1);
      await picker.click();
    }
    await open({query: '?lang=en'});
    if (!await header.count()) await page.locator('[data-display-view="table"]').click();
    assert.equal(await header.textContent(), 'Characteristics');
    const all = page.locator(`tbody tr[data-id="${cases[0].id}"] .table-characteristics`);
    assert.deepEqual(await all.locator('[data-bottling-characteristic]').evaluateAll(nodes => nodes.map(node => node.getAttribute('aria-label'))),
      ['Natural Colour', 'Non-chill-filtered', 'Cask Strength', 'Single Cask Whisky', 'Core range']);
  });
});
