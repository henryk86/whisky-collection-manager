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
    await page.locator('[data-choice="cancel"]').click();
    await modal.locator('[data-tag-remove="Rarität"]').waitFor();
    await modal.locator('[data-act="close-modal"]').click();
    await page.locator('[data-choice="discard"]').click();
    await modal.waitFor({state: 'detached'});
    assert.equal((await requestJson(base, '/api/collection')).data.bottlings.find(item => item.id === bottling.id).tags, undefined);
    await detail.locator('[data-split-toggle]').click();
    await detail.locator('[data-act="edit-tags"]').click();
    await search.fill('Rarität');
    await modal.locator('[data-tag-add="Rarität"]').click();
    await modal.locator('[data-tag-save]').click();
    await modal.waitFor({state: 'detached'});
    await page.locator('[data-region="detail-bottling"] .tag-chip', {hasText: 'Rarität'}).waitFor();
    const releaseTag = page.locator('[data-region="detail-bottling"] .tag-chip', {hasText: 'Rarität'});
    assert.equal(await releaseTag.locator('svg.tag-origin-bottling[aria-hidden="true"]').count(), 1);
    assert.equal(await releaseTag.locator('svg').count(), 1);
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
    const physicalTag = physical.locator('.tag-chip', {hasText: 'Geschenk'});
    assert.equal(await physicalTag.locator('svg.tag-origin-bottle[aria-hidden="true"]').count(), 1);
    assert.equal(await physicalTag.locator('svg').count(), 1);
    assert.equal(await page.locator('[data-region="detail-bottling"] .tag-chip').count(), 1);
    await page.locator('[data-act="back"]').first().click();
    const card = page.locator(`.whisky-card[data-id="${bottling.id}"]`);
    await card.locator('.tag-chip', {hasText: 'Geschenk'}).waitFor();
    assert.equal(await card.locator('.tag-chip', {hasText: 'Rarität'}).count(), 1);
    const sharedTag = card.locator('.tag-chip', {hasText: 'Rarität'});
    assert.equal(await sharedTag.locator('svg').count(), 2);
    assert.equal(await sharedTag.locator('svg.tag-origin-bottling + svg.tag-origin-bottle').count(), 1);
    assert.equal(await card.locator('.tag-chip', {hasText: 'Geschenk'}).locator('svg.tag-origin-bottle').count(), 1);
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
        assert.equal(await filter.locator('input[type="checkbox"]').count(), 0);
        const chips = await filter.locator('.collection-filter-choice').evaluateAll(buttons => buttons.map(button => ({width: button.getBoundingClientRect().width, height: button.getBoundingClientRect().height, scrollWidth: button.scrollWidth, clientWidth: button.clientWidth})));
        assert.ok(chips.every(({width, height, scrollWidth, clientWidth}) => height >= 28 && height <= 36 && width < bounds.width && scrollWidth <= clientWidth + 1), `compact chips: ${theme}, ${width}px`);
      }
    }
    await filterSearch.fill('geschenk');
    assert.equal(await rare.count(), 0);
    assert.equal(await page.locator('.whisky-card').count(), 2);
    await gift.focus();
    await page.keyboard.press('Space');
    assert.equal(await gift.getAttribute('aria-pressed'), 'true');
    assert.equal(await gift.evaluate(button => document.activeElement === button), true);
    const selectedStyle = await gift.evaluate(button => getComputedStyle(button).backgroundColor);
    assert.notEqual(selectedStyle, await filter.locator('#filter-tag-without').evaluate(button => getComputedStyle(button).backgroundColor));
    assert.equal(await page.locator('.whisky-card').count(), 1);
    assert.equal(await filter.isVisible(), true);
    await filterSearch.fill('');
    await filter.locator('#filter-tag-scope').selectOption('bottling');
    assert.equal(await page.locator('.whisky-card').count(), 0);
    await filter.locator('#filter-tag-scope').selectOption('bottle');
    assert.equal(await page.locator('.whisky-card').count(), 1);
    await rare.click();
    await filter.locator('#filter-tag-match').selectOption('any');
    assert.equal(await page.locator('.whisky-card').count(), 1);
    await filter.locator('#filter-tag-without').click();
    assert.equal(await gift.getAttribute('aria-pressed'), 'false');
    assert.equal(await rare.getAttribute('aria-pressed'), 'false');
    assert.equal(await gift.isEnabled(), true);
    assert.equal(await filter.locator('#filter-tag-without').getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('.whisky-card').count(), 1);
    assert.equal(await card.count(), 0);
    await gift.focus();
    await page.keyboard.press('Enter');
    assert.equal(await gift.getAttribute('aria-pressed'), 'true');
    assert.equal(await filter.locator('#filter-tag-without').getAttribute('aria-pressed'), 'false');
    await gift.click();
    assert.equal(await gift.getAttribute('aria-pressed'), 'false');
    await filter.locator('#filter-tag-without').click();
    await page.locator('[data-reset-collection-filter="tags"]').click();
    assert.equal(await page.locator('.whisky-card').count(), 2);
    assert.equal(await filter.locator('#filter-tag-without').getAttribute('aria-pressed'), 'false');
    assert.equal(await filter.locator('#filter-tag-match').inputValue(), 'all');
    assert.equal(await filter.locator('#filter-tag-scope').inputValue(), 'both');
    await page.locator('[data-filter-panel="general"][data-act="toggle-collection-filter-panel"]').click();
    assert.equal(await filter.isVisible(), false);
    assert.equal(await toggle.getAttribute('aria-pressed'), 'false');
    await toggle.click();
    await gift.click();
    await page.locator('[data-act="toggle-collection-filters"]').click();
    assert.equal(await filter.isVisible(), false);
    assert.equal(await page.locator('.whisky-card').count(), 1);
    await page.locator('[data-act="toggle-collection-filters"]').click();
    assert.equal(await filter.isVisible(), false);
    await toggle.click();
    assert.equal(await gift.getAttribute('aria-pressed'), 'true');
    await page.locator('[data-reset-collection-tag="Geschenk"]').click();
    assert.equal(await gift.getAttribute('aria-pressed'), 'false');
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
    assert.equal(await page.locator('#collection-general-filter').isVisible(), false);
    assert.equal(await page.locator('.collection-filter-primary input, .collection-filter-primary button').count(), 3);
    await more.click();
    assert.equal(await page.locator('#collection-general-filter').isVisible(), true);
    assert.equal(await cards.count(), 3);
    await page.locator('#filter-status').selectOption('open');
    assert.equal(await cards.count(), 0);
    assert.equal(await more.innerText(), 'Filter (1)');
    await page.locator('[data-act="reset-collection-filter-panel"][data-filter-panel="general"]').click();
    assert.equal(await cards.count(), 3);
    assert.equal(await more.innerText(), 'Filter');
    for (const theme of ['light', 'dark']) {
      if (await page.locator('html').getAttribute('data-theme') !== theme) await page.locator('header [data-act="toggle-theme"]').click();
      for (const width of [320, 390, 768, 1024, 1440, 1920]) {
        await page.setViewportSize({width, height: 900});
        const headingHeights = await page.locator('.collection-mode-toggle,.collection-saved-menu > summary').evaluateAll(elements => elements.map(element => element.getBoundingClientRect().height));
        assert.deepEqual(headingHeights, [44, 44], 'header controls use the 44px outer height');
        const generalLayout = await page.locator('#collection-general-filter').evaluate(element => {
          const gap = parseFloat(getComputedStyle(element).columnGap);
          const fields = [...element.querySelectorAll('select')].map(field => field.getBoundingClientRect());
          return {gap, fields: fields.map(({x, y, width, height, right}) => ({x, y, width, height, right}))};
        });
        assert.equal(new Set(generalLayout.fields.map(field => field.height)).size, 1);
        if (width <= 480) {
          const mobileLayout = await page.locator('#collection-filter-extra').evaluate(element => {
            const tabs = [...element.querySelectorAll('.collection-filter-sections button')].map(button => button.getBoundingClientRect());
            const reset = element.querySelector('.collection-filter-panel-reset');
            const resetBounds = reset.getBoundingClientRect();
            const panelBounds = element.querySelector('#collection-general-filter').getBoundingClientRect();
            return {tabs: tabs.map(({x, y, right}) => ({x, y, right})), reset: {x: resetBounds.x, y: resetBounds.y, right: resetBounds.right}, panel: {x: panelBounds.x, width: panelBounds.width, right: panelBounds.right}, iconVisible: getComputedStyle(reset.querySelector('svg')).display !== 'none', label: reset.textContent.trim()};
          });
          assert.ok(mobileLayout.iconVisible && mobileLayout.label, 'compact reset retains its accessible text');
          assert.ok(mobileLayout.tabs.every(tab => Math.abs(tab.y - mobileLayout.reset.y) < 1 && tab.right <= mobileLayout.reset.x), 'mobile tabs and reset fit on one row');
          assert.ok(mobileLayout.reset.right <= mobileLayout.panel.right + 1);
          assert.ok(generalLayout.fields.every(field => Math.abs(field.x - mobileLayout.panel.x) < 1 && Math.abs(field.width - mobileLayout.panel.width) < 1), 'mobile selects fill the panel width');
        }
        for (let i = 1; i < generalLayout.fields.length; i++) {
          const previous = generalLayout.fields[i - 1];
          const next = generalLayout.fields[i];
          if (Math.abs(previous.y - next.y) < 1) assert.ok(Math.abs(next.x - previous.right - generalLayout.gap) < 1, 'uniform general filter spacing');
        }
        const sortLayout = await page.locator('#filter-sort').evaluate(element => {
          const bounds = element.getBoundingClientRect();
          const style = getComputedStyle(element);
          const icon = element.parentElement.querySelector('.collection-sort-icon').getBoundingClientRect();
          const arrow = element.parentElement.querySelector('.collection-sort-chevron').getBoundingClientRect();
          const context = document.createElement('canvas').getContext('2d');
          context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
          const textWidth = context.measureText(element.selectedOptions[0].textContent).width;
          const available = element.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
          return {width: bounds.width, height: bounds.height, right: bounds.right, textWidth, available, iconRight: icon.right, arrowLeft: arrow.left, textLeft: bounds.left + parseFloat(style.paddingLeft), textRight: bounds.right - parseFloat(style.paddingRight)};
        });
        assert.equal(sortLayout.height, 44);
        assert.equal((await page.locator('.collection-display-switch').boundingBox()).height, sortLayout.height);
        assert.ok(sortLayout.right <= width + 1, 'sort control fits viewport');
        assert.ok(sortLayout.textWidth <= sortLayout.available + 1, 'sort label fits without clipping');
        assert.ok(sortLayout.iconRight <= sortLayout.textLeft && sortLayout.arrowLeft >= sortLayout.textRight, 'sort icons do not overlap label');
        assert.equal((await flavorToggle.boundingBox()).height, (await tagToggle.boundingBox()).height);
        assert.equal((await flavorToggle.boundingBox()).height, 32);
        let previous;
        for (const [toggle, panel, other] of [[flavorToggle, flavor, tags], [tagToggle, tags, flavor]]) {
          await toggle.click();
          assert.equal(await page.locator('html').getAttribute('data-theme'), theme);
          assert.equal(await toggle.getAttribute('aria-pressed'), 'true');
          await page.locator('.collection-filter-sections button').evaluateAll(elements => Promise.all(elements.flatMap(element => element.getAnimations().map(animation => animation.finished.catch(() => {})))));
          const tabStyles = await page.locator('.collection-filter-sections button').evaluateAll(elements => elements.map(element => {
            const style = getComputedStyle(element);
            const range = document.createRange();
            range.selectNodeContents(element);
            const textBounds = range.getBoundingClientRect();
            const bounds = element.getBoundingClientRect();
            return {active: element.getAttribute('aria-pressed') === 'true', background: style.backgroundColor, underline: style.borderBottomColor, thickness: style.borderBottomWidth, gap: bounds.bottom - parseFloat(style.borderBottomWidth) - textBounds.bottom};
          }));
          assert.equal(tabStyles.filter(tab => tab.active).length, 1);
          for (const tab of tabStyles) {
            assert.equal(tab.background, 'rgba(0, 0, 0, 0)', 'tabs never have a filled background');
            assert.equal(tab.thickness, '2px');
            if (tab.active) {
              assert.notEqual(tab.underline, 'rgba(0, 0, 0, 0)', 'active tab has a visible underline');
              assert.ok(tab.gap >= 5 && tab.gap <= 10, `balanced underline spacing: ${tab.gap}px`);
            } else {
              assert.equal(tab.underline, 'rgba(0, 0, 0, 0)', 'inactive tab has no underline');
            }
          }
          assert.equal(await other.isVisible(), false);
          assert.equal(await page.locator('#modal-root .dialog').count(), 0);
          const layout = await panel.evaluate(element => {
            const rect = element.getBoundingClientRect();
            const style = getComputedStyle(element);
            const head = element.parentElement.querySelector('.collection-filter-section-bar').getBoundingClientRect();
            const parent = element.parentElement;
            const parentStyle = getComputedStyle(parent);
            const available = parent.clientWidth - parseFloat(parentStyle.paddingLeft) - parseFloat(parentStyle.paddingRight);
            return {x: rect.x, width: rect.width, available, height: rect.height, bottom: rect.bottom, headerHeight: head.height, padding: style.padding, border: style.border, background: style.backgroundColor};
          });
          assert.equal(await panel.evaluate(element => getComputedStyle(element).borderInlineStartWidth), '0px');
          assert.ok(layout.x >= 0 && layout.x + layout.width <= width + 1);
          assert.ok(Math.abs(layout.width - layout.available) <= 1, `panel fills available space: ${theme}, ${width}px`);
          if (width >= 1440) {
            const fields = await panel.locator('.collection-tag-controls > .form-field, .collection-flavor-add').evaluateAll(elements => elements.map(element => element.getBoundingClientRect().width));
            assert.ok(fields.length && fields.every(fieldWidth => fieldWidth < layout.width / 2), `controls remain compact: ${theme}, ${width}px`);
          }
          assert.ok(layout.bottom <= (await cards.first().boundingBox()).y);
          const overflow = await panel.evaluate(element => ({width: element.clientWidth, scroll: element.scrollWidth, children: [...element.querySelectorAll('*')].filter(child => child.getBoundingClientRect().right > element.getBoundingClientRect().right + 1).map(child => [child.className, child.id, child.getBoundingClientRect().width])}));
          assert.ok(overflow.scroll <= overflow.width + 1, `${theme} ${width}px ${await panel.getAttribute('id')}: ${JSON.stringify(overflow)}`);
          if (width === 1440) assert.ok(layout.height <= 170, `compact ${theme} filter panel: ${layout.height}`);
          if (previous) {
            for (const key of ['x', 'width', 'headerHeight', 'padding', 'border', 'background']) assert.equal(layout[key], previous[key], `${theme} ${width}px: common panel ${key}`);
          }
          previous = layout;
          await page.locator('[data-act="toggle-collection-filter-panel"][data-filter-panel="general"]').click();
          assert.equal(await panel.isVisible(), false);
          assert.equal(await toggle.getAttribute('aria-pressed'), 'false');
        }
      }
    }
    await flavorToggle.click();
    await flavor.locator('label:has([data-flavor-profile-status][value="with"])').click();
    assert.equal(await cards.count(), 2);
    await flavor.locator('#collection-add-flavor-axis').selectOption('smoky');
    const min = flavor.locator('[data-flavor-axis="smoky"][data-flavor-part="min"]');
    const max = flavor.locator('[data-flavor-axis="smoky"][data-flavor-part="max"]');
    await min.focus();
    await min.press('Home');
    for (let i = 0; i < 6; i++) await min.press('ArrowRight');
    assert.equal(await cards.count(), 1);
    await max.focus();
    await max.press('Home');
    assert.equal(await max.inputValue(), '6', 'clamp the maximum to the minimum');
    assert.equal(await cards.count(), 0);
    // Both native thumbs may coincide. Drag left and right from the shared
    // position without swapping bounds or losing the live filter during drag.
    const track = flavor.locator('[data-dual-range]');
    const bounds = await track.boundingBox();
    assert.ok(bounds.height <= 32);
    assert.ok(await track.locator('input').evaluateAll(inputs => inputs.every(input => {
      const style = getComputedStyle(input);
      return style.backgroundColor === 'rgba(0, 0, 0, 0)' && input.getBoundingClientRect().height <= 32 && style.outlineStyle === 'none';
    })), 'native range inputs must not paint text field backgrounds or oversized focus outlines');
    const x = value => bounds.x + 8 + (bounds.width - 16) * value / 10;
    const y = bounds.y + bounds.height / 2;
    await page.mouse.move(x(6), y);
    await page.mouse.down();
    await page.mouse.move(x(3), y, {steps: 4});
    await page.mouse.up();
    assert.equal(await min.inputValue(), '3');
    assert.equal(await max.inputValue(), '6');
    await min.press('End');
    assert.equal(await min.inputValue(), '6');
    await page.mouse.move(x(6), y);
    await page.mouse.down();
    await page.mouse.move(x(9), y, {steps: 4});
    await page.mouse.up();
    assert.equal(await min.inputValue(), '6');
    assert.equal(await max.inputValue(), '9');
    assert.equal(await flavor.locator('.collection-flavor-value').textContent(), '6–9');
    await page.setViewportSize({width: 390, height: 900});
    await track.scrollIntoViewIfNeeded();
    const mobile = await track.boundingBox();
    assert.ok(mobile.width >= 150, 'mobile range provides enough space for both handles');
    const touch = await page.context().newCDPSession(page);
    const point = value => ({x: mobile.x + 8 + (mobile.width - 16) * value / 10, y: mobile.y + mobile.height / 2});
    try {
      await touch.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [point(9)]});
      await touch.send('Input.dispatchTouchEvent', {type: 'touchMove', touchPoints: [point(10)]});
      await touch.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
      assert.equal(await max.inputValue(), '10');
      assert.equal(await min.inputValue(), '6');
    } finally {
      await touch.detach();
    }
    await page.setViewportSize({width: 1440, height: 900});
    await max.press('End');
    assert.equal(await cards.count(), 1);
    await flavor.locator('#collection-add-flavor-axis').selectOption('fruity');
    const rows = flavor.locator('.collection-flavor-row');
    const desktopRows = await rows.evaluateAll(elements => elements.map(element => {
      const rect = element.getBoundingClientRect();
      return {x: rect.x, y: rect.y, bottom: rect.bottom};
    }));
    assert.equal(desktopRows.length, 2);
    assert.ok(Math.abs(desktopRows[0].x - desktopRows[1].x) <= 1 && desktopRows[0].bottom <= desktopRows[1].y, 'criteria stack on desktop');
    await page.setViewportSize({width: 390, height: 900});
    const mobileRows = await rows.evaluateAll(elements => elements.map(element => {
      const rect = element.getBoundingClientRect();
      return {x: rect.x, y: rect.y, bottom: rect.bottom};
    }));
    assert.ok(Math.abs(mobileRows[0].x - mobileRows[1].x) <= 1 && mobileRows[0].bottom <= mobileRows[1].y, 'criteria stack on narrow screens');
    await rows.nth(1).locator('[data-act="collection-flavor-remove"]').click();
    await page.setViewportSize({width: 1440, height: 900});
    await tagToggle.click();
    assert.equal(await flavor.isVisible(), false);
    assert.equal(await tags.isVisible(), true);
    await tags.locator('[data-tag-filter-choice][value="Rarität"]').click();
    await tags.locator('[data-tag-filter-choice][value="Favorit"]').click();
    assert.equal(await cards.count(), 1);
    await page.setViewportSize({width: 320, height: 900});
    const activeHeader = await page.locator('.collection-filter-section-bar').evaluate(element => {
      const bounds = element.getBoundingClientRect();
      return [...element.querySelectorAll('button')].every(button => {
        const rect = button.getBoundingClientRect();
        return rect.left >= bounds.left - 1 && rect.right <= bounds.right + 1;
      });
    });
    assert.ok(activeHeader, 'mobile section counts and reset stay inside the panel');
    await page.setViewportSize({width: 1440, height: 900});
    await page.locator('[data-reset-collection-tag="Favorit"]').click();
    assert.equal(await tags.locator('[data-tag-filter-choice][value="Favorit"]').getAttribute('aria-pressed'), 'false');
    assert.equal(await tags.locator('[data-tag-filter-choice][value="Rarität"]').getAttribute('aria-pressed'), 'true');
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
    await page.locator('[data-act="reset-collection-filter-panel"][data-filter-panel="flavor"]').click();
    assert.equal(await cards.count(), 2, 'reset flavor only, tag remains');
    assert.equal(await min.count(), 0);
    await tagToggle.click();
    await page.locator('[data-act="reset-collection-filter-panel"][data-filter-panel="tags"]').click();
    assert.equal(await cards.count(), 3);
    await saved.locator('summary').click();
    await saved.locator('[data-act="collection-view-apply"]', {hasText: 'Live filters'}).click();
    assert.equal(await cards.count(), 1);
    assert.equal(await tags.locator('[data-tag-filter-choice][value="Rarität"]').getAttribute('aria-pressed'), 'true');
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
    assert.equal(await more.evaluate(button => document.activeElement === button), true);
    await more.click();
    await flavorToggle.click();
    assert.equal(await flavor.locator('[data-flavor-profile-status][value="without"]').isChecked(), true);
    await more.click();
    assert.equal(await flavor.isVisible(), false);
    await more.click();
    assert.equal(await flavor.isVisible(), false);
    assert.equal(await cards.count(), 1);
    await page.locator('#filter-sort').selectOption('nameDesc');
    await page.locator('[data-display-view="table"]').click();
    assert.equal(await page.locator('tbody tr').count(), 1);
    assert.equal(await page.locator('[data-display-view="table"]').getAttribute('aria-pressed'), 'true');
    await page.locator('[data-display-view="table"]').click();
    assert.equal(await page.locator('tbody tr').count(), 1, 'reselecting the active display leaves it unchanged');
    await page.locator('[data-act="reset-all-collection-filters"]').click();
    assert.equal(await page.locator('tbody tr').count(), 3);
    assert.equal(await page.locator('#filter-sort').inputValue(), 'nameDesc', 'reset does not change sorting');
    assert.equal(await page.locator('[data-display-view="table"]').getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('.collection-filter-active').count(), 0);
    await saved.locator('summary').click();
    await saved.locator('[data-act="collection-view-apply"]', {hasText: 'Live filters'}).click();
    assert.equal(await cards.count(), 1, 'saved view restores display and filters after reset');
  });
});

