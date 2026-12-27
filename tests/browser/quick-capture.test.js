import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {browserEngine, session} from './support.js';
import {requestJson as api} from '../helpers/server.js';

test('browser: QR pairing opens the phone capture view with the exact bottle and subtitle', async () => {
  await session(async ({page, peer, open, base}) => {
    await open({query: '?view=quick-capture'});
    assert.equal(await page.locator('#quick-capture-join-form').isVisible(), false);
    assert.equal(await page.locator('[data-act="quick-capture-end"]').count(), 0);
    await page.locator('[data-act="quick-capture-start"]').click();
    await page.locator('[data-act="quick-capture-end"]').waitFor();
    await page.setViewportSize({width: 600, height: 900});
    assert.equal(await page.locator('.quick-capture-phone-setup').count(), 0);
    await page.setViewportSize({width: 1366, height: 900});
    const qr = page.locator('.quick-capture-qr');
    await qr.waitFor();
    await page.waitForFunction(() => document.querySelector('.quick-capture-qr')?.naturalWidth > 0);
    const decoded = await qr.evaluate(async image => {
      const {resourceUrl} = await import(new URL('js/ui/resource-url.js', document.querySelector('script[type="module"][src]').src).href);
      const {scanPairingImage} = await import(resourceUrl('/js/features/scanner/pairing-image.js'));
      await new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = resourceUrl('/vendor/html5-qrcode.min.js');
        script.onload = resolve;
        script.onerror = reject;
        document.head.append(script);
      });
      const target = document.createElement('div');
      target.id = 'test-qr-decoder';
      document.body.append(target);
      const scanner = new window.Html5Qrcode(target.id, {formatsToSupport: [window.Html5QrcodeSupportedFormats.QR_CODE], useBarCodeDetectorIfSupported: false});
      try {
        const bytes = Uint8Array.from(atob(image.src.split(',')[1]), char => char.charCodeAt(0));
        const file = new File([bytes], 'pairing.png', {type: 'image/png'});
        return await scanPairingImage(scanner, file, false);
      } finally {scanner.clear(); target.remove();}
    });
    const link = new URL(decoded);
    assert.equal(link.origin, base);
    assert.equal(link.search, '?view=quick-capture');
    assert.match(link.hash, /^#wcm-capture=[a-f0-9]{16}$/);
    await page.locator('.quick-capture-fallback summary').click();
    assert.equal(await page.locator('.quick-capture-page dd').innerText(), link.hash.split('=')[1]);
    const phone = await peer();
    // Emulate an actual iPhone rather than relying on a narrow desktop viewport.
    await phone.page.addInitScript(() => {
      Object.defineProperty(navigator, 'userAgent', {configurable: true, value: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1'});
    });
    await phone.open({query: link.search + link.hash});
    await phone.page.locator('[data-act="quick-capture-end"]').waitFor();
    await phone.page.locator('summary').filter({hasText: 'Gerätename ändern'}).click();
    await phone.page.locator('[name="captureDeviceName"]').fill('Mein iPhone');
    await phone.page.locator('[data-act="quick-capture-save-device"]').click();
    await page.locator('.quick-capture-device-status').getByText('Mein iPhone', {exact: true}).waitFor();
    const deviceCard = page.locator('.quick-capture-device-status');
    assert.match(await deviceCard.innerText(), /iPhone · Safari/);
    assert.equal(await deviceCard.locator('.quick-capture-device-icon svg').count(), 1);
    assert.equal(await deviceCard.locator('.quick-capture-device-state svg').count(), 1);
    assert.equal(await deviceCard.getAttribute('data-availability'), 'online');
    assert.equal(await deviceCard.getByRole('button', {name: 'Smartphone trennen'}).innerText(), 'Trennen');
    assert.ok((await deviceCard.boundingBox()).width <= 560);
    assert.equal(await page.locator('.quick-capture-connection-status').count(), 0);
    await page.locator('main [data-act="goto-home"]').click();
    await page.locator('.collection-heading').waitFor();
    await page.locator('.site-header [data-act="new"]').click();
    const form = page.locator('#bottling-form');
    await form.locator('[name="name"]').fill('Quick capture test');
    await form.locator('[name="subtitle"]').fill('Limited release');
    await page.waitForFunction(() => document.querySelector('[name="firstInventoryNumber"]')?.value?.length > 0);
    const number = await form.locator('[name="firstInventoryNumber"]').inputValue();
    await form.locator('button[type="submit"]').click();
    const active = phone.page.locator('.quick-capture-active');
    await active.locator('h3').filter({hasText: 'Quick capture test'}).waitFor();
    assert.equal(await active.locator('h3 > .ds-heading-subtitle').innerText(), 'Limited release');
    assert.ok((await active.innerText()).includes(number));
    assert.equal(await active.locator('[data-act="scan"], [data-act="scan-into-bottle"]').count(), 0);
    const id = await active.locator('input[data-bottle-photos]').first().getAttribute('data-bottle-photos');
    await active.locator('input[data-bottle-photos]').first().setInputFiles('tests/fixtures/photo-import-reference.png');
    await active.locator('[data-photo-tile]').waitFor();
    await phone.page.locator('[data-act="quick-capture-finish"]').click();
    await active.waitFor({state: 'detached'});
    const collection = (await api(base, '/api/collection')).data;
    const bottling = collection.bottlings.find(item => item.name === 'Quick capture test');
    assert.equal(bottling.bottles[0].id, id);
    assert.equal(bottling.bottles[0].photos.length, 1);
    await page.locator('#menu-button').click();
    await page.locator('#site-drawer [data-act="goto-quick-capture"]').click();
    await page.locator('.quick-capture-device-status').waitFor();
    const completed = page.locator('[data-reconcile-key="capture-completed-list"]');
    await completed.waitFor();
    await completed.locator('summary').click();
    const finishedBottle = completed.locator('.quick-capture-queue-item [data-act="open"][data-bottle-id]');
    assert.equal(await finishedBottle.innerText(), 'Flaschendetails öffnen');
    assert.equal(await finishedBottle.getAttribute('data-bottle-id'), id);
    assert.equal(await finishedBottle.getAttribute('data-id'), bottling.id);
    await finishedBottle.click();
    await page.locator(`#bottle-${id}.scanned-bottle`).waitFor();
    await page.locator('#menu-button').click();
    await page.locator('#site-drawer [data-act="goto-quick-capture"]').click();
    await page.locator('.quick-capture-device-status').waitFor();
    await phone.page.locator('[data-act="quick-capture-end"]').click();
    await phone.page.locator('[data-act="quick-capture-scan"]').waitFor();
    assert.equal(await phone.page.locator('[data-act="quick-capture-start"]').isVisible(), false);
    await page.getByText('Noch kein Smartphone gekoppelt', {exact: true}).waitFor();
    // Pair again from inside the mobile app, through the shared scanner's image path.
    const qrBytes = Buffer.from((await page.locator('.quick-capture-qr').getAttribute('src')).split(',')[1], 'base64');
    assert.equal(await phone.page.locator('#quick-capture-join-form').isVisible(), false);
    assert.equal(await phone.page.locator('[name="captureDeviceName"]').inputValue(), 'Mein iPhone');
    await phone.page.locator('[data-act="quick-capture-scan"]').click();
    await phone.page.locator('#scan-reader').waitFor();
    assert.equal(await phone.page.locator('[data-act="submit-code"]').count(), 0);
    await phone.page.locator('#scan-file').setInputFiles({name: 'pairing.png', mimeType: 'image/png', buffer: qrBytes});
    await phone.page.locator('[data-act="quick-capture-end"]').waitFor();
    await page.locator('.quick-capture-device-status').waitFor();
    await page.locator('.quick-capture-device-status').getByText('Mein iPhone', {exact: true}).waitFor();
  });
});

test('browser: capture device settings stay open during queue refresh and keep the edited name', async () => {
  await session(async ({page, open, base}) => {
    const producer = await api(base, '/api/quick-capture/start', 'POST', {});
    assert.equal(producer.status, 201);
    await page.setViewportSize({width: 390, height: 844});
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'userAgent', {configurable: true, value: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1'});
    });
    await open({query: `?view=quick-capture#wcm-capture=${producer.data.code}`});
    await page.locator('[data-act="quick-capture-end"]').waitFor();
    await page.locator('.capture-header-mobile .capture-header-button').waitFor();
    const settings = page.locator('details').filter({has: page.locator('[name="captureDeviceName"]')});
    const field = settings.locator('[name="captureDeviceName"]');
    await settings.locator('summary').click();
    await field.fill('Mein neues iPhone');
    // Enqueue a real bottle so the next receiver poll must reconcile the page.
    const created = await api(base, '/api/bottlings', 'POST', {name: 'Capture refresh fixture', firstBottle: {inventoryNumber: '0001'}});
    assert.equal(created.status, 201);
    const response = await fetch(`${base}/api/quick-capture/items`, {
      method: 'POST', headers: {'Content-Type': 'application/json', 'X-WCM-Capture': producer.data.token},
      body: JSON.stringify({bottlingId: created.data.bottling.id, bottleId: created.data.bottle.id}),
    });
    assert.ok(response.ok);
    await page.locator('.quick-capture-active h3').filter({hasText: 'Capture refresh fixture'}).waitFor();
    assert.equal(await settings.evaluate(node => node.open), true, 'polling must not close device settings');
    assert.equal(await field.isVisible(), true);
    assert.equal(await field.inputValue(), 'Mein neues iPhone');
    await settings.locator('[data-act="quick-capture-save-device"]').click();
    await page.waitForFunction(() => document.querySelector('[data-act="quick-capture-save-device"]')?.disabled === false);
    const status = await fetch(`${base}/api/quick-capture/status`, {headers: {'X-WCM-Capture': producer.data.token}});
    assert.equal((await status.json()).device.name, 'Mein neues iPhone');
    assert.equal(await settings.evaluate(node => node.open), true);
    await settings.locator('summary').click();
    assert.equal(await settings.evaluate(node => node.open), false);
  });
});

