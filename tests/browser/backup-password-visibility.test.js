import test from 'node:test';
import assert from 'node:assert/strict';
import {session, openSettingsFromMenu, openSettingsSection} from './support.js';

test('browser: backup password fields can be revealed independently without submitting or clearing the form', async () => {
  await session(async ({page, open, base}) => {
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
  });
});
