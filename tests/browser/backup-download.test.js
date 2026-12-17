import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {inspectReadableZip} from '../../shared/backup-zip.js';
import {domOnly, session, openSettingsFromMenu, openSettingsSection} from './support.js';

test('browser: manual backup downloads the verified ZIP natively and releases its busy state', {skip: domOnly}, async () => {
  await session(async ({page, open, base, dir}) => {
    const password = 'SicheresTestpasswort-2026-mindestens-14!';
    const token = process.env.BACKUP_ADMIN_TOKEN || 'a'.repeat(64);
    const media = Buffer.alloc(16 * 1024 * 1024, 39);
    fs.writeFileSync(path.join(dir, 'images', 'backup-test.jpg'), media);
    await open();
    await openSettingsFromMenu(page);
    await openSettingsSection(page, 'backups');
    await page.locator('#backup-admin-key').fill(token);
    await page.locator('#backup-unlock-form button[type="submit"]').click();
    const button = page.locator('[data-act="backup-manual-download"]');
    const [download] = await Promise.all([
      page.waitForEvent('download'), button.click(),
    ]);
    assert.equal(await page.locator('.operation-toast').count(), 0, 'Preparation overlay closes before the native download');
    const url = new URL(download.url());
    assert.equal(url.origin, base);
    assert.match(url.pathname, /^\/api\/export\/zip\/jobs\/[\w-]+\/download\/[a-f0-9]{64}$/);
    assert.ok(!download.url().includes(token));
    assert.equal(await download.failure(), null);
    const archive = await download.path();
    const extracted = path.join(dir, 'backup-test-extracted');
    assert.equal(inspectReadableZip(archive, extracted, password).encrypted, true);
    assert.deepEqual(fs.readFileSync(path.join(extracted, 'images', 'backup-test.jpg')), media);
    await page.locator('[data-act="backup-manual-download"]:not([disabled])').waitFor();
    assert.equal(await page.locator('.toast.error').count(), 0);
  });
});


test('browser: backup uses the common background progress toast and releases it on failure', {skip: domOnly}, async () => {
  await session(async ({page, open, base}) => {
    await open();
    await openSettingsFromMenu(page);
    await openSettingsSection(page, 'backups');
    await page.locator('#backup-admin-key').fill(process.env.BACKUP_ADMIN_TOKEN || 'a'.repeat(64));
    await page.locator('#backup-unlock-form button[type="submit"]').click();
    const button = page.locator('[data-act="backup-manual-download"]');
    let releaseStart, releaseVerify, releaseFailure;
    const start = new Promise(resolve => {releaseStart = resolve;});
    const verify = new Promise(resolve => {releaseVerify = resolve;});
    const failure = new Promise(resolve => {releaseFailure = resolve;});
    const endpoint = `${base}/api/export/zip/jobs`;
    await page.route(endpoint, async route => {
      await start;
      await route.fulfill({status: 200, json: {id: 'modal-test', state: 'preparing'}});
    });
    let polls = 0;
    await page.route(`${endpoint}/modal-test`, async route => {
      polls++;
      if (polls === 1) {
        await route.fulfill({status: 200, json: {state: 'preparing', progress: {phase: 'encrypting', processed: 1048576, total: 4194304}}});
      } else if (polls === 2) {
        await verify;
        await route.fulfill({status: 200, json: {state: 'preparing', progress: {phase: 'verifying', processed: 2097152, total: 4194304}}});
      } else {
        await failure;
        await route.fulfill({status: 500, json: {errorCode: 'api.errors.manualBackupFailed'}});
      }
    });
    const overlay = page.locator('.operation-toast');
    const status = overlay.locator('.operation-status-message[role="status"]');
    try {
      await button.click();
      const modal = page.locator('dialog.operation-statuses:modal');
      await modal.waitFor();
      assert.equal(await modal.getAttribute('aria-label'), 'Manuelles Backup');
      await modal.locator('.operation-minimize').click();
      await overlay.waitFor();
      assert.equal(await overlay.locator('strong').textContent(), 'Manuelles Backup');
      assert.equal(await overlay.getAttribute('aria-label'), 'Manuelles Backup');
      assert.equal(await status.textContent(), 'Backup wird erstellt und geprüft …');
      assert.equal(await button.isDisabled(), true);
      assert.equal(await page.locator('#backup-manual-progress').count(), 0);
      await page.keyboard.press('Escape');
      assert.equal(await overlay.isVisible(), true);
      assert.equal(await page.locator('dialog.operation-statuses:modal').count(), 0);
      await page.locator('header [data-act="toggle-menu"]').click();
      await page.locator('#site-drawer [data-act="goto-home"]').click();
      await overlay.waitFor();
      await openSettingsFromMenu(page);
      await openSettingsSection(page, 'backups');
      assert.equal(await button.isDisabled(), true);
      releaseStart();
      await status.filter({hasText: 'Backup wird verschlüsselt 25 % (1 / 4 MiB)'}).waitFor();
      assert.equal(await status.textContent(), 'Backup wird verschlüsselt\n25\u00a0% (1 / 4\u00a0MiB)');
      assert.equal(await status.evaluate(element => getComputedStyle(element).whiteSpace), 'pre-line');
      releaseVerify();
      await status.filter({hasText: 'Backup wird geprüft 50 % (2 / 4 MiB)'}).waitFor();
      assert.equal(await status.textContent(), 'Backup wird geprüft\n50\u00a0% (2 / 4\u00a0MiB)');
      releaseFailure();
      await overlay.locator('[role="alert"]').waitFor();
      assert.equal(await overlay.locator('.toast-close').isVisible(), true);
      await overlay.locator('.toast-close').click();
      await overlay.waitFor({state: 'detached'});
      await page.locator('[data-act="backup-manual-download"]:not([disabled])').waitFor();
    } finally {
      releaseStart(); releaseVerify(); releaseFailure();
    }
  });
});
