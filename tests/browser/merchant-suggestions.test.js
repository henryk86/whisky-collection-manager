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
    const suggestions = form.locator('[data-input-suggestions]');
    await suggestions.waitFor();
    assert.equal(await suggestions.locator('option[value="Previous Shop"]').count(), 1);
    await suggestions.selectOption('Previous Shop');
    assert.equal(await input.inputValue(), 'Previous Shop');
    assert.equal(await suggestions.inputValue(), '', 'The selection control is not a second form value');
    await input.fill('New independent seller');
    assert.equal(await input.inputValue(), 'New independent seller');
    await form.locator('button[type="submit"]').click();
    await form.waitFor({state: 'detached'});
    const latest = await requestJson(base, `/api/bottlings/${target.data.bottling.id}`);
    assert.equal(latest.data.bottling.bottles[0].merchant, 'New independent seller');
  });
});
