import test from 'node:test';
import assert from 'node:assert/strict';
import {requestJson} from '../helpers/server.js';
import {session} from './support.js';

test('browser: create and edit independent three-state properties on desktop and mobile', async () => {
  await session(async ({page, open, base}) => {
    await open();
    for (const [index, width] of [1366, 390].entries()) {
      await page.setViewportSize({width, height: 900});
      await page.locator('header [data-act="new"]').click();
      if (index) {
        await page.locator('#new-bottle-choice-form').waitFor();
        await page.locator('[data-act="new-bottling-direct"]').click();
      }
      const form = page.locator('#bottling-form');
      await form.waitFor({state: 'visible'});
      const values = {coloured: 'false', chillFiltered: 'true', caskStrength: 'false', singleCask: 'true'};
      const name = `Property creation ${index}`;
      await form.locator('[name="name"]').fill(name);
      for (const [key, value] of Object.entries(values)) await form.locator(`[name="${key}"]`).selectOption(value);
      await form.locator('button[type="submit"]').click();
      await page.locator('[data-act="edit-bottling"]').waitFor();
      const saved = (await requestJson(base, '/api/collection')).data.bottlings.find(item => item.name === name);
      for (const [key, value] of Object.entries(values)) assert.equal(saved[key], value === 'true');
      await page.locator('[data-act="edit-bottling"]').click();
      for (const [key, value] of Object.entries(values)) assert.equal(await form.locator(`[name="${key}"]`).inputValue(), value);
      await form.locator('[name="coloured"]').selectOption('');
      await form.locator('button[type="submit"]').click();
      await form.waitFor({state: 'hidden'});
      const edited = (await requestJson(base, '/api/collection')).data.bottlings.find(item => item.name === name);
      assert.equal(edited.coloured, null);
      assert.equal(edited.singleCask, true);
    }
  });
});
