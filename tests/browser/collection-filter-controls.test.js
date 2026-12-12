import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import {session, seed} from './support.js';

// Inspect the painted glyphs rather than the pseudo-element's declared size.
// A block-level customizable select can report the correct height, padding
// and align-items while its selected text and chevron sit on different lines.
async function paintedCenters(locator) {
  const {data, info} = await sharp(await locator.screenshot({animations: 'disabled'})).removeAlpha().raw().toBuffer({resolveWithObject: true});
  const {width, height, channels} = info;
  const background = [...data.subarray((Math.floor(height / 2) * width + 3) * channels, (Math.floor(height / 2) * width + 3) * channels + 3)];
  const ranges = {text: [4, width - 34], arrow: [width - 34, width - 4]};
  const centers = {};
  for (const [part, [left, right]] of Object.entries(ranges)) {
    const rows = [];
    for (let y = 3; y < height - 3; y++) {
      for (let x = left; x < right; x++) {
        const offset = (y * width + x) * channels;
        if (background.some((value, i) => Math.abs(data[offset + i] - value) > 65)) {
          rows.push(y);
          break;
        }
      }
    }
    assert.ok(rows.length, `visible ${part} in select`);
    centers[part] = (rows[0] + rows.at(-1) + 1 - height) / 2;
  }
  return centers;
}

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
              const css = getComputedStyle(select);
              const icon = getComputedStyle(select, '::picker-icon');
              const styled = css.appearance === 'base-select';
              const size = parseFloat(styled ? icon.width : css.backgroundSize);
              const inset = parseFloat(css.borderInlineEndWidth) + (styled ? parseFloat(css.paddingInlineEnd) : parseFloat(css.backgroundPositionX.match(/calc\(100% - ([\d.]+)px\)/)?.[1] || css.getPropertyValue('--ds-field-padding-inline')));
              return {appearance: css.appearance, display: css.display, alignItems: css.alignItems, size, inset, height: select.getBoundingClientRect().height, glyph: styled ? icon.maskImage : css.backgroundImage, color: styled ? icon.backgroundColor : css.color};
            });
            assert.ok(['base-select', 'none'].includes(geometry.appearance));
            if (geometry.appearance === 'base-select') {
              assert.ok(['flex', 'inline-flex'].includes(geometry.display), `${theme}/${width}/${panel}: styled select must lay out its label and chevron in one flex row (${geometry.display})`);
              assert.equal(geometry.alignItems, 'center');
            }
            assert.equal(geometry.height, 44);
            assert.equal(geometry.size, arrow.width);
            assert.ok(Math.abs(geometry.inset - arrow.inset) < 0.6, `${theme}/${width}/${panel}: arrow inset`);
            assert.ok(decodeURIComponent(geometry.glyph).includes(arrow.path), 'the single select uses the same SVG path');
            assert.equal(geometry.color, arrow.color);
          }
          assert.ok(await visible.evaluate(element => element.scrollWidth <= element.clientWidth + 1), `${theme}/${width}/${panel}: no overflow`);
          if (panel === 'general' && [390, 1440].includes(width)) {
            // Measure the real native trigger and the multi-select reference,
            // with identical short text to eliminate differences in glyphs.
            const referenceLabel = picker.locator('[data-collection-picker-trigger-label]');
            const original = await referenceLabel.textContent();
            const selected = await native.evaluate(element => element.selectedOptions[0].textContent);
            await referenceLabel.evaluate((element, value) => {element.textContent = value;}, selected);
            const referenceCenters = await paintedCenters(picker);
            const nativeCenters = await paintedCenters(native);
            await referenceLabel.evaluate((element, value) => {element.textContent = value;}, original);
            for (const part of ['text', 'arrow']) {
              assert.ok(Math.abs(nativeCenters[part] - referenceCenters[part]) <= 2, `${theme}/${width}: ${part} alignment: ${JSON.stringify({nativeCenters, referenceCenters})}`);
            }
          }
          if (width === 1440 && panel === 'general') await page.locator('.collection-filter-extra').screenshot({path: `test-artifacts/collection-filter-controls-${theme}.png`, animations: 'disabled'});
        }
      }
    }
    await page.locator('[data-act="toggle-collection-filter-panel"][data-filter-panel="general"]').click();
    await native.focus();
    if (await native.evaluate(element => getComputedStyle(element).appearance === 'base-select')) {
      await native.press('Space');
      assert.equal(await native.evaluate(element => element.matches(':open')), true);
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Enter');
      assert.equal(await native.inputValue(), 'incomplete');
      await native.click();
      assert.equal(await native.evaluate(element => element.matches(':open')), true);
      await page.keyboard.press('Escape');
      assert.equal(await native.evaluate(element => element.matches(':open')), false);
      assert.ok(await native.isVisible(), 'Escape closes only the native menu, not the filter panel');
    } else {
      await native.press('Home');
      await page.keyboard.press('ArrowDown');
      assert.equal(await native.inputValue(), 'incomplete');
    }
    await native.selectOption('all');
    await picker.click();
    assert.equal(await picker.evaluate(element => element.parentElement.open), true);
    await page.keyboard.press('Escape');
    assert.equal(await picker.evaluate(element => element.parentElement.open), false);
    await page.emulateMedia({forcedColors: 'active'});
    assert.equal(await native.evaluate(element => getComputedStyle(element).appearance), 'auto');
    assert.equal(await native.evaluate(element => getComputedStyle(element).backgroundImage), 'none');
  });
});