test('browser: pairing QR images remain decodable across payloads and rotated fallback', async () => {
  await session(async ({page, open}) => {
    await open({query: '?view=quick-capture'});
    const results = await page.evaluate(async () => {
      const {resourceUrl} = await import(new URL('js/ui/resource-url.js', document.querySelector('script[type="module"][src]').src).href);
      const {scanPairingImage} = await import(resourceUrl('/js/features/scanner/pairing-image.js'));
      const {captureQrImage, capturePairingUrl} = await import(resourceUrl('/js/features/quick-capture-qr.js'));
      await new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = resourceUrl('/vendor/html5-qrcode.min.js');
        script.onload = resolve;
        script.onerror = reject;
        document.head.append(script);
      });
      const target = document.createElement('div');
      target.id = 'test-qr-decoder-corpus';
      document.body.append(target);
      const scanner = new window.Html5Qrcode(target.id, {formatsToSupport: [window.Html5QrcodeSupportedFormats.QR_CODE], useBarCodeDetectorIfSupported: false});
      const urls = [
        capturePairingUrl('7780b304026c8b7e', 'http://127.0.0.1:36701/'),
        capturePairingUrl('c3f60f80263117c3', 'http://127.0.0.1:36701/'),
        capturePairingUrl('7009a85c5e266bde', 'http://127.0.0.1:36701/'),
        capturePairingUrl('abcdef0123456789', 'https://whisky.example:3543/'),
        capturePairingUrl('0123456789abcdef', 'https://[2001:db8::1]:3543/'),
        capturePairingUrl('ffffffffffffffff', 'https://whisky.collection.example.org/'),
      ];
      const decoded = [];
      let fallbackCalls = 0;
      let failedCalls = 0;
      let rejected = false;
      try {
        for (const url of urls) {
          const bytes = Uint8Array.from(atob(captureQrImage(url).split(',')[1]), char => char.charCodeAt(0));
          const file = new File([bytes], 'pairing.png', {type: 'image/png'});
          decoded.push(await scanPairingImage(scanner, file, false));
          if (url === urls[0]) {
            // Exercise the alternate image path with the real decoder after a
            // deliberate first-pass miss. The final result must be decoded from
            // the transformed image, never obtained from the expected URL.
            const firstMiss = {scanFile: async (image, showImage) => {
              fallbackCalls++;
              if (fallbackCalls === 1) throw Error('No MultiFormat Readers were able to detect the code.');
              if (image === file) throw Error('Fallback did not transform the image');
              return scanner.scanFile(image, showImage);
            }};
            decoded.push(await scanPairingImage(firstMiss, file, false));
            // A decoder that never finds a symbol must not turn a failure into success.
            try {
              await scanPairingImage({scanFile: async () => {
                failedCalls++;
                throw Error('No MultiFormat Readers were able to detect the code.');
              }}, file, false);
            }
            catch (error) {rejected = error.message === 'No MultiFormat Readers were able to detect the code.';}
          }
        }
      }
      finally {scanner.clear(); target.remove();}
      return {decoded, expected: [urls[0], ...urls], fallbackCalls, failedCalls, rejected};
    });
    assert.deepEqual(results.decoded, results.expected);
    assert.ok(results.fallbackCalls >= 2 && results.fallbackCalls <= 4);
    assert.equal(results.failedCalls, 4);
    assert.equal(results.rejected, true);
  });
});

