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
      const values = {coloured: 'false', chillFiltered: 'true', caskStrength: 'false', singleCask: 'true'};
      const name = `Property creation ${index}`;
      await form.locator('[name="name"]').fill(name);
      for (const [key, value] of Object.entries(values)) await form.locator(`[name="${key}"]`).selectOption(value);
      await form.locator('button[type="submit"]').click();
      await page.locator('[data-act="edit-bottling"]').waitFor();
      const saved = (await requestJson(base, '/api/collection')).data.bottlings.find(item => item.name === name);
      for (const [key, value] of Object.entries(values)) assert.equal(saved[key], value === 'true');
      await page.locator('[data-act="edit-bottling"]').click();
      for (const [key, value] of Object.entries(values)) assert.equal(await form.locator(`[name="${key}"]`).inputValue(), value);
      await form.locator('[name="coloured"]').selectOption('');
      await form.locator('button[type="submit"]').click();
      await form.waitFor({state: 'hidden'});
      const edited = (await requestJson(base, '/api/collection')).data.bottlings.find(item => item.name === name);
      assert.equal(edited.coloured, null);
      assert.equal(edited.singleCask, true);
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
      coloured: false, chillFiltered: false, caskStrength: true, singleCask: true, tags: ['Favorit', 'Sammlung'],
    })).status, 200);
    for (const language of ['de', 'en']) {
      await open({query: `?bottling=${bottling.id}&lang=${language}`});
      const row = page.locator('.detail-bottling-facts > .tag-list:last-child');
      await row.waitFor();
      const expected = language === 'de' ?
        ['Ohne Farbstoff', 'Nicht kühlfiltriert', 'Fassstärke', 'Einzelfassabfüllung'] :
        ['Natural Colour', 'Non-chill-filtered', 'Cask Strength', 'Single Cask Whisky'];
      assert.deepEqual(await row.locator('.tag-chip .tag-name').allTextContents(), [...expected, 'Favorit', 'Sammlung']);
      assert.equal(await row.locator('.tag-chip-system').count(), 4);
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
          assert.equal(geometry.icons.length, 4);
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
    assert.equal(await row.locator('.tag-chip-system').count(), 4);
    assert.equal(await row.locator('.tag-chip:not(.tag-chip-system)').count(), 0);
    assert.equal((await requestJson(base, `/api/bottlings/${bottling.id}`, 'PATCH', {
      coloured: null, chillFiltered: null, caskStrength: null, singleCask: null,
    })).status, 200);
    await open({query: `?bottling=${bottling.id}`});
    await page.locator('.detail-bottling-facts').waitFor();
    assert.equal(await page.locator('.detail-bottling-facts > .tag-list').count(), 0);
  });
});
