import test from 'node:test';
import assert from 'node:assert/strict';
import {session} from './support.js';
import {requestJson} from '../helpers/server.js';

test('browser: quality work keeps pending edits and reversible local exceptions separate', async () => {
  await session(async ({page, base, open}) => {
    for (const inventoryNumber of ['Q001', 'Q002']) {
      const result = await requestJson(base, '/api/bottlings', 'POST', {name: 'Quality ' + inventoryNumber, whiskyType: 'blended_malt', volumeMl: 700, firstBottle: {inventoryNumber, status: 'closed'}});
      assert.equal(result.status, 201);
    }
    await page.setViewportSize({width: 390, height: 844});
    page.setDefaultTimeout(5000);
    await open({query: '?view=analysis&section=quality'});
    const all = page.locator('[data-act="quality-work"][data-field="abv"]');
    const work = page.locator('.quality-work-list');
    const edit = work.locator('[data-act="edit-bottling"]');
    await all.click();
    await edit.first().waitFor();
    assert.equal(await edit.count(), 2);
    await work.locator('[data-mark]').first().click();
    await edit.nth(1).waitFor({state: "detached"});
    await page.reload();
    await all.click();
    await edit.first().waitFor();
    assert.equal(await edit.count(), 1);
    await work.locator('[data-mode="toggle"]').click();
    await work.locator('[data-mark]').click();
    await work.locator('[data-mode="toggle"]').click();
    assert.equal(await edit.count(), 2);
    await edit.first().click();
    await page.locator('#bottling-form [name="abv"]').fill('46');
    await page.locator('#bottling-form button[type="submit"]').click();
    await page.locator('#bottling-form').waitFor({state: 'hidden'});
    assert.equal(await edit.count(), 1);
    await page.locator('[data-field="purchase_price"]').click();
    assert.equal(await work.locator('[data-act="edit-bottle"]').count(), 2);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  });
});
