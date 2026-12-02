import test from 'node:test';
import assert from 'node:assert/strict';
import {session} from './support.js';
import {requestJson} from '../helpers/server.js';

for (const closeBeforeLoad of [false, true]) {
  test(`browser: duplicate import releases navigation and modal locks (${closeBeforeLoad ? 'dialog closes first' : 'detail loads first'})`, async () => {
    await session(async ({page, open, base}) => {
      const created = await requestJson(base, '/api/bottlings', 'POST', {
        name: 'Existing import target', whiskyType: 'single_malt', whiskybaseId: '54321',
      });
      assert.equal(created.status, 201);
      const id = created.data.bottling.id;
      await open();
      const initialStyle = await page.evaluate(() => ({body: document.body.style.cssText, html: document.documentElement.style.cssText}));
      let release;
      const hold = new Promise(resolve => {release = resolve;});
      await page.route(`**/api/bottlings/${id}`, async route => {
        await hold;
        await route.fallback();
      });
      const dialog = page.locator('#modal-root .dialog');
      const main = page.locator('#app > main');
      const edit = main.locator('[data-act="edit-bottling"]');
      try {
        await page.evaluate(() => {
          location.hash = '#wcm-import=' + encodeURIComponent(JSON.stringify({version: 2, source: 'external', fields: {whiskybaseId: '54321', name: 'Existing import target'}}));
        });
        await dialog.locator('[data-act="import-existing-edit"]').waitFor();
        assert.equal(await main.getAttribute('aria-busy'), 'true');
        assert.equal(await main.evaluate(el => el.inert), true);
        if (closeBeforeLoad) {
          await dialog.locator('[data-act="close-modal"]').last().click();
          await dialog.waitFor({state: 'detached'});
          assert.equal(await main.evaluate(el => el.inert), true, 'closing the import must not unlock an unfinished route');
          assert.equal(await main.getAttribute('aria-busy'), 'true');
        }
        release();
        await edit.waitFor({state: 'visible'});
        assert.equal(await main.getAttribute('aria-busy'), null);
        const lockedWhileOpen = await main.evaluate(el => el.inert);
        if (!closeBeforeLoad) {
          await dialog.locator('[data-act="close-modal"]').last().click();
        }
        await dialog.waitFor({state: 'detached'});
        assert.equal(await page.locator('#app > [inert]').count(), 0, 'both locks must be released');
        assert.equal(lockedWhileOpen, !closeBeforeLoad, 'the remaining modal lock must survive navigation until the dialog closes');
        assert.deepEqual(await page.evaluate(() => ({body: document.body.style.cssText, html: document.documentElement.style.cssText})), initialStyle);
        await edit.click();
        await dialog.locator('#bottling-form').waitFor();
        await page.keyboard.press('Escape');
        await dialog.waitFor({state: 'detached'});
        assert.equal(await page.locator('#app > [inert]').count(), 0);
      } finally {release();}
    });
  });
}
