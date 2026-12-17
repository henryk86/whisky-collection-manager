import test from 'node:test';
import assert from 'node:assert/strict';
import {session, openSettingsFromMenu, openSettingsSection} from './support.js';
import {requestJson} from '../helpers/server.js';

test('browser: background operation controls survive rerender and independent tasks stack, minimize and release separately', async () => {
  await session(async ({page, open, base}) => {
    await requestJson(base, '/api/bottlings', 'POST', {name: 'Background tasks', firstBottle: {inventoryNumber: '9988'}});
    await open();
    await page.setViewportSize({width: 390, height: 844});
    await page.evaluate(async () => {
      const {startBackgroundOperation} = await import(new URL('js/ui/notifications.js', document.querySelector('script[type=module][src]').src).href);
      window.__first = startBackgroundOperation('insurance-export', 'Report', 'Preparing', 'preparing');
      window.__second = startBackgroundOperation('another', 'Backup', 'Uploading', 'uploading');
      window.__first.update('25 %', 'preparing', 25);
      window.__duplicate = startBackgroundOperation('insurance-export', 'Duplicate', 'Preparing', 'preparing');
    });
    const tasks = page.locator('.operation-toast');
    assert.equal(await tasks.count(), 2);
    assert.equal(await page.evaluate(() => window.__duplicate), null);
    assert.equal(await tasks.filter({hasText: 'Report'}).locator('progress').getAttribute('value'), '25');
    assert.ok(await tasks.evaluateAll(elements => elements.every(element => {
      const bounds = element.getBoundingClientRect();
      return bounds.left >= 0 && bounds.right <= innerWidth && bounds.bottom <= innerHeight;
    })));
    const toggle = page.locator('.operation-toast-toggle');
    await toggle.click();
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
    assert.equal(await tasks.filter({visible: true}).count(), 0);
    await openSettingsFromMenu(page);
    await openSettingsSection(page, 'transfer');
    const actions = page.locator('button[data-act="insurance-export"]');
    await actions.first().waitFor({state: 'attached'});
    assert.ok(await actions.evaluateAll(buttons => buttons.every(button => button.disabled)));
    await toggle.click();
    await page.evaluate(() => window.__first.fail('Report failed'));
    assert.ok(await actions.evaluateAll(buttons => buttons.every(button => !button.disabled)));
    const error = tasks.filter({hasText: 'Report failed'});
    assert.equal(await error.locator('[role="alert"]').count(), 1);
    await error.locator('.toast-close').click();
    assert.equal(await tasks.count(), 1);
    await page.evaluate(() => window.__second.close());
    assert.equal(await tasks.count(), 0);
    assert.equal(await toggle.count(), 0);
  });
});
