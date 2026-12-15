import test from 'node:test';
import assert from 'node:assert/strict';
import {session, domOnly} from './support.js';
import {requestJson} from '../helpers/server.js';

test('browser: first-run notice offers optional login and an installation-wide dismissal', async () => {
  await session(async ({page, open, peer, base}) => {
    await open({waitForSetup: true});
    const activate = page.locator('[data-act="auth-setup-activate"]');
    const skip = page.locator('[data-act="auth-setup-continue"]');
    for (const width of [320, 390, 1366]) {
      await page.setViewportSize({width, height: 900});
      for (const theme of ['light', 'dark']) {
        await page.emulateMedia({colorScheme: theme});
        const layout = await page.locator('.auth-card').evaluate(card => ({
          overflow: card.scrollWidth > card.clientWidth + 1,
          buttonHeights: [...card.querySelectorAll('button')].map(button => button.getBoundingClientRect().height),
        }));
        assert.equal(layout.overflow, false);
        assert.ok(layout.buttonHeights.every(height => height >= 44));
      }
    }
    await activate.click();
    await page.locator('#auth-login-form').waitFor();
    await page.locator('[data-act="auth-setup-back"]').click();
    const second = await peer();
    await second.open({waitForSetup: true});
    await page.route('**/api/auth/setup-dismiss', route => route.fulfill({status: 500, json: {}}), {times: 1});
    await skip.click();
    await page.locator('.auth-error').waitFor({state: 'visible'});
    assert.ok((await requestJson(base, '/api/auth/session')).data.setupNoticeId);
    await skip.click();
    await page.locator('.site-header').waitFor();
    assert.equal((await requestJson(base, '/api/auth/session')).data.required, false);
    if (!domOnly) {
      await page.reload();
      await page.locator('.site-header').waitFor();
      assert.equal(await skip.count(), 0);
    }
    // A tab already showing the notice can safely repeat the acknowledgement.
    await second.page.locator('[data-act="auth-setup-continue"]').click();
    await second.page.locator('.site-header').waitFor();
    const third = await peer();
    await third.open();
    assert.equal(await third.page.locator('[data-act="auth-setup-continue"]').count(), 0);
    assert.equal((await requestJson(base, '/api/auth/session')).data.setupNoticeId, undefined);
    assert.equal((await requestJson(base, '/api/auth/session')).data.required, false);
  }, undefined, {initialSetupNotice: true});
});

// The DOM-only HTTP bridge does not carry session cookies. Exercise the real
// browser/server cookie boundary in native navigation mode.
test('browser: direct first-run activation protects collection before mandatory password change', {skip: domOnly}, async () => {
  await session(async ({page, open, base, initialPassword}) => {
    await open({waitForSetup: true});
    await page.locator('[data-act="auth-setup-activate"]').click();
    const login = page.locator('#auth-login-form');
    await login.locator('#password').fill('wrong-password');
    await login.locator('button[type="submit"]').click();
    await login.locator('.auth-error').waitFor({state: 'visible'});
    assert.equal((await requestJson(base, '/api/auth/session')).data.required, false);
    await login.locator('#password').fill(initialPassword);
    await login.locator('button[type="submit"]').click();
    const change = page.locator('#auth-change-form');
    await change.waitFor({state: 'visible'});
    assert.equal((await requestJson(base, '/api/auth/session')).data.required, true);
    assert.equal((await requestJson(base, '/api/collection')).status, 401);
    assert.equal(await change.locator('[data-act="auth-cancel"]').count(), 0);
    assert.equal(await page.locator('.site-header').count(), 0);
    await page.reload();
    await change.waitFor({state: 'visible'});
    await change.locator('#currentPassword').fill(initialPassword);
    await change.locator('#newPassword').fill('Bourbon-Cask-2026!');
    await change.locator('#confirmPassword').fill('Bourbon-Cask-2026!');
    await change.locator('button[type="submit"]').click();
    await page.locator('.site-header').waitFor({state: 'visible'});
    assert.equal((await requestJson(base, '/api/auth/session')).data.required, true);
    assert.equal((await requestJson(base, '/api/collection')).status, 401);
  }, undefined, {initialSetupNotice: true});
});


for (const activateProtection of [false, true]) {
  test(`browser: stale setup activation refreshes the session after ${activateProtection ? 'activation' : 'dismissal'} on another device`, async () => {
    await session(async ({page, open, peer, base, initialPassword}) => {
      await open({waitForSetup: true});
      const second = await peer();
      await second.open({waitForSetup: true});
      await second.page.locator('[data-act="auth-setup-activate"]').click();
      const staleForm = second.page.locator('#auth-login-form');
      await staleForm.locator('#password').fill(initialPassword);
      if (activateProtection) {
        await page.locator('[data-act="auth-setup-activate"]').click();
        await page.locator('#auth-login-form #password').fill(initialPassword);
        await page.locator('#auth-login-form button[type="submit"]').click();
        await page.locator('#auth-change-form').waitFor({state: 'visible'});
      } else {
        await page.locator('[data-act="auth-setup-continue"]').click();
        await page.locator('.site-header').waitFor({state: 'visible'});
      }
      assert.equal((await requestJson(base, '/api/auth/session')).data.required, activateProtection);
      // A failed refresh must not open the collection or resend credentials.
      await second.page.route('**/api/auth/session', route => route.fulfill({status: 500, json: {}}), {times: 1});
      await staleForm.locator('button[type="submit"]').click();
      await staleForm.locator('.auth-error').waitFor({state: 'visible'});
      assert.equal(await staleForm.locator('#password').inputValue(), '');
      assert.equal(await second.page.locator('.site-header').count(), 0);
      await staleForm.locator('#password').fill(initialPassword);
      await staleForm.locator('button[type="submit"]').click();
      if (activateProtection) {
        await staleForm.locator('#username').waitFor({state: 'visible'});
        assert.equal(await staleForm.locator('#password').inputValue(), '');
        assert.equal(await second.page.locator('.site-header').count(), 0);
      } else {
        await second.page.locator('.site-header').waitFor({state: 'visible'});
      }
      await second.page.locator('.toast').waitFor({state: 'visible'});
    }, undefined, {initialSetupNotice: true});
  });
}