test('browser: long native single selects open without covering the trigger and Escape preserves the modal', async () => {
  await session(async ({page, open, base}) => {
    const {bottling} = await seed(base);
    await open({query: `?bottling=${bottling.id}`});
    await page.locator('[data-act="edit-bottling"]').click();
    const form = page.locator('#bottling-form');
    const select = form.locator('select').first();
    await select.waitFor();
    if (await select.evaluate(element => getComputedStyle(element).appearance !== 'base-select')) return;
    await page.emulateMedia({reducedMotion: 'reduce'});
    for (const width of [320, 390, 768, 1440]) {
      await page.setViewportSize({width, height: 600});
      for (const theme of ['light', 'dark']) {
        await page.evaluate(value => {document.documentElement.dataset.theme = value;}, theme);
        for (const top of [32, 260, 524]) {
          // Stress the production select styles with a long list and three
          // viewport positions. Never submit the synthetic option values.
          await select.evaluate((element, top) => {
            element.replaceChildren(...Array.from({length: 80}, (_, i) => new Option(`Option ${i + 1} - ${'Long title '.repeat(3)}`, String(i))));
            element.selectedIndex = 0;
            Object.assign(element.style, {position: 'fixed', top: `${top}px`, left: '12px', width: '240px', maxWidth: 'calc(100vw - 24px)', zIndex: '100'});
          }, top);
          await select.click();
          assert.equal(await select.evaluate(element => element.matches(':open')), true);
          const layout = await select.evaluate(element => {
            const trigger = element.getBoundingClientRect();
            const picker = getComputedStyle(element, '::picker(select)');
            const first = element.options[0].getBoundingClientRect();
            const menuTop = first.top - parseFloat(picker.paddingTop) - parseFloat(picker.borderTopWidth);
            return {triggerTop: trigger.top, triggerBottom: trigger.bottom, triggerWidth: trigger.width, width: parseFloat(picker.width), menuTop, menuBottom: menuTop + parseFloat(picker.height), viewport: innerHeight, arrow: getComputedStyle(element, '::picker-icon').transform, scroll: picker.overflowY};
          });
          assert.ok(layout.menuTop >= 7 && layout.menuBottom <= layout.viewport - 7, JSON.stringify(layout));
          assert.ok(layout.menuBottom <= layout.triggerTop - 4 || layout.menuTop >= layout.triggerBottom + 4, 'the menu must not cover the trigger');
          assert.equal(layout.width, layout.triggerWidth);
          assert.equal(layout.arrow, 'matrix(-1, 0, 0, -1, 0, 0)');
          assert.equal(layout.scroll, 'auto');
          if (width === 1440 && theme === 'dark') await page.screenshot({path: `test-artifacts/shared-select-${top}-dark.png`});
          await page.keyboard.press('End');
          assert.equal(await select.evaluate(element => document.activeElement === element.options[element.options.length - 1]), true);
          await page.keyboard.press('Escape');
          assert.ok(await form.isVisible());
          assert.equal(await select.evaluate(element => element.matches(':open')), false);
          assert.equal(await select.evaluate(element => getComputedStyle(element, '::picker-icon').transform), 'none');
          assert.equal(await select.inputValue(), '0', 'Escape does not commit the keyboard highlight');
        }
      }
    }
  });
});

