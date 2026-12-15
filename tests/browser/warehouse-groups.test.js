import test from 'node:test';
import assert from 'node:assert/strict';
import {requestJson} from '../helpers/server.js';
import {session, domOnly, enableSoftwareWebGL} from './support.js';

enableSoftwareWebGL();

test('browser: group creation and assignment in furniture manager; isolate and restore a group in the 3D plan', async () => {
  await session(async ({base, page, open}) => {
    const room = (await requestJson(base, '/api/warehouse/rooms', 'POST', {name: 'Group room', width: 6, height: 5})).data;
    const racks = [];
    for (const [name, x] of [['Regal A', .2], ['Regal B', 1.5], ['Regal C', 3]]) {
      const created = await requestJson(base, `/api/warehouse/rooms/${room.id}/furniture`, 'POST', {name, type: 'regal', x, y: .2, width: 1, depth: .5, rotation: 0});
      assert.equal(created.status, 201); racks.push(created.data);
    }
    await open();
    await page.locator('header [data-act="toggle-menu"]').click();
    await page.locator('#site-drawer [data-act="goto-warehouse"]').click();
    await page.locator('.warehouse-tabs [data-section="shelves"]').click();
    await page.locator('[data-act="warehouse-furniture-bulk"]').click();
    const manager = page.locator('#modal-root .warehouse-furniture-bulk-manager');
    const form = page.locator('#modal-root #warehouse-form');
    await manager.locator(`.warehouse-bulk-pick[data-id="${racks[0].id}"]`).click();
    await manager.locator('[data-act="warehouse-group-new"]').click();
    await form.locator('[name="name"]').fill('Regalwand');
    assert.equal(await form.locator(`[name="furnitureIds"][value="${racks[0].id}"]`).isChecked(), true);
    await form.locator('[type="submit"]').click();
    await manager.locator('.warehouse-group-summary').getByText('Regalwand', {exact: true}).waitFor();
    const snapshot = (await requestJson(base, '/api/warehouse')).data.rooms[0];
    const group = snapshot.groups[0];
    await manager.locator('[data-act="warehouse-bulk-clear"]').click();
    await manager.locator(`.warehouse-bulk-pick[data-id="${racks[1].id}"]`).click();
    await manager.locator('[data-act="warehouse-group-assign"]').click();
    await form.locator('[name="groupId"]').selectOption(group.id);
    await form.locator('[type="submit"]').click();
    await manager.locator('.warehouse-group .warehouse-bulk-pick').nth(1).waitFor();
    await page.locator('#modal-root .dialog-head [data-act="close-modal"]').click();
    // Inspect the actual camera used by Three.js, not just the pressed state of
    // the toolbar. DOM-only runs cannot mount WebGL and still test the controls.
    if (!domOnly) await page.evaluate(async () => {
      const THREE = await import('three');
      const original = THREE.OrthographicCamera.prototype.updateMatrixWorld;
      THREE.OrthographicCamera.prototype.updateMatrixWorld = function(...args) {
        original.apply(this, args);
        window.__warehouseGroupCameraDirection = new THREE.Vector3(0, 0, 1).applyQuaternion(this.quaternion).toArray();
      };
    });
    const assertDirection = async direction => {
      if (domOnly) return;
      const length = Math.hypot(...direction);
      await page.waitForFunction(expected => {
        const actual = window.__warehouseGroupCameraDirection;
        return actual?.every((value, i) => Math.abs(value - expected[i]) < 0.001);
      }, direction.map(value => value / length));
    };
    await page.locator('.warehouse-tabs [data-section="rooms"]').click();
    const groupSection = page.locator('.warehouse-group');
    const eye = groupSection.locator('[data-act="warehouse-group-visibility"]');
    const focus = groupSection.locator('[data-act="warehouse-group-focus"]');
    const banner = page.locator('.warehouse-group-focus-banner');
    const hidden = page.locator('.warehouse-bulk-item.is-hidden');
    await eye.waitFor();
    await groupSection.locator('summary').click();
    assert.equal(await groupSection.locator('.warehouse-bulk-item').first().isVisible(), false);
    await eye.click();
    assert.equal(await hidden.count(), 2);
    assert.equal(await eye.getAttribute('aria-pressed'), 'false');
    await eye.click();
    assert.equal(await hidden.count(), 0);
    await groupSection.locator('summary').click();
    await groupSection.locator('.warehouse-bulk-visibility').first().click();
    assert.equal(await eye.getAttribute('aria-pressed'), 'mixed');
    const previouslyHidden = await hidden.first().getAttribute('data-reconcile-key');
    await page.locator('#warehouse-plan-zoom').selectOption('150');
    const canvas = page.locator('.warehouse-three-canvas');
    if (!domOnly) await canvas.waitFor({state: 'visible'});
    await assertDirection([-1, .85, -1]);
    await focus.click();
    assert.equal(await focus.getAttribute('aria-pressed'), 'true');
    assert.equal(await banner.isVisible(), true);
    assert.equal(await hidden.count(), 1);
    if (await canvas.count()) assert.equal(await canvas.getAttribute('data-hidden-furniture'), racks[2].id);
    await assertDirection([0, 0, 1]);
    for (const [corner, x, z] of [['nw', -1, -1], ['ne', 1, -1], ['se', 1, 1], ['sw', -1, 1]]) {
      const button = page.locator(`[data-act="warehouse-camera"][data-corner="${corner}"]`);
      await button.click();
      assert.equal(await button.getAttribute('aria-pressed'), 'true');
      assert.equal(await focus.getAttribute('aria-pressed'), 'true');
      assert.equal(await banner.isVisible(), true);
      assert.equal(await hidden.count(), 1);
      await assertDirection([x, .85, z]);
      if (!domOnly) assert.equal(await canvas.getAttribute('data-hidden-furniture'), racks[2].id);
    }
    await page.setViewportSize({width: 390, height: 844});
    await page.locator('#warehouse-plan-corner').selectOption('ne');
    assert.equal(await page.locator('#warehouse-plan-corner').inputValue(), 'ne');
    assert.equal(await banner.isVisible(), true);
    assert.equal(await hidden.count(), 1);
    await assertDirection([1, .85, -1]);
    await page.setViewportSize({width: 1366, height: 900});
    await banner.locator('[data-act="warehouse-group-focus-end"]').click();
    assert.equal(await banner.isVisible(), false);
    assert.equal(await page.locator('#warehouse-plan-zoom').inputValue(), '150');
    assert.equal(await hidden.first().getAttribute('data-reconcile-key'), previouslyHidden);
    if (await canvas.count()) assert.equal(await canvas.getAttribute('data-hidden-furniture'), racks[0].id);
    assert.equal(await page.locator('[data-act="warehouse-camera"][data-corner="nw"]').getAttribute('aria-pressed'), 'true');
    await assertDirection([-1, .85, -1]);
    await focus.click();
    await assertDirection([0, 0, 1]);
    await page.locator('[data-act="warehouse-plan-mode"][data-mode="2d"]').click();
    await page.locator('.warehouse-floor').waitFor();
    await page.locator('[data-act="warehouse-plan-mode"][data-mode="3d"]').click();
    await eye.waitFor();
    assert.equal(await focus.getAttribute('aria-pressed'), 'false');
    assert.equal(await eye.getAttribute('aria-pressed'), 'mixed');
  });
});
