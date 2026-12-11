import test from 'node:test';
import assert from 'node:assert/strict';
import {session, seed, openSettingsSection} from './support.js';

const widths = [390, 768, 1024, 1440];

test(
  'browser: M5 collection and analytics summary cards share surface tokens and stay responsive',
  async () => {
    await session(async ({page, open, base}) => {
      await seed(base, '005500');
      for (const query of ['', '?view=analysis']) {
        await open({query});
        const selector = query ? '.analytics-metric[data-ds-panel="standard"]' : '.stats .panel.stat[data-ds-panel="standard"]';
        await page.locator(selector).first().waitFor({state: 'visible'});
        for (const width of widths) {
          await page.setViewportSize({width, height: 900});
          for (const theme of ['light', 'dark']) {
            await page.evaluate(
              value => {document.documentElement.dataset.theme = value;},
              theme
            );
            const actual = await page.locator(selector).first().evaluate(element => {
              const tokenPanel = getComputedStyle(document.documentElement).getPropertyValue('--ds-color-surface').trim();
              const panel = getComputedStyle(element);
              const canvas = document.createElement('span');
              canvas.style.background = tokenPanel;
              document.body.append(canvas);
              const expected = getComputedStyle(canvas).backgroundColor;
              canvas.remove();
              return {
                background: panel.backgroundColor,
                expected,
                width: element.getBoundingClientRect().width,
                overflow: document.documentElement.scrollWidth - innerWidth,
                nested: element.querySelectorAll('.panel').length,
              };
            });
            assert.equal(actual.background, actual.expected, `${query}/${width}/${theme}: surface`);
            assert.ok(actual.width > 0 && actual.overflow <= 1, `${query}/${width}/${theme}: geometry`);
            assert.equal(actual.nested, 0, 'no unnecessary inner panel');
          }
        }
      }
    });
  }
);

test(
  'browser: export actions use the standard button geometry on mobile and desktop',
  async () => {
    await session(async ({page, open, base}) => {
      await seed(base, '005502');
      await open({query: '?view=settings'});
      await openSettingsSection(page, 'transfer');
      const panel = page.locator('[data-settings-panel="transfer"]');
      await panel.waitFor({state: 'visible'});
      const groups = [['settings-collection-export-formats', 2], ['settings-insurance-export-formats', 3]];
      const checkGeometry = async expectedCount => {
        const result = await panel.evaluate(element => ({
          heights: [...element.querySelectorAll('a.btn, button')].filter(button => button.getClientRects().length > 0).map(button => button.getBoundingClientRect().height),
          overflow: document.documentElement.scrollWidth - innerWidth,
        }));
        assert.equal(result.heights.length, expectedCount, JSON.stringify(result));
        assert.ok(result.heights.every(height => height >= 44), JSON.stringify(result));
        assert.ok(result.overflow <= 1);
      };
      for (const theme of ['light', 'dark']) {
        await page.evaluate(value => {document.documentElement.dataset.theme = value;}, theme);
        for (const width of [320, 390, 740, 741, 1440]) {
          await page.setViewportSize({width, height: 900});
          const mobile = width <= 740;
          await checkGeometry(mobile ? 4 : 7);
          for (const [id, count] of groups) {
            const toggle = panel.locator(`[aria-controls="${id}"]`);
            const items = panel.locator(`#${id}`);
            assert.equal(await items.locator('a.btn, button').count(), count);
            assert.equal(await toggle.isVisible(), mobile);
            assert.equal(await items.isVisible(), !mobile);
            if (!mobile) continue;
            assert.equal(await toggle.isEnabled(), true);
            await toggle.click();
            assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
            assert.equal(await items.isVisible(), true);
            await checkGeometry(4 + count);
            await items.locator('a.btn, button').first().focus();
            await page.keyboard.press('Escape');
            assert.equal(await items.isVisible(), false);
            assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
            assert.equal(await toggle.evaluate(node => document.activeElement === node), true);
          }
        }
      }
    });
  }
);

test(
  'browser: M5 physical-bottle gallery geometry is stable without collection stylesheet overrides',
  async () => {
    await session(async ({page, open, base}) => {
      const {bottling} = await seed(base, '005501');
      await open({query: `?bottling=${bottling.id}`});
      await page.locator('.bottle-entry').first().waitFor();
      const dimensions = await page.evaluate(() => {
        const fixture = document.createElement('div');
        fixture.className = 'photo-tile';
        const button = document.createElement('button');
        button.className = 'photo-open';
        button.type = 'button';
        const image = document.createElement('img');
        image.alt = '';
        image.src = 'data:image/gif;base64,R0lGODlhAQABAAAAACw=';
        button.append(image);
        fixture.append(button);
        document.body.append(fixture);
        const outer = getComputedStyle(fixture);
        const inner = getComputedStyle(fixture.firstElementChild);
        const output = {
          width: outer.width, height: outer.height, innerHeight: inner.height,
          overflow: document.documentElement.scrollWidth - innerWidth,
        };
        fixture.remove();
        return output;
      });
      assert.deepEqual([dimensions.width, dimensions.height, dimensions.innerHeight], ['102px', '137px', '107px']);
      assert.ok(dimensions.overflow <= 1);
    });
  }
);
