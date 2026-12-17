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
      window.__first.update('25 %', 'preparing', 25);
      window.__duplicate = startBackgroundOperation('insurance-export', 'Duplicate', 'Preparing', 'preparing');
    });
    const modal = page.locator('dialog.operation-statuses:modal');
    const tasks = page.locator('.operation-toast');
    const toggle = page.locator('.operation-toast-toggle');
    await modal.waitFor();
    assert.equal(await modal.locator('progress').getAttribute('value'), '25');
    assert.equal(await tasks.count(), 0);
    assert.equal(await page.evaluate(() => window.__duplicate), null);
    const minimize = modal.locator('.operation-minimize');
    assert.ok(await minimize.evaluate(button => {
      const bounds = button.getBoundingClientRect();
      const dialog = button.closest('dialog').getBoundingClientRect();
      const title = button.closest('dialog').querySelector('h2').getBoundingClientRect();
      return bounds.height >= 44 && bounds.top > title.bottom && bounds.right <= dialog.right && bounds.left > dialog.left + dialog.width / 2;
    }));
    await page.keyboard.press('Escape');
    assert.equal(await modal.count(), 1);
    await page.keyboard.press('Tab');
    assert.equal(await minimize.evaluate(button => document.activeElement === button), true);
    await page.keyboard.press('Enter');
    assert.equal(await modal.count(), 0);
    assert.equal(await toggle.evaluate(button => document.activeElement === button), true);
    assert.equal(await tasks.count(), 1);
    assert.equal(await toggle.textContent(), '1 laufende Aufgabe');
    assert.equal(await tasks.filter({hasText: 'Report'}).locator('progress').getAttribute('value'), '25');
    await page.evaluate(async () => {
      const {startBackgroundOperation} = await import(new URL('js/ui/notifications.js', document.querySelector('script[type=module][src]').src).href);
      window.__second = startBackgroundOperation('another', 'Backup', 'Uploading', 'uploading');
    });
    await modal.waitFor();
    assert.equal(await tasks.count(), 1);
    await minimize.click();
    assert.equal(await tasks.count(), 2);
    assert.equal(await page.locator('.operation-toast-group').count(), 1);
    assert.equal(await toggle.textContent(), '2 laufende Aufgaben');
    assert.ok(await tasks.evaluateAll(elements => elements.every(element => {
      const bounds = element.getBoundingClientRect();
      return bounds.left >= 0 && bounds.right <= innerWidth && bounds.bottom <= innerHeight;
    })));
    const expandedWidth = await toggle.evaluate(element => element.getBoundingClientRect().width);
    await toggle.click();
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
    assert.equal(await tasks.filter({visible: true}).count(), 0);
    assert.ok(await toggle.evaluate(element => element.getBoundingClientRect().width) < expandedWidth);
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
    assert.equal(await toggle.textContent(), '1 laufende Aufgabe');
    await page.evaluate(() => window.__second.close());
    assert.equal(await tasks.count(), 0);
    assert.equal(await toggle.count(), 0);
    // Detached foreground failures and reconnects must never strand a modal.
    await page.evaluate(async () => {
      const {startBackgroundOperation} = await import(new URL('js/ui/notifications.js', document.querySelector('script[type=module][src]').src).href);
      const failed = startBackgroundOperation('foreground-error', 'Error', 'Preparing', 'preparing');
      failed.fail('Foreground failed');
      window.__reconnect = startBackgroundOperation('reconnected', 'Reconnected', 'Preparing', 'preparing', true);
    });
    assert.equal(await modal.count(), 0);
    assert.equal(await tasks.count(), 2);
    await tasks.filter({hasText: 'Foreground failed'}).locator('.toast-close').click();
    await page.evaluate(() => window.__reconnect.close());
    assert.equal(await tasks.count(), 0);
  });
});

test('browser: only browser-owned active operations request confirmation before document unload', async () => {
  await session(async ({page, open}) => {
    await open();
    const result = await page.evaluate(async () => {
      const {startBackgroundOperation, clearBackgroundOperations} = await import(new URL('js/ui/notifications.js', document.querySelector('script[type=module][src]').src).href);
      const shouldWarn = () => {
        const event = new Event('beforeunload', {cancelable: true});
        window.dispatchEvent(event);
        return event.defaultPrevented;
      };
      const server = startBackgroundOperation('resumable', 'Backup', 'Preparing', 'preparing', true);
      const serverOnly = shouldWarn();
      const report = startBackgroundOperation('report', 'Report', 'Preparing', 'preparing', true, {protectReload: true});
      const reportActive = shouldWarn();
      const photo = startBackgroundOperation('photo', 'Photo', 'Uploading', 'uploading', false, {minimizable: false, protectReload: true});
      report.fail('Failed');
      const photoActive = shouldWarn();
      photo.close();
      const allClientWorkDone = shouldWarn();
      const next = startBackgroundOperation('report', 'Report', 'Preparing', 'preparing', true, {protectReload: true});
      const nextActive = shouldWarn();
      clearBackgroundOperations();
      server.close();
      next.close();
      return {serverOnly, reportActive, photoActive, allClientWorkDone, nextActive, afterClear: shouldWarn()};
    });
    assert.deepEqual(result, {serverOnly: false, reportActive: true, photoActive: true, allClientWorkDone: false, nextActive: true, afterClear: false});
  });
});

test('browser: cancelling a minimized operation keeps its guard until the owner confirms completion', async () => {
  await session(async ({page, open}) => {
    await open();
    await page.setViewportSize({width: 390, height: 844});
    await page.evaluate(async () => {
      const {startBackgroundOperation} = await import(new URL('js/ui/notifications.js', document.querySelector('script[type=module][src]').src).href);
      window.__cancelTask = startBackgroundOperation('cancel-test', 'Backup', 'Preparing', 'preparing', false, {
        cancel: () => {window.__cancelRequested = true;},
      });
    });
    const modal = page.locator('dialog.operation-statuses:modal');
    await modal.locator('.operation-cancel').waitFor();
    await modal.locator('.operation-minimize').click();
    const item = page.locator('.operation-toast');
    await item.locator('.operation-cancel').click();
    assert.equal(await page.evaluate(() => window.__cancelRequested), true);
    assert.equal(await item.locator('.operation-cancel').isDisabled(), true);
    await page.evaluate(() => window.__cancelTask.update('Still preparing', 'preparing'));
    assert.equal(await item.locator('.operation-status-message').textContent(), 'Abbruch läuft …');
    await page.evaluate(() => window.__cancelTask.close());
    assert.equal(await item.count(), 0);
  });
});
