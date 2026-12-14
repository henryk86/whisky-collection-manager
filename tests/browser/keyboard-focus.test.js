import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {session, seed} from './support.js';
import {requestJson as api} from '../helpers/server.js';
import {warehouseFixture} from '../helpers/quality-fixtures.js';

// A real keyboard event must reach a visible control; never dispatch synthetic
// click/change events to demonstrate that a keyboard path works.
async function focused(locator) {
  assert.equal(await locator.evaluate(el => document.activeElement === el), true);
}

const image = `data:image/png;base64,${fs.readFileSync(new URL('../fixtures/photo-import-reference.png', import.meta.url)).toString('base64')}`;

test('browser: keyboard collection picker selection, Escape and focus leaving a disclosure', async () => {
  await session(async ({page, open, base}) => {
    const {bottling} = await seed(base);
    const sites = (await api(base, '/api/collection')).data.distilleries;
    assert.equal((await api(base, `/api/bottlings/${bottling.id}`, 'PATCH', {distilleryIds: [sites[0].id]})).status, 200);
    await open();
    const toggle = page.locator('[data-act="toggle-collection-filters"]');
    await toggle.press('Enter');
    const trigger = page.locator('#filter-distillery');
    const picker = trigger.locator('..');
    for (const width of [1366, 390]) {
      await page.setViewportSize({width, height: 900});
      await trigger.press('Enter');
      assert.equal(await picker.evaluate(el => el.open), true);
      await trigger.press('Tab');
      const checkbox = picker.locator('input[type="checkbox"]:focus');
      await checkbox.waitFor();
      const before = await checkbox.isChecked();
      await page.keyboard.press('Space');
      assert.equal(await checkbox.isChecked(), !before);
      await page.keyboard.press('Escape');
      assert.equal(await picker.evaluate(el => el.open), false);
      await focused(trigger);
      await trigger.press('Enter');
      await page.locator('#filter-completion').focus();
      assert.equal(await picker.evaluate(el => el.open), false, 'focus leaving the picker closes it');
    }
  });
});

test('browser: keyboard modal focus stays in the dialog and returns through nested planner help', async () => {
  await session(async ({page, open}) => {
    await open({query: '?view=tastings'});
    const opener = page.locator('.tasting-flight-home [data-act="flight-plan-new"]');
    await opener.press('Enter');
    const dialog = page.locator('#modal-root [role="dialog"]');
    const form = dialog.locator('.flight-plan-form');
    await form.waitFor();
    assert.equal(await dialog.evaluate(el => el.contains(document.activeElement)), true);
    // Cycle through all enabled controls twice, in both directions. The real
    // inert background must not receive focus, including across nested dialogs.
    const count = await dialog.locator('button:visible:enabled, input:visible:enabled, select:visible:enabled, textarea:visible:enabled, summary:visible, a[href]:visible').count();
    assert.ok(count > 3);
    for (const key of ['Tab', 'Shift+Tab']) for (let i = 0; i < count + 2; i++) {
      await page.keyboard.press(key);
      assert.equal(await dialog.evaluate(el => el.contains(document.activeElement)), true, `${key} left dialog at step ${i}`);
    }
    const help = dialog.locator('[data-act="flight-plan-help"]');
    await help.press('Enter');
    await dialog.locator('.flight-plan-help').waitFor();
    assert.equal(await dialog.evaluate(el => el.contains(document.activeElement)), true);
    await page.keyboard.press('Escape');
    await form.waitFor();
    await focused(help);
    await page.keyboard.press('Escape');
    await dialog.waitFor({state: 'detached'});
    await focused(opener);
  });
});

