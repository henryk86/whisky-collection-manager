import test from 'node:test';
import assert from 'node:assert/strict';
import {session, seed} from './support.js';
import {requestJson} from '../helpers/server.js';

// Check the real rendered controls, not CSS source or duplicated fixture styles.
async function checkGroups(page, groups, widths = [320, 390, 768, 1440]) {
  for (const theme of ['light', 'dark']) {
    await page.evaluate(value => document.documentElement.dataset.theme = value, theme);
    for (const width of widths) {
      await page.setViewportSize({width, height: 900});
      for (const [selector, attribute, order] of groups) {
        const group = page.locator(selector);
        assert.equal(await group.count(), 1);
        assert.equal(await group.getAttribute('role'), 'group');
        assert.ok(await group.getAttribute('aria-label'));
        assert.deepEqual(await group.locator('button').evaluateAll((buttons, name) => buttons.map(button => button.getAttribute(name)), attribute), order);
        assert.equal(await group.isVisible(), true, `${selector} visible at ${width}px`);
        const bounds = await group.boundingBox();
        assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= width + 1, `${selector} fits at ${width}px`);
        const geometry = await group.evaluate(element => {
          const css = getComputedStyle(element);
          const height = parseFloat(css.getPropertyValue('--ds-control-height'));
          const insets = parseFloat(css.paddingTop) + parseFloat(css.paddingBottom) + parseFloat(css.borderTopWidth) + parseFloat(css.borderBottomWidth);
          const roomPlan = Boolean(element.closest('.warehouse-plan-tools'));
          const segmentHeight = roomPlan ? height - insets : 36;
          return {height: element.getBoundingClientRect().height, expected: height, segmentHeight};
        });
        assert.ok(Math.abs(geometry.height - geometry.expected) <= 1, `${selector} uses the shared outer control height`);
        const buttons = await group.locator('button').evaluateAll(elements => elements.map(element => {
          const box = element.getBoundingClientRect();
          const parent = element.parentElement.getBoundingClientRect();
          return {height: box.height, fits: box.left >= parent.left && box.right <= parent.right + 1 && element.scrollWidth <= element.clientWidth + 1};
        }));
        assert.ok(buttons.every(button => Math.abs(button.height - geometry.segmentHeight) <= 1 && button.fits), `${selector} uses the shared segment geometry`);
        const selected = group.locator('button[aria-pressed="true"]');
        const inactive = group.locator('button[aria-pressed="false"]').first();
        assert.equal(await selected.count(), 1);
        await page.mouse.move(0, 0);
        const activeStyle = await selected.evaluate(element => {
          const style = getComputedStyle(element);
          return {background: style.backgroundColor, border: style.borderTopColor, weight: style.fontWeight};
        });
        assert.equal(activeStyle.border, 'rgba(0, 0, 0, 0)');
        assert.equal(activeStyle.weight, '650');
        const inactiveBackground = await inactive.evaluate(element => getComputedStyle(element).backgroundColor);
        await inactive.hover();
        const hover = await inactive.evaluate(element => getComputedStyle(element).backgroundColor);
        assert.notEqual(hover, activeStyle.background, 'hover must not imitate the selected state');
        assert.notEqual(hover, inactiveBackground, 'inactive hover remains perceptible');
        assert.equal(await inactive.getAttribute('aria-pressed'), 'false');
        const choice = await inactive.getAttribute(attribute);
        await inactive.click();
        const active = group.locator('button[aria-pressed="true"]');
        assert.equal(await active.count(), 1);
        assert.equal(await active.getAttribute(attribute), choice);
      }
    }
  }
}

test('browser: collection and warehouse segmented controls share geometry, selection and distinct hover', async () => {
  await session(async ({page, open, base}) => {
    await seed(base);
    const room = await requestJson(base, '/api/warehouse/rooms', 'POST', {name: 'Segmented controls', width: 4, height: 3});
    assert.equal(room.status, 201);
    await open();
    await checkGroups(page, [
      ['.collection-mode-toggle.ds-segmented-control', 'data-collection-mode', ['bottlings', 'bottles', 'casks']],
      ['.collection-display-switch.ds-segmented-control', 'data-display-view', ['cards', 'table']],
    ]);
    await page.setViewportSize({width: 1440, height: 900});
    await page.locator('header [data-act="toggle-menu"]').click();
    await page.locator('#site-drawer [data-act="goto-warehouse"]').click();
    await page.locator('.warehouse-tabs [data-section="rooms"]').click();
    await page.locator('#warehouse-room-select').selectOption(room.data.id);
    await page.locator('[data-act="warehouse-plan-mode"][data-mode="3d"]').click();
    const cameras = page.locator('.warehouse-camera-toolbar.ds-segmented-control');
    const select = page.locator('#warehouse-plan-corner');
    await checkGroups(page, [['.warehouse-camera-toolbar.ds-segmented-control', 'data-corner', ['nw', 'ne', 'se', 'sw']]], [741, 768, 1440]);
    for (const theme of ['light', 'dark']) {
      await page.evaluate(value => document.documentElement.dataset.theme = value, theme);
      for (const width of [320, 390, 740]) {
        await page.setViewportSize({width, height: 900});
        assert.equal(await cameras.isVisible(), false);
        assert.equal(await select.isVisible(), true);
        assert.ok(await select.getAttribute('aria-label'));
        assert.deepEqual(await select.locator('option').evaluateAll(options => options.map(option => option.value)), ['nw', 'ne', 'se', 'sw']);
        const rect = await select.boundingBox();
        assert.equal(rect.height, 44);
        assert.ok(rect.x >= 0 && rect.x + rect.width <= width + 1);
        const corner = await cameras.locator('[aria-pressed="true"]').getAttribute('data-corner');
        assert.equal(await select.inputValue(), corner);
        const next = corner === 'sw' ? 'nw' : 'sw';
        await select.selectOption(next);
        await cameras.locator(`[data-corner="${next}"][aria-pressed="true"]`).waitFor({state: 'attached'});
        await page.setViewportSize({width: 1440, height: 900});
        assert.equal(await select.isVisible(), false);
        assert.equal(await cameras.isVisible(), true);
        assert.equal(await cameras.locator('[aria-pressed="true"]').getAttribute('data-corner'), next);
        await cameras.locator('[data-corner="ne"]').click();
        await cameras.locator('[data-corner="ne"][aria-pressed="true"]').waitFor();
        await page.setViewportSize({width, height: 900});
        assert.equal(await select.inputValue(), 'ne');
      }
    }
    await page.locator('[data-act="warehouse-plan-mode"][data-mode="2d"]').click();
    await page.locator('#warehouse-plan-layer').waitFor();
    assert.equal(await cameras.count(), 0);
    assert.equal(await select.count(), 0);
    assert.equal(await page.locator('#warehouse-plan-zoom').count(), 0);
    await checkGroups(page, [['.warehouse-view-switch.ds-segmented-control', 'data-mode', ['2d', '3d']]]);
  });
});
