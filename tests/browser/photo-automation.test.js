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
      {cutout: false, adjustments: true},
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
      assert.equal(await adjustments.isDisabled(), false);
      if (index === 4) assert.equal(await adjustments.isChecked(), true);
      await adjustments.setChecked(preferences.adjustments);
      await form.locator('button[type="submit"]').click();
      await page.getByText('Fotobearbeitungseinstellungen gespeichert', {exact: true}).waitFor();
      assert.deepEqual((await requestJson(base, '/api/collection')).data.settings.photoAutomation, preferences);
      await page.locator('header [data-act="toggle-menu"]').click();
      await page.locator('#site-drawer [data-act="goto-home"]').click();
      await page.locator(`[data-act="open"][data-id="${created.bottling.id}"]`).first().click();
      await page.evaluate(fail => {window.__failAutoCutout = fail;}, index === 3 || !preferences.cutout);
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
        await page.locator('.toast.error, .operation-toast.error').filter({hasText: 'automatische Bearbeitung nicht vollständig möglich'}).waitFor();
      } else {
        assert.equal(Boolean(saved.cutout?.selected), preferences.cutout);
        assert.equal(Boolean(preferences.cutout ? saved.cutout?.adjustment : saved.adjustment), preferences.adjustments);
        if (preferences.adjustments) {
          const adjustment = preferences.cutout ? saved.cutout.adjustment : saved.adjustment;
          assert.equal(adjustment.settings.sharpen, 12);
          assert.equal(adjustment.sourcePath, preferences.cutout ? saved.cutout.path : saved.path);
        }
        if (!preferences.cutout) assert.equal(saved.cutout, undefined);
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
    await form.locator('[name="firstPhotoCapture"]').setInputFiles({...file, name: 'first-capture.png'});
    await form.locator('[name="firstFiles"]').setInputFiles({name: 'receipt.txt', mimeType: 'text/plain', buffer: Buffer.from('receipt')});
    assert.match(await form.locator('[data-draft-media-selection]').first().innerText(), /camera\.png, first-capture\.png/);
    assert.equal(await form.locator('[data-draft-media-selection]').last().innerText(), 'receipt.txt');
    assert.equal((await requestJson(base, '/api/collection')).data.bottlings.length, 0, 'selection must not persist before saving');
    await form.locator('button[type="submit"]').click();
    await form.waitFor({state: 'detached'});
    await page.locator('.photo-tile').nth(1).waitFor();
    await page.locator('[data-act="edit-bottle"]').click();
    const bottleForm = page.locator('#bottle-form');
    await bottleForm.locator('[name="photos"]').setInputFiles(file);
    await bottleForm.locator('[name="photoCapture"]').setInputFiles({...file, name: 'edit-capture.png'});
    await bottleForm.locator('[name="documents"]').setInputFiles({name: 'remove.txt', mimeType: 'text/plain', buffer: Buffer.from('remove')});
    await bottleForm.locator('[data-draft-media]').last().locator('[data-act="clear-draft-media"]').click();
    assert.equal(await bottleForm.locator('[name="documents"]').evaluate(node => node.files.length), 0);
    assert.equal(await bottleForm.locator('[name="photoCapture"]').evaluate(node => node.files.length), 0);
    assert.equal(await bottleForm.locator('.photo-tile').count(), 2);
    assert.match(await bottleForm.locator('[data-draft-media-selection]').first().innerText(), /camera\.png, edit-capture\.png/);
    await bottleForm.locator('[name="documents"]').setInputFiles({name: 'edit-receipt.txt', mimeType: 'text/plain', buffer: Buffer.from('edited receipt')});
    const before = (await requestJson(base, '/api/collection')).data.bottlings[0].bottles[0];
    assert.equal(before.photos.length, 2);
    assert.equal(before.files.length, 1);
    await bottleForm.locator('button[type="submit"]').click();
    await bottleForm.waitFor({state: 'detached'});
    await page.locator('.photo-tile').nth(3).waitFor();
    const saved = (await requestJson(base, '/api/collection')).data.bottlings[0].bottles[0];
    assert.deepEqual(saved.files.map(item => item.name), ['receipt.txt', 'edit-receipt.txt']);
    const photos = saved.photos;
    assert.equal(photos.length, 4);
    for (const photo of photos) {
      assert.equal(photo.cutout?.selected, true);
      assert.equal(photo.cutout?.adjustment?.settings.sharpen, 12);
      assert.equal(photo.adjustment, undefined);
      assert.deepEqual(Buffer.from(await (await fetch(`${base}/${photo.path}`)).arrayBuffer()), png);
    }
  });
});

