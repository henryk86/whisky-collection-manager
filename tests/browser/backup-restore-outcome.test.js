import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {writeReadableZip} from '../../shared/backup-zip.js';
import {domOnly, session, openSettingsFromMenu, openSettingsSection} from './support.js';

for (const cleanupStatus of ['pending', 'syncUnconfirmed']) {
  test(`browser: committed restore with ${cleanupStatus} cleanup shows a restart notice instead of reloading`, {skip: domOnly}, async () => {
    await session(async ({page, open, base, dir}) => {
      const password = 'SicheresTestpasswort-2026-mindestens-14!';
      const archive = path.join(dir, 'restore-test.zip');
      writeReadableZip(dir, archive, password);
      await open();
      await openSettingsFromMenu(page);
      await openSettingsSection(page, 'backups');
      await page.locator('#backup-admin-key').fill(process.env.BACKUP_ADMIN_TOKEN || 'a'.repeat(64));
      await page.locator('#backup-unlock-form button[type="submit"]').click();
      const upload = page.locator('#backup-import-zip-form');
      await upload.waitFor();
      await upload.locator('[name="archive"]').setInputFiles(archive);
      await upload.locator('[name="password"]').fill(password);
      const overlay = page.locator('dialog.operation-statuses:modal');
      const status = overlay.locator('.operation-status-message[role="status"]');
      let releaseUpload;
      const uploadGate = new Promise(resolve => {releaseUpload = resolve;});
      await page.route(`${base}/api/backups/import-zip`, async route => {
        await uploadGate;
        await route.continue();
      });
      try {
        await upload.locator('button[type="submit"]').click();
        await overlay.waitFor();
        assert.equal(await overlay.locator('h2').textContent(), 'Backup wiederherstellen');
        assert.equal(await status.textContent(), 'Sicherung wird hochgeladen und geprüft …');
        assert.equal(await upload.locator('button[type="submit"]').isDisabled(), true);
        assert.equal(await page.locator('#backup-apply-zip-form').count(), 0);
        await page.keyboard.press('Escape');
        assert.equal(await overlay.isVisible(), true);
      } finally {releaseUpload();}
      const confirm = page.locator('#backup-apply-zip-form');
      await confirm.waitFor();
      assert.equal(await overlay.count(), 0);
      let applied = 0;
      let releaseApply;
      const applyGate = new Promise(resolve => {releaseApply = resolve;});
      await page.route(`${base}/api/backups/import-zip/*/apply`, async route => {
        applied++;
        assert.deepEqual(route.request().postDataJSON(), {acknowledge: true, password});
        await applyGate;
        await route.fulfill({status: 200, json: {applied: true, cleanupStatus}});
      });
      await confirm.locator('[name="acknowledge"]').check();
      try {
        await confirm.locator('button[type="submit"]').click();
        await overlay.waitFor();
        assert.equal(await status.textContent(), 'Sicherheits-Backup wird erstellt und Sicherung eingespielt …');
        assert.equal(await confirm.locator('button[type="submit"]').isDisabled(), true);
        await page.keyboard.press('Escape');
        assert.equal(await overlay.isVisible(), true);
        assert.equal(await confirm.count(), 1, 'Confirmation remains mounted beneath the progress modal');
      } finally {releaseApply();}
      const warning = overlay.locator('.operation-status-message.warning');
      await warning.filter({hasText: 'Speichermedium prüfen und Server neu starten'}).waitFor();
      assert.match(await warning.innerText(), /Nicht erneut wiederherstellen/);
      assert.equal(await confirm.count(), 0);
      assert.equal(await overlay.isVisible(), true);
      assert.equal(await overlay.locator('[data-act="backup-finish-restore"]').isVisible(), true);
      await page.keyboard.press('Escape');
      assert.equal(await overlay.isVisible(), true);
      assert.equal(applied, 1);
    });
  });
}


