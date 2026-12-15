import test from 'node:test';
import assert from 'node:assert/strict';
import {session} from './support.js';
import {resourcePath} from './performance-metrics.js';

for (const [role, roleLabel] of [['admin', 'Administrator'], ['user', 'Nutzer']]) {
  test(`browser: drawer account profile for ${role} has frameless full-width menu actions in both themes`, async () => {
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
      assert.equal(await profile.locator('.auth-drawer-account-icon svg[aria-hidden="true"]').count(), 1);
      assert.equal(await change.locator('svg[aria-hidden="true"]').count(), 1);
      assert.equal(await logout.locator('svg[aria-hidden="true"]').count(), 1);
      const themeColors = [];
      for (const theme of ['dark', 'light']) {
        await page.emulateMedia({colorScheme: theme});
        await page.locator(`html[data-theme="${theme}"]`).waitFor({state: 'attached'});
        await page.mouse.move(0, 0);
        await profile.evaluate(element => Promise.all(element.getAnimations({subtree: true}).map(animation => animation.finished.catch(() => {}))));
        for (const width of [320, 390, 768, 1366]) {
          await page.setViewportSize({width, height: 900});
          const layout = await profile.evaluate(element => {
            const group = element.querySelector('.auth-drawer-buttons');
            const buttons = [...group.querySelectorAll('button')];
            const [first, second] = buttons.map(button => button.getBoundingClientRect());
            const avatar = element.querySelector('.auth-drawer-account-icon');
            const avatarRect = avatar.getBoundingClientRect();
            const avatarStyle = getComputedStyle(avatar);
            // Measure rendered alignment rather than browser-specific CSS serialization.
            const actionAlignment = buttons.map(button => {
              const style = getComputedStyle(button);
              const icon = button.querySelector('svg').getBoundingClientRect();
              const label = button.querySelector('span');
              const labelRect = label.getBoundingClientRect();
              const range = document.createRange();
              range.selectNodeContents(label);
              const contentLeft = button.getBoundingClientRect().left + parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft);
              return {
                iconOffset: icon.left - contentLeft,
                labelOffset: labelRect.left - icon.right - parseFloat(style.columnGap),
                textOffset: range.getBoundingClientRect().left - labelRect.left,
              };
            });
            return {
              firstWidth: first.width, secondWidth: second.width,
              firstHeight: first.height, secondHeight: second.height,
              stacked: second.top >= first.bottom - 1 && Math.abs(first.left - second.left) < 1,
              fullWidth: Math.abs(first.width - group.getBoundingClientRect().width) < 1,
              fits: group.scrollWidth <= group.clientWidth + 1 && element.scrollWidth <= element.clientWidth + 1,
              labelsFit: buttons.every(button => button.scrollWidth <= button.clientWidth + 1),
              color: avatarStyle.color,
              circularAvatar: avatarStyle.borderRadius === '50%' && avatarRect.width === 38 && avatarRect.height === 38,
              avatarBorder: avatarStyle.borderTopStyle === 'solid' && avatarStyle.borderTopWidth === '1px' && avatarStyle.borderTopColor !== 'rgba(0, 0, 0, 0)',
              avatarBackground: avatarStyle.backgroundColor !== 'rgba(0, 0, 0, 0)',
              frameless: buttons.every(button => getComputedStyle(button).borderTopColor === 'rgba(0, 0, 0, 0)'),
              transparent: buttons.every(button => getComputedStyle(button).backgroundColor === 'rgba(0, 0, 0, 0)'),
              actionAlignment: actionAlignment,
              aligned: actionAlignment.every(offsets => Object.values(offsets).every(offset => Math.abs(offset) <= 1)),
            };
          });
          assert.ok(Math.abs(layout.firstWidth - layout.secondWidth) < 1, JSON.stringify(layout));
          assert.ok(Math.abs(layout.firstHeight - layout.secondHeight) < 1);
          assert.ok(layout.stacked && layout.fullWidth && layout.fits && layout.labelsFit && layout.frameless && layout.transparent && layout.aligned, JSON.stringify(layout));
          assert.ok(layout.firstHeight >= 44);
          assert.ok(layout.circularAvatar && layout.avatarBorder && layout.avatarBackground, JSON.stringify(layout));
          if (width === 1366) themeColors.push(layout.color);
        }
        await change.hover();
        await change.evaluate(button => Promise.all(button.getAnimations().map(animation => animation.finished.catch(() => {}))));
        const hover = await change.evaluate(button => {
          const style = getComputedStyle(button);
          return {background: style.backgroundColor, border: style.borderTopColor};
        });
        assert.notEqual(hover.background, 'rgba(0, 0, 0, 0)');
        assert.equal(hover.border, 'rgba(0, 0, 0, 0)');
      }
      assert.notEqual(themeColors[0], themeColors[1]);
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
    const requests = [];
    page.on('request', request => requests.push(resourcePath(request.url())));
    await open();
    assert.ok(!requests.includes('/js/features/auth/controller.js'));
    await page.locator('#menu-button').click();
    const drawer = page.locator('#site-drawer');
    assert.equal(await drawer.locator('.auth-drawer-profile').count(), 0);
    await drawer.getByRole('button', {name: 'Anmelden', exact: true}).click();
    await page.locator('#auth-login-form').waitFor({state: 'visible'});
    assert.equal(requests.filter(path => path === '/js/features/auth/controller.js').length, 1);
    await page.locator('[data-act="auth-cancel"]').click();
    await page.locator('.collection-heading').waitFor({state: 'visible'});
    if (!await drawer.isVisible()) await page.locator('#menu-button').click();
    await drawer.getByRole('button', {name: 'Anmelden', exact: true}).click();
    await page.locator('#auth-login-form').waitFor({state: 'visible'});
    assert.equal(requests.filter(path => path === '/js/features/auth/controller.js').length, 1);
  });
});