test('browser: camera and file uploads show persistent feedback and respect the optional longest edge limit', async () => {
  await session(async ({base, page, open}) => {
    const created = await seed(base, 'PHOTO-LIMIT-1');
    await page.setViewportSize({width: 390, height: 844});
    await open();
    for (const [index, limit] of [90, 200, null].entries()) {
      await openSettingsFromMenu(page);
      await openSettingsSection(page, 'general');
      const form = page.locator('#photo-automation-form');
      const field = form.locator('[name="photoMaxSide"]');
      const displayField = form.locator('[name="photoDisplayMaxSide"]');
      assert.equal(await displayField.inputValue(), index === 0 ? '1600' : '1200');
      if (index === 0) assert.equal(await field.inputValue(), '');
      await displayField.fill('1200');
      await field.fill(limit === null ? '' : String(limit));
      await form.locator('button[type="submit"]').click();
      await page.getByText('Fotobearbeitungseinstellungen gespeichert', {exact: true}).waitFor();
      const settings = (await requestJson(base, '/api/collection')).data.settings;
      assert.equal(settings.photoMaxSide, limit);
      assert.equal(settings.photoDisplayMaxSide, 1200);
      await page.locator('header [data-act="toggle-menu"]').click();
      await page.locator('#site-drawer [data-act="goto-home"]').click();
      await page.locator(`[data-act="open"][data-id="${created.bottling.id}"]`).first().click();
      const endpoint = `**/api/bottles/${created.bottle.id}/photos`;
      let release;
      const hold = new Promise(resolve => {release = resolve;});
      await page.route(endpoint, async route => {
        if (route.request().method() === 'POST') await hold;
        await route.fallback();
      });
      try {
        const selector = `[data-bottle-photos="${created.bottle.id}"]${index === 0 ? '[capture]' : ':not([capture])'}`;
        await page.locator(selector).setInputFiles(file);
        const modal = page.locator('dialog.operation-statuses:modal');
        await modal.locator('[role="status"]').filter({hasText: 'Foto wird hochgeladen'}).waitFor();
        assert.equal(await modal.isVisible(), true);
        assert.equal(await modal.locator('h2').textContent(), 'Foto wird verarbeitet');
        assert.equal(await modal.getAttribute('aria-label'), 'Foto wird verarbeitet');
        assert.equal(await modal.locator('.operation-minimize').count(), 0);
        assert.equal(await page.locator('.operation-toast-group').count(), 0);
        const uploadInputs = page.locator(`[data-bottle-photos="${created.bottle.id}"]`);
        assert.ok(await uploadInputs.evaluateAll(inputs => inputs.every(input => input.disabled)));
        await page.keyboard.press('Escape');
        assert.equal(await modal.isVisible(), true);
      } finally {release();}
      await page.locator('.photo-tile').nth(index).waitFor();
      await page.locator('.operation-status').waitFor({state: 'detached'});
      assert.ok(await page.locator(`[data-bottle-photos="${created.bottle.id}"]`).evaluateAll(inputs => inputs.every(input => !input.disabled)));
      await page.unroute(endpoint);
      const photos = (await requestJson(base, '/api/collection')).data.bottlings[0].bottles[0].photos;
      const saved = photos[index];
      const bytes = Buffer.from(await (await fetch(`${base}/${saved.path}`)).arrayBuffer());
      if (index > 0) assert.deepEqual(bytes, png);
      const dimensions = await page.evaluate(async data => {
        const image = new Image();
        image.src = data;
        await image.decode();
        return [image.naturalWidth, image.naturalHeight];
      }, `data:${saved.path.endsWith('.webp') ? 'image/webp' : 'image/png'};base64,${bytes.toString('base64')}`);
      assert.deepEqual(dimensions, index === 0 ? [60, 90] : [120, 180]);
    }
  });
});


