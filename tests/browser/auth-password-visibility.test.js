import test from 'node:test';
import assert from 'node:assert/strict';
import {session, openSettingsFromMenu, openSettingsSection} from './support.js';

test('browser: password reset visibility only changes the password in the open dialog', async () => {
  await session(async ({page, open, base}) => {
    // Isolate the browser UI from login/session setup. Server authentication
    // and password reset authorization are covered by the integration suite.
    const admin = {id: 'admin-fixture', username: 'admin', role: 'admin', mustChangePassword: false};
    const user = {id: 'user-fixture', username: 'collector', role: 'user', mustChangePassword: false};
    const headers = {'Access-Control-Allow-Origin': '*'};
    await page.route(`${base}/api/auth/session`, route => route.fulfill({status: 200, json: {required: false, user: admin, canManageUsers: true}, headers}));
    await page.route(`${base}/api/auth/users`, route => route.fulfill({status: 200, json: {required: false, users: [admin, user]}, headers}));
    let submitted;
    await page.route(`${base}/api/auth/users/${user.id}/reset-password`, route => {
      submitted = route.request().postDataJSON();
      return route.fulfill({status: 200, json: {...user, mustChangePassword: true}, headers});
    });
    await open();
    await openSettingsFromMenu(page);
    await openSettingsSection(page, 'users');
    const createForm = page.locator('#auth-create-form');
    const createPassword = createForm.locator('[name="password"]');
    const createToggle = createForm.locator('[data-act="auth-toggle-password"]');
    await createPassword.fill('Create-Password-123');
    await createToggle.click();
    assert.equal(await createPassword.getAttribute('type'), 'text');
    await createToggle.click();
    assert.equal(await createPassword.getAttribute('type'), 'password');
    const resetAction = page.locator(`[data-act="auth-reset-user"][data-id="${user.id}"]`);
    await resetAction.click();
    const dialog = page.locator('#auth-reset-form');
    const password = dialog.locator('[name="password"]');
    const toggle = dialog.locator('[data-act="auth-toggle-password"]');
    await password.fill('Reset-Password-123');
    const id = await password.getAttribute('id');
    assert.equal(await page.locator(`[id="${id}"]`).count(), 1, 'password controls must have unique IDs');
    assert.equal(await toggle.getAttribute('aria-controls'), id);
    assert.equal(await password.getAttribute('type'), 'password');
    await toggle.click();
    assert.equal(await password.getAttribute('type'), 'text');
    assert.equal(await toggle.getAttribute('aria-pressed'), 'true');
    assert.equal(await toggle.getAttribute('aria-label'), 'Passwort ausblenden');
    assert.equal(await createPassword.getAttribute('type'), 'password');
    assert.equal(await createPassword.inputValue(), 'Create-Password-123');
    await toggle.click();
    assert.equal(await password.getAttribute('type'), 'password');
    assert.equal(await toggle.getAttribute('aria-pressed'), 'false');
    assert.equal(await toggle.getAttribute('aria-label'), 'Passwort anzeigen');
    await dialog.locator('[data-act="close-modal"]').click();
    await resetAction.click();
    assert.equal(await password.getAttribute('type'), 'password');
    assert.equal(await password.inputValue(), '');
    await password.fill('Reset-Password-456');
    await toggle.click();
    await dialog.locator('[type="submit"]').click();
    await dialog.waitFor({state: 'detached'});
    assert.deepEqual(submitted, {password: 'Reset-Password-456'});
  });
});
