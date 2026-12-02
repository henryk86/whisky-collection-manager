import test from 'node:test';
import assert from 'node:assert/strict';
import {session} from './support.js';

for (const [role, roleLabel] of [['admin', 'Administrator'], ['user', 'Nutzer']]) {
  test(`browser: drawer account profile for ${role} has equal-width actions in both themes`, async () => {
    await session(async ({page, open, base}) => {
      const user = {id: 'account-fixture', username: 'collector-with-a-long-username', role, mustChangePassword: false};
      const headers = {'Access-Control-Allow-Origin': '*'};
      await page.route(`${base}/api/auth/session`, route => route.fulfill({status: 200, json: {required: true, user, canManageUsers: role === 'admin'}, headers}));
      await page.route(`${base}/api/auth/logout`, route => route.fulfill({status: 200, json: {required: true, user: null, canManageUsers: false}, headers}));
      await open();
      const drawer = page.locator('#site-drawer');
      const profile = drawer.locator('.auth-drawer-profile');
      const change = profile.getByRole('button', {name: 'Passwort ändern', exact: true});
      const logout = profile.getByRole('button', {name: 'Abmelden', exact: true});
      await page.locator('[data-act="toggle-menu"]').click();
      assert.equal(await profile.locator('strong').textContent(), user.username);
      assert.equal(await profile.locator('.auth-drawer-user .muted').textContent(), roleLabel);
      assert.equal(await profile.locator('.auth-drawer-avatar svg[aria-hidden="true"]').count(), 1);
      assert.equal(await change.locator('svg[aria-hidden="true"]').count(), 1);
      assert.equal(await logout.locator('svg[aria-hidden="true"]').count(), 1);
      const themeBackgrounds = [];
      for (const theme of ['dark', 'light']) {
        await page.emulateMedia({colorScheme: theme});
        await page.locator(`html[data-theme="${theme}"]`).waitFor({state: 'attached'});
        for (const width of [320, 390, 768, 1366]) {
          await page.setViewportSize({width, height: 900});
          const layout = await profile.evaluate(element => {
            const group = element.querySelector('.auth-drawer-buttons');
            const buttons = [...group.querySelectorAll('button')];
            const [first, second] = buttons.map(button => button.getBoundingClientRect());
            return {
              firstWidth: first.width, secondWidth: second.width,
              firstHeight: first.height, secondHeight: second.height,
              sameRow: Math.abs(first.top - second.top) < 1,
              fits: group.scrollWidth <= group.clientWidth + 1 && element.scrollWidth <= element.clientWidth + 1,
              labelsFit: buttons.every(button => button.scrollWidth <= button.clientWidth + 1),
              background: getComputedStyle(element.querySelector('.auth-drawer-avatar')).backgroundColor,
            };
          });
          assert.ok(Math.abs(layout.firstWidth - layout.secondWidth) < 1, JSON.stringify(layout));
          assert.ok(Math.abs(layout.firstHeight - layout.secondHeight) < 1);
          assert.ok(layout.sameRow && layout.fits && layout.labelsFit, JSON.stringify(layout));
          assert.ok(layout.firstHeight >= 43);
          if (width === 1366) themeBackgrounds.push(layout.background);
        }
      }
      assert.notEqual(themeBackgrounds[0], themeBackgrounds[1]);
      await change.click();
      await page.locator('#auth-change-form').waitFor({state: 'visible'});
      await page.locator('#auth-change-form [data-act="auth-cancel"]').click();
      await page.locator('#menu-button').waitFor({state: 'visible'});
      if (!await drawer.isVisible()) await page.locator('#menu-button').click();
      await logout.click();
      await page.locator('#auth-login-form').waitFor({state: 'visible'});
      assert.equal(await profile.count(), 0);
    });
  });
}

test('browser: anonymous drawer retains the sign-in action without an account profile', async () => {
  await session(async ({page, open}) => {
    await open();
    await page.locator('#menu-button').click();
    const drawer = page.locator('#site-drawer');
    assert.equal(await drawer.locator('.auth-drawer-profile').count(), 0);
    await drawer.getByRole('button', {name: 'Anmelden', exact: true}).click();
    await page.locator('#auth-login-form').waitFor({state: 'visible'});
  });
});
