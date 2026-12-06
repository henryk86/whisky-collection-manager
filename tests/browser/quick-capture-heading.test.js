import test from 'node:test';
import assert from 'node:assert/strict';
import {session} from './support.js';

test('browser: quick capture uses the shared editorial page heading in both languages and themes', async () => {
  await session(async ({page, open}) => {
    const translations = [
      ['de', 'DIE DOKUMENTATION', 'Schnellerfassung.', 'Flaschen und Fotos bequem geräteübergreifend erfassen.'],
      ['en', 'THE DOCUMENTATION', 'Quick capture.', 'Conveniently capture bottles and photos across devices.'],
    ];
    for (const [language, eyebrow, title, intro] of translations) {
      await open({query: `?view=quick-capture&lang=${language}`});
      const heading = page.locator('.quick-capture-page > .ds-page-header');
      await heading.waitFor();
      assert.equal(await page.locator('html').getAttribute('lang'), language);
      assert.equal(await heading.locator('.eyebrow').innerText(), eyebrow);
      assert.equal(await heading.locator('h2').innerText(), title);
      assert.equal(await heading.locator('h2 > .heading-period').innerText(), '.');
      assert.equal(await heading.locator('.intro').innerText(), intro);
      for (const theme of ['light', 'dark']) {
        if (await page.locator('html').getAttribute('data-theme') !== theme) {
          await page.locator('[data-act="toggle-theme"]').click();
        }
        assert.equal(await page.locator('html').getAttribute('data-theme'), theme);
        for (const width of [320, 390, 768, 1024, 1440]) {
          await page.setViewportSize({width, height: 900});
          const geometry = await heading.evaluate(element => {
            const {left, right} = element.getBoundingClientRect();
            const items = [...element.querySelectorAll('.eyebrow, h2, .intro')].map(item => item.getBoundingClientRect().toJSON());
            return {left, right, items, viewport: document.documentElement.clientWidth, documentWidth: document.documentElement.scrollWidth};
          });
          assert.ok(geometry.left >= 0 && geometry.right <= geometry.viewport + 1);
          assert.ok(geometry.documentWidth <= geometry.viewport + 1);
          for (let i = 0; i < geometry.items.length; i++) {
            const item = geometry.items[i];
            assert.ok(item.left >= geometry.left - 1 && item.right <= geometry.right + 1);
            if (i > 0) assert.ok(item.top >= geometry.items[i - 1].bottom - 1);
          }
        }
      }
    }
  });
});
