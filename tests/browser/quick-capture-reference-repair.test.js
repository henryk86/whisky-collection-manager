import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {session} from './support.js';

const id = '11111111-1111-4111-8111-111111111111';
const field = (key, value) => ({key, required: false, remember: false, fixed: true, defaultValue: value});

test('browser: stale fixed category, distillery and shelf defaults remain visible and repairable, never silently applied', async () => {
  await session(async ({page, open, dir, base}) => {
    const sidecar = path.join(dir, 'data/capture-profiles.json');
    const original = {id, name: 'Old references', target: 'sample', queuePhotos: false,
      fields: [
        {key: 'name', required: true, remember: false, defaultValue: ''},
        field('whiskyType', 'custom_missing'),
        field('distilleryId', 'deleted-distillery'),
        field('shelfId', 'deleted-shelf'),
      ]};
    fs.writeFileSync(sidecar, JSON.stringify({schemaVersion: 1, profilesByUser: {guest: [original]}}));
    await open({query: '?view=quick-capture'});
    await page.locator('[name="captureProfileId"]').waitFor();
    assert.equal((await (await fetch(base + '/api/quick-capture/profiles')).json()).invalidReferences[0].fields.length, 3);
    await page.locator('[name="captureProfileId"]').selectOption(id);
    await page.getByText('Vorgabe fehlt', {exact: false}).first().waitFor();
    assert.equal(await page.locator('#quick-capture-entry-form').count(), 0, 'unresolved fixed values cannot be submitted');
    await page.locator('[data-act="quick-capture-profile-manage"]').click();
    await page.locator('[data-act="quick-capture-profile-edit-one"]').click();
    await page.locator('#quick-capture-profile-form').waitFor();
    for (const [key, value] of [['whiskyType', 'custom_missing'], ['distilleryId', 'deleted-distillery'], ['shelfId', 'deleted-shelf']]) {
      const control = page.locator(`[name="profile-default-${key}"]`);
      assert.equal(await control.inputValue(), value, `${key} keeps the original unresolvable value`);
      assert.equal(await control.getAttribute('aria-invalid'), 'true', `${key} has an accessible field error`);
    }
    for (const [width, theme] of [[390, 'dark'], [1440, 'light']]) {
      await page.setViewportSize({width, height: 900});
      await page.evaluate(value => {document.documentElement.dataset.theme = value;}, theme);
      const geometry = await page.evaluate(() => ({
        width: document.documentElement.clientWidth,
        scroll: document.documentElement.scrollWidth,
        editor: document.querySelector('#quick-capture-profile-form')?.getBoundingClientRect().width,
      }));
      assert.ok(geometry.scroll <= geometry.width + 1, `${width}px ${theme}: no horizontal overflow`);
      assert.ok(geometry.editor > 0 && geometry.editor <= geometry.width, `${width}px ${theme}: editor remains visible`);
    }
    await page.locator('[name="profile-default-whiskyType"]').selectOption('single_malt');
    await page.locator('[name="profile-default-distilleryId"]').selectOption('');
    await page.locator('[name="profile-fixed-distilleryId"]').uncheck();
    await page.locator('[name="profile-default-shelfId"]').selectOption('');
    await page.locator('[name="profile-fixed-shelfId"]').uncheck();
    await page.locator('#quick-capture-profile-form button[type="submit"]').click();
    await page.locator('#quick-capture-profile-form').waitFor({state: 'detached'});
    await page.locator('#quick-capture-entry-form').waitFor();
    assert.equal((await (await fetch(base + '/api/quick-capture/profiles')).json()).invalidReferences.length, 0);
  });
});
