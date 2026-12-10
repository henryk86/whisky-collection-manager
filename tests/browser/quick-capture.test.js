import test from 'node:test';
import assert from 'node:assert/strict';
import {session} from './support.js';
import {requestJson as api} from '../helpers/server.js';

test('browser: QR pairing opens the phone capture view with the exact bottle and subtitle', async () => {
  await session(async ({page, peer, open, base}) => {
    await open({query: '?view=quick-capture'});
    assert.equal(await page.locator('#quick-capture-join-form').isVisible(), false);
    assert.equal(await page.locator('.quick-capture-phone-setup').count(), 0);
    await page.setViewportSize({width: 600, height: 900});
    assert.equal(await page.locator('.quick-capture-phone-setup').count(), 0);
    assert.equal(await page.locator('[data-act="quick-capture-start"]').isVisible(), true);
    await page.locator('[data-act="quick-capture-switch-role"]').click();
    assert.equal(await page.locator('.quick-capture-laptop-setup').count(), 0);
    assert.equal(await page.locator('[data-act="quick-capture-scan"]').isVisible(), true);
    await page.locator('[data-act="quick-capture-switch-role"]').click();
    await page.setViewportSize({width: 1366, height: 900});
    await page.locator('[data-act="quick-capture-start"]').click();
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
