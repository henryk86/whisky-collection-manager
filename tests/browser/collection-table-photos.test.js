import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {session} from './support.js';
import {requestJson} from '../helpers/server.js';

const photoData = `data:image/png;base64,${fs.readFileSync(new URL('../fixtures/photo-import-reference.png', import.meta.url)).toString('base64')}`;

async function createBottling(base, name) {
  const created = await requestJson(base, '/api/bottlings', 'POST', {name, firstBottle: {status: 'closed'}});
  assert.equal(created.status, 201);
  return created.data;
}

async function uploadPhoto(base, bottleId) {
  const result = await requestJson(base, `/api/bottles/${bottleId}/photos`, 'POST', {image: photoData});
  assert.equal(result.status, 201);
  return result.data.path;
}

test('browser: collection table thumbnails remain compact and stable while photos load or fail', async () => {
  await session(async ({page, base, open}) => {
    const present = await createBottling(base, 'A Photograph');
    const missing = await createBottling(base, 'B Missing');
    const broken = await createBottling(base, 'C Unavailable');
    const goodPath = await uploadPhoto(base, present.bottle.id);
    const brokenPath = await uploadPhoto(base, broken.bottle.id);
    // Use real server-generated thumbnail bytes, but control completion and
    // simulate an unavailable source independently of the converter's timing.
    const response = await fetch(`${base}/${goodPath}?variant=thumb`);
    assert.equal(response.status, 200);
    const contentType = response.headers.get('content-type');
    const thumbnail = Buffer.from(await response.arrayBuffer());
    await open({query: '?view=help'});
    let release;
    const hold = new Promise(resolve => {release = resolve;});
    const imageRequests = [];
    await page.route('**/images/**', async route => {
      const url = new URL(route.request().url());
      imageRequests.push(url);
      if (url.pathname === `/${goodPath}`) {
        await hold;
        await route.fulfill({status: 200, contentType, body: thumbnail, headers: {'Access-Control-Allow-Origin': '*'}});
      } else {
        await route.fulfill({status: 404, body: '', headers: {'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*'}});
      }
    });
    const row = id => page.locator(`.collection-table-wrap tbody tr[data-id="${id}"]`);
    const photo = row(present.bottling.id).locator('.collection-table-photo > img');
    const absent = row(missing.bottling.id).locator('.collection-table-photo > img');
    const failed = row(broken.bottling.id).locator('.collection-table-photo > img');
    const geometry = () => row(present.bottling.id).evaluate(el => {
      const frame = el.querySelector('.collection-table-photo').getBoundingClientRect();
      const image = el.querySelector('.collection-table-photo > img').getBoundingClientRect();
      const cell = el.cells[0].getBoundingClientRect();
      const bounds = el.getBoundingClientRect();
      return {width: frame.width, height: frame.height, imageWidth: image.width, imageHeight: image.height,
        cellWidth: cell.width, rowHeight: bounds.height,
        padding: [image.left - frame.left, image.top - frame.top, frame.right - image.right, frame.bottom - image.bottom],
        centeredX: Math.abs(image.left + image.width / 2 - cell.left - cell.width / 2) <= 1,
        centeredY: Math.abs(image.top + image.height / 2 - cell.top - cell.height / 2) <= 1};
    });
    try {
      await page.locator('.site-header .brand').click();
      await page.locator('[data-display-view="table"]').click();
      await photo.scrollIntoViewIfNeeded();
      await row(present.bottling.id).locator('img[data-photo-loading]').waitFor();
      assert.equal(await page.locator('.collection-table-wrap tbody tr').count(), 3, 'rows appear before the image request completes');
      assert.equal(await page.locator('.collection-table-wrap thead th:first-child').textContent(), 'Foto');
      assert.equal(await page.locator('.collection-table-wrap thead th:first-child button, .collection-table-wrap thead th:first-child[aria-sort]').count(), 0);
      assert.equal(await photo.getAttribute('loading'), 'lazy');
      assert.equal(await photo.getAttribute('decoding'), 'async');
      assert.equal(await photo.getAttribute('src'), `/${goodPath}?variant=thumb`);
      assert.equal(await failed.getAttribute('src'), `/${brokenPath}?variant=thumb`);
      assert.equal(await absent.getAttribute('src'), '/assets/photo-placeholder.svg');
      assert.equal(await absent.evaluate(img => img.hasAttribute('data-photo-load') || getComputedStyle(img).animationName !== 'none'), false);
      const before = await geometry();
      assert.equal(before.width, 48);
      assert.equal(before.height, 60);
      assert.equal(before.imageWidth, 40);
      assert.equal(before.imageHeight, 52);
      assert.deepEqual(before.padding, [4, 4, 4, 4]);
      assert.ok(before.cellWidth <= 66 && before.rowHeight <= 76 && before.centeredX && before.centeredY, JSON.stringify(before));
      release();
      await page.waitForFunction(id => {
        const img = document.querySelector(`.collection-table-wrap tr[data-id="${id}"] img`);
        return img?.complete && img.naturalWidth > 0 && !img.hasAttribute('data-photo-loading');
      }, present.bottling.id);
      assert.deepEqual(await geometry(), before, 'decoding must not change row geometry');
      await failed.locator('..').scrollIntoViewIfNeeded();
      await page.waitForFunction(id => {
        const img = document.querySelector(`.collection-table-wrap tr[data-id="${id}"] img`);
        return img?.hasAttribute('data-photo-failed') && !img.hasAttribute('data-photo-loading');
      }, broken.bottling.id, {timeout: 20000});
      const placeholder = await absent.evaluate(img => img.src);
      for (const width of [1366, 390, 320]) {
        await page.setViewportSize({width, height: 900});
        for (const theme of ['light', 'dark']) {
          await page.evaluate(theme => {document.documentElement.dataset.theme = theme;}, theme);
          const layout = await geometry();
          assert.equal(layout.width, 48);
          assert.equal(layout.height, 60);
          assert.equal(layout.imageWidth, 40);
          assert.equal(layout.imageHeight, 52);
          assert.deepEqual(layout.padding, [4, 4, 4, 4]);
          assert.ok(layout.cellWidth <= 66 && layout.centeredX && layout.centeredY, JSON.stringify(layout));
          assert.deepEqual(await photo.evaluate(img => {
            const css = getComputedStyle(img);
            return [css.objectFit, css.objectPosition, css.animationName];
          }), ['contain', '50% 50%', 'none']);
          for (const thumbnail of [absent, failed]) {
            assert.deepEqual(await thumbnail.evaluate(img => {
              const rect = img.getBoundingClientRect();
              return [rect.width, rect.height];
            }), [40, 52]);
          }
          assert.equal(await failed.evaluate(img => getComputedStyle(img).visibility), 'hidden');
          assert.equal(await failed.locator('..').evaluate(el => getComputedStyle(el).backgroundImage), `url("${placeholder}")`);
          assert.equal(await failed.locator('..').evaluate(el => getComputedStyle(el).backgroundOrigin), 'content-box');
          assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'horizontal overflow stays inside the table');
        }
      }
      assert.ok(imageRequests.length > 0 && imageRequests.every(url => url.searchParams.get('variant') === 'thumb'), 'only the existing thumbnail endpoint is requested');
      await page.setViewportSize({width: 1366, height: 900});
      await page.locator('[data-collection-mode="bottles"]').click();
      assert.equal(await row(present.bottling.id).getAttribute('data-bottle-id'), present.bottle.id);
      assert.equal(await row(present.bottling.id).locator('td:first-child img').getAttribute('src'), `/${goodPath}?variant=thumb`);
      await page.locator('thead [data-column="name"]').click();
      assert.equal(await page.locator('thead th[aria-sort="descending"] [data-column="name"]').count(), 1);
      await page.locator('#search').fill('A Photograph');
      assert.equal(await page.locator('.collection-table-wrap tbody tr').count(), 1);
      await row(present.bottling.id).locator('td:first-child').click();
      await page.locator('[data-act="edit-bottling"]').waitFor();
    } finally {release();}
  });
});