test('browser: capture session management confirms closure and frees an orphaned guest slot', async () => {
  await session(async ({page, open, base}) => {
    const orphan = await api(base, '/api/quick-capture/start', 'POST', {});
    assert.equal(orphan.status, 201);
    await open({query: '?view=quick-capture'});
    await page.locator('[data-act="quick-capture-start"]').click();
    await page.locator('.quick-capture-qr').waitFor();
    await page.locator('[data-act="quick-capture-manage"]').click();
    const dialog = page.locator('#modal-root');
    await dialog.getByText('Aktuelle Sitzung', {exact: true}).waitFor();
    const rows = dialog.locator('.quick-capture-management section');
    assert.equal(await rows.count(), 2);
    const orphanRow = rows.filter({has: page.getByText('Schnellerfassungssitzung', {exact: true})});
    await orphanRow.locator('[data-act="quick-capture-manage-end"]').click();
    await dialog.locator('[data-act="close-modal"]').last().click();
    assert.equal(await rows.count(), 2);
    await orphanRow.locator('[data-act="quick-capture-manage-end"]').click();
    await dialog.locator('[data-act="modal-confirm-accept"]').click();
    await orphanRow.waitFor({state: 'detached'});
    assert.equal(await rows.count(), 1);
    const response = await fetch(base + '/api/quick-capture/status', {headers: {'X-WCM-Capture': orphan.data.token}});
    assert.equal(response.status, 404);
    await page.setViewportSize({width: 390, height: 844});
    const bounds = await dialog.locator('.dialog').boundingBox();
    assert.ok(bounds && bounds.x >= -1 && bounds.x + bounds.width <= 391);
    await rows.locator('[data-act="quick-capture-manage-end"]').click();
    await dialog.locator('[data-act="modal-confirm-accept"]').click();
    await dialog.getByText('Keine aktiven Schnellerfassungssitzungen.', {exact: true}).waitFor();
    await dialog.locator('[data-act="close-modal"]').first().click();
    await page.locator('[data-act="quick-capture-start"]').waitFor();
  });
});

