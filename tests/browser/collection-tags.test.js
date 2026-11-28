import test from 'node:test';
import assert from 'node:assert/strict';
import {session, seed, openSettingsFromMenu, openSettingsSection} from './support.js';
import {requestJson} from '../helpers/server.js';

test('browser: tags are deliberately assigned, reused, displayed, filtered and managed independently', async () => {
  await session(async ({page, open, base}) => {
    const {bottling, bottle} = await seed(base);
    const other = await requestJson(base, '/api/bottlings', 'POST', {name: 'Other Whisky', firstBottle: {inventoryNumber: '000321'}});
    assert.equal(other.status, 201);
    await open();
    await page.locator(`.whisky-card[data-id="${bottling.id}"]`).click();
    const detail = page.locator('.detail-head-actions');
    const search = page.locator('#tag-editor-search');
    const modal = page.locator('[data-tag-editor]');
    await detail.locator('[data-split-toggle]').click();
    await detail.locator('[data-act="edit-tags"]').click();
    assert.match(await modal.locator('#tag-editor-hint').textContent(), /neu anlegen/);
    for (const theme of ['light', 'dark']) {
      await page.evaluate(value => document.documentElement.setAttribute('data-theme', value), theme);
      for (const width of [320, 390, 768, 1440]) {
        await page.setViewportSize({width, height: 844});
        await search.focus();
        const label = await modal.locator('label[for="tag-editor-search"]').boundingBox();
        const field = await search.boundingBox();
        const outline = await search.evaluate(element => {
          const style = getComputedStyle(element);
          return parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset);
        });
        assert.ok(field.y - outline >= label.y + label.height + 1, `focused label clearance: ${theme}, ${width}px`);
        assert.ok(field.x - outline >= 0 && field.x + field.width + outline <= width, `field fits: ${theme}, ${width}px`);
      }
    }
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
    await search.fill('Rarität');
    await modal.locator('[data-tag-save]').click();
    assert.equal(await modal.locator('[data-tag-message]').textContent(), 'Bitte zuerst einen Tag auswählen oder neu anlegen.');
    await modal.locator('[data-tag-add="Rarität"]').click();
    await modal.locator('[data-act="close-modal"]').click();
    assert.equal((await requestJson(base, '/api/collection')).data.bottlings.find(item => item.id === bottling.id).tags, undefined);
    await detail.locator('[data-split-toggle]').click();
    await detail.locator('[data-act="edit-tags"]').click();
    await search.fill('Rarität');
    await modal.locator('[data-tag-add="Rarität"]').click();
    await modal.locator('[data-tag-save]').click();
    await modal.waitFor({state: 'detached'});
    await page.locator('[data-region="detail-bottling"] .tag-chip', {hasText: 'Rarität'}).waitFor();
    const physical = page.locator(`#bottle-${bottle.id}`);
    for (const width of [320, 390, 768, 1440]) {
      await page.setViewportSize({width, height: 844});
      await physical.locator('[data-split-toggle]').click();
      const box = await physical.locator('.ds-split-menu').boundingBox();
      assert.ok(box.x >= -1 && box.x + box.width <= width + 1, `physical menu at ${width}px`);
      await page.keyboard.press('Escape');
    }
    await physical.locator('[data-split-toggle]').click();
    await physical.locator('[data-act="edit-tags"]').click();
    assert.equal(await modal.locator('[data-tag-context]').textContent(), 'Flasche · Browser Test Blend · #000123');
    await search.fill('rarität');
    await modal.locator('[data-tag-add="Rarität"]').click();
    await search.fill('Geschenk');
    await modal.locator('[data-tag-add="Geschenk"]').click();
    await modal.locator('[data-tag-save]').click();
    await modal.waitFor({state: 'detached'});
    await physical.locator('.tag-chip', {hasText: 'Geschenk'}).waitFor();
    assert.equal(await page.locator('[data-region="detail-bottling"] .tag-chip').count(), 1);
    await page.locator('[data-act="back"]').first().click();
    const card = page.locator(`.whisky-card[data-id="${bottling.id}"]`);
    await card.locator('.tag-chip', {hasText: 'Geschenk'}).waitFor();
    assert.equal(await card.locator('.tag-chip', {hasText: 'Rarität'}).count(), 1);
    await page.locator('[data-act="toggle-collection-filters"]').click();
    await page.locator('[data-act="collection-tag-filter"]').click();
    await modal.locator('[data-tag-add="Geschenk"]').click();
    await modal.locator('[data-tag-scope]').selectOption('bottle');
    await modal.locator('[data-tag-save]').click();
    await modal.waitFor({state: 'detached'});
    assert.equal(await page.locator('.whisky-card').count(), 1);
    await page.locator('[data-reset-collection-filter="tags"]').click();
    assert.equal(await page.locator('.whisky-card').count(), 2);
    await openSettingsFromMenu(page);
    await openSettingsSection(page, 'tags');
    await page.locator('[data-act="rename-tag"][data-name="Geschenk"]').click();
    await page.locator('#tag-rename-name').fill('Geschenkidee');
    await page.locator('[data-tag-rename] [data-tag-save]').click();
    await page.locator('[data-act="rename-tag"][data-name="Geschenkidee"]').waitFor();
    const db = (await requestJson(base, '/api/collection')).data;
    assert.deepEqual(db.bottlings.find(item => item.id === bottling.id).bottles[0].tags, ['Rarität', 'Geschenkidee']);
  });
});


test('browser: tag editor uses a human-readable bottle context without an inventory number', async () => {
  await session(async ({page, open, base}) => {
    const {bottling, bottle} = await seed(base, '');
    await open();
    await page.locator(`.whisky-card[data-id="${bottling.id}"]`).click();
    const physical = page.locator(`#bottle-${bottle.id}`);
    await physical.locator('[data-split-toggle]').click();
    await physical.locator('[data-act="edit-tags"]').click();
    const modal = page.locator('[data-tag-editor]');
    const context = await modal.locator('[data-tag-context]').textContent();
    assert.equal(context, 'Flasche · Browser Test Blend · Ohne Inventarnummer');
    assert.ok(!context.includes(bottle.id));
    await page.locator('#tag-editor-search').fill('Geschenk');
    await modal.locator('[data-tag-add="Geschenk"]').click();
    await modal.locator('[data-tag-save]').click();
    await modal.waitFor({state: 'detached'});
    const db = (await requestJson(base, '/api/collection')).data;
    assert.deepEqual(db.bottlings.find(item => item.id === bottling.id).bottles.find(item => item.id === bottle.id).tags, ['Geschenk']);
  });
});