test('browser: a large collection keeps thumbnails lazy and confined to the selected table page', async () => {
  await session(async ({page, base, open}) => {
    const far = await createBottling(base, 'Malt 0095');
    const next = await createBottling(base, 'Malt 0119');
    const farPath = await uploadPhoto(base, far.bottle.id);
    const nextPath = await uploadPhoto(base, next.bottle.id);
    const {data: collection} = await requestJson(base, '/api/collection');
    collection.bottlings.push(...Array.from({length: 120}, (_, i) => i + 1).filter(i => i !== 95 && i !== 119).map(i => ({
      id: `table-photo-${i}`, name: `Malt ${String(i).padStart(4, '0')}`,
      distilleryIds: [], bottles: [], tastings: [], createdAt: '2026-11-06T08:00:00.000Z',
    })));
    assert.equal((await requestJson(base, '/api/test-fixtures/collection', 'POST', collection)).status, 200);
    const requested = new Set();
    const apiRequests = [];
    page.on('request', request => {
      const pathname = new URL(request.url()).pathname;
      requested.add(pathname);
      if (pathname.startsWith('/api/')) apiRequests.push(pathname);
    });
    await page.setViewportSize({width: 390, height: 844});
    await open();
    const collectionRequests = apiRequests.filter(path => path === '/api/collection' || path.startsWith('/api/bottlings/')).length;
    await page.locator('[data-display-view="table"]').click();
    await page.locator('#pagination-size').selectOption('96');
    const rows = page.locator('.collection-table-wrap tbody tr');
    assert.equal(await rows.count(), 96);
    assert.equal(await rows.locator('td:first-child img').count(), 96);
    const lastPhoto = rows.locator(`img[src="/${farPath}?variant=thumb"]`);
    assert.equal(await lastPhoto.getAttribute('loading'), 'lazy');
    assert.ok(await lastPhoto.evaluate(img => img.getBoundingClientRect().top > innerHeight + 3000));
    assert.equal(requested.has(`/${farPath}`), false, 'a distant image is not needed to render the first viewport');
    assert.equal(await rows.locator(`img[src="/${nextPath}?variant=thumb"]`).count(), 0);
    await lastPhoto.scrollIntoViewIfNeeded();
    await page.waitForFunction(src => {
      const img = document.querySelector(`img[src="${src}"]`);
      return img?.complete && img.naturalWidth > 0;
    }, `/${farPath}?variant=thumb`);
    assert.equal(requested.has(`/${farPath}`), true);
    assert.equal(requested.has(`/${nextPath}`), false);
    await page.locator('.pagination-pages [aria-label="Seite 2"]').click();
    assert.equal(await rows.count(), 24);
    assert.equal(await rows.locator(`img[src="/${farPath}?variant=thumb"]`).count(), 0);
    assert.equal(await rows.locator(`img[src="/${nextPath}?variant=thumb"]`).count(), 1);
    assert.equal(apiRequests.filter(path => path === '/api/collection' || path.startsWith('/api/bottlings/')).length, collectionRequests, 'view and pagination changes reuse the existing collection data');
  });
});
