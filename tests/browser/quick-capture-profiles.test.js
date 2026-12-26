import test from 'node:test';
import assert from 'node:assert/strict';
import {session} from './support.js';
import {requestJson as api} from '../helpers/server.js';

test('browser: standard capture remains paired workflow while profiles add optional repeated entry', async () => {
  await session(async ({page, open, base}) => {
    await open({query: '?view=quick-capture'});
    await page.locator('[name="captureProfileId"]').waitFor();
    assert.equal(await page.locator('[name="captureProfileId"]').inputValue(), 'standard');
    assert.equal(await page.locator('#quick-capture-entry-form').count(), 0);
    assert.equal(await page.locator('.quick-capture-qr').count(), 0, 'No session starts without user action');
    await page.locator('[data-act="quick-capture-start"]').click();
    await page.locator('.quick-capture-qr').waitFor();
    await page.locator('[data-act="quick-capture-end"]').waitFor();
    await page.locator("[data-act=\"quick-capture-profile-manage\"]").click();
    await page.locator('[data-act="quick-capture-profile-new"]').click();
    await page.locator('#quick-capture-profile-form').waitFor();
    assert.equal(await page.locator('.quick-capture-field-config').count(), 7);
    assert.equal(await page.locator('[data-field-key="caskNumber"]').count(), 0);
    await page.locator('[name="captureNewField"]').selectOption('caskNumber');
    await page.locator('[data-act="quick-capture-field-add"]').click();
    await page.locator('[data-field-key="caskNumber"]').waitFor();
    await page.locator('[name="profile-default-caskNumber"]').fill('Sherry Butt');
    await page.locator('[name="captureNewField"]').selectOption('whiskybaseUrl');
    await page.locator('[data-act="quick-capture-field-add"]').click();
    await page.locator('[data-field-key="whiskybaseUrl"] [data-act="quick-capture-field-remove"]').click();
    assert.equal(await page.locator('[data-field-key="whiskybaseUrl"]').count(), 0);
    assert.equal(await page.locator('[name="profile-default-caskNumber"]').inputValue(), 'Sherry Butt');
    await page.locator('[name="profileName"]').fill('My Samples');
    await page.locator('#quick-capture-profile-form button[type="submit"]').click();
    await page.locator('#quick-capture-entry-form').waitFor();
    assert.equal(await page.locator('[name="captureProfileId"]').inputValue() !== 'standard', true);
    await page.locator('[name="entry-name"]').fill('Sample from Browser Test');
    assert.equal(await page.locator('[name="entry-volumeMl"]').inputValue(), '50');
    assert.equal(await page.locator('[name="entry-caskNumber"]').inputValue(), 'Sherry Butt');
    assert.equal(await page.locator('[data-act="quick-capture-webcam"]').count(), 1);
    assert.equal(await page.locator('[data-act="quick-capture-camera-stop"]').count(), 0);
    assert.equal(await page.locator('[data-act="quick-capture-snapshot"]').count(), 0);
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'mediaDevices', {
        configurable: true,
        value: {getUserMedia: async () => new MediaStream()},
      });
    });
    await page.locator('[data-act="quick-capture-webcam"]').click();
    await page.locator('[data-act="quick-capture-camera-stop"]').waitFor();
    assert.equal(await page.locator('[data-act="quick-capture-webcam"]').count(), 0);
    assert.equal(await page.locator('[data-act="quick-capture-snapshot"]').count(), 1);
    await page.locator('[data-act="quick-capture-camera-stop"]').click();
    await page.locator('[data-act="quick-capture-webcam"]').waitFor();
    assert.equal(await page.locator('[data-act="quick-capture-camera-stop"]').count(), 0);
    const image = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAYAAADED76LAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAEklEQVR4nGM40WP0Hx9mGBkKACGFoUGE0QVRAAAAAElFTkSuQmCC', 'base64');
    await page.locator('#quick-capture-entry-form input[name="photos"]').setInputFiles({name: 'sample.png', mimeType: 'image/png', buffer: image});
    await page.locator('#quick-capture-entry-form .photo-tile').waitFor();
    assert.equal(await page.locator('#quick-capture-entry-form .photo-tile').count(), 1);
    await page.locator('#quick-capture-entry-form button[type="submit"]').click();
    await page.getByText('In diesem Durchgang erfasst: 1').waitFor();
    const collection = await api(base, '/api/collection');
    const release = collection.data.bottlings.find(item => item.name === 'Sample from Browser Test');
    assert.ok(release);
    assert.equal(release.caskNumber, 'Sherry Butt');
    assert.equal(release.bottles[0].volumeType, 'sample');
    assert.equal(release.bottles[0].volumeMl, 50);
    assert.equal(release.bottles[0].photos.length, 1);
    await page.locator('.quick-capture-queue li').filter({hasText: 'Sample from Browser Test'}).waitFor();
    await page.locator('[name="entry-name"]').fill('Second Sample from Browser Test');
    assert.equal(await page.locator('[name="entry-volumeMl"]').inputValue(), '50');
    await page.locator('#quick-capture-entry-form button[type="submit"]').click();
    await page.getByText('In diesem Durchgang erfasst: 2').waitFor();
    await page.locator('.quick-capture-queue li').filter({hasText: 'Second Sample from Browser Test'}).waitFor();
    await page.locator('[name="captureProfileId"]').selectOption('standard');
    assert.equal(await page.locator('#quick-capture-entry-form').count(), 0);
    assert.equal(await page.locator('[data-act="quick-capture-end"]').count(), 1);
  });
});