test('browser: global deletion explains saved-filter consequences and cancel preserves assignments', async () => {
  await session(async ({page, open, base}) => {
    const {bottling, bottle} = await seed(base);
    assert.equal((await requestJson(base, `/api/bottlings/${bottling.id}`, 'PATCH', {tags: ['Rarität']})).status, 200);
    assert.equal((await requestJson(base, `/api/bottles/${bottle.id}`, 'PATCH', {tags: ['Rarität', 'Geschenk']})).status, 200);
    const saved = {id: 'saved-tag-delete', name: 'Rarities', filters: {search: '', status: 'closed', completion: 'all', distillery: 'all', rating: 'all', volumeType: 'all', flavorCriteria: [], profileMissing: false, tags: ['rarität'], tagMatch: 'all', tagScope: 'both'}, display: {sort: 'name', view: 'cards', mode: 'bottlings', columns: {bottlings: ['name'], bottles: ['name']}}};
    assert.equal((await requestJson(base, '/api/settings/saved-views', 'PUT', {views: [saved]})).status, 200);
    await open();
    await openSettingsFromMenu(page);
    await openSettingsSection(page, 'tags');
    const remove = page.locator('[data-act="delete-tag"][data-name="Rarität"]');
    await remove.click();
    const dialog = page.locator('#modal-root .dialog');
    assert.match(await dialog.textContent(), /Betroffene gespeicherte Ansichten: 1/);
    assert.match(await dialog.textContent(), /entfällt die Tag-Einschränkung vollständig/);
    await dialog.locator('[data-act="close-modal"]').last().click();
    await dialog.waitFor({state: 'detached'});
    let db = (await requestJson(base, '/api/collection')).data;
    assert.deepEqual(db.settings.savedViews[0].filters.tags, ['rarität']);
    assert.deepEqual(db.bottlings[0].tags, ['Rarität']);
    await remove.click();
    await dialog.locator('[data-act="modal-confirm-accept"]').click();
    await remove.waitFor({state: 'detached'});
    db = (await requestJson(base, '/api/collection')).data;
    assert.deepEqual(db.settings.savedViews[0].filters.tags, []);
    assert.equal(db.settings.savedViews[0].filters.status, 'closed');
    assert.deepEqual(db.bottlings[0].tags, []);
    assert.deepEqual(db.bottlings[0].bottles[0].tags, ['Geschenk']);
  });
});

