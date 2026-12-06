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
      const scanner = new window.Html5Qrcode(target.id, {formatsToSupport: [window.Html5QrcodeSupportedFormats.QR_CODE]});
      try {
        const bytes = Uint8Array.from(atob(image.src.split(',')[1]), char => char.charCodeAt(0));
        const file = new File([bytes], 'pairing.png', {type: 'image/png'});
        return await scanner.scanFile(file, false);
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
