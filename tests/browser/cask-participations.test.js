import test from 'node:test';
import assert from 'node:assert/strict';
import {session} from './support.js';

test('browser: create cask bundle, receive bottles, revisit and fit mobile detail', async () => {
  await session(async ({page, open}) => {
    await open();
    await page.locator('[data-act="goto-casks"]').click();
    await page.locator('[data-mode="add-contract"]').click();
    let form = page.locator('#cask-form');
    await form.locator('[name=name]').fill('Fassbundle');
    await form.locator('[name=provider]').fill('Whisky Club');
    await form.locator('[name=currency]').fill('EUR');
    await form.locator('[type=submit]').click();
    await page.locator('[data-mode="add-position"]').click();
    form = page.locator('#cask-form');
    await form.locator('[name=name]').fill('Fass A');
    await form.locator('[name=expected]').fill('2');
    await form.locator('[name=expectedOn]').fill('2026-12');
    await form.locator('[type=submit]').click();
    await page.locator('.cask-position').waitFor();
    await page.locator('[data-mode="receive"]').click();
    await form.locator('[name=count]').fill('1');
    await form.locator('[type=submit]').click();
    await page.locator('.cask-status-partial').waitFor();
    assert.match(await page.locator('.cask-statusline').innerText(), /1 \/ 2/);
    await page.setViewportSize({width: 390, height: 900});
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
    await page.reload();
    await page.locator('.cask-status-partial').waitFor();
    await page.locator('[data-act="goto-casks"]').click();
    await page.locator('.cask-table-row').waitFor();
    assert.match(await page.locator('.cask-table-row').innerText(), /Fass A/);
  });
});