test('browser: restore progress closes on upload and apply errors without discarding the form', {skip: domOnly}, async () => {
  await session(async ({page, open, base, dir}) => {
    const password = 'SicheresTestpasswort-2026-mindestens-14!';
    const archive = path.join(dir, 'restore-error-test.zip');
    writeReadableZip(dir, archive, password);
    await open();
    await openSettingsFromMenu(page);
    await openSettingsSection(page, 'backups');
    await page.locator('#backup-admin-key').fill(process.env.BACKUP_ADMIN_TOKEN || 'a'.repeat(64));
    await page.locator('#backup-unlock-form button[type="submit"]').click();
    const upload = page.locator('#backup-import-zip-form');
    await upload.locator('[name="archive"]').setInputFiles(archive);
    await upload.locator('[name="password"]').fill(password);
    const overlay = page.locator('dialog.operation-statuses');
    const endpoint = `${base}/api/backups/import-zip`;
    await page.route(endpoint, route => route.fulfill({status: 400, json: {errorCode: 'api.errors.manualBackupFailed'}}));
    await upload.locator('button[type="submit"]').click();
    await page.locator('.toast.error').waitFor();
    assert.equal(await overlay.count(), 0);
    assert.equal(await upload.locator('button[type="submit"]').isDisabled(), false);
    assert.equal(await upload.locator('[name="password"]').inputValue(), password);
    assert.equal(await upload.locator('[name="archive"]').evaluate(element => element.files.length), 1);
    await page.unroute(endpoint);
    await page.locator('.toast.error .toast-close').click();
    await upload.locator('button[type="submit"]').click();
    const confirm = page.locator('#backup-apply-zip-form');
    await confirm.waitFor();
    await page.route(`${endpoint}/*/apply`, route => route.fulfill({status: 500, json: {errorCode: 'api.errors.manualBackupFailed'}}));
    await confirm.locator('[name="acknowledge"]').check();
    await confirm.locator('button[type="submit"]').click();
    await page.locator('.toast.error').waitFor();
    assert.equal(await overlay.count(), 0);
    assert.equal(await confirm.locator('button[type="submit"]').isDisabled(), false);
    assert.equal(await confirm.locator('[name="acknowledge"]').isChecked(), true);
  });
});

test('browser: restore preview names damaged capture profiles without blocking the confirmation', {skip: domOnly}, async () => {
  await session(async ({page, open, dir}) => {
    const password = 'SicheresTestpasswort-2026-mindestens-14!';
    const sidecar = path.join(dir, 'data', 'capture-profiles.json');
    const archives = {};
    for (const [name, records] of [['intact', []], ['damaged', [{name: 'Alt'}]]]) {
      fs.writeFileSync(sidecar, JSON.stringify({schemaVersion: 1, profilesByUser: {guest: records}}));
      archives[name] = path.join(dir, `${name}.zip`);
      writeReadableZip(dir, archives[name], password);
    }
    await open();
    await openSettingsFromMenu(page);
    await openSettingsSection(page, 'backups');
    await page.locator('#backup-admin-key').fill(process.env.BACKUP_ADMIN_TOKEN || 'a'.repeat(64));
    await page.locator('#backup-unlock-form button[type="submit"]').click();
    const upload = page.locator('#backup-import-zip-form');
    const confirm = page.locator('#backup-apply-zip-form');
    for (const [name, notices] of [['intact', 0], ['damaged', 1]]) {
      await upload.waitFor();
      await upload.locator('[name="archive"]').setInputFiles(archives[name]);
      await upload.locator('[name="password"]').fill(password);
      await upload.locator('button[type="submit"]').click();
      await confirm.waitFor();
      assert.equal(await confirm.locator('[data-backup-profile-notice]').count(), notices, name);
      if (notices) assert.match(await confirm.innerText(), /Erfassungsprofile sind beschädigt/);
      assert.equal(await confirm.locator('button[type="submit"]').isEnabled(), true);
      await confirm.locator('[data-act="close-modal"]').click();
      await confirm.waitFor({state: 'detached'});
    }
  });
});
