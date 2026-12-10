import test from 'node:test';
import assert from 'node:assert/strict';
import {session} from './support.js';
import {requestJson} from '../helpers/server.js';

test('browser: multiple distillation years and dates survive editor save and reopen', async () => {
  await session(async ({page, base, open}) => {
    await open();
    await page.locator('[data-act="new"]').first().click();
    const form = page.locator('#bottling-form');
    await form.locator('[name="name"]').fill('Multi-vintage example');
    await form.locator('[name="distillationYear"]').fill('2011');
    await form.locator('[name="distillationYears"]').fill('2014, 2011');
    await form.locator('[name="distillationDate"]').fill('2012-02-29');
    await form.locator('[name="distillationDates"]').fill('2012-06-08');
    await page.setViewportSize({width: 390, height: 844});
    for (const name of ['distillationYear', 'distillationYears', 'distillationDate', 'distillationDates']) {
      const metrics = await form.locator(`[name="${name}"]`).evaluate(el => ({width: el.getBoundingClientRect().width, parent: el.parentElement.getBoundingClientRect().width, height: el.getBoundingClientRect().height}));
      assert.ok(metrics.width <= metrics.parent + 2 && metrics.height >= 40, name);
    }
    await form.locator('[name="distillationYears"]').scrollIntoViewIfNeeded();
    await page.screenshot({path: 'test-artifacts/distillation-periods-mobile.png'});
    await form.locator('button[type="submit"]').click();
    await page.locator('[data-act="edit-bottling"]').waitFor();
    const release = (await requestJson(base, '/api/collection')).data.bottlings[0];
    assert.deepEqual(release.distillationYears, [2011, 2012, 2014]);
    assert.deepEqual(release.distillationDates, ['2012-02-29', '2012-06-08']);
    await page.locator('[data-act="edit-bottling"]').click();
    assert.equal(await form.locator('[name="distillationYear"]').inputValue(), '2011');
    assert.equal(await form.locator('[name="distillationYears"]').inputValue(), '2014');
    assert.equal(await form.locator('[name="distillationDate"]').inputValue(), '2012-02-29');
    assert.equal(await form.locator('[name="distillationDates"]').inputValue(), '2012-06-08');
    await form.locator('[name="distillationDates"]').fill('2013-02-29');
    await form.locator('button[type="submit"]').click();
    await page.waitForTimeout(300);
    assert.equal(await form.isVisible(), true);
    assert.deepEqual((await requestJson(base, '/api/collection')).data.bottlings[0].distillationDates, release.distillationDates);
    await form.locator('[name="distillationDate"]').fill('2015-03-01');
    await form.locator('[name="distillationDates"]').fill('');
    await form.locator('button[type="submit"]').click();
    await form.waitFor({state: 'detached'});
    assert.deepEqual((await requestJson(base, '/api/collection')).data.bottlings[0].distillationYears, [2011, 2014, 2015]);
  });
});


test('browser: version-2 import previews and saves all distillation dates and years', async () => {
  await session(async ({page, base, open}) => {
    await open();
    await page.evaluate(() => {
      location.hash = '#wcm-import=' + encodeURIComponent(JSON.stringify({version: 2, source: 'external', fields: {
        name: 'Imported vintage', distillationYears: [2011, 2012, 2014], distillationDates: ['2012-02-29', '2012-06-08'],
      }}));
    });
    const form = page.locator('#bottling-form');
    await form.locator('[data-import-field="distillationYears"]').waitFor();
    assert.equal(await form.locator('[data-import-field="distillationYears"]').isChecked(), true);
    assert.equal(await form.locator('[data-import-field="distillationDates"]').isChecked(), true);
    await form.locator('[data-act="import-apply"]').click();
    await form.locator('#import-status').waitFor({state: 'visible'});
    assert.equal(await form.locator('[name="distillationYear"]').inputValue(), '2011');
    assert.equal(await form.locator('[name="distillationYears"]').inputValue(), '2014');
    assert.equal(await form.locator('[name="distillationDate"]').inputValue(), '2012-02-29');
    assert.equal(await form.locator('[name="distillationDates"]').inputValue(), '2012-06-08');
    await form.locator('button[type="submit"]').click();
    await page.locator('[data-act="edit-bottling"]').waitFor();
    const release = (await requestJson(base, '/api/collection')).data.bottlings[0];
    assert.deepEqual(release.distillationYears, [2011, 2012, 2014]);
    assert.deepEqual(release.distillationDates, ['2012-02-29', '2012-06-08']);
  });
});
