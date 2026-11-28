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
    const toggle = page.locator('[data-act="toggle-collection-filter-panel"][data-filter-panel="tags"]');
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
    await page.locator('[data-reset-collection-tag="Geschenk"]').click();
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

test('browser: flavor and tag filters share inline panels, apply immediately and restore saved criteria', async () => {
  await session(async ({page, open, base}) => {
    const {bottling} = await seed(base);
    const gentle = (await seed(base, '000124')).bottling;
    const unknown = (await seed(base, '000125')).bottling;
    for (const [record, smoky] of [[bottling, 8], [gentle, 2]]) {
      const response = await requestJson(base, `/api/bottlings/${record.id}/tastings`, 'POST', {
        tastedOn: '2026-11-25', flavorProfile: {woody: 2, smoky, cereal: 1, peaty: 3, fruity: 6, floral: 1, medicinal: 0, winey: 0, feinty: 0, sulphury: 0},
      });
      assert.equal(response.status, 201);
    }
    for (const record of [bottling, unknown]) {
      assert.equal((await requestJson(base, `/api/bottlings/${record.id}`, 'PATCH', {tags: ['Rarität', 'Favorit']})).status, 200);
    }
    await open();
    const cards = page.locator('.whisky-card');
    const flavor = page.locator('#collection-flavor-filter');
    const tags = page.locator('#collection-tag-filter');
    const flavorToggle = page.locator('[data-act="toggle-collection-filter-panel"][data-filter-panel="flavor"]');
    const tagToggle = page.locator('[data-act="toggle-collection-filter-panel"][data-filter-panel="tags"]');
    const more = page.locator('[data-act="toggle-collection-filters"]');
    await more.click();
    assert.equal(await cards.count(), 3);
    for (const theme of ['light', 'dark']) {
      if (await page.locator('html').getAttribute('data-theme') !== theme) await page.locator('header [data-act="toggle-theme"]').click();
      for (const width of [320, 390, 768, 1440]) {
        await page.setViewportSize({width, height: 900});
        assert.equal((await flavorToggle.boundingBox()).height, (await tagToggle.boundingBox()).height);
        let previous;
        for (const [toggle, panel, other] of [[flavorToggle, flavor, tags], [tagToggle, tags, flavor]]) {
          await toggle.click();
          assert.equal(await page.locator('html').getAttribute('data-theme'), theme);
          assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
          assert.equal(await other.isVisible(), false);
          assert.equal(await page.locator('#modal-root .dialog').count(), 0);
          const layout = await panel.evaluate(element => {
            const rect = element.getBoundingClientRect();
            const style = getComputedStyle(element);
            const head = element.querySelector('.collection-filter-panel-head').getBoundingClientRect();
            return {x: rect.x, width: rect.width, height: rect.height, bottom: rect.bottom, headerHeight: head.height, padding: style.padding, border: style.border, background: style.backgroundColor};
          });
          assert.ok(layout.x >= 0 && layout.x + layout.width <= width + 1);
          assert.ok(layout.bottom <= (await cards.first().boundingBox()).y);
          if (previous) {
            for (const key of ['x', 'width', 'headerHeight', 'padding', 'border', 'background']) assert.equal(layout[key], previous[key], `${theme} ${width}px: common panel ${key}`);
          }
          previous = layout;
          await panel.locator('[data-act="close-collection-filter-panel"]').click();
          assert.equal(await panel.isVisible(), false);
          assert.equal(await toggle.evaluate(button => document.activeElement === button), true);
        }
      }
    }
    await flavorToggle.click();
    await flavor.locator('label:has([data-flavor-profile-status][value="with"])').click();
    assert.equal(await cards.count(), 2);
    await flavor.locator('#collection-add-flavor-axis').selectOption('smoky');
    await flavor.locator('[data-act="collection-flavor-add"]').click();
    const min = flavor.locator('[data-flavor-axis="smoky"][data-flavor-part="min"]');
    const max = flavor.locator('[data-flavor-axis="smoky"][data-flavor-part="max"]');
    await min.selectOption('6');
    assert.equal(await cards.count(), 1);
    await max.selectOption('2');
    assert.equal(await max.inputValue(), '6', 'clamp the maximum to the minimum');
    assert.equal(await cards.count(), 0);
    await max.selectOption('10');
    assert.equal(await cards.count(), 1);
    await tagToggle.click();
    assert.equal(await flavor.isVisible(), false);
    assert.equal(await tags.isVisible(), true);
    await tags.locator('[data-tag-filter-choice][value="Rarität"]').check();
    await tags.locator('[data-tag-filter-choice][value="Favorit"]').check();
    assert.equal(await cards.count(), 1);
    await page.locator('[data-reset-collection-tag="Favorit"]').click();
    assert.equal(await tags.locator('[data-tag-filter-choice][value="Favorit"]').isChecked(), false);
    assert.equal(await tags.locator('[data-tag-filter-choice][value="Rarität"]').isChecked(), true);
    await flavorToggle.click();
    assert.equal(await tags.isVisible(), false);
    assert.equal(await min.inputValue(), '6');
    assert.equal(await flavor.locator('[data-flavor-profile-status][value="with"]').isChecked(), true);
    const saved = page.locator('#collection-saved-views');
    await saved.locator('summary').click();
    await saved.locator('[data-act="collection-view-save"]').click();
    await page.locator('[data-view-name]').fill('Live filters');
    await page.locator('[data-act="collection-view-save-confirm"]').click();
    await saved.locator('summary', {hasText: 'Live filters'}).waitFor();
    await flavor.locator('[data-act="reset-collection-filter-panel"]').click();
    assert.equal(await cards.count(), 2, 'reset flavor only, tag remains');
    assert.equal(await min.count(), 0);
    await tagToggle.click();
    await tags.locator('[data-act="reset-collection-filter-panel"]').click();
    assert.equal(await cards.count(), 3);
    await saved.locator('summary').click();
    await saved.locator('[data-act="collection-view-apply"]', {hasText: 'Live filters'}).click();
    assert.equal(await cards.count(), 1);
    assert.equal(await tags.locator('[data-tag-filter-choice][value="Rarität"]').isChecked(), true);
    await flavorToggle.click();
    assert.equal(await min.inputValue(), '6');
    assert.equal(await max.inputValue(), '10');
    assert.equal(await flavor.locator('[data-flavor-profile-status][value="with"]').isChecked(), true);
    await flavor.locator('label:has([data-flavor-profile-status][value="without"])').click();
    assert.equal(await min.count(), 0);
    assert.equal(await cards.count(), 1);
    assert.equal(await cards.first().getAttribute('data-id'), unknown.id);
    await page.keyboard.press('Escape');
    assert.equal(await flavor.isVisible(), false);
    assert.equal(await cards.count(), 1);
    assert.equal(await flavorToggle.evaluate(button => document.activeElement === button), true);
    await flavorToggle.click();
    assert.equal(await flavor.locator('[data-flavor-profile-status][value="without"]').isChecked(), true);
    await more.click();
    assert.equal(await flavor.isVisible(), false);
    await more.click();
    assert.equal(await flavor.isVisible(), false);
    assert.equal(await cards.count(), 1);
  });
});
