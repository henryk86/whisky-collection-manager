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

// Exercise the real reload and exact download handoff while leaving actual
// browser file writing to the native-download test above. The received URL
// is redeemed against the real HTTP server, not a mocked backup service.
async function observeManualHandoff(page) {
  await page.addInitScript(() => {
    window.__manualHandoffs = [];
    document.addEventListener('click', event => {
      const link = event.target instanceof Element && event.target.closest('a[download]');
      if (!link || !link.href.includes('/api/export/zip/jobs/')) return;
      event.preventDefault();
      window.__manualHandoffs.push(link.href);
    }, true);
  });
}

async function redeemManualHandoff(page) {
  await page.waitForFunction(() => window.__manualHandoffs?.length === 1);
  const [url] = await page.evaluate(() => window.__manualHandoffs);
  const response = await fetch(url);
  assert.equal(response.status, 200);
  assert.ok((await response.arrayBuffer()).byteLength > 0);
  return new URL(url);
}

test('browser: manual backup reconnects after reload even before its start response was received', {skip: domOnly, timeout: 45000}, async () => {
  await session(async ({page, open, base}) => {
    const token = process.env.BACKUP_ADMIN_TOKEN || 'a'.repeat(64);
    await observeManualHandoff(page);
    await open();
    await openSettingsFromMenu(page);
    await openSettingsSection(page, 'backups');
    await page.locator('#backup-admin-key').fill(token);
    await page.locator('#backup-unlock-form button[type="submit"]').click();
    let finishStart;
    let receiveStart;
    const held = new Promise(resolve => {finishStart = resolve;});
    const started = new Promise(resolve => {receiveStart = resolve;});
    let starts = 0;
    await page.route('**/api/export/zip/jobs', async route => {
      starts++;
      const response = await route.fetch();
      const job = await response.json();
      receiveStart({job, status: response.status(), requestId: route.request().headers()['x-wcm-backup-request-id']});
      await held;
      try {await route.fulfill({response});} catch { /* Reload deliberately discarded the response. */ }
    });
    const button = page.locator('[data-act="backup-manual-download"]');
    try {
      await button.click();
      await page.locator('dialog.operation-statuses .operation-minimize').click();
      const {job, status, requestId} = await started;
      assert.equal(status, 202);
      assert.match(requestId, /^[a-f0-9]{32}$/);
      const record = await page.evaluate(() => JSON.parse(sessionStorage.getItem('wcm:manual-backup')));
      assert.deepEqual(record, {requestId, owner: null, handedOff: false});
      assert.ok(!JSON.stringify(record).includes(token));
      await page.reload({waitUntil: 'domcontentloaded'});
      finishStart();
      await page.locator('.settings-page .section-nav-desktop [data-settings-section="backups"]').waitFor();
      await openSettingsSection(page, 'backups');
      const unlock = page.locator('#backup-admin-key');
      await unlock.waitFor();
      assert.equal(await unlock.inputValue(), '');
      assert.match(await page.locator('#backup-management').innerText(), /bestehenden Auftrag wiederaufzunehmen/);
      await unlock.fill(token);
      await page.locator('#backup-unlock-form button[type="submit"]').click();
      const url = await redeemManualHandoff(page);
      assert.equal(url.pathname.split('/')[5], job.id);
      assert.equal(url.origin, base);
      await page.locator('[data-act="backup-manual-download"]:not([disabled])').waitFor();
      assert.equal(starts, 1, 'Reload must not run a second backup');
      assert.equal(await page.evaluate(() => sessionStorage.getItem('wcm:manual-backup')), null);
    } finally {finishStart();}
  });
});