test('browser: many and long tags remain searchable and selectable on narrow screens', async () => {
  await session(async ({page, open, base}) => {
    const {bottling, bottle} = await seed(base);
    const long = 'X'.repeat(60);
    const releases = Array.from({length: 30}, (_, i) => `Release ${i}`);
    const bottles = [...Array.from({length: 29}, (_, i) => `Bottle ${i}`), long];
    assert.equal((await requestJson(base, `/api/bottlings/${bottling.id}`, 'PATCH', {tags: releases})).status, 200);
    assert.equal((await requestJson(base, `/api/bottles/${bottle.id}`, 'PATCH', {tags: bottles})).status, 200);
    await open();
    await page.locator('[data-act="toggle-collection-filters"]').click();
    await page.locator('[data-act="toggle-collection-filter-panel"][data-filter-panel="tags"]').click();
    const panel = page.locator('#collection-tag-filter');
    const choices = panel.locator('[data-tag-filter-choice]');
    assert.equal(await choices.count(), 60);
    const search = panel.locator('#filter-tag-search');
    await search.fill('xxxx');
    assert.equal(await choices.count(), 1);
    await choices.first().click();
    assert.equal(await choices.first().getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('.whisky-card').count(), 1);
    for (const width of [320, 390, 1440]) {
      await page.setViewportSize({width, height: 900});
      assert.ok(await panel.evaluate(element => element.scrollWidth <= element.clientWidth + 1));
      assert.ok(await panel.locator('.collection-tag-choices').evaluate(element => element.scrollWidth <= element.clientWidth + 1));
      assert.ok(await page.locator('.collection-filter-active').evaluate(element => element.scrollWidth <= element.clientWidth + 1));
    }
    await search.fill('release 29');
    assert.equal(await choices.count(), 1);
    await choices.first().click();
    assert.equal(await page.locator('.collection-filter-chip').count(), 2);
    assert.equal(await page.locator('.whisky-card').count(), 1);
    await search.fill('');
    assert.equal(await choices.count(), 60);
    assert.equal(await panel.locator('[data-tag-filter-choice][aria-pressed="true"]').count(), 2);
  });
});


