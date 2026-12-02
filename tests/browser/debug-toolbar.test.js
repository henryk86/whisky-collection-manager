import test from 'node:test';
import assert from 'node:assert/strict';
import {session} from './support.js';

test('browser: local debug toolbar measures navigation, requests and redacted events; panels fit both themes and minimize', async () => {
  await session(async ({page, open}) => {
    await open();
    const toolbar = page.locator('#wcm-debug');
    await toolbar.waitFor({state: 'visible'});
    const panel = toolbar.locator('#wcm-debug-detail');
    await toolbar.locator('[data-debug-panel="route"]').click();
    assert.match(await panel.innerText(), /home/);
    await page.evaluate(async () => {
      const {requestCachedJson} = await import(new URL('/js/api.js', document.baseURI).href);
      await requestCachedJson('/api/collection');
      await requestCachedJson('/api/collection');
      await fetch(new URL('/api/version?token=debug-private-secret', document.baseURI));
      await fetch(new URL('/api/debug-private-secret', document.baseURI));
      console.warn('debug-private-secret');
      console.error('debug-private-secret');
    });
    await toolbar.locator('[data-debug-panel="api"]').click();
    await panel.locator('tr[data-state="failed"]').waitFor();
    const apiText = await panel.innerText();
    assert.match(apiText, /\/api\/version/);
    assert.match(apiText, /\/api\/\(other\)/);
    assert.match(apiText, /404/);
    assert.doesNotMatch(apiText, /debug-private-secret/);
    assert.ok(await panel.locator('tbody tr td:nth-child(5)').allTextContents().then(values => values.some(value => /\d+ ms/.test(value))));
    await toolbar.locator('[data-debug-panel="errors"]').click();
    assert.match(await panel.innerText(), /console\.warn/);
    assert.match(await panel.innerText(), /console\.error/);
    assert.doesNotMatch(await panel.innerText(), /debug-private-secret/);
    await toolbar.locator('[data-debug-panel="cache"]').click();
    assert.match(await panel.innerText(), /304/);
    await toolbar.locator('[data-debug-panel="runtime"]').click();
    await panel.getByText(process.version, {exact: true}).waitFor();
    assert.match(await panel.innerText(), /JSON/);
    await toolbar.locator('.wcm-debug-close').click();
    await page.locator('#menu-button').click();
    await page.locator('#site-drawer [data-act="goto-help"]').click();
    await page.locator('.help-page').waitFor();
    await toolbar.locator('[data-debug-panel="route"]').click();
    await panel.getByText('/?view=help', {exact: true}).waitFor();
    for (const width of [320, 390, 1440]) {
      await page.setViewportSize({width, height: 900});
      for (const theme of ['light', 'dark']) {
        await page.evaluate(theme => {document.documentElement.dataset.theme = theme;}, theme);
        await toolbar.locator('[data-debug-panel="api"]').click();
        if (!(await panel.isVisible())) await toolbar.locator('[data-debug-panel="api"]').click();
        const rect = await toolbar.boundingBox();
        assert.ok(rect.x >= -1 && rect.x + rect.width <= width + 1 && Math.abs(rect.y + rect.height - 900) < 2, JSON.stringify(rect));
        assert.ok(rect.y >= 0);
        assert.equal(await toolbar.locator('.wcm-debug-bar').evaluate(el => getComputedStyle(el.parentElement).backgroundColor), theme === 'dark' ? 'rgb(24, 37, 50)' : 'rgb(255, 254, 250)');
        await toolbar.locator('.wcm-debug-close').click();
      }
    }
    await toolbar.locator('.wcm-debug-minimize').click();
    assert.equal(await toolbar.getAttribute('data-minimized'), 'true');
    assert.equal(await toolbar.locator('.wcm-debug-tabs').isVisible(), false);
    await toolbar.locator('.wcm-debug-minimize').click();
    await toolbar.locator('[data-debug-panel="route"]').click();
    await page.keyboard.press('Escape');
    assert.equal(await panel.isVisible(), false);
  }, undefined, {liveAssets: true, debugToolbar: true});
});

test('browser: ordinary application has no debug toolbar or diagnostics model', async () => {
  await session(async ({page, open}) => {
    await open();
    assert.equal(await page.locator('#wcm-debug').count(), 0);
    assert.equal(await page.evaluate(() => typeof Reflect.get(globalThis, '__wcmDevelopmentDiagnostics')), 'undefined');
  });
});
