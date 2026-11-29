import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {session, openSettingsFromMenu, openSettingsSection, seed} from './support.js';
import {requestJson} from '../helpers/server.js';

const png = fs.readFileSync(new URL('../fixtures/photo-import-reference.png', import.meta.url));
const file = {name: 'camera.png', mimeType: 'image/png', buffer: png};

/**
 * Installs deterministic segmentation while retaining the real canvas and API pipeline.
 * @param {*} page Browser page.
 * @return {!Promise<void>} Completion of route setup.
 */
async function mockSegmentation(page) {
  await page.route('**/ai/vendor/ort.wasm.min.mjs', route => route.fulfill({
    status: 200, contentType: 'text/javascript', body: `export const env={wasm:{}};
      export class Tensor {dispose(){}}
      export const InferenceSession={async create(){return {inputNames:['input'],outputNames:['out'],async run(){
        const data=new Float32Array(320*320);
        if(!window.__failAutoCutout)for(let y=20;y<306;y++)for(let x=106;x<213;x++)data[y*320+x]=1;
        return {out:{data}};}}}};`,
  }));
}

test('browser: ordered photo automation settings apply to mobile uploads and preserve originals on failure', async () => {
  await session(async ({base, page, open}) => {
    const created = await seed(base, 'AUTOPHOTO-1');
    await page.setViewportSize({width: 390, height: 844});
    await mockSegmentation(page);
    await open();
    const combinations = [
      {cutout: false, adjustments: false},
      {cutout: true, adjustments: false},
      {cutout: true, adjustments: true},
      {cutout: true, adjustments: true},
      {cutout: false, adjustments: false},
    ];
    for (const [index, preferences] of combinations.entries()) {
      await openSettingsFromMenu(page);
      await openSettingsSection(page, 'general');
      const form = page.locator('#photo-automation-form');
      if (index === 0) {
        assert.equal(await form.locator('[name="cutout"]').isChecked(), false);
        assert.equal(await form.locator('[name="adjustments"]').isChecked(), false);
      }
      await form.locator('[name="cutout"]').setChecked(preferences.cutout);
      const adjustments = form.locator('[name="adjustments"]');
      if (preferences.cutout) await adjustments.setChecked(preferences.adjustments);
      else {
        assert.equal(await adjustments.isDisabled(), true);
        assert.equal(await adjustments.isChecked(), false);
      }
      await form.locator('button[type="submit"]').click();
      await page.getByText('Fotobearbeitungseinstellungen gespeichert', {exact: true}).waitFor();
      assert.deepEqual((await requestJson(base, '/api/collection')).data.settings.photoAutomation, preferences);
      await page.locator('header [data-act="toggle-menu"]').click();
      await page.locator('#site-drawer [data-act="goto-home"]').click();
      await page.locator(`[data-act="open"][data-id="${created.bottling.id}"]`).first().click();
      await page.evaluate(fail => {window.__failAutoCutout = fail;}, index === 3);
      const input = page.locator(`[data-bottle-photos="${created.bottle.id}"]`).first();
      await input.setInputFiles(file);
      await page.locator('.photo-tile').nth(index).waitFor();
      const photos = (await requestJson(base, '/api/collection')).data.bottlings[0].bottles[0].photos;
      assert.equal(photos.length, index + 1);
      const saved = photos[index];
      assert.deepEqual(Buffer.from(await (await fetch(`${base}/${saved.path}`)).arrayBuffer()), png);
      if (index === 3) {
        assert.equal(saved.cutout, undefined);
        assert.equal(saved.adjustment, undefined);
        await page.locator('.toast.error').filter({hasText: 'automatische Bearbeitung nicht vollständig möglich'}).waitFor();
      } else {
        assert.equal(Boolean(saved.cutout?.selected), preferences.cutout);
        assert.equal(Boolean(preferences.cutout ? saved.cutout?.adjustment : saved.adjustment), preferences.adjustments);
        if (preferences.adjustments) assert.equal((saved.cutout?.adjustment || saved.adjustment).settings.sharpen, 12);
      }
    }
  });
});


test('browser: automatic editing applies to initial bottling photos and photos added in the bottle form', async () => {
  await session(async ({base, page, open}) => {
    const preferences = {cutout: true, adjustments: true};
    assert.equal((await requestJson(base, '/api/settings', 'PATCH', {photoAutomation: preferences})).status, 200);
    await mockSegmentation(page);
    await open();
    await page.locator('[data-act="new"]').first().click();
    const form = page.locator('#bottling-form');
    await form.locator('[name="name"]').fill('Automatically edited bottle');
    await form.locator('[name="firstInventoryNumber"]').fill('AUTO-CREATE-1');
    await form.locator('[name="firstPhotos"]').setInputFiles(file);
    await form.locator('button[type="submit"]').click();
    await page.locator('.photo-tile').first().waitFor();
    await page.locator('[data-act="edit-bottle"]').click();
    const bottleForm = page.locator('#bottle-form');
    await bottleForm.locator('[name="photos"]').setInputFiles(file);
    await bottleForm.locator('button[type="submit"]').click();
    await page.locator('.photo-tile').nth(1).waitFor();
    const photos = (await requestJson(base, '/api/collection')).data.bottlings[0].bottles[0].photos;
    assert.equal(photos.length, 2);
    for (const photo of photos) {
      assert.equal(photo.cutout?.selected, true);
      assert.equal(photo.cutout?.adjustment?.settings.sharpen, 12);
      assert.equal(photo.adjustment, undefined);
      assert.deepEqual(Buffer.from(await (await fetch(`${base}/${photo.path}`)).arrayBuffer()), png);
    }
  });
});