test('browser: quick capture shares photo ordering, persists the order and recovers after rejection', async () => {
  await session(async ({page, open, base}) => {
    const producer = await api(base, '/api/quick-capture/start', 'POST', {});
    assert.equal(producer.status, 201);
    const created = await api(base, '/api/bottlings', 'POST', {name: 'Capture photo order', firstBottle: {inventoryNumber: 'ORDER-1'}});
    assert.equal(created.status, 201);
    const {bottling, bottle} = created.data;
    assert.equal((await api(base, '/api/settings', 'PATCH', {photoAutomation: {cutout: false, adjustments: false}})).status, 200);
    const queued = await fetch(`${base}/api/quick-capture/items`, {
      method: 'POST', headers: {'Content-Type': 'application/json', 'X-WCM-Capture': producer.data.token},
      body: JSON.stringify({bottlingId: bottling.id, bottleId: bottle.id}),
    });
    assert.ok(queued.ok);
    await page.setViewportSize({width: 390, height: 844});
    await open({query: `?view=quick-capture#wcm-capture=${producer.data.code}`});
    const active = page.locator('.quick-capture-active');
    const tiles = active.locator('[data-photo-tile]');
    const finish = active.locator('[data-act="quick-capture-finish"]');
    const photoInput = active.locator('input[data-bottle-photos][multiple]');
    const order = () => tiles.evaluateAll(nodes => nodes.map(node => node.dataset.photoId));

    const stored = async () => (await api(base, '/api/collection')).data.bottlings.find(item => item.id === bottling.id).bottles[0].photos.map(photo => photo.id);

    const waitOrder = expected => page.waitForFunction(ids => JSON.stringify([...document.querySelectorAll('.quick-capture-active [data-photo-tile]')].map(tile => tile.dataset.photoId)) === JSON.stringify(ids), expected);
    await active.waitFor();
    await photoInput.setInputFiles(['tests/fixtures/photo-import-reference.png', 'tests/fixtures/photo-import-reference.png', 'tests/fixtures/photo-import-reference.png']);
    await page.waitForFunction(() => document.querySelectorAll('.quick-capture-active [data-photo-tile]').length === 3 && !document.querySelector('[data-act="quick-capture-finish"]').disabled);
    const original = await order();
    assert.equal(new Set(original).size, 3);
    assert.deepEqual(await stored(), original);
    assert.ok(await tiles.first().locator('[data-dir="-1"]').isDisabled());
    assert.ok(await tiles.last().locator('[data-dir="1"]').isDisabled());
    assert.equal(await active.locator('[data-photo-drag]').count(), 3);

    // A rejected reorder must not update the UI or stored order, and must release its lock.
    const endpoint = `**/api/bottles/${bottle.id}/photos/order`;
    let rejected = 0;
    await page.route(endpoint, async route => {
      rejected++;
      await route.fulfill({status: 409, contentType: 'application/json', headers: {'Access-Control-Allow-Origin': '*'}, body: JSON.stringify({errorCode: 'api.errors.photoOrderContainsUnknownOrDuplicateIDs'})});
    });
    await tiles.nth(1).locator('[data-dir="-1"]').click();
    await page.waitForFunction(() => !document.querySelector('[data-act="quick-capture-finish"]').disabled);
    assert.equal(rejected, 1);
    assert.deepEqual(await order(), original);
    assert.deepEqual(await stored(), original);
    await page.unroute(endpoint);

    // The accessible arrows use the same persistent order as a pointer gesture.
    await tiles.nth(1).locator('[data-dir="-1"]').click();
    const arrowOrder = [original[1], original[0], original[2]];
    await waitOrder(arrowOrder);
    assert.deepEqual(await stored(), arrowOrder);
    const grip = tiles.last().locator('[data-photo-drag]');
    await grip.scrollIntoViewIfNeeded();
    await tiles.first().scrollIntoViewIfNeeded();
    const from = await grip.boundingBox();
    const to = await tiles.first().boundingBox();
    assert.ok(from && to);
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, {steps: 8});
    await page.mouse.up();
    const finalOrder = [original[2], original[1], original[0]];
    await waitOrder(finalOrder);
    assert.deepEqual(await stored(), finalOrder);
    // Polling must not restore the old snapshot. Confirm the order across a real queue read.
    await page.waitForResponse(response => response.url().endsWith('/api/quick-capture') && response.status() === 200);
    assert.deepEqual(await order(), finalOrder);
    await finish.click();
    await active.waitFor({state: 'detached'});
    assert.deepEqual(await stored(), finalOrder);
  });
});


