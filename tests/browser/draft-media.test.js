import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {session, seed} from './support.js';
import {requestJson} from '../helpers/server.js';

const png = fs.readFileSync(new URL('../fixtures/photo-import-reference.png', import.meta.url));
const photo = name => ({name, mimeType: 'image/png', buffer: png});

const file = name => ({name, mimeType: 'text/plain', buffer: Buffer.from(name)});

test('browser: draft media accumulates captures, previews, edits and resumes a partial save', async () => {
  await session(async ({base, page, open}) => {
    await page.setViewportSize({width: 390, height: 844});
    await open();
    await page.locator('header [data-act="new"]').click();
    const form = page.locator('#bottling-form');
    await form.locator('[name="name"]').fill('Draft photos');
    await form.locator('[name="firstInventoryNumber"]').fill('DRAFT-1');
    for (const name of ['capture-1.png', 'capture-2.png', 'capture-3.png']) {
      await form.locator('[name="firstPhotoCapture"]').setInputFiles(photo(name));
    }
    await form.locator('[name="firstPhotos"]').setInputFiles([photo('gallery-1.png'), photo('gallery-2.png')]);
    await form.locator('[name="firstPhotos"]').setInputFiles(photo('gallery-3.png'));
    await form.locator('[name="firstFiles"]').setInputFiles([file('receipt.txt'), file('notes.txt')]);
    await form.locator('[name="firstFiles"]').setInputFiles(file('extra.txt'));
    const tiles = form.locator('.photo-tile');
    assert.equal(await tiles.count(), 6);
    await tiles.nth(5).locator('[data-act="delete-photo"]').click();
    assert.equal(await tiles.count(), 5);
    const primary = await tiles.nth(1).getAttribute('data-photo-id');
    await tiles.nth(1).locator('[data-act="move-photo"][data-dir="-1"]').click();
    assert.equal(await tiles.first().getAttribute('data-photo-id'), primary);
    await tiles.first().locator('[data-act="photo-editor-open"]').click();
    await page.locator('[data-photo-editor-tab="adjustments"]').click();
    await page.waitForFunction(() => document.querySelector('[data-photo-slider="exposure"]')?.disabled === false);
    await page.locator('[data-photo-slider="exposure"]').evaluate(node => {
      node.value = '.6'; node.dispatchEvent(new Event('input', {bubbles: true}));
    });
    await page.locator('[data-act="photo-editor-save"]').click();
    await form.waitFor();
    assert.equal(await tiles.count(), 5);
    await tiles.first().locator('[data-act="open-photo"]').click();
    await page.locator('.photo-lightbox-image').waitFor();
    await page.keyboard.press('Escape');
    await form.waitFor();
    const receipt = form.locator('[data-act="preview-file"]').filter({hasText: 'receipt.txt'});
    const receiptId = await receipt.getAttribute('data-file-id');
    await receipt.click();
    assert.equal(await page.locator('.document-preview-text').innerText(), 'receipt.txt');
    await page.keyboard.press('Escape');
    await form.waitFor();
    const mark = form.locator(`[data-act="mark-purchase-evidence"][data-file-id="${receiptId}"]`);
    await mark.click();
    assert.equal(await mark.isChecked(), true);
    const expectedOrder = await tiles.evaluateAll(nodes => nodes.map(node => node.dataset.photoId));
    assert.equal((await requestJson(base, '/api/collection')).data.bottlings.length, 0);
    let posts = 0;
    await page.route('**/api/bottles/*/photos', async route => {
      if (route.request().method() === 'POST' && ++posts === 2) {
        await route.fulfill({status: 503, contentType: 'application/json', headers: {'Access-Control-Allow-Origin': '*'}, body: JSON.stringify({error: 'temporary failure'})});
      } else await route.fallback();
    });
    await form.locator('button[type="submit"]').click();
    await form.locator('[data-draft-save-status]:visible').waitFor();
    const first = (await requestJson(base, '/api/collection')).data.bottlings[0].bottles[0];
    assert.deepEqual(first.photos.map(entry => entry.id), [primary]);
    assert.equal(await tiles.count(), 5);
    await form.locator('button[type="submit"]').click();
    await form.waitFor({state: 'detached'});
    const saved = (await requestJson(base, '/api/collection')).data;
    assert.equal(saved.bottlings.length, 1);
    assert.equal(saved.bottlings[0].bottles.length, 1);
    const bottle = saved.bottlings[0].bottles[0];
    assert.equal(bottle.id, first.id);
    assert.deepEqual(bottle.photos.map(entry => entry.id), expectedOrder);
    assert.equal(bottle.photos[0].adjustment.settings.exposure, .6);
    assert.deepEqual(bottle.files.map(entry => entry.name), ['receipt.txt', 'notes.txt', 'extra.txt']);
    assert.equal(bottle.files[0].purchaseEvidence, true);
    assert.equal(posts, 6);
  });
});