test('browser: reload after native handoff observes completion without issuing another ticket', {skip: domOnly, timeout: 45000}, async () => {
  await session(async ({page, open}) => {
    const token = process.env.BACKUP_ADMIN_TOKEN || 'a'.repeat(64);
    await observeManualHandoff(page);
    await open();
    await openSettingsFromMenu(page);
    await openSettingsSection(page, 'backups');
    await page.locator('#backup-admin-key').fill(token);
    await page.locator('#backup-unlock-form button[type="submit"]').click();
    let jobId;
    let requestId;
    let tickets = 0;
    let holdCompletion = true;
    let releaseCompletion;
    let observedCompletion;
    const held = new Promise(resolve => {releaseCompletion = resolve;});
    const completed = new Promise(resolve => {observedCompletion = resolve;});
    await page.route('**/api/export/zip/jobs', async route => {
      const response = await route.fetch();
      jobId = (await response.json()).id;
      requestId = route.request().headers()['x-wcm-backup-request-id'];
      await route.fulfill({response});
    });
    await page.route('**/api/export/zip/jobs/*/ticket', async route => {tickets++; await route.continue();});
    await page.route('**/api/export/zip/jobs/*', async route => {
      const response = await route.fetch();
      const state = (await response.json()).state;
      if (holdCompletion && state === 'complete' && new URL(route.request().url()).pathname.endsWith('/' + jobId)) {
        observedCompletion();
        await held;
      }
      try {await route.fulfill({response});} catch { /* Navigation discarded the old poll. */ }
    });
    try {
      await page.locator('[data-act="backup-manual-download"]').click();
      await redeemManualHandoff(page);
      await completed;
      assert.deepEqual(await page.evaluate(() => JSON.parse(sessionStorage.getItem('wcm:manual-backup'))), {requestId, owner: null, handedOff: true});
      holdCompletion = false;
      await page.reload({waitUntil: 'domcontentloaded'});
      releaseCompletion();
      await page.locator('.settings-page .section-nav-desktop [data-settings-section="backups"]').waitFor();
      await openSettingsSection(page, 'backups');
      await page.locator('#backup-admin-key').fill(token);
      await page.locator('#backup-unlock-form button[type="submit"]').click();
      await page.locator('[data-act="backup-manual-download"]:not([disabled])').waitFor();
      assert.equal(tickets, 1);
      assert.deepEqual(await page.evaluate(() => window.__manualHandoffs), []);
      assert.equal(await page.evaluate(() => sessionStorage.getItem('wcm:manual-backup')), null);
    } finally {releaseCompletion();}
  });
});

test('browser: cancelling manual backup before start response stops the real server job and releases the action', {skip: domOnly}, async () => {
  await session(async ({page, open, base, dir}) => {
    const token = process.env.BACKUP_ADMIN_TOKEN || 'a'.repeat(64);
    await open();
    await openSettingsFromMenu(page);
    await openSettingsSection(page, 'backups');
    await page.locator('#backup-admin-key').fill(token);
    await page.locator('#backup-unlock-form button[type="submit"]').click();
    let release, receive;
    const held = new Promise(resolve => {release = resolve;});
    const started = new Promise(resolve => {receive = resolve;});
    await page.route('**/api/export/zip/jobs', async route => {
      const response = await route.fetch();
      receive(await response.json());
      await held;
      await route.fulfill({response});
    });
    try {
      const button = page.locator('[data-act="backup-manual-download"]');
      await button.click();
      const job = await started;
      const modal = page.locator('dialog.operation-statuses:modal');
      await modal.locator('.operation-minimize').click();
      const task = page.locator('.operation-toast');
      await task.locator('.operation-cancel').click();
      assert.equal(await task.locator('.operation-status-message').textContent(), 'Abbruch läuft …');
      assert.equal(await button.isDisabled(), true);
      release();
      await task.waitFor({state: 'detached'});
      await page.locator('[data-act="backup-manual-download"]:not([disabled])').waitFor();
      const response = await fetch(`${base}/api/export/zip/jobs/${job.id}`, {headers: {'X-Backup-Admin-Token': token}});
      assert.equal((await response.json()).state, 'cancelled');
      assert.equal(fs.existsSync(path.join(dir, 'backups', `.manual-backup-${job.id}`)), false);
      assert.equal(await page.evaluate(() => sessionStorage.getItem('wcm:manual-backup')), null);
    } finally {release();}
  });
});
