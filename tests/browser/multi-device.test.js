import test from 'node:test';
import assert from 'node:assert/strict';
import {session, domOnly} from './support.js';
import {accounts, json, warehouseFixture} from '../helpers/quality-fixtures.js';

// Native CI uses two authenticated accounts and separate cookie stores. The
// local DOM bridge does not carry session cookies, so it tests the same UI
// races anonymously; the API integration test covers authenticated conflicts.
test('browser: two independent devices protect pending delete and relocation confirmations', async () => {
  await session(async ({page, peer, base, open, initialPassword}) => {
    const other = await peer();
    const login = domOnly ? null : await accounts(base, initialPassword);
    const call = (url, method, body) => json(base, url, method, body, login ? {Cookie: login.admin} : {});
    const created = await call('/api/bottlings', 'POST', {name: 'Shared device release', firstBottle: {inventoryNumber: 'DEVICE-1', comment: 'Original'}});
    assert.equal(created.status, 201);
    const {bottling, bottle} = created.data;
    const {room, cabinet, shelves} = await warehouseFixture(call);
    if (login) {
      for (const [device, cookie] of [[page, login.admin], [other.page, login.collector]]) {
        const [name, value] = cookie.split('=');
        await device.context().addCookies([{name, value, url: base, httpOnly: true, sameSite: 'Strict'}]);
      }
      assert.notEqual((await page.context().cookies(base))[0].value, (await other.page.context().cookies(base))[0].value);
    }
    await open();
    await other.open();
    for (const device of [page, other.page]) {
      await device.locator(`.whisky-card[data-id="${bottling.id}"]`).click();
      await device.locator(`#bottle-${bottle.id}`).waitFor();
    }
    const aBottle = page.locator(`#bottle-${bottle.id}`);
    const bBottle = other.page.locator(`#bottle-${bottle.id}`);
    await aBottle.locator('[data-act="delete-bottle"]').click();
    await page.locator('[data-act="confirm-action"]').waitFor();
    await bBottle.locator('[data-act="edit-bottle"]').click();
    const edit = other.page.locator('#bottle-form');
    await edit.locator('[name="comment"]').fill('Saved from other device');
    await edit.locator('[type="submit"]').click();
    await edit.waitFor({state: 'detached'});
    const deleteResponse = page.waitForResponse(response => response.request().method() === 'DELETE' && response.url().endsWith(`/api/bottles/${bottle.id}`));
    await page.locator('[data-act="confirm-action"]').click();
    assert.equal((await deleteResponse).status(), 412);
    assert.equal((await call(`/api/bottlings/${bottling.id}`)).data.bottling.bottles[0].comment, 'Saved from other device');
    await page.locator('[data-act="close-modal"]').last().click();
    // Both clients select from the same initial warehouse projection.
    for (const device of [page, other.page]) {
      await device.locator(`#bottle-${bottle.id} [data-act="warehouse-assign"]`).click();
      const form = device.locator('#warehouse-form');
      await form.waitFor();
      await form.locator('[data-assignment-room]').selectOption(room.id);
      await form.locator('[data-assignment-furniture]').selectOption(cabinet.id);
      await form.locator('[data-assignment-shelf]').selectOption(device === page ? shelves[0].id : shelves[1].id);
    }
    const formB = other.page.locator('#warehouse-form');
    await formB.locator('[type="submit"]').click();
    await formB.waitFor({state: 'detached'});
    const assignResponse = page.waitForResponse(response => response.request().method() === 'PUT' && response.url().endsWith(`/api/warehouse/bottles/${bottle.id}`));
    const formA = page.locator('#warehouse-form');
    await formA.locator('[type="submit"]').click();
    assert.equal((await assignResponse).status(), 412);
    await formA.waitFor({state: 'visible'});
    assert.equal(await formA.locator('[data-assignment-shelf]').inputValue(), shelves[0].id, 'draft must not be discarded');
    assert.equal((await call('/api/warehouse')).data.assignments[bottle.id], shelves[1].id);
    // Reopen from the server and verify both devices observe the committed state.
    for (const device of [page, other.page]) {
      if (device === page) {
        await formA.locator('[data-act="close-modal"]').click();
        await page.locator('[data-choice="cancel"]').click();
        assert.equal(await formA.locator('[data-assignment-shelf]').inputValue(), shelves[0].id, 'continuing must preserve the conflicting draft');
        await formA.locator('[data-act="close-modal"]').click();
        await page.locator('[data-choice="discard"]').click();
        await formA.waitFor({state: 'detached'});
        assert.equal((await call('/api/warehouse')).data.assignments[bottle.id], shelves[1].id, 'discard must preserve the other device assignment');
      }
      await device.locator('header [data-act="toggle-menu"]').click();
      await device.locator('#site-drawer [data-act="goto-home"]').click();
      await device.locator(`.whisky-card[data-id="${bottling.id}"]`).click();
      await device.locator(`#bottle-${bottle.id} [data-act="warehouse-assign"]`).click();
      await device.locator('#warehouse-form .warehouse-assignment-current').getByText(/Destination/).waitFor();
    }
    if (login) {
      await other.page.locator('#warehouse-form [data-act="close-modal"]').click();
      await other.page.locator('header [data-act="toggle-menu"]').click();
      await other.page.locator('#site-drawer [data-act="auth-logout"]').click();
      await other.page.locator('#auth-login-form').waitFor();
      assert.equal((await page.context().request.get(base + '/api/warehouse')).status(), 200);
      assert.equal((await other.page.context().request.get(base + '/api/warehouse')).status(), 401);
    }
  });
});