test('browser: quick capture sorts camera photos using native touch gestures', {skip: browserEngine !== 'chromium' && 'Native touch injection uses Chromium CDP'}, async () => {
  await session(async ({page, open, base}) => {
    const producer = await api(base, '/api/quick-capture/start', 'POST', {});
    assert.equal(producer.status, 201);
    const created = await api(base, '/api/bottlings', 'POST', {name: 'Touch capture order', firstBottle: {inventoryNumber: 'TOUCH-1'}});
    assert.equal(created.status, 201);
    const {bottling, bottle} = created.data;
    assert.equal((await api(base, '/api/settings', 'PATCH', {photoAutomation: {cutout: false, adjustments: false}})).status, 200);
    assert.ok((await fetch(`${base}/api/quick-capture/items`, {
      method: 'POST', headers: {'Content-Type': 'application/json', 'X-WCM-Capture': producer.data.token},
      body: JSON.stringify({bottlingId: bottling.id, bottleId: bottle.id}),
    })).ok);
    await page.setViewportSize({width: 320, height: 844});
    const client = await page.context().newCDPSession(page);
    try {
      await client.send('Emulation.setTouchEmulationEnabled', {enabled: true, maxTouchPoints: 1});
      await open({query: `?view=quick-capture#wcm-capture=${producer.data.code}`});
      const active = page.locator('.quick-capture-active');
      const tiles = active.locator('[data-photo-tile]');
      const camera = active.locator('input[data-bottle-photos][capture]');
      const finish = active.locator('[data-act="quick-capture-finish"]');
      await active.waitFor();
      for (let count = 1; count <= 3; count++) {
        await camera.setInputFiles('tests/fixtures/photo-import-reference.png');
        await page.waitForFunction(count => document.querySelectorAll('.quick-capture-active [data-photo-tile]').length === count && !document.querySelector('[data-act="quick-capture-finish"]').disabled, count);
      }
      const order = () => tiles.evaluateAll(nodes => nodes.map(node => node.dataset.photoId));

      const stored = async () => (await api(base, '/api/collection')).data.bottlings.find(item => item.id === bottling.id).bottles[0].photos.map(photo => photo.id);

      const waitOrder = expected => page.waitForFunction(ids => JSON.stringify([...document.querySelectorAll('.quick-capture-active [data-photo-tile]')].map(tile => tile.dataset.photoId)) === JSON.stringify(ids), expected);

      const drag = async (source, target, cancel = false) => {
        await source.scrollIntoViewIfNeeded();
        await target.scrollIntoViewIfNeeded();
        const from = await source.boundingBox(), to = await target.boundingBox();
        const start = {x: from.x + from.width / 2, y: from.y + from.height / 2};
        const end = {x: to.x + to.width / 2, y: to.y + to.height / 2};
        const viewport = page.viewportSize();
        assert.ok([start, end].every(point => point.x >= 0 && point.x < viewport.width && point.y >= 0 && point.y < viewport.height));
        await client.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [{...start, id: 1}]});
        for (let i = 1; i <= 8; i++) {
          const point = {x: start.x + (end.x - start.x) * i / 8, y: start.y + (end.y - start.y) * i / 8, id: 1};
          await client.send('Input.dispatchTouchEvent', {type: 'touchMove', touchPoints: [point]});
        }
        await client.send('Input.dispatchTouchEvent', {type: cancel ? 'touchCancel' : 'touchEnd', touchPoints: []});
      };
      const original = await order();
      assert.deepEqual(await stored(), original);
      assert.equal(await active.locator('[data-photo-drag]').count(), 3);
      for (let index = 0; index < 3; index++) {
        const grip = tiles.nth(index).locator('[data-photo-drag]');
        assert.ok(await grip.isVisible(), 'every capture tile has a visible drag handle');
        assert.ok(await grip.isEnabled());
        assert.equal(await grip.evaluate(node => getComputedStyle(node).touchAction), 'none');
      }
      await drag(tiles.first().locator('[data-photo-drag]'), tiles.last());
      const gripOrder = [original[1], original[2], original[0]];
      await waitOrder(gripOrder);
      assert.deepEqual(await stored(), gripOrder);
      await drag(tiles.last().locator('.photo-open'), tiles.first(), true);
      assert.deepEqual(await order(), gripOrder, 'cancelled touch drag must not reorder');
      assert.deepEqual(await stored(), gripOrder);
      await drag(tiles.last().locator('.photo-open'), tiles.first());
      await waitOrder(original);
      assert.deepEqual(await stored(), original);
      await page.setViewportSize({width: 390, height: 844});
      await active.screenshot({path: 'test-artifacts/quick-capture-photo-order-390.png', animations: 'disabled'});
      await drag(tiles.first().locator('.photo-open'), tiles.last());
      await waitOrder(gripOrder);
      assert.deepEqual(await stored(), gripOrder);
      await finish.click();
      await active.waitFor({state: 'detached'});
      assert.deepEqual(await stored(), gripOrder);
    } finally {
      await client.detach();
    }
  });
});


