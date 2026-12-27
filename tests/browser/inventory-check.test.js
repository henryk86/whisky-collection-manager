import test from 'node:test';
import assert from 'node:assert/strict';
import {session} from './support.js';

test('browser: settings scan starts explicitly and renders a read-only report', async () => {
  await session(async ({page, open}) => {
    let calls = 0;
    page.on('request', req => {if (req.url().endsWith('/api/inventory-check')) calls++;});
    await page.setViewportSize({width: 390, height: 844});
    await open({query: '?view=settings'});
    const start = page.locator('.inventory-check [data-act="inventory-check"]').first();
    await start.waitFor();
    assert.equal(calls, 0);
    await start.click();
    await page.locator('[data-check-report] [data-mode="export"]').waitFor();
    assert.equal(calls, 1);
    assert.match(await page.locator('[data-check-report]').innerText(), /Keine Auffälligkeiten/);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  });
});