test('browser: bottling tags finish the facts panel and Whiskybase stays in its header', async () => {
  await session(async ({page, open, base}) => {
    const {bottling} = await seed(base);
    const url = 'https://www.whiskybase.com/whiskies/whisky/12345/example';
    const names = ['Rarität', 'Sammlerstück', 'X'.repeat(60)];
    assert.equal((await requestJson(base, `/api/bottlings/${bottling.id}`, 'PATCH', {tags: names, whiskybaseUrl: url, description: 'Test comment'})).status, 200);
    await open();
    await page.locator(`.whisky-card[data-id="${bottling.id}"]`).click();
    const panel = page.locator('.detail-bottling-facts');
    const header = panel.locator('.detail-facts-heading');
    const link = header.getByRole('link', {name: 'Whiskybase-Eintrag öffnen'});
    await link.waitFor();
    assert.equal(await link.getAttribute('href'), url);
    const row = panel.locator(':scope > .tag-list:last-child');
    assert.equal(await row.locator('.tag-chip').count(), names.length);
    assert.equal(await page.locator('.detail-bottling-section > .tag-list').count(), 0);
    for (const theme of ['light', 'dark']) {
      await page.evaluate(value => document.documentElement.setAttribute('data-theme', value), theme);
      for (const width of [320, 390, 768, 1440]) {
        await page.setViewportSize({width, height: 900});
        const heading = await header.locator('h3').boundingBox();
        const anchor = await link.boundingBox();
        const bounds = await panel.boundingBox();
        assert.ok(anchor.x >= heading.x + heading.width - 1, `link stays beside heading: ${theme}/${width}`);
        assert.ok(Math.abs((anchor.y + anchor.height / 2) - (heading.y + heading.height / 2)) <= 1, `header alignment: ${theme}/${width}`);
        assert.ok(anchor.x + anchor.width <= bounds.x + bounds.width && anchor.x >= bounds.x, `link fits: ${theme}/${width}`);
        const style = await row.evaluate(element => {
          const icon = element.querySelector('.tag-origin-bottling').getBoundingClientRect();
          return {width: icon.width, height: icon.height, overflow: element.scrollWidth > element.clientWidth + 1};
        });
        assert.equal(style.width, 16);
        assert.equal(style.height, 16);
        assert.equal(style.overflow, false, `all tags fit: ${theme}/${width}`);
      }
    }
  });
});