test('browser: photo progress protects the editor, changes icons by stage and respects reduced motion', async () => {
  await session(async ({page, open}) => {
    await open();
    await page.setViewportSize({width: 320, height: 640});
    await page.locator('[data-act="new"]').first().click();
    const name = page.locator('#bottling-form [name="name"]');
    await name.fill('Unsaved draft');
    await page.evaluate(async () => {
      const {startPhotoUploadStatus} = await import(new URL('js/features/photos.js', document.baseURI).href);
      window.__photoProgress = startPhotoUploadStatus(2);
    });
    const overlay = page.locator('dialog.operation-statuses:modal');
    assert.equal(await overlay.locator('.operation-minimize').count(), 0);
    try {
      assert.equal(await overlay.isVisible(), true);
      assert.equal(await overlay.locator('h2').textContent(), 'Fotos werden verarbeitet');
      assert.equal(await overlay.getAttribute('aria-label'), 'Fotos werden verarbeitet');
      for (const theme of ['light', 'dark']) {
        await page.evaluate(theme => document.documentElement.dataset.theme = theme, theme);
        assert.equal(await overlay.evaluate(element => {
          const style = getComputedStyle(element);
          return style.outlineStyle === 'none' && style.borderLeftWidth === '0px' &&
            style.borderRightWidth === '0px' && style.borderBottomWidth === '0px' &&
            style.borderTopWidth === '5px';
        }), true);
      }
      const box = await overlay.boundingBox();
      assert.ok(Math.abs(box.x + box.width / 2 - 160) < 12);
      assert.ok(box.x >= 0 && box.x + box.width <= 320);
      for (const stage of ['preparing', 'uploading', 'cutout', 'adjustments', 'saving', 'refreshing']) {
        await page.evaluate(stage => window.__photoProgress.report(stage, 1), stage);
        assert.equal(await overlay.locator(`.operation-icon-${stage}`).isVisible(), true);
        assert.equal(await overlay.locator('.operation-status-animation svg:visible').count(), 1);
        assert.match(await overlay.locator('[role="status"]').textContent(), /Foto 2 von 2/);
      }
      const cutoutIcon = overlay.locator('.operation-icon-cutout');
      assert.equal(await cutoutIcon.locator('image').getAttribute('href'), '/assets/photo-placeholder.svg');
      assert.equal(await cutoutIcon.locator('path[stroke-dasharray="2 2"]').count(), 1);
      await page.emulateMedia({reducedMotion: 'reduce'});
      assert.equal(await overlay.locator('.operation-status-animation').evaluate(element => getComputedStyle(element, '::before').animationName), 'none');
      await page.keyboard.press('Escape');
      assert.equal(await overlay.isVisible(), true);
      assert.equal(await name.inputValue(), 'Unsaved draft');
    } finally {await page.evaluate(() => window.__photoProgress.close());}
    assert.equal(await overlay.count(), 0);
    assert.equal(await name.inputValue(), 'Unsaved draft');
    await name.fill('Still editable');
  });
});


