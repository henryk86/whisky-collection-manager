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
    const yearGroup = form.locator('[data-distillation-list="distillationYears"]');
    const dateGroup = form.locator('[data-distillation-list="distillationDates"]');
    await yearGroup.locator('[data-act="distillation-add"]').click();
    await form.locator('[name="distillationYears"]').fill('2014');
    await yearGroup.locator('[data-act="distillation-add"]').click();
    await form.locator('[name="distillationYears"]').last().fill('2011');
    await form.locator('[name="distillationDate"]').fill('2012-02-29');
    await dateGroup.locator('[data-act="distillation-add"]').click();
    await form.locator('[name="distillationDates"]').fill('2012-06-08');
    await dateGroup.locator('[data-act="distillation-add"]').click();
    await form.locator('[name="distillationDates"]').last().fill('2010-03-04');
    await dateGroup.locator('[data-act="distillation-remove"]').last().click();
    assert.equal(await form.locator('[name="distillationDates"]').count(), 1);
    assert.equal(await form.locator('[name="distillationDates"]').inputValue(), '2012-06-08');
    await page.setViewportSize({width: 390, height: 844});
    for (const name of ['distillationYear', 'distillationYears', 'distillationDate', 'distillationDates']) {
      const metrics = await form.locator(`[name="${name}"]`).evaluateAll(inputs => inputs.map(el => ({type: el.type, width: el.getBoundingClientRect().width, parent: el.parentElement.getBoundingClientRect().width, height: el.getBoundingClientRect().height})));
      assert.ok(metrics.every(m => m.width <= m.parent + 2 && m.height === 44 && m.type === (name.startsWith('distillationDate') ? 'date' : 'number')), name);
    }
    await form.locator('[name="distillationYears"]').first().scrollIntoViewIfNeeded();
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
    await form.locator('[name="distillationYears"]').fill('10000');
    assert.equal(await form.evaluate(node => node.checkValidity()), false);
    await form.locator('button[type="submit"]').click();
    await page.waitForTimeout(300);
    assert.equal(await form.isVisible(), true);
    assert.deepEqual((await requestJson(base, '/api/collection')).data.bottlings[0].distillationDates, release.distillationDates);
    await form.locator('[name="distillationDate"]').fill('2015-03-01');
    await form.locator('[name="distillationYears"]').fill('2014');
    await dateGroup.locator('[data-act="distillation-remove"]').click();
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
