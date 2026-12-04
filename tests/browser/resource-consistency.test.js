import test from 'node:test';
import assert from 'node:assert/strict';
import {session} from './support.js';
import {requestJson} from '../helpers/server.js';

test('browser: stale release and bottle editors preserve drafts and reopen with current server data', async () => {
  await session(async ({page, base, open}) => {
    const created = await requestJson(base, '/api/bottlings', 'POST', {name: 'Conflict test', abv: 46, firstBottle: {inventoryNumber: '000301', comment: 'Original comment'}});
    assert.equal(created.status, 201);
    const {bottling, bottle} = created.data;
    await open();
    const card = page.locator(`.whisky-card[data-id="${bottling.id}"]`);
    await card.waitFor();
    assert.equal((await requestJson(base, `/api/bottlings/${bottling.id}`, 'PATCH', {name: 'Updated before navigation'})).status, 200);
    await card.click();
    await page.locator('.detail-page-head h2').filter({hasText: 'Updated before navigation'}).waitFor();
    const release = page.locator('#bottling-form');
    await page.locator('[data-act="edit-bottling"]').click();
    await release.waitFor();
    assert.match(await release.getAttribute('data-edit-revision'), /^"[a-f0-9]{64}"$/);
    assert.equal(await release.locator('[name="name"]').inputValue(), 'Updated before navigation', 'a newer detail invalidates the previously mounted full collection');
    await release.locator('[name="name"]').fill('Local draft name');
    assert.equal((await requestJson(base, `/api/bottlings/${bottling.id}`, 'PATCH', {name: 'Remote release name'})).status, 200);
    await release.locator('[type="submit"]').click();
    await release.locator('[data-edit-conflict]').waitFor({state: 'visible'});
    assert.equal(await release.locator('[name="name"]').inputValue(), 'Local draft name');
    assert.equal((await requestJson(base, `/api/bottlings/${bottling.id}`)).data.bottling.name, 'Remote release name');
    await release.locator('[data-act="close-modal"]').click();
    await page.locator('[data-choice="cancel"]').click();
    assert.equal(await release.locator('[name="name"]').inputValue(), 'Local draft name');
    await release.locator('[data-act="close-modal"]').click();
    await page.locator('[data-choice="discard"]').click();
    await release.waitFor({state: 'detached'});
    assert.equal((await requestJson(base, `/api/bottlings/${bottling.id}`)).data.bottling.name, 'Remote release name');
    await page.locator('[data-act="edit-bottling"]').click();
    await release.waitFor();
    assert.equal(await release.locator('[name="name"]').inputValue(), 'Remote release name');
    await release.locator('[data-act="close-modal"]').click();
    const physical = page.locator('#bottle-form');
    await page.locator(`#bottle-${bottle.id} [data-act="edit-bottle"]`).click();
    await physical.waitFor();
    assert.match(await physical.getAttribute('data-edit-revision'), /^"[a-f0-9]{64}"$/);
    await physical.locator('[name="comment"]').fill('Local bottle draft');
    assert.equal((await requestJson(base, `/api/bottles/${bottle.id}`, 'PATCH', {comment: 'Remote bottle comment'})).status, 200);
    await physical.locator('[type="submit"]').click();
    await physical.locator('[data-edit-conflict]').waitFor({state: 'visible'});
    assert.equal(await physical.locator('[name="comment"]').inputValue(), 'Local bottle draft');
    assert.equal((await requestJson(base, `/api/bottlings/${bottling.id}`)).data.bottling.bottles[0].comment, 'Remote bottle comment');
    await physical.locator('[data-act="close-modal"]').click();
    await page.locator('[data-choice="cancel"]').click();
    assert.equal(await physical.locator('[name="comment"]').inputValue(), 'Local bottle draft');
    await physical.locator('[data-act="close-modal"]').click();
    await page.locator('[data-choice="discard"]').click();
    await physical.waitFor({state: 'detached'});
    assert.equal((await requestJson(base, `/api/bottlings/${bottling.id}`)).data.bottling.bottles[0].comment, 'Remote bottle comment');
    await page.locator(`#bottle-${bottle.id} [data-act="edit-bottle"]`).click();
    await physical.waitFor();
    assert.equal(await physical.locator('[name="comment"]').inputValue(), 'Remote bottle comment');
  });
});