test('browser: large camera photos are encoded within the configured edge and upload budget even without WebP encoding', async () => {
  await session(async ({base, page, open}) => {
    const created = await seed(base, 'PHOTO-LARGE-3000');
    await page.setViewportSize({width: 390, height: 844});
    await mockSegmentation(page);
    await open();
    const results = await page.evaluate(async bottleId => {
      const {uploadPhotos} = await import(new URL('js/features/photos.js', document.baseURI).href);
      const canvas = document.createElement('canvas');
      canvas.width = 4000;
      canvas.height = 3000;
      const context = canvas.getContext('2d');
      const pixels = context.createImageData(canvas.width, canvas.height);
      // Deterministic high-entropy pixels approximate a difficult camera image.
      let random = 123456789;
      for (let offset = 0; offset < pixels.data.length; offset += 4) {
        random ^= random << 13;
        random ^= random >>> 17;
        random ^= random << 5;
        pixels.data[offset] = random & 255;
        pixels.data[offset + 1] = (random >>> 8) & 255;
        pixels.data[offset + 2] = (random >>> 16) & 255;
        pixels.data[offset + 3] = 255;
      }
      context.putImageData(pixels, 0, 0);
      const jpeg = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', .9));
      const png = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
      canvas.width = 0;
      canvas.height = 0;
      const native = HTMLCanvasElement.prototype.toBlob;
      // Safari versions without WebP canvas encoding return PNG instead.
      HTMLCanvasElement.prototype.toBlob = function(callback, type, quality) {
        return native.call(this, callback, type === 'image/webp' ? 'image/png' : type, quality);
      };
      try {
        for (const [source, maxSide, automation] of [[jpeg, 3000, {cutout: true, adjustments: true, displayMaxSide: 1800}], [png, 3000, {}], [png, null, {}], [jpeg, null, {adjustments: true, displayMaxSide: 1000}]]) {
          const failures = await uploadPhotos(bottleId, [source], {maxSide, ...automation});
          if (failures) throw Error('Photo automation failed');
        }
      } finally {HTMLCanvasElement.prototype.toBlob = native;}
      return {pngSize: png.size};
    }, created.bottle.id);
    assert.ok(results.pngSize > 10_000_000, 'fixture must exceed the previous upload ceiling');
    const photos = (await requestJson(base, '/api/collection')).data.bottlings[0].bottles[0].photos;
    assert.equal(photos.length, 4);
    assert.match(photos[0].path, /\.jpg$/);
    const dimensions = url => page.evaluate(async url => {
      const blob = await (await fetch(url)).blob();
      const image = new Image();
      const objectUrl = URL.createObjectURL(blob);
      try {
          image.src = objectUrl;
          await image.decode();
          return {bytes: blob.size, width: image.naturalWidth, height: image.naturalHeight};
        } finally {URL.revokeObjectURL(objectUrl);}
    }, `${base}/${url}`);
    for (const [index, photo] of photos.entries()) {
      const result = await dimensions(photo.path);
      assert.ok(result.bytes > 0 && result.bytes <= 10_000_000);
      assert.ok(Math.max(result.width, result.height) <= (index >= 2 ? 4000 : 3000));
      assert.ok(Math.abs(result.width / result.height - 4 / 3) < .01);
      if (index === 0) assert.deepEqual([result.width, result.height], [3000, 2250]);
    }
    assert.match(photos[0].cutout.path, /\.png$/);
    const cutout = await dimensions(photos[0].cutout.path);
    assert.equal(cutout.width * 3, cutout.height * 2);
    assert.equal(cutout.height, 1800);
    for (const [path, maxSide] of [[photos[0].cutout.adjustment.path, 1800], [photos[3].adjustment.path, 1000]]) {
      const adjusted = await dimensions(path);
      assert.equal(Math.max(adjusted.width, adjusted.height), maxSide);
      assert.ok(adjusted.bytes <= 10_000_000);
    }
  });
});