test('browser: sort select keeps a stable width and a readable native menu', async () => {
  await session(async ({page, open}) => {
    for (const language of ['de', 'en']) {
      await open({query: `?lang=${language}`});
      assert.equal(await page.locator('html').getAttribute('lang'), language);
      const sort = page.locator('#filter-sort');
      for (const mode of ['bottlings', 'bottles']) {
        await page.locator(`[data-collection-mode="${mode}"]`).click();
        const longest = await sort.evaluate(select => {
          const css = getComputedStyle(select);
          const context = document.createElement('canvas').getContext('2d');
          context.font = `${css.fontWeight} ${css.fontSize} ${css.fontFamily}`;
          return [...select.options].reduce((a, b) => context.measureText(a.textContent).width >= context.measureText(b.textContent).width ? a : b).value;
        });
        for (const theme of ['light', 'dark']) {
          await page.evaluate(value => {document.documentElement.dataset.theme = value;}, theme);
          for (const width of [320, 390, 767, 768, 1024, 1440]) {
            await page.setViewportSize({width, height: 900});
            const label = `${language}/${mode}/${theme}/${width}`;
            const measure = () => sort.evaluate(select => {
              const box = select.getBoundingClientRect();
              const view = select.closest('.collection-display-controls').querySelector('.collection-display-switch').getBoundingClientRect();
              return {width: box.width, height: box.height, left: box.left, right: box.right,
                view: {x: view.x, y: view.y}, overflow: document.documentElement.scrollWidth - innerWidth};
            });
            await sort.selectOption('tagsAsc');
            const short = await measure();
            await sort.selectOption(longest);
            assert.equal(await sort.inputValue(), longest);
            const long = await measure();
            assert.deepEqual(long, short, `${label}: sorting selection must not resize or reflow the controls`);
            assert.equal(long.height, 44);
            assert.ok(long.left >= 0 && long.right <= width + 1 && long.overflow <= 1, label);
            const layout = await sort.evaluate(select => {
              const controls = select.closest('.collection-display-controls');
              const group = controls.querySelector('.collection-display-switch');
              const bounds = element => {
                const {left, right, top, bottom, width, height} = element.getBoundingClientRect();
                return {left, right, top, bottom, width, height};
              };
              return {
                controls: bounds(controls), sort: bounds(select), group: bounds(group),
                buttons: [...group.querySelectorAll('button')].map(button => {
                  const span = button.querySelector('span');
                  const range = document.createRange();
                  range.selectNodeContents(span);
                  const text = range.getBoundingClientRect();
                  const label = bounds(span);
                  const icon = bounds(button.querySelector('svg'));
                  const box = bounds(button);
                  const style = getComputedStyle(span);
                  return {box, label, icon, text: span.textContent, visible: style.visibility === 'visible' && style.display !== 'none' && style.clipPath === 'none' && label.width >= text.width - 1 && label.height >= text.height - 1};
                }),
              };
            });
            assert.equal(layout.group.height, 44);
            assert.deepEqual(layout.buttons.map(button => button.text), language === 'de' ? ['Kacheln', 'Tabelle'] : ['Cards', 'Table']);
            for (const {box, label: text, icon, visible} of layout.buttons) {
              assert.ok(visible && text.width > 1 && text.height > 1, `${label}: full view label is visible`);
              assert.ok(icon.width > 0 && icon.height > 0 && icon.right <= text.left && text.right <= box.right + 1, `${label}: icon and label fit in the segment`);
              assert.equal(box.height, 36, `${label}: shared segment height`);
            }
            if (width <= 767) {
              assert.ok(layout.group.top >= layout.sort.bottom + 7, `${label}: view switch uses a separate row`);
              assert.ok(Math.abs(layout.group.left - layout.sort.left) <= 1 && Math.abs(layout.group.right - layout.sort.right) <= 1, `${label}: view switch fills the sort row width`);
              assert.ok(Math.abs(layout.group.width - layout.controls.width) <= 1, `${label}: view switch fills the available width`);
              assert.ok(Math.abs(layout.buttons[0].box.width - layout.buttons[1].box.width) <= 1, `${label}: both segments have equal width`);
            } else {
              assert.ok(Math.abs(layout.group.top - layout.sort.top) <= 1 && layout.group.left >= layout.sort.right + 7, `${label}: desktop keeps controls side by side`);
            }
            // Older engines retain a native platform picker which has no DOM
            // geometry. For base-select inspect the real opened option rows.
            if (await sort.evaluate(select => getComputedStyle(select).appearance === 'base-select')) {
              await sort.selectOption('tagsAsc');
              await sort.click();
              await page.waitForFunction(() => document.querySelector('#filter-sort').matches(':open'));
              const menu = await sort.evaluate(select => [...select.options].map(option => {
                const box = option.getBoundingClientRect();
                const range = document.createRange();
                range.selectNodeContents(option);
                return {height: box.height, left: box.left, right: box.right, lines: range.getClientRects().length,
                  overflow: option.scrollWidth - option.clientWidth, text: option.textContent};
              }));
              assert.ok(menu.length > 30, label);
              for (const item of menu) {
                assert.ok(item.left >= -1 && item.right <= width + 1 && item.overflow <= 1, `${label}: ${JSON.stringify(item)}`);
                assert.ok(item.height >= 32 && item.lines <= (width === 320 ? 2 : 1), `${label}: ${JSON.stringify(item)}`);
              }
              await page.keyboard.press('Escape');
              assert.equal(await sort.inputValue(), 'tagsAsc');
            }
          }
        }
      }
    }
  });
});