test('browser: photo and flight ordering work without dragging, and photo editor restores focus', async () => {
  await session(async ({page, open, base}) => {
    const {bottling, bottle} = await seed(base);
    const photoIds = [];
    for (let i = 0; i < 2; i++) {
      const photo = await api(base, `/api/bottles/${bottle.id}/photos`, 'POST', {image});
      assert.equal(photo.status, 201);
      photoIds.push(photo.data.id);
    }
    await open({query: `?bottling=${bottling.id}`});
    const tiles = page.locator(`[data-photo-list="${bottle.id}"] [data-photo-tile]`);
    await tiles.last().locator('[data-act="move-photo"][data-dir="-1"]').press('Enter');
    await page.waitForFunction(id => document.querySelector('[data-photo-tile]')?.dataset.photoId === id, photoIds[1]);
    const stored = (await api(base, `/api/bottlings/${bottling.id}`)).data.bottling.bottles[0].photos;
    assert.deepEqual(stored.map(photo => photo.id), [...photoIds].reverse());
    const pen = tiles.first().locator('[data-act="photo-editor-open"]');
    await pen.press('Enter');
    await page.waitForFunction(() => document.querySelector('[data-photo-slider="exposure"]')?.disabled === false);
    const cutout = page.locator('[data-photo-editor-tab="cutout"]');
    const adjustments = page.locator('[data-photo-editor-tab="adjustments"]');
    await cutout.focus();
    await page.keyboard.press('End');
    await focused(adjustments);
    assert.equal(await adjustments.getAttribute('aria-selected'), 'true');
    await page.keyboard.press('Home');
    await focused(cutout);
    await page.keyboard.press('Escape');
    await page.locator('#modal-root [role="dialog"]').waitFor({state: 'detached'});
    await focused(pen);

    const tastingIds = [];
    for (const title of ['First glass', 'Second glass']) {
      const tasting = await api(base, `/api/bottlings/${bottling.id}/tastings`, 'POST', {title, tastedOn: '2026-11-16', rating: 85});
      assert.equal(tasting.status, 201);
      tastingIds.push(tasting.data.id);
    }
    const flight = (await api(base, '/api/tasting-flights', 'POST', {name: 'Keyboard flight', date: '2026-11-16'})).data;
    assert.equal((await api(base, `/api/tasting-flights/${flight.id}/tastings`, 'PUT', {tastingIds})).status, 200);
    await open({query: `?view=tasting-flight&flight=${flight.id}`});
    await page.locator('[data-act="tasting-flight-move"][data-index="1"][data-direction="-1"]').press('Space');
    await page.waitForFunction(id => document.querySelector('.tasting-flight-member')?.dataset.tastingId === id, tastingIds[1]);
    const result = (await api(base, '/api/collection')).data.tastingFlights.find(item => item.id === flight.id);
    assert.deepEqual(result.tastingIds, [...tastingIds].reverse());
  });
});

test('browser: warehouse assignment uses keyboard controls and restores focus on Escape', async () => {
  await session(async ({page, open, base}) => {
    const {bottling, bottle} = await seed(base);
    const {room, cabinet, shelves} = await warehouseFixture((url, method, body) => api(base, url, method, body));
    await open({query: `?bottling=${bottling.id}`});
    const assign = page.locator(`[data-act="warehouse-assign"][data-id="${bottle.id}"]`);
    await assign.press('Enter');
    const form = page.locator('#warehouse-form');
    await form.waitFor();
    const roomSelect = form.locator('[data-assignment-room]');
    const furnitureSelect = form.locator('[data-assignment-furniture]');
    const shelfSelect = form.locator('[data-assignment-shelf]');
    // Select the populated options through the actual native select controls.
    await roomSelect.selectOption(room.id);
    await furnitureSelect.selectOption(cabinet.id);
    await shelfSelect.selectOption(shelves[1].id);
    await form.locator('[type="submit"]').press('Enter');
    await form.waitFor({state: 'detached'});
    assert.equal((await api(base, '/api/warehouse')).data.assignments[bottle.id], shelves[1].id);
    await assign.press('Enter');
    await form.waitFor();
    await page.keyboard.press('Escape');
    await form.waitFor({state: 'detached'});
    await focused(assign);
  });
});
