import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {session} from './support.js';

const good = {id: '11111111-1111-4111-8111-111111111111', name: 'Good', target: 'sample', queuePhotos: true,
  fields: [{key: 'name', required: true, remember: false, defaultValue: ''}]};
const damaged = {...good, id: '22222222-2222-4222-8222-222222222222', name: 'Old profile',
  fields: [{key: 'unknownField', required: false, remember: false, defaultValue: 'legacy'}]};

test('browser: a damaged profile is excluded from capture and explicitly editable without affecting a healthy profile', async () => {
  await session(async ({page, open, dir, base}) => {
    const filename = path.join(dir, 'data', 'capture-profiles.json');
    fs.writeFileSync(filename, JSON.stringify({guest: [good, damaged]}));
    await open({query: '?view=quick-capture'});
    await page.locator('[name="captureProfileId"]').waitFor();
    assert.deepEqual(await page.locator('[name="captureProfileId"] option').allTextContents(),
      ['Fotoerfassung mit Smartphone', 'Good']);
    assert.equal(await page.locator('.quick-capture-qr').count(), 0, 'opening capture does not create pairing');
    await page.getByText('Ein Profil ist beschädigt', {exact: false}).first().waitFor();
    await page.locator('[data-act="quick-capture-profile-manage"]').click();
    await page.locator('[data-act="quick-capture-profile-repair-one"]').waitFor();
    await page.locator('[data-act="quick-capture-profile-repair-one"]').click();
    await page.locator('#quick-capture-profile-repair-form').waitFor();
    assert.match(await page.locator('[name="captureRepairJson"]').inputValue(), /unknownField/);
    for (const [width, theme] of [[390, 'dark'], [1440, 'light']]) {
      await page.setViewportSize({width, height: 900});
      await page.evaluate(value => {document.documentElement.dataset.theme = value;}, theme);
      const geometry = await page.evaluate(() => ({
        width: document.documentElement.clientWidth,
        scroll: document.documentElement.scrollWidth,
        editor: document.querySelector('#quick-capture-profile-repair-form')?.getBoundingClientRect().width,
      }));
      assert.ok(geometry.scroll <= geometry.width + 1, `${width}px ${theme}: unexpected horizontal overflow`);
      assert.ok(geometry.editor > 0 && geometry.editor <= geometry.width,
        `${width}px ${theme}: repair form must remain within the viewport`);
    }
    const corrected = {...damaged, fields: [{key: 'volumeMl', required: true, remember: false, defaultValue: '50'}]};
    await page.locator('[name="captureRepairJson"]').fill(JSON.stringify(corrected, null, 2));
    await page.locator('#quick-capture-profile-repair-form button[type="submit"]').click();
    await page.locator('#quick-capture-profile-repair-form').waitFor({state: 'detached'});
    await page.locator('[data-act="quick-capture-profile-manage"]').click();
    assert.equal(await page.locator('[data-act="quick-capture-profile-repair-one"]').count(), 0);
    assert.equal(await page.locator('[data-act="quick-capture-profile-edit-one"]').count(), 2);
    const persisted = await (await fetch(base + '/api/quick-capture/profiles')).json();
    assert.deepEqual(persisted.profiles, [good, corrected]);
    assert.deepEqual(persisted.invalidProfiles, []);
  });
});

test('browser: an unreadable sidecar leaves standard capture visible while profile management is disabled', async () => {
  await session(async ({page, open, dir}) => {
    const filename = path.join(dir, 'data', 'capture-profiles.json');
    fs.writeFileSync(filename, '{invalid');
    await open({query: '?view=quick-capture'});
    await page.locator('[name="captureProfileId"]').waitFor();
    assert.equal(await page.locator('[name="captureProfileId"]').inputValue(), 'standard');
    assert.equal(await page.locator('[data-act="quick-capture-profile-manage"]').isDisabled(), true);
    await page.getByText('Die Profildatei ist beschädigt', {exact: false}).first().waitFor();
    assert.equal(await page.locator('.quick-capture-qr').count(), 0);
    assert.equal(fs.readFileSync(filename, 'utf8'), '{invalid');
  });
});