test('browser: empty result tables retain column controls and saved views preserve personal display preferences', async () => {
  await session(async ({page, open, base}) => {
    await seed(base);
    const preset = {id: 'different-layout', name: 'Different layout', filters: {search: 'no-such-bottling', status: 'all', completion: 'all', distillery: 'all', rating: 'all', volumeType: 'all', flavorCriteria: [], profileMissing: false}, display: {sort: 'nameDesc', view: 'table', mode: 'bottles', columns: {bottlings: ['name'], bottles: ['name']}}};
    assert.equal((await requestJson(base, '/api/settings/saved-views', 'PUT', {views: [preset]})).status, 200);
    await open();
    await page.locator('[data-display-view="table"]').click();
    await page.locator('.collection-table-columns > summary').click();
    await page.locator('[data-collection-column="editing"]').check();
    await page.locator('.collection-table-columns > summary').click();
    const saved = page.locator('#collection-saved-views');
    await saved.locator('summary').click();
    await saved.locator('[data-act="collection-view-apply"]', {hasText: 'Different layout'}).click();
    assert.equal(await page.locator('tbody tr').count(), 0);
    await page.locator('.collection-table-columns > summary').click();
    await page.locator('[data-collection-column="abv"]').check();
    await page.locator('.collection-table-columns > summary').click();
    await page.locator('[data-display-view="cards"]').click();
    assert.equal(await page.locator('.collection-table-columns').count(), 0);
    await saved.locator('summary').click();
    await saved.locator('[data-act="collection-view-apply"]').first().click();
    assert.equal(await page.locator('[data-display-view="table"]').getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('[data-collection-mode="bottlings"]').getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('thead [data-column="editing"]').count(), 1);
    assert.equal(await page.locator('tbody tr').count(), 1);
    assert.equal(await page.locator('#filter-sort').inputValue(), 'name');
  });
});
