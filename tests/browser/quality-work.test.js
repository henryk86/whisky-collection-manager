import test from 'node:test';
import assert from 'node:assert/strict';
import {session, openSettingsSection} from './support.js';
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

test('browser: quality list aligns actions and uses the shared pager on desktop and mobile', async () => {
  await session(async ({page, base, open}) => {
    for (let i = 0; i < 26; i++) {
      const result = await requestJson(base, '/api/bottlings', 'POST', {
        name: i % 2 ? 'Malt ' + i : 'Kilchoman Genesis · Stage 5 – Fermenting ' + i,
        firstBottle: {inventoryNumber: 'LIST' + i, status: 'closed'},
      });
      assert.equal(result.status, 201);
    }
    await open({query: '?view=analysis&section=quality'});
    await page.locator('[data-act="quality-work"][data-field="abv"]').click();
    const work = page.locator('.quality-work-list');
    const rows = work.locator('.distillery-list [role="listitem"]');
    const pager = work.locator('nav.collection-pagination');
    await rows.first().waitFor();
    assert.equal(await rows.count(), 24);
    assert.match(await pager.innerText(), /1–24 von 26/);
    for (const width of [1280, 390, 320]) {
      await page.setViewportSize({width, height: 844});
      const positions = await rows.evaluateAll(items => items.map(item =>
        [...item.querySelectorAll(':scope > button')].map(button => button.getBoundingClientRect().left)));
      assert.equal(positions[0].length, 2);
      for (const position of positions) assert.deepEqual(position, positions[0]);
      assert.ok(await work.evaluate(element => element.scrollWidth <= element.clientWidth));
      assert.ok(await pager.evaluate(element => element.getBoundingClientRect().top >
        element.previousElementSibling.getBoundingClientRect().bottom));
    }
    await pager.locator('.pagination-pages [data-page="2"]').first().click();
    await pager.locator('[aria-current="page"][data-page="2"]').waitFor();
    assert.equal(await rows.count(), 2);
    assert.match(await pager.innerText(), /25–26 von 26/);
  });
});

test('browser: edit a producing site from missing Scotch regions and resolve every linked release', async() => {
  await session(async({page, base, open}) => {
    const site = (await requestJson(base, '/api/distilleries', 'POST', {name: 'Quality Test Distillery', country: 'Schottland'})).data;
    for (const n of [1, 2]) {
      const created = await requestJson(base, '/api/bottlings', 'POST', {name: 'Test Malt ' + n, distilleryIds: [site.id], whiskyType: 'single_malt', firstBottle: {inventoryNumber: 'REG' + n, status: 'closed'}});
      assert.equal(created.status, 201);
    }
    await page.setViewportSize({width: 390, height: 844});
    await open({query: '?view=analysis&section=quality'});
    const missing = page.locator('[data-field="scotch_region"]');
    await missing.click();
    const targets = page.locator('.quality-work-list [data-act="rename-distillery"]');
    await targets.first().waitFor();
    assert.equal(await targets.count(), 2);
    await targets.first().click();
    const form = page.locator('#distillery-form');
    const region = form.locator('[name="region"]');
    assert.equal(await form.locator('[name="name"]').inputValue(), site.name);
    assert.equal(await region.count(), 1);
    await region.fill('Isl');
    await region.press('ArrowDown');
    await page.keyboard.press('Enter');
    assert.equal(await region.inputValue(), 'Islay');
    await form.locator('[type="submit"]').click();
    await form.waitFor({state: 'hidden'});
    await missing.waitFor({state: 'detached'});
    assert.equal(await targets.count(), 0);
    assert.equal((await requestJson(base, '/api/distilleries/' + site.id)).data.region, 'Islay');
    await open({query: '?view=settings'});
    await openSettingsSection(page, 'distilleries');
    await page.locator('#distillery-search').fill(site.name);
    await page.locator('[data-act="rename-distillery"][data-id="' + site.id + '"]').click();
    assert.equal(await region.inputValue(), 'Islay');
    await region.fill('Test Region');
    await form.locator('[type="submit"]').click();
    await form.waitFor({state: 'hidden'});
    assert.equal((await requestJson(base, '/api/distilleries/' + site.id)).data.region, 'Test Region');
  });
});
