import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {session} from './support.js';
import {requestJson as api} from '../helpers/server.js';

const png = fs.readFileSync(new URL('../fixtures/photo-import-reference.png', import.meta.url));

test('browser: quick-entry photos use the shared editable photo gallery and persist', async () => {
  await session(async ({page, open, base}) => {
    assert.equal((await api(base, '/api/settings', 'PATCH', {photoAutomation: {cutout: false, adjustments: true}})).status, 200);
    await open({query: '?view=quick-capture'});
    await page.locator('[name="captureProfileId"]').waitFor();
    await page.locator('[data-act="quick-capture-profile-manage"]').click();
    await page.locator('[data-act="quick-capture-profile-new"]').click();
    await page.locator('[name="profileName"]').fill('Photo Samples');
    await page.locator('#quick-capture-profile-form button[type="submit"]').click();
    await page.locator('#quick-capture-entry-form').waitFor();
    await page.locator('[name="entry-name"]').fill('Shared Gallery Sample');
    await page.locator('#quick-capture-entry-form input[name="photos"]').setInputFiles({name: 'sample.png', mimeType: 'image/png', buffer: png});
    await page.locator('#quick-capture-entry-form [data-draft-photo-list] .photo-tile').waitFor();
    assert.equal(await page.locator('#quick-capture-entry-form .quick-capture-entry-preview').count(), 0);
    await page.locator('#quick-capture-entry-form [data-draft-photo-list] [data-act="photo-editor-open"]').click();
    await page.locator('#modal-root').getByText('Flaschenbild bearbeiten').first().waitFor();
    await page.locator('#modal-root [data-act="close-modal"]').first().click();
    await page.locator('#quick-capture-entry-form button[type="submit"]').click();
    await page.getByText('In diesem Durchgang erfasst: 1').waitFor();
    const collection = await api(base, '/api/collection');
    const release = collection.data.bottlings.find(item => item.name === 'Shared Gallery Sample');
    assert.ok(release);
    assert.equal(release.bottles[0].photos.length, 1);
    assert.ok(release.bottles[0].photos[0].adjustment, 'configured adjustments were persisted');
  });
});