test('browser: photo review excludes references, remembers skips and repairs a selected original', async () => {
  await session(async ({base, page, open}) => {
    const {bottle} = await seed(base, 'REVIEW-1');
    const endpoint = '/api/bottles/' + bottle.id + '/photos';
    const image = 'data:image/png;base64,' + png.toString('base64');
    await requestJson(base, endpoint, 'POST', {image, source: 'whiskybase'});
    const {data: original} = await requestJson(base, endpoint, 'POST', {image});
    await mockSegmentation(page);
    await page.setViewportSize({width: 390, height: 844});
    await open({query: '?view=settings'});
    await openSettingsSection(page, 'maintenance');
    const panel = page.locator('.photo-work');
    const start = panel.locator('[data-act="photo-work"]').first();
    await start.click();
    await panel.locator('[data-command="skip"]').click();
    await page.reload();
    await openSettingsSection(page, 'maintenance');
    await start.click();
    await panel.locator('[data-value="ignored"]').click();
    await panel.locator('[data-command="skip"]').click();
    await panel.locator('[data-value="missing"]').click();
    assert.equal(await panel.locator('.work-thumbnail').count(), 1);
    await panel.locator('[data-command="select"]').click();
    await panel.locator('[data-command="run"]').click();
    const saved = page.waitForResponse(response => response.url().endsWith('/' + original.id + '/cutout'));
    await page.locator('[data-act="modal-confirm-accept"]').click();
    assert.equal((await saved).status(), 200);
    await panel.getByText('Keine passenden Fotos.', {exact: false}).waitFor();
    const photos = (await requestJson(base, '/api/collection')).data.bottlings[0].bottles[0].photos;
    assert.equal(photos.length, 2);
    assert.equal(photos[0].cutout, undefined);
    assert.equal(photos[1].path, original.path);
    assert.ok(photos[1].cutout.selected);
    assert.equal((await requestJson(base, endpoint + '/' + original.id + '/cutout', 'PUT', {image, expectedPhoto: original})).status, 412);
  });
});

test('browser: maintenance uses the active cutout and targets the actual photo after a reference', async () => {
  await session(async ({page, base, open, dir}) => {
    const {bottle} = await seed(base, 'PHOTO-REVIEW');
    const endpoint = '/api/bottles/' + bottle.id + '/photos';
    const image = 'data:image/png;base64,' + png.toString('base64');
    await requestJson(base, endpoint, 'POST', {image, source: 'whiskybase'});
    const photos = [];
    for (let i = 0; i < 3; i++) {
      const {data} = await requestJson(base, endpoint, 'POST', {image});
      const saved = await requestJson(base, endpoint + '/' + data.id + '/cutout', 'PUT', {image});
      assert.equal(saved.status, 200);
      photos.push(saved.data);
    }
    await open({query: '?view=settings'});
    await openSettingsSection(page, 'maintenance');
    const work = page.locator('.photo-work');
    await work.locator('[data-act=photo-work]').first().click();
    assert.match(await work.locator('[data-value=missing]').innerText(), /\(0\)/);
    const thumbs = work.locator('.work-thumbnail');
    assert.equal(await thumbs.count(), 3);
    for (let i = 0; i < 3; i++) assert.equal(await thumbs.nth(i).getAttribute('src'), '/' + photos[i].cutout.path + '?variant=thumb');
    const boxes = work.locator('input[data-command=select]');
    const all = work.locator('[name=media-page]');
    assert.equal(await boxes.count(), 3);
    assert.equal(await work.locator('button[data-command=select]').count(), 0);
    assert.match(await work.locator('[data-command=skip]').first().innerText(), /Als OK markieren/);
    await all.check();
    await boxes.first().press('Space');
    assert.ok(await all.evaluate(el => el.indeterminate));
    assert.match(await work.locator('[data-command=run]').innerText(), /\(2\)/);
    await all.check();
    await all.uncheck();
    assert.equal(await work.locator('input[data-command=select]:checked').count(), 0);
    const pen = work.locator('[data-act=photo-editor-open]').nth(1);
    assert.equal(await pen.getAttribute('data-photo-id'), photos[1].id);
    await pen.click();
    await page.locator('[data-photo-editor]').waitFor();
    await page.locator('#modal-root [data-act=close-modal]').first().click();
    fs.renameSync(dir + '/' + photos[2].cutout.path, dir + '/images/moved.png');
    await page.locator('.inventory-check [data-act=inventory-check]').first().click();
    await page.locator('[data-command=finding]').click();
    await work.locator('[data-value=damaged][aria-pressed=true]').waitFor();
    assert.equal(await thumbs.count(), 1);
    assert.equal(await thumbs.getAttribute('src'), '/' + photos[2].path + '?variant=thumb');
    assert.equal(await work.locator('[data-command=select]:focus').count(), 1);
  });
});
