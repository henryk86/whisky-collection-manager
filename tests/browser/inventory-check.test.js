import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {session, openSettingsSection, seed} from './support.js';
const png = fs.readFileSync(new URL('../fixtures/photo-import-reference.png', import.meta.url));

test('browser: settings scan starts explicitly and renders a read-only report', async () => {
  await session(async ({page, open}) => {
    let calls = 0;
    page.on('request', req => {if (req.url().endsWith('/api/inventory-check')) calls++;});
    await page.setViewportSize({width: 390, height: 844});
    await open({query: '?view=settings'});
    await openSettingsSection(page, 'maintenance');
    const start = page.locator('.inventory-check [data-act="inventory-check"]').first();
    await start.waitFor();
    assert.equal(calls, 0);
    await start.click();
    await page.locator('[data-check-report] [data-mode="export"]').waitFor();
    assert.equal(calls, 1);
    assert.match(await page.locator('[data-check-report]').innerText(), /Keine Auffälligkeiten/);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  });
});

test('browser: maintenance restores both paged lists, selection and focus without repeating scans', async () => {
  await session(async ({page, open, base}) => {
    const {bottling, bottle} = await seed(base, 'MAINT-1');
    const issues = Array.from({length: 26}, (_, index) => ({code: 'missing', name: bottling.name,
      id: bottling.id, bottleId: bottle.id, path: 'images/' + 'a'.repeat(100) + index + '.jpg'}));
    let scans = 0, polls = 0, catalogs = 0;
    await page.route('**/api/inventory-check', route => {
      scans++;
      return route.fulfill({json: {id: 'fixture'}});
    });
    await page.route('**/api/inventory-check/fixture', route => route.fulfill({json: polls++ ? {result: {
      issues, checked: 26, deep: true, date: new Date().toISOString(), sizes: {original: 123}, free: 1234,
    }} : {checked: 12}}));
    await page.route('**/api/collection', async route => {
      catalogs++;
      const response = await route.fetch();
      const data = await response.json();
      data.bottlings[0].bottles[0].photos = issues.map((item, index) => ({id: String(index), path: item.path + '-other.png'}));
      await route.fulfill({response, json: data});
    });
    await page.route('**/images/**', route => route.fulfill({contentType: 'image/png', body: png}));
    await page.setViewportSize({width: 390, height: 844});
    await open({query: '?view=settings'});
    await openSettingsSection(page, 'maintenance');
    const start = page.locator('.inventory-check [data-act="inventory-check"]').first();
    const height = await start.evaluate(el => el.offsetHeight);
    await page.locator('[name="deep-check"]').check();
    await start.click();
    const cancel = page.locator('[data-mode="cancel"]');
    await cancel.waitFor();
    assert.equal(await cancel.evaluate(el => el.offsetHeight), height);
    assert.equal(await start.evaluate(el => el.offsetHeight), height);
    const report = page.locator('[data-check-report]');
    const photos = page.locator('[data-photo-work]');
    await report.locator('[data-page="2"]').first().click();
    await page.locator('.photo-work [data-act="photo-work"]').first().click();
    await photos.locator('[data-value="correction"]').click();
    await photos.locator('[data-page="2"]').first().click();
    await photos.locator('[data-command="select"]').first().click();
    for (const panel of [photos, report]) {
      await panel.locator('[data-act="open"]').first().click();
      await page.waitForURL(/bottling=/);
      await page.locator('[data-act="edit-bottling"]').first().waitFor({state: 'attached'});
      await page.goBack();
      await panel.locator('[data-act="open"]:focus').waitFor();
      for (const list of [photos, report]) {
        assert.equal(await list.locator('.distillery-list [role="listitem"]').count(), 2);
        assert.equal(await list.locator('[aria-current="page"]').innerText(), '2');
      }
      assert.equal(await photos.locator('input[data-command="select"]:checked').count(), 1);
      assert.equal(await photos.locator('[data-value="correction"]').getAttribute('aria-pressed'), 'true');
      assert.ok(await page.locator('[name="deep-check"]').isChecked());
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
    assert.equal(scans, 1);
    assert.equal(catalogs, 1);
  });
});

test('browser: preview, download and confirm removal of only the selected orphan image', async () => {
  await session(async ({page, dir, open}) => {
    const file = dir + '/images/unused.png';
    fs.writeFileSync(file, png);
    await page.setViewportSize({width: 320, height: 844});
    await open({query: '?view=settings'});
    await openSettingsSection(page, 'maintenance');
    await page.locator('.inventory-check [data-act="inventory-check"]').first().click();
    const row = page.locator('[data-check-report] .distillery-row');
    const remove = row.locator('[data-mode=remove]');
    await remove.waitFor();
    assert.equal(await row.locator('a[download]').getAttribute('href'), '/images/unused.png');
    assert.equal(await row.locator('a[target="_blank"]').getAttribute('href'), '/images/unused.png');
    assert.ok(await row.evaluate(el => el.scrollWidth <= el.clientWidth));
    await remove.click();
    await page.locator('[data-act=confirm-action]').waitFor();
    assert.match(await page.locator('#modal-root').innerText(), /images\/unused.png/);
    await page.locator('#modal-root [data-act=close-modal]').last().click();
    assert.deepEqual(fs.readFileSync(file), png);
    await remove.click();
    await page.locator('[data-act=confirm-action]').click();
    await remove.waitFor({state: 'detached'});
    assert.equal(fs.existsSync(file), false);
    assert.match(await page.locator('[data-check-report]').innerText(), /Keine Auffälligkeiten/);
  });
});

test('browser: page checkbox and confirmed orphan selection span pages without deleting other images', async () => {
  await session(async ({page, dir, open}) => {
    const files = Array.from({length: 26}, (_, index) => '/images/orphan-' + index + '.png');
    for (const file of files) fs.writeFileSync(dir + file, png);
    await open({query: '?view=settings'});
    await openSettingsSection(page, 'maintenance');
    await page.locator('.inventory-check [data-act="inventory-check"]').first().click();
    const report = page.locator('[data-check-report]');
    const all = report.locator('[name=media-page]');
    const boxes = report.locator('input[data-command=select]');
    const remove = report.locator('[data-mode=remove-selected]');
    await all.check();
    assert.equal(await report.locator('input[data-command=select]:checked').count(), 24);
    await all.uncheck();
    assert.ok(await remove.isDisabled());
    await boxes.first().check();
    assert.ok(await all.evaluate(el => el.indeterminate));
    const selected = [await report.locator('a[download]').first().getAttribute('href')];
    await report.locator('[data-page="2"]').first().click();
    await boxes.nth(2).waitFor({state: 'detached'});
    assert.equal(await boxes.count(), 2);
    assert.equal(await all.isChecked(), false);
    await all.check();
    selected.push(...await report.locator('a[download]').evaluateAll(links => links.map(link => link.getAttribute('href'))));
    await remove.click();
    const confirm = page.locator('[data-act=confirm-action]');
    await confirm.waitFor();
    assert.match(await page.locator('#modal-root').innerText(), /3 ausgewählte Bilder \(1 KB\)/);
    await page.locator('#modal-root [data-act=close-modal]').last().click();
    assert.ok(files.every(file => fs.existsSync(dir + file)));
    await remove.click();
    await confirm.click();
    await report.locator('input[data-command=select]').nth(22).waitFor();
    assert.equal(await boxes.count(), 23);
    assert.ok(await remove.isDisabled());
    for (const file of files) assert.equal(fs.existsSync(dir + file), !selected.includes(file), file);
  });
});