test('browser: quick capture edits and deletes a stored photo in the shared editor without leaving the queue', async () => {
  await session(async ({page, open, base}) => {
    const producer = (await api(base, '/api/quick-capture/start', 'POST', {})).data;
    const created = await api(base, '/api/bottlings', 'POST', {name: 'Capture photo correction', firstBottle: {inventoryNumber: 'EDIT-1'}});
    const {bottling, bottle} = created.data;
    assert.equal(created.status, 201);
    assert.equal((await api(base, '/api/settings', 'PATCH', {photoAutomation: {cutout: false, adjustments: false}})).status, 200);
    assert.ok((await fetch(`${base}/api/quick-capture/items`, {
      method: 'POST', headers: {'Content-Type': 'application/json', 'X-WCM-Capture': producer.token},
      body: JSON.stringify({bottlingId: bottling.id, bottleId: bottle.id}),
    })).ok);
    await page.setViewportSize({width: 390, height: 844});
    await open({query: `?view=quick-capture#wcm-capture=${producer.code}`});
    const active = page.locator('.quick-capture-active');
    await active.waitFor();
    await active.locator('input[data-bottle-photos][capture]').setInputFiles('tests/fixtures/photo-import-reference.png');
    const tile = active.locator('[data-photo-tile]');
    const pen = tile.locator('[data-act="photo-editor-open"]');
    const remove = tile.locator('[data-act="delete-photo"]');
    await pen.waitFor();
    await page.waitForFunction(() => document.querySelector('.quick-capture-active [data-act="photo-editor-open"]')?.disabled === false);
    const photoId = await tile.getAttribute('data-photo-id');
    const stored = async () => (await api(base, `/api/bottlings/${bottling.id}`)).data.bottling.bottles[0].photos;
    const original = (await stored())[0];
    assert.equal(original.id, photoId);
    const image = 'data:image/png;base64,' + fs.readFileSync(new URL('../fixtures/photo-cutout-transparent.png', import.meta.url)).toString('base64');
    const cutout = await api(base, `/api/bottles/${bottle.id}/photos/${photoId}/cutout`, 'PUT', {image});
    assert.equal(cutout.status, 200);
    await tile.locator('img[src*="cutout-"]').waitFor();
    await pen.click();
    await page.waitForFunction(() => document.querySelector('[data-photo-slider="exposure"]')?.disabled === false);
    await page.locator('[data-photo-editor-tab="adjustments"]').click();
    await page.locator('[data-photo-slider="exposure"]').evaluate(el => {
      el.value = '0.6'; el.dispatchEvent(new Event('input', {bubbles: true}));
    });
    await page.locator('[data-act="photo-editor-save"]').click();
    await page.locator('[data-photo-editor]').waitFor({state: 'detached'});
    await tile.locator('img[src*="edit-"]').waitFor();
    assert.equal((await stored())[0].cutout.adjustment.settings.exposure, .6);
    assert.equal((await stored())[0].path, original.path);
    await pen.click();
    await page.waitForFunction(() => document.querySelector('[data-photo-slider="exposure"]')?.disabled === false);
    assert.equal(Number(await page.locator('[data-photo-slider="exposure"]').inputValue()), .6);
    await page.locator('[data-photo-editor-tab="cutout"]').click();
    await page.locator('[data-act="photo-editor-remove-cutout"]').click();
    await page.waitForFunction(() => document.querySelector('[data-photo-editor]')?.dataset.photoPreviewSource === 'original' &&
      document.querySelector('[data-act="photo-editor-remove-cutout"]')?.hidden);
    assert.equal(await page.locator('[data-photo-editor]').count(), 1, 'cutout removal preserves editor');
    await page.locator('[data-photo-editor] [data-act="close-modal"]').click();
    await page.waitForFunction(() => {
      const tile = document.querySelector('.quick-capture-active [data-photo-tile]');
      return tile && !tile.querySelector('.photo-cutout-badge') && !tile.querySelector('[data-act="delete-photo"]').disabled;
    });
    assert.equal((await stored())[0].cutout, undefined);
    assert.equal((await stored())[0].path, original.path);
    await remove.click();
    await page.locator('#modal-root [data-act="close-modal"]').first().click();
    assert.equal((await stored()).length, 1);
    await remove.click();
    await page.locator('#modal-root [data-act="confirm-action"]').click();
    await tile.waitFor({state: 'detached'});
    assert.deepEqual(await stored(), []);
    await active.locator('[data-act="quick-capture-finish"]').click();
    await page.locator('#modal-root [data-act="modal-confirm-accept"]').waitFor();
    await page.locator('#modal-root [data-act="close-modal"]').first().click();
    assert.ok(await active.isVisible());
  });
});

