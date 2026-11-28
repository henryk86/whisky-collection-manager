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
    const remove = modal.locator('[data-tag-remove="Rarität"]');
    const chip = modal.locator('.tag-draft-chip');
    assert.match(await remove.getAttribute('aria-label'), /Rarität/);
    const geometry = await remove.evaluate(button => ({width: button.getBoundingClientRect().width, height: button.getBoundingClientRect().height, border: getComputedStyle(button).borderTopWidth, background: getComputedStyle(button).backgroundColor}));
    assert.equal(geometry.width, 24);
    assert.equal(geometry.height, 24);
    assert.equal(geometry.border, '0px');
    assert.equal(geometry.background, 'rgba(0, 0, 0, 0)');
    assert.ok((await chip.boundingBox()).height <= 30);
    await remove.focus();
    await page.keyboard.press('Enter');
    assert.equal(await chip.count(), 0);
    assert.equal(await search.evaluate(input => document.activeElement === input), true);
    await search.fill('Rarität');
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
      const sizes = await physical.locator('.bottle-entry-actions').evaluate(toolbar => [...toolbar.querySelectorAll(':scope > .btn, :scope > .ds-split-button > .btn')].map(button => button.getBoundingClientRect().height));
      assert.equal(sizes.length, 4);
      assert.ok(sizes.every(height => Math.abs(height - sizes[0]) <= 1), `uniform bottle actions at ${width}px: ${sizes}`);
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
    const tagRow = card.locator('.tag-list-compact');
    const untagged = page.locator(`.whisky-card[data-id="${other.data.id}"]`);
    assert.equal(await untagged.locator('.tag-list-compact').count(), 0);
    for (const theme of ['light', 'dark']) {
      await page.evaluate(value => document.documentElement.setAttribute('data-theme', value), theme);
      for (const width of [320, 390, 768, 1440]) {
        await page.setViewportSize({width, height: 844});
        const styles = await tagRow.evaluate(row => {
          const badgeRow = row.previousElementSibling;
          const tag = getComputedStyle(row.querySelector('.tag-chip'));
          const badge = getComputedStyle(badgeRow.querySelector('.badge'));
          return {gap: row.getBoundingClientRect().top - badgeRow.getBoundingClientRect().bottom,
            separator: getComputedStyle(row).borderTopWidth, tagBackground: tag.backgroundColor, badgeBackground: badge.backgroundColor,
            tagRadius: parseFloat(tag.borderRadius), badgeRadius: parseFloat(badge.borderRadius), tagWeight: tag.fontWeight, badgeWeight: badge.fontWeight,
            fits: row.scrollWidth <= row.clientWidth + 1};
        });
        assert.ok(styles.gap >= 10 && styles.separator === '1px');
        assert.notEqual(styles.tagBackground, styles.badgeBackground);
        assert.ok(styles.tagRadius > styles.badgeRadius && Number(styles.tagWeight) < Number(styles.badgeWeight));
        assert.ok(styles.fits, `tags fit card: ${theme}, ${width}px`);
      }
    }
    await page.locator('[data-act="toggle-collection-filters"]').click();
    const toggle = page.locator('[data-act="toggle-collection-tags"]');
    const filter = page.locator('#collection-tag-filter');
    await toggle.click();
    assert.equal(await filter.isVisible(), true);
    assert.equal(await modal.count(), 0);
    const gift = filter.locator('[data-tag-filter-choice][value="Geschenk"]');
    const rare = filter.locator('[data-tag-filter-choice][value="Rarität"]');
    const filterSearch = filter.locator('#filter-tag-search');
    for (const theme of ['light', 'dark']) {
      await page.evaluate(value => document.documentElement.setAttribute('data-theme', value), theme);
      for (const width of [320, 390, 768, 1440]) {
        await page.setViewportSize({width, height: 844});
        const bounds = await filter.boundingBox();
        const list = await page.locator('.whisky-card').first().boundingBox();
        assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= width + 1, `filter fits: ${theme}, ${width}px`);
        assert.ok(bounds.y + bounds.height <= list.y, `filter stays above cards: ${theme}, ${width}px`);
        const checkboxes = await filter.locator('input[type="checkbox"]').evaluateAll(inputs => inputs.map(input => ({width: input.getBoundingClientRect().width, height: input.getBoundingClientRect().height})));
        assert.ok(checkboxes.every(({width, height}) => width === height && width <= 24), `compact checkboxes: ${theme}, ${width}px`);
      }
    }
    await filterSearch.fill('geschenk');
    assert.equal(await rare.count(), 0);
    assert.equal(await page.locator('.whisky-card').count(), 2);
    await gift.check();
    assert.equal(await page.locator('.whisky-card').count(), 1);
    assert.equal(await filter.isVisible(), true);
    await filterSearch.fill('');
    await filter.locator('#filter-tag-scope').selectOption('bottling');
    assert.equal(await page.locator('.whisky-card').count(), 0);
    await filter.locator('#filter-tag-scope').selectOption('bottle');
    assert.equal(await page.locator('.whisky-card').count(), 1);
    await rare.check();
    await filter.locator('#filter-tag-match').selectOption('any');
    assert.equal(await page.locator('.whisky-card').count(), 1);
    await filter.locator('#filter-tag-without').check();
    assert.equal(await gift.isChecked(), false);
    assert.equal(await rare.isChecked(), false);
    assert.equal(await gift.isDisabled(), true);
    assert.equal(await page.locator('.whisky-card').count(), 1);
    assert.equal(await card.count(), 0);
    await page.locator('[data-reset-collection-filter="tags"]').click();
    assert.equal(await page.locator('.whisky-card').count(), 2);
    assert.equal(await filter.locator('#filter-tag-without').isChecked(), false);
    assert.equal(await filter.locator('#filter-tag-match').inputValue(), 'all');
    assert.equal(await filter.locator('#filter-tag-scope').inputValue(), 'both');
    await toggle.click();
    assert.equal(await filter.isVisible(), false);
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
    await toggle.click();
    await gift.check();
    await page.locator('[data-act="toggle-collection-filters"]').click();
    assert.equal(await filter.isVisible(), false);
    assert.equal(await page.locator('.whisky-card').count(), 1);
    await page.locator('[data-act="toggle-collection-filters"]').click();
    assert.equal(await filter.isVisible(), false);
    await toggle.click();
    assert.equal(await gift.isChecked(), true);
    await page.locator('[data-reset-collection-filter="tags"]').click();
    assert.equal(await gift.isChecked(), false);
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