test('browser: cancel discards local attachments and reopening starts with an empty selection', async () => {
  await session(async ({base, page, open}) => {
    const existing = await seed(base, 'DRAFT-EXISTING');
    await open();
    await page.locator(`[data-act="open"][data-id="${existing.bottling.id}"]`).first().click();
    await page.locator('[data-act="edit-bottle"]').click();
    const form = page.locator('#bottle-form');
    await form.locator('[name="photos"]').setInputFiles(photo('cancel.png'));
    await form.locator('[name="documents"]').setInputFiles(file('cancel.txt'));
    await page.keyboard.press('Escape');
    await page.getByRole('button', {name: 'Verwerfen', exact: true}).click();
    await form.waitFor({state: 'detached'});
    const bottle = (await requestJson(base, '/api/collection')).data.bottlings[0].bottles[0];
    assert.equal(bottle.photos.length, 0);
    assert.equal(bottle.files.length, 0);
    await page.locator('[data-act="edit-bottle"]').click();
    await form.waitFor();
    assert.equal(await form.locator('.photo-tile').count(), 0);
    assert.equal(await form.locator('[data-act="preview-file"]').count(), 0);
  });
});

test('browser: draft media uses shared controls at narrow and desktop sizes in both themes and languages', async () => {
  for (const language of ['de', 'en']) {
    await session(async ({page, open}) => {
      await open({query: `?lang=${language}`});
      await page.locator('header [data-act="new"]').click();
      const form = page.locator('#bottling-form');
      await form.locator('[name="firstPhotos"]').setInputFiles(photo('layout.png'));
      await form.locator('[name="firstFiles"]').setInputFiles(file('a-long-document-name-with-several-parts.txt'));
      for (const theme of ['dark', 'light']) {
        await page.evaluate(value => document.documentElement.setAttribute('data-theme', value), theme);
        for (const width of [320, 390, 1360]) {
          await page.setViewportSize({width, height: 900});
          const layout = await form.evaluate(node => {
            const group = node.querySelector('[data-draft-media-gallery] .document-list');
            const dialog = node.closest('.dialog');
            const buttons = [...group.querySelectorAll('.ds-button')].filter(el => el.getBoundingClientRect().width > 0);
            const checkbox = group.querySelector('input[type="checkbox"]');
            const checkRect = checkbox.getBoundingClientRect();
            const checkLabel = checkbox.closest('label').getBoundingClientRect();
            return {dialog: dialog.clientWidth, dialogScroll: dialog.scrollWidth, group: group.clientWidth, groupScroll: group.scrollWidth,
              checkbox: {width: checkRect.width, target: checkLabel.height, name: checkbox.getAttribute('aria-label')},
              controls: buttons.map(el => ({width: el.clientWidth, scroll: el.scrollWidth, height: el.getBoundingClientRect().height, label: el.getAttribute('aria-label')}))};
          });
          assert.ok(layout.dialogScroll <= layout.dialog + 1, JSON.stringify({language, theme, width, layout}));
          assert.ok(layout.groupScroll <= layout.group + 1, JSON.stringify({language, theme, width, layout}));
          assert.equal(layout.controls.length, 2);
          assert.equal(layout.checkbox.width, 18);
          assert.ok(layout.checkbox.target >= 44);
          assert.ok(layout.checkbox.name);
          for (const control of layout.controls) {
            assert.ok(control.label.length > 0);
            assert.equal(control.height, 44);
            assert.ok(control.scroll <= control.width + 1, JSON.stringify({language, theme, width, control}));
          }
        }
      }
    });
  }
});
