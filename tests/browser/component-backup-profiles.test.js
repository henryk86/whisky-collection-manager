import {domElements, domText, assertDom} from './component-dom.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {renderBackupSection, profileForm} from '../../public/js/views/backups.js';

const valid = {
  name: 'Dropbox täglich',
  provider: 'dropbox',
  remote: 'my_dropbox',
  targetPath: 'whisky/backups',
  enabled: true,
  schedule: {frequency: 'daily', hour: 2, minute: 30, weekday: 0},
  retention: {daily: 7, weekly: 4, monthly: 12},
};

test('safety backups use the shared single-column settings list and keep their delete controls separate', async () => {
  const view = renderBackupSection({
    backupUnlocked: true,
    backupDashboard: {
      profiles: [], jobs: [], worker: {online: true}, snapshots: {},
      targets: [], remotes: [], passwordConfigured: true,
      safetyBackups: [
        {id: 'archive-one', createdAt: '2026-12-21T21:30:22.000Z', bytes: 5837312000},
        {id: 'archive-two', createdAt: '2026-12-20T15:14:50.000Z', bytes: 4875123000},
      ],
    },
  });
  const rows = await domElements(view, '#backup-safety-copies .distillery-list > .distillery-row');
  assert.equal(rows.length, 2);
  assert.equal((await domElements(view, '#backup-safety-copies .backup-profiles')).length, 0);
  const buttons = await domElements(view, '#backup-safety-copies .distillery-row > [data-act="backup-safety-delete"]');
  assert.equal(buttons.length, 2);
  assert.deepEqual(buttons.map(button => button.attributes['data-id']), ['archive-one', 'archive-two']);
});

test('backup UI escapes names and errors; never renders credentials', async () => {
  for (const name of ['<script>alert(1)</script>', '<ScRiPt>alert(1)</ScRiPt>']) {
    const malicious = {
      ...valid, format: 'zip', id: 'fake',
      name,
    };
    const state = {
      backupUnlocked: true,
      backupDashboard: {
        passwordConfigured: true,
        profiles: [malicious],
        jobs: [{
          state: 'failed',
          error: '<img src=x onerror=alert(1)>',
          profileId: 'fake',
          type: 'run',
        }],
        worker: {online: true},
        snapshots: {},
        remotes: [],
        timeZone: 'Europe/Berlin',
      },
    };
    const html = renderBackupSection(state);
    assert.ok((await domText(html)).includes(name));
    await assertDom(html, "script, img[src=\"x\"]", {}, true);
    assert.ok((await domElements(html, '[data-act="backup-run"]')).length > 0);
    assert.ok((await domElements(html, '[data-act="backup-restore"]')).length > 0);
    assert.ok((await domElements(profileForm(malicious, ['dropbox']), '[id="backup-profile-form"]')).length > 0);
    assert.match(await domText(profileForm({}, [], [{name: 'usb', label: 'USB-Stick'}])), /AES-256-Passwortschutz/);
    await assertDom(profileForm({}, [], [{name: 'usb', label: 'USB-Stick'}]), 'option[value="usb/whisky-zip"]');
    await assertDom(renderBackupSection({backupUnlocked: false, backupDashboard: null}), "[id=\"backup-admin-key\"]");
  }

});

test(
  'one backup screen provides direct ZIP, scheduled profiles and full restore without a duplicate download',
  async () => {
    const locked = renderBackupSection({
      backupUnlocked: false, backupDashboard: null,
    });
    const unlocked = renderBackupSection({
      backupUnlocked: true, backupDashboard: {
        profiles: [],
        jobs: [],
        worker: {online: true},
        snapshots: {},
        targets: [],
        remotes: [],
        passwordConfigured: true,
      },
    });
    for (const html of [locked, unlocked]) {
      assert.equal((await domElements(html, '[href="/api/export/zip"]')).length, 0);
    }
    assert.ok((await domElements(unlocked, '[data-act="backup-manual-download"]')).length > 0);
    await assertDom(locked, '#backup-unlock-form');
    await assertDom(locked, '.backup-step, #backup-password-form, [data-act="backup-manual-download"], [data-act="backup-new"], #backup-import-zip-form', {}, true);
    assert.match(await domText(locked), /Backup-Verwaltung freischalten/);
    assert.doesNotMatch(await domText(locked), /deploy\/secrets/);
    for (const title of ['Backup-Verschlüsselung', 'Manuelles Backup', 'Automatische Backups', 'Wiederherstellen']) {
      await assertDom(unlocked, 'h3', {text: title});
    }
    await assertDom(unlocked, '#backup-unlock-form, .backup-encryption details[open]', {}, true);
    await assertDom(unlocked, '.backup-management-toolbar [data-act="backup-lock"]');
    const busy = renderBackupSection({
      backupUnlocked: true, backupManualPhase: 'preparing', backupDashboard: {
        profiles: [], jobs: [], worker: {online: true}, snapshots: {}, targets: [], remotes: [], passwordConfigured: true,
      },
    });
    await assertDom(busy, '[data-act="backup-manual-download"][disabled][aria-busy="true"]', {text: 'Backup wird erstellt und geprüft …'});
    await assertDom(busy, '#backup-manual-progress', {}, true);

    assert.ok((await domElements(unlocked, '[id="backup-password-form"]')).length > 0);
    assert.ok((await domElements(unlocked, '[id="backup-import-zip-form"]')).length > 0);
    assert.ok((await domElements(unlocked, '[data-act="backup-new"]')).length > 0);
  }
);

test(
  'version footer is derived from server metadata and ZIP exports require unlock',
  async () => {
    const unlockedNoPassword = renderBackupSection({
      backupUnlocked: true, backupDashboard: {
        profiles: [],
        jobs: [],
        worker: {online: true},
        snapshots: {},
        targets: [],
        remotes: [],
        passwordConfigured: false,
      },
    });
    await assertDom(unlockedNoPassword, '[data-act="backup-manual-download"][disabled]');
    await assertDom(unlockedNoPassword, '[data-act="backup-new"][disabled]');
    await assertDom(unlockedNoPassword, '.backup-encryption details[open] #backup-password-form');
    await assertDom(unlockedNoPassword, '#backup-import-zip-form button[type="submit"]:not([disabled])');
    assert.match(await domText(unlockedNoPassword), /Sicherheits-Backup/);
    assert.match(await domText(unlockedNoPassword), /Backup-Passwort festlegen/);
  }
);
