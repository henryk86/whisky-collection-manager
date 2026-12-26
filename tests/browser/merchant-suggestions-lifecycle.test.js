import test from 'node:test';
import assert from 'node:assert/strict';
import {browserEngine, session} from './support.js';
import {requestJson} from '../helpers/server.js';
/**
 * Counts real document pointer listeners through Chromium's debugger protocol.
 * This catches closures that retain removed form trees after modal dismissal.
 *
 * @param {import('playwright-core').CDPSession} cdp Chromium inspector session.
 * @return {Promise<number>} Active document pointerdown listener count.
 */
async function documentPointerdownListeners(cdp) {
  const {result: {objectId}} = await cdp.send('Runtime.evaluate', {expression: 'document'});
  assert.ok(objectId);
  try {
    const {listeners} = await cdp.send('DOMDebugger.getEventListeners', {objectId});
    return listeners.filter(listener => listener.type === 'pointerdown').length;
  } finally {
    await cdp.send('Runtime.releaseObject', {objectId});
  }
}

test('browser: merchant dialog cycles keep one document outside-click listener', {skip: browserEngine !== 'chromium'}, async () => {
  await session(async ({page, base, open}) => {
    const created = await requestJson(base, '/api/bottlings', 'POST', {
      name: 'Merchant cycle source', firstBottle: {inventoryNumber: 'M-CYCLE', merchant: 'Cycle Shop'},
    });
    assert.equal(created.status, 201);
    await open({query: `?bottling=${created.data.bottling.id}`});
    const cdp = await page.context().newCDPSession(page);
    const initial = await documentPointerdownListeners(cdp);
    for (let i = 0; i < 20; i++) {
      await page.locator(`#bottle-${created.data.bottle.id} [data-act="edit-bottle"]`).click();
      const form = page.locator('#bottle-form');
      const combo = form.locator('[data-input-suggestions]');
      await combo.locator('[data-combo-toggle]').click();
      assert.equal(await combo.locator('input').getAttribute('aria-expanded'), 'true');
      await form.dispatchEvent('pointerdown');
      assert.equal(await combo.locator('input').getAttribute('aria-expanded'), 'false', 'Document outside click closes without focus change');
      assert.equal(await documentPointerdownListeners(cdp), initial + 1, `Dialog cycle ${i + 1} installed an extra document listener`);
      await form.locator('[data-act="close-modal"]').click();
      await form.waitFor({state: 'detached'});
      assert.equal(await documentPointerdownListeners(cdp), initial + 1, `Dialog cycle ${i + 1} retained a listener`);
    }
    await cdp.detach();
  });
});

test('browser: capture profile switching does not accumulate merchant document listeners', {skip: browserEngine !== 'chromium'}, async () => {
  await session(async ({page, base, open}) => {
    const created = await requestJson(base, '/api/bottlings', 'POST', {
      name: 'Capture merchant cycle source', firstBottle: {inventoryNumber: 'CM-CYCLE', merchant: 'Cycle Shop'},
    });
    assert.equal(created.status, 201);
    await open({query: '?view=quick-capture'});
    await page.locator('[data-act="quick-capture-profile-manage"]').click();
    await page.locator('[data-act="quick-capture-profile-new"]').click();
    await page.locator('#quick-capture-profile-form').waitFor();
    await page.locator('[name="captureNewField"]').selectOption('merchant');
    await page.locator('[data-act="quick-capture-field-add"]').click();
    await page.locator('[name="profileName"]').fill('Capture merchant cycle profile');
    await page.locator('#quick-capture-profile-form button[type="submit"]').click();
    const form = page.locator('#quick-capture-entry-form');
    await form.waitFor();
    const cdp = await page.context().newCDPSession(page);
    const initial = await documentPointerdownListeners(cdp);
    for (let i = 0; i < 20; i++) {
      const combo = form.locator('[data-input-suggestions]');
      await combo.locator('[data-combo-toggle]').click();
      assert.equal(await combo.locator('input').getAttribute('aria-expanded'), 'true');
      await form.dispatchEvent('pointerdown');
      assert.equal(await combo.locator('input').getAttribute('aria-expanded'), 'false', 'Document outside click closes without focus change');
      await page.locator('[name="captureProfileId"]').selectOption('standard');
      await form.waitFor({state: 'detached'});
      assert.equal(await documentPointerdownListeners(cdp), initial, `Capture reset ${i + 1} retained a listener`);
      await page.locator('[name="captureProfileId"]').selectOption({label: 'Capture merchant cycle profile'});
      await form.waitFor();
      assert.equal(await documentPointerdownListeners(cdp), initial, `Capture rerender ${i + 1} installed a new listener`);
    }
    await cdp.detach();
  });
});
