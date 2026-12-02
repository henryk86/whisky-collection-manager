import test from 'node:test';
import assert from 'node:assert/strict';
import {session, openSettingsFromMenu, openSettingsSection} from './support.js';

for (const width of [1366, 390]) {
  test(`browser: user administration reloads after logout and login without reloading the document (${width}px)`, async () => {
    await session(async ({page, open, base}) => {
      await page.setViewportSize({width, height: 900});
      const admin = {id: 'admin-fixture', username: 'admin', role: 'admin', mustChangePassword: false};
      const user = {id: 'user-fixture', username: 'collector', role: 'user', mustChangePassword: false};
      const headers = {'Access-Control-Allow-Origin': '*'};
      const authenticated = {required: true, user: admin, canManageUsers: true};
      const anonymous = {required: true, user: null, canManageUsers: false};
      let currentSession = authenticated;
      let users = [admin, user];
      let listReads = 0;
      await page.route(`${base}/api/auth/session`, route => route.fulfill({status: 200, json: currentSession, headers}));
      await page.route(`${base}/api/auth/users`, route => {
        assert.equal(currentSession.canManageUsers, true);
        listReads++;
        return route.fulfill({status: 200, json: {required: true, users}, headers});
      });
      await page.route(`${base}/api/auth/logout`, route => {
        currentSession = anonymous;
        return route.fulfill({status: 200, json: currentSession, headers});
      });
      await page.route(`${base}/api/auth/login`, route => {
        assert.deepEqual(route.request().postDataJSON(), {username: 'admin', password: 'Test-Password-123'});
        currentSession = authenticated;
        return route.fulfill({status: 200, json: currentSession, headers});
      });
      await open();
      await openSettingsFromMenu(page);
      await openSettingsSection(page, 'users');
      const panel = page.locator('[data-settings-panel="users"]');
      const rows = panel.locator('.auth-user-row');
      await rows.filter({hasText: 'collector'}).waitFor({timeout: 5000});
      assert.equal(listReads, 1);
      await page.locator('header [data-act="toggle-menu"]').click();
      await page.locator('#site-drawer [data-act="auth-logout"]').click();
      const login = page.locator('#auth-login-form');
      await login.waitFor();
      assert.equal(await rows.count(), 0, 'private user list must be removed after logout');
      users = [admin, {...user, username: 'new-collector'}];
      await login.locator('[name="username"]').fill('admin');
      await login.locator('[name="password"]').fill('Test-Password-123');
      await login.locator('[type="submit"]').click();
      await panel.waitFor({state: 'visible'});
      await rows.filter({hasText: 'new-collector'}).waitFor({timeout: 5000});
      assert.deepEqual(await rows.locator('strong').allTextContents(), ['admin', 'new-collector']);
      assert.equal(listReads, 2, 'the second session needs a fresh user list');
    });
  });
}
