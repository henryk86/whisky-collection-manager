import test from 'node:test';
import assert from 'node:assert/strict';
import {session, openSettingsFromMenu, openSettingsSection} from './support.js';
import {resourcePath} from './performance-metrics.js';

test('browser: backup password fields can be revealed independently without submitting or clearing the form', async () => {
  await session(async ({page, open, base}) => {
    const requests = [];
    page.on('request', request => requests.push(resourcePath(request.url())));
    let configured = false;
    const submitted = [];
    await page.route(`${base}/api/backups`, route => route.fulfill({
      status: 200, json: {profiles: [], jobs: [], worker: {online: false}, snapshots: {}, targets: [], passwordConfigured: configured},
    }));
    await page.route(`${base}/api/backups/password`, route => {
      submitted.push(route.request().postDataJSON());
      configured = true;
      return route.fulfill({status: 200, json: {ok: true}});
    });
    await open();
    await openSettingsFromMenu(page);
    await openSettingsSection(page, 'backups');
    await page.locator('#backup-admin-key').fill('a'.repeat(64));
    await page.locator('#backup-unlock-form button[type="submit"]').click();
    const form = page.locator('#backup-password-form');
    const password = form.locator('[name="password"]');
    const confirm = form.locator('[name="confirm"]');
    const passwordToggle = form.locator('[aria-controls="backup-password-new"]');
    const confirmToggle = form.locator('[aria-controls="backup-password-confirm"]');
    await password.fill('Test-Backup-Password-123');
    await confirm.fill('Different-Backup-Password-123');
    assert.equal(await password.getAttribute('type'), 'password');
    assert.equal(await confirm.getAttribute('type'), 'password');
    assert.equal(await passwordToggle.getAttribute('aria-label'), 'Backup-Passwort anzeigen');
    for (const toggle of [passwordToggle, confirmToggle]) {
      const box = await toggle.boundingBox();
      assert.ok(box.width >= 44 && box.height >= 44);
      assert.equal(await toggle.getAttribute('type'), 'button');
    }
    assert.ok(!requests.includes('/js/features/auth/controller.js'));
    await passwordToggle.click();
    assert.equal(await password.getAttribute('type'), 'text');
    assert.equal(await confirm.getAttribute('type'), 'password');
    assert.equal(await passwordToggle.getAttribute('aria-pressed'), 'true');
    assert.equal(await passwordToggle.getAttribute('aria-label'), 'Backup-Passwort ausblenden');
    await confirmToggle.click();
    await passwordToggle.click();
    assert.equal(await password.getAttribute('type'), 'password');
    assert.equal(await confirm.getAttribute('type'), 'text');
    assert.equal(await confirmToggle.getAttribute('aria-pressed'), 'true');
    assert.equal(submitted.length, 0);
    await form.locator('[type="submit"]').click();
    assert.equal(submitted.length, 0);
    assert.equal(await confirm.inputValue(), 'Different-Backup-Password-123');
    assert.equal(await confirm.getAttribute('type'), 'text');
    await confirm.fill('Test-Backup-Password-123');
    await form.locator('[type="submit"]').click();
    await page.locator('.backup-encryption details:not([open])').waitFor({state: 'visible'});
    assert.deepEqual(submitted, [{password: 'Test-Backup-Password-123', confirm: 'Test-Backup-Password-123', previous: ''}]);
    await page.locator('.backup-encryption summary').click();
    const previous = form.locator('[name="previous"]');
    await previous.fill('Test-Backup-Password-123');
    await form.locator('[aria-controls="backup-password-previous"]').click();
    assert.equal(await previous.getAttribute('type'), 'text');
    assert.equal(await password.getAttribute('type'), 'password');
    assert.equal(await confirm.getAttribute('type'), 'password');
    assert.equal(await password.inputValue(), '');
    assert.equal(await confirm.inputValue(), '');
    const change = form.locator('button[type="submit"]');
    assert.equal(await change.innerText(), 'Backup-Passwort ändern');
    assert.equal(await change.locator('svg').isVisible(), true);
    for (const width of [320, 390, 600, 740, 741, 1360]) {
      await page.setViewportSize({width, height: 900});
      for (const theme of ['light', 'dark']) {
        await page.evaluate(value => {document.documentElement.dataset.theme = value;}, theme);
        const geometry = await change.evaluate(button => ({
          width: button.getBoundingClientRect().width,
          height: button.getBoundingClientRect().height,
          available: button.parentElement.clientWidth,
        }));
        const context = `${theme}/${width}: ${JSON.stringify(geometry)}`;
        assert.equal(geometry.height, 44, context);
        if (width <= 740) assert.ok(Math.abs(geometry.width - geometry.available) <= 1, context);
        else assert.ok(geometry.width < geometry.available, context);
      }
    }
    assert.equal(submitted.length, 1, 'resizing must not submit or clear the password form');
    assert.equal(await previous.inputValue(), 'Test-Backup-Password-123');
    assert.ok(!requests.includes('/js/features/auth/controller.js'), 'Password visibility must not load the account controller');
  });
});

