import test from 'node:test';
import assert from 'node:assert/strict';
import {session} from './support.js';
import {requestJson} from '../helpers/server.js';

const bottlingFields = ['ageYears', 'abv', 'volumeMl', 'releaseYear', 'distillationYear', 'bottlingYear', 'limitedEditionCount'];

async function checkNegativeFields(form, fields) {
  for (const name of fields) {
    const field = form.locator(`[name="${name}"]`);
    const previous = await field.inputValue();
    await field.fill('-1');
    assert.equal(await field.evaluate(input => input.validity.rangeUnderflow), true, name);
    assert.equal(await form.evaluate(node => node.checkValidity()), false, name);
    await field.fill(previous);
  }
}

test('browser: negative numeric inputs prevent direct and guarded saves, optional fields and zero prices remain usable', async () => {
  await session(async ({page, base, open}) => {
    await page.setViewportSize({width: 390, height: 844});
    await open();
    await page.locator('[data-act="new"]').first().click();
    const form = page.locator('#bottling-form');
    await form.locator('[name="name"]').fill('Numeric validation');
    await checkNegativeFields(form, [...bottlingFields, 'firstVolumeMl']);
    const age = form.locator('[name="ageYears"]');
    await age.fill('-1');
    await form.locator('button[type="submit"]').click();
    assert.equal(await form.isVisible(), true);
    assert.equal((await requestJson(base, '/api/collection')).data.bottlings.length, 0);
    await page.keyboard.press('Escape');
    await page.locator('[data-choice="save"]').click();
    await page.locator('[data-choice="save"]').waitFor({state: 'detached'});
    assert.equal(await age.inputValue(), '-1');
    assert.equal((await requestJson(base, '/api/collection')).data.bottlings.length, 0);
    await age.fill('0');
    await form.locator('[name="abv"]').fill('46.25');
    await form.locator('[name="volumeMl"]').fill('700');
    await form.locator('button[type="submit"]').click();
    await page.locator('[data-act="edit-bottling"]').waitFor();
    await page.locator('[data-act="edit-bottling"]').click();
    await checkNegativeFields(form, bottlingFields);
    await form.locator('[data-act="close-modal"]').click();
    await form.waitFor({state: 'detached'});
    await page.locator('[data-act="edit-bottle"]').click();
    const bottle = page.locator('#bottle-form');
    await checkNegativeFields(bottle, ['volumeMl', 'purchasePrice']);
    await bottle.locator('[name="purchasePrice"]').fill('-1');
    await bottle.locator('button[type="submit"]').click();
    assert.equal(await bottle.isVisible(), true);
    assert.equal((await requestJson(base, '/api/collection')).data.bottlings[0].bottles[0].purchasePrice ?? null, null);
    await bottle.locator('[name="purchasePrice"]').fill('0');
    await bottle.locator('button[type="submit"]').click();
    await bottle.waitFor({state: 'detached'});
    const stored = (await requestJson(base, '/api/collection')).data.bottlings[0];
    assert.equal(stored.ageYears, 0);
    assert.equal(stored.abv, 46.25);
    assert.equal(stored.bottles[0].purchasePrice, 0);
  });
});

test('browser: negative geographical coordinates remain valid in the distillery form', async () => {
  await session(async ({page, open}) => {
    await open();
    await page.locator('[data-act="new"]').first().click();
    await page.locator('#bottling-form [data-act="add-distillery"]').click();
    const form = page.locator('#distillery-form');
    await form.locator('[name="name"]').fill('Southern hemisphere distillery');
    await form.locator('[name="latitude"]').fill('-45.25');
    await form.locator('[name="longitude"]').fill('-6.43');
    assert.equal(await form.evaluate(node => node.checkValidity()), true);
  });
});