test('browser: retry after a lost photo response reuses the saved original', async () => {
  await session(async ({page, open, base}) => {
    const {data: producer} = await api(base, '/api/quick-capture/start', 'POST', {});
    const {data: {bottling, bottle}} = await api(base, '/api/bottlings', 'POST', {name: 'Retry'});
    const response = await fetch(`${base}/api/quick-capture/items`, {
      method: 'POST', headers: {'Content-Type': 'application/json', 'X-WCM-Capture': producer.token},
      body: JSON.stringify({bottlingId: bottling.id, bottleId: bottle.id}),
    });
    assert.ok(response.ok);
    await open({query: `?view=quick-capture#wcm-capture=${producer.code}`});
    const ids = [];
    await page.route(`**/api/bottles/${bottle.id}/photos`, async route => {
      ids.push(route.request().postDataJSON().creationId);
      const saved = await route.fetch();
      assert.ok(saved.ok());
      if (ids.length === 1) await route.abort();
      else await route.fulfill({response: saved});
    });
    await page.locator('input[data-bottle-photos]').first().setInputFiles('tests/fixtures/photo-import-reference.png');
    await page.locator('[data-act="quick-capture-retry"]').click();
    await page.locator('[data-act="modal-confirm-accept"]').click();
    await page.waitForFunction(() => !document.querySelector('[data-act="quick-capture-finish"]')?.disabled && document.querySelectorAll('[data-photo-tile]').length === 1);
    const photos = (await api(base, '/api/collection')).data.bottlings[0].bottles[0].photos;
    assert.equal(photos.length, 1);
    assert.deepEqual(ids, [photos[0].id, photos[0].id]);
  });
});
