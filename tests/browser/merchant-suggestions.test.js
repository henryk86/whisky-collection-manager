import test from 'node:test';
import assert from 'node:assert/strict';
import {session} from './support.js';
import {requestJson} from '../helpers/server.js';

test('browser: merchant is editable and existing merchants can be selected', async () => {
  await session(async ({page, base, open}) => {
    const source = await requestJson(base, '/api/bottlings', 'POST', {
      name: 'Merchant source', firstBottle: {inventoryNumber: 'M00001', merchant: 'Previous Shop'},
    });
    assert.equal(source.status, 201);
    const target = await requestJson(base, '/api/bottlings', 'POST', {
      name: 'Merchant target', firstBottle: {inventoryNumber: 'M00002'},
    });
    assert.equal(target.status, 201);
    await open({query: `?bottling=${target.data.bottling.id}`});
    await page.locator(`#bottle-${target.data.bottle.id} [data-act="edit-bottle"]`).click();
    const form = page.locator('#bottle-form');
    const input = form.locator('input[name="merchant"]');
    const combo = form.locator('[data-input-suggestions]');
    await combo.waitFor();
    assert.equal(await input.getAttribute('autocomplete'), 'off');
    assert.equal(await combo.locator('input').count(), 1, 'Only one editable input');
    assert.equal(await combo.locator('select').count(), 0, 'No second selection field');
    await combo.locator('[data-combo-toggle]').click();
    await combo.locator('button[data-combo-value="Previous Shop"]').click();
    assert.equal(await input.inputValue(), 'Previous Shop');
    await input.fill('Prev');
    assert.equal(await combo.locator('button[data-combo-value="Previous Shop"]').isVisible(), true);
    await input.fill('Unknown');
    assert.equal(await combo.locator('button[data-combo-value="Previous Shop"]').isVisible(), false);
    await input.fill('New independent seller');
    assert.equal(await input.inputValue(), 'New independent seller');
    await form.locator('button[type="submit"]').click();
    await form.waitFor({state: 'detached'});
    const latest = await requestJson(base, `/api/bottlings/${target.data.bottling.id}`);
    assert.equal(latest.data.bottling.bottles[0].merchant, 'New independent seller');
  });
});

test('browser: quick capture uses the shared merchant combobox without browser autofill', async () => {
  await session(async ({page, base, open}) => {
    const source = await requestJson(base, '/api/bottlings', 'POST', {
      name: 'Capture merchant source', firstBottle: {inventoryNumber: 'CM0001', merchant: 'Capture Shop'},
    });
    assert.equal(source.status, 201);
    await open({query: '?view=quick-capture'});
    await page.locator('[data-act="quick-capture-profile-manage"]').click();
    await page.locator('[data-act="quick-capture-profile-new"]').click();
    await page.locator('#quick-capture-profile-form').waitFor();
    await page.locator('[name="captureNewField"]').selectOption('merchant');
    await page.locator('[data-act="quick-capture-field-add"]').click();
    await page.locator('[name="profileName"]').fill('Capture merchant profile');
    await page.locator('#quick-capture-profile-form button[type="submit"]').click();
    const form = page.locator('#quick-capture-entry-form');
    await form.waitFor();
    const input = form.locator('input[name="entry-merchant"]');
    const combo = form.locator('[data-input-suggestions]');
    assert.equal(await combo.locator('input').count(), 1);
    assert.equal(await combo.locator('select').count(), 0);
    assert.equal(await input.getAttribute('autocomplete'), 'off');
    await combo.locator('[data-combo-toggle]').click();
    await combo.locator('button[data-combo-value="Capture Shop"]').click();
    assert.equal(await input.inputValue(), 'Capture Shop');
    await input.fill('New capture shop');
    assert.equal(await input.inputValue(), 'New capture shop');
    await form.locator('input[name="entry-name"]').fill('Capture merchant bottle');
    await form.locator('button[type="submit"]').click();
    await page.getByText('In diesem Durchgang erfasst: 1').waitFor();
    const saved = await requestJson(base, '/api/collection');
    assert.equal(saved.data.bottlings.find(item => item.name === 'Capture merchant bottle')?.bottles[0]?.merchant, 'New capture shop');
  });
});
