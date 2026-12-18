import test from 'node:test';
import assert from 'node:assert/strict';
import {session, domOnly, seed} from './support.js';
import {requestJson} from '../helpers/server.js';

test('browser: logo and menu start the collection on page one while detail return restores pagination', async () => {
  await session(async ({page, base, open}) => {
    const source = await seed(base, '000001');
    const collection = (await requestJson(base, '/api/collection')).data;
    collection.bottlings = Array.from({length: 15}, (_, index) => ({
      ...source.bottling, id: `navigation-${index}`, name: `Navigation malt ${index}`, fullName: undefined,
      bottles: [{...source.bottle, id: `navigation-bottle-${index}`, inventoryNumber: String(index + 1).padStart(6, '0')}],
    }));
    assert.equal((await requestJson(base, '/api/test-fixtures/collection', 'POST', collection)).status, 200);
    await open();
    await page.locator('#pagination-size').selectOption('12');
    await page.locator('#search').fill('Navigation malt');
    await page.locator('[data-collection-mode="bottles"]').click();
    await page.locator('[data-display-view="table"]').click();
    const rows = page.locator('tbody tr[data-bottle-id]');
    const secondPage = page.locator('.pagination-pages [aria-label="Seite 2"]');
    const firstPage = page.locator('.pagination-pages [aria-label="Seite 1"]');
    const brand = page.locator('.site-header .brand');
    assert.equal(await rows.count(), 12);
    await secondPage.click();
    assert.equal(await rows.count(), 3);
    const previousRows = await rows.evaluateAll(items => items.map(item => item.dataset.bottleId));
    await rows.first().click();
    await page.locator('.ds-back-nav--inline [data-act="back"]').click();
    await secondPage.waitFor();
    assert.deepEqual(await rows.evaluateAll(items => items.map(item => item.dataset.bottleId)), previousRows);
    assert.equal(await page.locator('#search').inputValue(), 'Navigation malt');
    await rows.first().click();
    await page.locator('.ds-back-nav--inline [data-act="back"]').waitFor();
    await brand.click();
    await firstPage.waitFor();
    assert.equal(await rows.count(), 12);
    assert.equal(await page.locator('#search').inputValue(), 'Navigation malt');
    assert.equal(await page.locator('[data-collection-mode="bottles"]').getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('[data-display-view="table"]').getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('#pagination-size').inputValue(), '12');
    await secondPage.click();
    await brand.click();
    await page.waitForFunction(() => document.querySelectorAll('tbody tr[data-bottle-id]').length === 12);
    assert.equal(await page.evaluate(() => window.scrollY), 0);
    await secondPage.click();
    await page.locator('#menu-button').click();
    await page.locator('#site-drawer [data-act="goto-home"]').click();
    await page.waitForFunction(() => document.querySelectorAll('tbody tr[data-bottle-id]').length === 12);
    if (domOnly) {
      assert.equal(await page.evaluate(() => window.__historyCalls.at(-1).url), '/?mode=bottles');
    } else {
      await page.waitForURL('**/?mode=bottles');
      await page.goBack();
      await page.waitForFunction(() => document.querySelectorAll('tbody tr[data-bottle-id]').length === 3);
      assert.equal(new URL(page.url()).searchParams.get('page'), '2');
      await page.goForward();
      await page.waitForFunction(() => document.querySelectorAll('tbody tr[data-bottle-id]').length === 12);
    }
  });
});

test('browser: secondary pages use global navigation and bottling tasting list returns to all tastings', async () => {
  await session(async ({page, base, open}) => {
    const {bottling} = await seed(base);
    await open({query: `?bottling=${bottling.id}&view=tastings`});
    const back = page.locator('.tasting-child-page .ds-back-nav--inline button');
    assert.equal((await back.innerText()).trim(), 'Alle Verkostungsnotizen');
    await back.click();
    await page.locator('.tasting-home-page').waitFor();
    for (const [action, heading] of [
      ['goto-map', '.map-heading'], ['goto-help', '.help-heading'], ['goto-settings-menu', '.settings-heading'],
    ]) {
      await page.locator('#menu-button').click();
      await page.locator(`#site-drawer [data-act="${action}"]`).click();
      await page.locator(heading).waitFor();
      assert.equal(await page.locator('main [data-act="goto-home"], main [data-act="back"]').count(), 0);
      await page.locator('.site-header .brand').click();
      await page.locator('.collection-heading').waitFor();
    }
  });
});

test('browser: collection and cask overview share a three-section navigation', async () => {
  await session(async ({page, base, open}) => {
    await seed(base);
    await open();
    const selector = '.collection-mode-toggle';
    assert.deepEqual(await page.locator(`${selector} [data-collection-mode]`).evaluateAll(
      buttons => buttons.map(button => button.dataset.collectionMode)), ['bottlings', 'bottles', 'casks']);
    await page.locator('[data-collection-mode="casks"]').click();
    await page.locator('.cask-page [data-collection-mode="casks"][aria-pressed="true"]').waitFor();
    assert.equal(await page.locator('.collection-cask-hint').count(), 0);
    for (const width of [320, 390, 740, 900, 1024, 1366]) {
      await page.setViewportSize({width, height: 850});
      const layout = await page.locator('.cask-page > .ds-page-header').evaluate(header => {
        const copy = header.querySelector('.page-heading-copy').getBoundingClientRect();
        const navigation = header.querySelector('.collection-mode-toggle').getBoundingClientRect();
        const buttons = [...header.querySelectorAll('.collection-mode-toggle > button')].map(button => {
          const rect = button.getBoundingClientRect();
          return {left: rect.left, right: rect.right, width: rect.width, scrollWidth: button.scrollWidth};
        });
        return {copy: {left: copy.left, right: copy.right, top: copy.top, bottom: copy.bottom},
          navigation: {left: navigation.left, right: navigation.right, top: navigation.top, bottom: navigation.bottom},
          buttons};
      });
      assert.ok(layout.navigation.left >= 0 && layout.navigation.right <= width + 1,
        `${width}px: cask navigation must fit viewport`);
      assert.ok(layout.buttons.every((button, index) => button.scrollWidth <= button.width + 2 &&
        (!index || layout.buttons[index - 1].right <= button.left + 1)),
      `${width}px: cask navigation buttons must not overflow or overlap`);
      assert.ok(layout.copy.bottom <= layout.navigation.top + 1 ||
        layout.copy.right <= layout.navigation.left + 1,
      `${width}px: cask navigation must not overlap heading`);
    }
    await page.setViewportSize({width: 1366, height: 850});
    await page.locator('.cask-page [data-collection-mode="bottles"]').click();
    await page.locator('[data-collection-mode="bottles"][aria-pressed="true"]').waitFor();
    assert.equal(new URL(page.url()).searchParams.get('mode'), 'bottles');
    await page.locator('[data-collection-mode="casks"]').click();
    await page.locator('.cask-page [data-collection-mode="casks"][aria-pressed="true"]').waitFor();
    await page.locator('.cask-page [data-collection-mode="bottlings"]').click();
    await page.locator('[data-collection-mode="bottlings"][aria-pressed="true"]').waitFor();
    assert.notEqual(new URL(page.url()).searchParams.get('mode'), 'bottles');
  });
});