test('browser: prepared backup password dialog separates the field from its action footer', async () => {
  await session(async ({page, open, base}) => {
    const profile = {
      id: 'layout-profile', name: 'Layout backup', format: 'zip', provider: 'local', targetPath: 'backups',
      enabled: true, schedule: {frequency: 'daily', hour: 2, minute: 30, weekday: 0}, retention: {daily: 7, weekly: 4, monthly: 12},
    };
    const filename = 'Backup.zip';
    let prepared = false;
    await page.route(`${base}/api/backups`, route => route.fulfill({status: 200, json: {
      profiles: [profile], passwordConfigured: true, worker: {online: true}, targets: [], remotes: [],
      snapshots: {[profile.id]: [{id: filename, filename, time: '2026-11-20T08:00:00Z', size: 1000}]},
      jobs: prepared ? [{id: 'layout-job', profileId: profile.id, type: 'prepare', state: 'success', startedAt: '2026-11-20T08:00:00Z', importId: 'layout-archive', filename}] : [],
    }}));
    await page.route(`${base}/api/backups/${profile.id}/prepare`, route => {
      prepared = true;
      return route.fulfill({status: 202, json: {id: 'layout-job'}});
    });
    for (const language of ['de', 'en']) {
      prepared = false;
      await page.setViewportSize({width: 1360, height: 900});
      await open({query: `?view=settings&lang=${language}`});
      await openSettingsSection(page, 'backups');
      await page.locator('#backup-admin-key').fill('a'.repeat(64));
      await page.locator('#backup-unlock-form button[type="submit"]').click();
      await page.locator('[data-act="backup-restore"]').click();
      await page.locator('#backup-restore-form [name="acknowledge"]').check();
      await page.locator('#backup-restore-form button[type="submit"]').click();
      const form = page.locator('#backup-unlock-zip-form');
      await form.waitFor({state: 'visible'});
      await form.locator('[name="password"]').fill('Layout-only-password');
      for (const width of [320, 390, 600, 740, 741, 1360]) {
        await page.setViewportSize({width, height: 900});
        for (const theme of ['light', 'dark']) {
          await page.evaluate(value => {document.documentElement.dataset.theme = value;}, theme);
          const layout = await form.evaluate(node => {
            const field = node.querySelector('[name="password"]').getBoundingClientRect();
            const footer = node.querySelector('.ds-modal-footer');
            const row = footer.getBoundingClientRect();
            const buttons = [...footer.querySelectorAll('button')].map(button => {
              const box = button.getBoundingClientRect();
              return {height: box.height, width: box.width, top: box.top, bottom: box.bottom, type: button.type, action: button.dataset.act, fits: button.scrollWidth <= button.clientWidth + 1};
            });
            return {gap: row.top - field.bottom, width: row.width, buttons};
          });
          const context = `${language}/${width}/${theme}: ${JSON.stringify(layout)}`;
          assert.ok(Math.abs(layout.gap - 20) <= 1, context);
          assert.deepEqual(layout.buttons.map(button => button.type), ['button', 'submit'], context);
          assert.equal(layout.buttons[0].action, 'close-modal', context);
          assert.ok(layout.buttons.every(button => button.height === 44 && button.fits), context);
          if (width <= 740) {
            assert.ok(layout.buttons.every(button => Math.abs(button.width - layout.width) <= 1), context);
            assert.ok(layout.buttons[1].top > layout.buttons[0].bottom, context);
          }
        }
      }
      assert.equal(await form.locator('[name="password"]').inputValue(), 'Layout-only-password');
      await form.locator('[data-act="close-modal"]').click();
      await form.waitFor({state: 'detached'});
    }
  });
});
