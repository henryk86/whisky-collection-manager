import test from 'node:test';
import assert from 'node:assert/strict';
import {requestJson} from '../helpers/server.js';
import {session} from './support.js';

test('browser: new bottlings expose and persist the optional subtitle on both creation paths', async () => {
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
      const subtitle = form.getByLabel('Zusatzbezeichnung (optional)', {exact: true});
      assert.equal(await subtitle.count(), 1);
      assert.equal(await subtitle.isVisible(), true);
      assert.equal(await subtitle.getAttribute('name'), 'subtitle');
      assert.equal(await subtitle.getAttribute('maxlength'), '180');
      assert.equal(await subtitle.getAttribute('required'), null);
      assert.equal(await subtitle.inputValue(), '');
      const name = `Subtitle creation ${index}`;
      const value = `Special release ${index}`;
      await form.locator('[name="name"]').fill(name);
      await subtitle.fill(value);
      await form.locator('button[type="submit"]').click();
      await page.locator('.detail-page-head .ds-heading-subtitle').filter({hasText: value}).waitFor();
      const saved = (await requestJson(base, '/api/collection')).data.bottlings.find(item => item.name === name);
      assert.equal(saved.subtitle, value);
      await page.locator('[data-act="edit-bottling"]').click();
      assert.equal(await form.locator('[name="subtitle"]').inputValue(), value);
      await form.locator('[data-act="close-modal"]').click();
    }
  });
});