test('browser: a pending route cannot replace the optional sign-in form or its draft', async () => {
  await session(async ({page, open}) => {
    await open();
    // Hold one real HTTP response inside the browser, deliberately ignoring
    // the application's AbortSignal. No Playwright route is left half handled.
    await page.evaluate(() => {
      const original = window.fetch;
      let release;
      const hold = new Promise(resolve => {release = resolve;});
      const pending = {started: false, delivered: false, release};
      window.__authRouteTest = pending;
      window.fetch = async (url, options) => {
        if (String(url).endsWith('/api/collection/settings') && !pending.started) {
          pending.started = true;
          const response = await original(url, {...options, signal: undefined});
          const body = await response.text();
          await hold;
          const result = new Response(body, {status: response.status, headers: response.headers});
          pending.delivered = true;
          return result;
        }
        return original(url, options);
      };
    });
    try {
      await page.locator('header [data-act="toggle-menu"]').click();
      await page.locator('#site-drawer [data-act="goto-settings-menu"]').click();
      await page.waitForFunction(() => window.__authRouteTest.started);
      assert.equal(await page.locator('#app > main[inert]').count(), 1);
      await page.locator('header [data-act="toggle-menu"]').click();
      await page.locator('#site-drawer [data-act="auth-open-login"]').click();
      const auth = page.locator('#auth-login-form');
      await auth.waitFor();
      await auth.locator('#username').fill('Unsaved account');
      await page.evaluate(() => window.__authRouteTest.release());
      await page.waitForFunction(() => window.__authRouteTest.delivered);
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      assert.equal(await auth.locator('#username').inputValue(), 'Unsaved account');
      await auth.locator('[data-act="auth-cancel"]').click();
      await page.locator('.settings-page').waitFor();
      assert.equal(await auth.count(), 0);
    } finally {await page.evaluate(() => window.__authRouteTest.release());}
  });
});

test('browser: field review preserves the local draft and incorporates independent remote changes', async () => {
  await session(async ({page, base, open}) => {
    const created = await requestJson(base, '/api/bottlings', 'POST', {name: 'Conflict merge', abv: 46, firstBottle: {inventoryNumber: '000302'}});
    assert.equal(created.status, 201);
    const {bottling} = created.data;
    await open();
    const card = page.locator(`.whisky-card[data-id="${bottling.id}"]`);
    await card.click();
    await page.locator('[data-act="edit-bottling"]').click();
    const form = page.locator('#bottling-form');
    await form.locator('[name="name"]').fill('Local name');
    await form.locator('[name="subtitle"]').fill('Local subtitle');
    assert.equal((await requestJson(base, `/api/bottlings/${bottling.id}`, 'PATCH', {name: 'Remote name', abv: 48})).status, 200);
    await form.locator('[type="submit"]').click();
    await form.locator('[data-edit-resolution]').waitFor();
    await form.locator('[data-edit-choice="name"]').selectOption('draft');
    await form.locator('[data-apply-edit-resolution]').click();
    assert.equal(await form.locator('[name="name"]').inputValue(), 'Local name');
    assert.equal(await form.locator('[name="subtitle"]').inputValue(), 'Local subtitle');
    assert.equal(await form.locator('[name="abv"]').inputValue(), '48');
    assert.equal((await requestJson(base, `/api/bottlings/${bottling.id}`)).data.bottling.name, 'Remote name', 'review itself does not write');
    await form.locator('[type="submit"]').click();
    await form.waitFor({state: 'detached'});
    const record = (await requestJson(base, `/api/bottlings/${bottling.id}`)).data.bottling;
    assert.equal(record.name, 'Local name');
    assert.equal(record.subtitle, 'Local subtitle');
    assert.equal(record.abv, 48);
  });
});
