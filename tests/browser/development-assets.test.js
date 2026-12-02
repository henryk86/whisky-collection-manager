import test from 'node:test';
import assert from 'node:assert/strict';
import {session} from './support.js';

test('browser: development loads the live entry point, styles, translations and lazy routes', async () => {
  await session(async ({page, open}) => {
    await open();
    assert.equal(await page.locator('script[type="module"]').getAttribute('src'), '/app.js');
    await page.locator('#menu-button').click();
    await page.locator('.site-nav [data-act="goto-help"]').click();
    await page.locator('.help-page #help-panel-basics').waitFor({state: 'visible'});
    assert.ok((await page.locator('#help-title-basics').textContent()).trim());
  }, undefined, {liveAssets: true});
});
