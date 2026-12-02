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


test('browser: confirmed characteristics stay inside the photo frame and tags retain their separator', async () => {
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
      const rail = page.locator('.detail-summary-photo > .hero-photo > .detail-bottling-characteristics');
      await rail.waitFor();
      assert.deepEqual(await rail.locator('li span').allTextContents(), language === 'de' ?
        ['Ohne Farbstoff', 'Nicht kühlfiltriert', 'Fassstärke', 'Einzelfassabfüllung'] :
        ['Natural Colour', 'Non-chill-filtered', 'Cask Strength', 'Single Cask Whisky']);
      for (const width of [320, 390, 768, 1440]) {
        await page.setViewportSize({width, height: 900});
        for (const theme of ['light', 'dark']) {
          await page.evaluate(value => {document.documentElement.dataset.theme = value;}, theme);
          const geometry = await rail.evaluate(el => {
            const frame = el.parentElement;
            const image = frame.querySelector('.hero-photo-open');
            const facts = document.querySelector('.detail-bottling-facts');
            const tags = facts.querySelector(':scope > .tag-list:last-child');
            const railRect = el.getBoundingClientRect();
            const frameRect = frame.getBoundingClientRect();
            const factsRect = facts.getBoundingClientRect();
            const icon = el.querySelector('svg');
            const iconStyle = getComputedStyle(icon);
            return {
              belowImage: railRect.top >= image.getBoundingClientRect().bottom - 1,
              insideFrame: railRect.bottom <= frameRect.bottom && railRect.left >= frameRect.left && railRect.right <= frameRect.right,
              fits: el.scrollWidth <= el.clientWidth + 1 && document.documentElement.scrollWidth <= innerWidth + 1,
              sameHeight: Math.abs(frameRect.height - factsRect.height) < 1.5,
              iconSize: icon.getBoundingClientRect().width,
              iconColor: iconStyle.color,
              tagBorder: getComputedStyle(tags).borderTopWidth,
              tagPadding: parseFloat(getComputedStyle(tags).paddingTop),
            };
          });
          assert.ok(geometry.belowImage && geometry.insideFrame && geometry.fits, JSON.stringify({language, width, theme, geometry}));
          if (width === 1440) assert.ok(geometry.sameHeight, 'desktop panels retain equal heights');
          assert.equal(geometry.iconSize, 18);
          assert.equal(geometry.iconColor, theme === 'dark' ? 'rgb(201, 164, 107)' : 'rgb(189, 152, 98)');
          assert.equal(geometry.tagBorder, '1px');
          assert.ok(geometry.tagPadding > 0);
        }
      }
      await page.locator('.hero-photo-open').click();
      await page.locator('.photo-lightbox').waitFor();
      await page.locator('.dialog [data-act="close-modal"]').click();
    }
  });
});
