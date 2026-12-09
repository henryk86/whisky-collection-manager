import test from 'node:test';
import assert from 'node:assert/strict';
import {session, seed} from './support.js';

test('browser: filter fields match the checkbox picker surface and single selects share its chevron', async () => {
  await session(async ({page, open, base}) => {
    await seed(base);
    await open();
    await page.locator('[data-act="toggle-collection-filters"]').click();
    const picker = page.locator('#filter-distillery');
    const native = page.locator('#filter-completion');
    const read = locator => locator.evaluate(element => {
      const css = getComputedStyle(element);
      return {background: css.backgroundColor, border: css.borderTopColor, color: css.color, radius: css.borderRadius};
    });
    if (await page.locator('html').getAttribute('data-theme') !== 'dark') await page.locator('header [data-act="toggle-theme"]').click();
    assert.deepEqual(await read(native), await read(picker), 'native select must match multi-select in dark mode');
    for (const theme of ['light', 'dark']) {
      if (await page.locator('html').getAttribute('data-theme') !== theme) await page.locator('header [data-act="toggle-theme"]').click();
      for (const width of [320, 390, 768, 1024, 1440]) {
        await page.setViewportSize({width, height: 900});
        const toggle = name => page.locator(`[data-act="toggle-collection-filter-panel"][data-filter-panel="${name}"]`);
        await toggle('general').click();
        const reference = await read(picker);
        const arrow = await picker.locator('.collection-table-columns-chevron').evaluate(svg => {
          const box = svg.getBoundingClientRect(), parent = svg.closest('summary').getBoundingClientRect();
          return {width: box.width, height: box.height, inset: parent.right - box.right, center: (box.top + box.bottom - parent.top - parent.bottom) / 2, color: getComputedStyle(svg).color, path: svg.querySelector('path').getAttribute('d'), stroke: svg.getAttribute('stroke-width')};
        });
        for (const panel of ['general', 'cask', 'inventory', 'flavor', 'tags']) {
          if (panel !== 'general') await toggle(panel).click();
          assert.equal(await page.locator('html').getAttribute('data-theme'), theme);
          const visible = page.locator('.collection-filter-panel:not([hidden])');
          const fields = visible.locator('select:visible, input:not([type="checkbox"], [type="radio"], [type="range"], [type="hidden"]):visible');
          for (const field of await fields.all()) {
            assert.deepEqual(await read(field), reference, `${theme}/${width}/${panel}: field surface`);
            if (await field.evaluate(element => element.tagName) !== 'SELECT') continue;
            const geometry = await field.evaluate(select => {
              const box = select.getBoundingClientRect(), css = getComputedStyle(select);
              const svg = select.parentElement.querySelector('.collection-filter-select-chevron');
              const icon = svg.getBoundingClientRect();
              return {appearance: css.appearance, padding: parseFloat(css.paddingInlineEnd), events: getComputedStyle(svg).pointerEvents, icon: {width: icon.width, height: icon.height, inset: box.right - icon.right, center: (icon.top + icon.bottom - box.top - box.bottom) / 2, color: getComputedStyle(svg).color, path: svg.querySelector('path').getAttribute('d'), stroke: svg.getAttribute('stroke-width')}};
            });
            assert.equal(geometry.appearance, 'none');
            assert.equal(geometry.events, 'none');
            assert.ok(geometry.padding >= arrow.inset + arrow.width + 2);
            for (const key of ['width', 'height', 'inset', 'center']) assert.ok(Math.abs(geometry.icon[key] - arrow[key]) < 0.6, `${theme}/${width}/${panel}: arrow ${key}`);
            for (const key of ['color', 'path', 'stroke']) assert.equal(geometry.icon[key], arrow[key]);
          }
          assert.ok(await visible.evaluate(element => element.scrollWidth <= element.clientWidth + 1), `${theme}/${width}/${panel}: no overflow`);
          if (width === 1440 && panel === 'general') await page.locator('.collection-filter-extra').screenshot({path: `test-artifacts/collection-filter-controls-${theme}.png`, animations: 'disabled'});
        }
      }
    }
    await page.locator('[data-act="toggle-collection-filter-panel"][data-filter-panel="general"]').click();
    await native.focus();
    await native.press('Home');
    await native.press('ArrowDown');
    assert.equal(await native.inputValue(), 'incomplete');
    await native.selectOption('all');
    await picker.click();
    assert.equal(await picker.evaluate(element => element.parentElement.open), true);
    await page.keyboard.press('Escape');
    assert.equal(await picker.evaluate(element => element.parentElement.open), false);
    await page.emulateMedia({forcedColors: 'active'});
    assert.equal(await native.evaluate(element => getComputedStyle(element).appearance), 'auto');
    assert.equal(await native.evaluate(element => getComputedStyle(element.parentElement.querySelector('svg')).display), 'none');
  });
});
