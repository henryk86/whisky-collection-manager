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
