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
