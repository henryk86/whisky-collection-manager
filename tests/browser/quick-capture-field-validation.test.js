import test from 'node:test';
import assert from 'node:assert/strict';
import {session} from './support.js';
import {requestJson as api} from '../helpers/server.js';

test('browser: capture accepts 0.5 ml and applies valid hidden fixed metadata from a server-validated profile', async () => {
  await session(async ({page, open, base}) => {
    const initial = await api(base, '/api/quick-capture/profiles');
    const id = '11111111-1111-4111-8111-111111111111';
    const profile = {id, name: 'Half-millilitre profile', target: 'sample', queuePhotos: false,
      fields: [
        {key: 'name', required: true, remember: false, defaultValue: ''},
        {key: 'volumeMl', required: true, remember: false, defaultValue: '0.5'},
        {key: 'abv', required: false, remember: false, fixed: true, defaultValue: '40.55'},
        {key: 'purchaseDate', required: false, remember: false, fixed: true, defaultValue: '2024-02-29'},
      ]};
    assert.equal((await api(base, '/api/quick-capture/profiles', 'PUT', {
      revision: initial.data.revision, profiles: [profile],
    })).status, 200);
    await open({query: '?view=quick-capture'});
    await page.locator('[name="captureProfileId"]').waitFor();
    await page.locator('[name="captureProfileId"]').selectOption(id);
    await page.locator('#quick-capture-entry-form').waitFor();
    assert.equal(await page.locator('[name="entry-volumeMl"]').getAttribute('step'), 'any');
    assert.equal(await page.locator('[name="entry-volumeMl"]').inputValue(), '0.5');
    assert.equal(await page.locator('[name="entry-abv"]').count(), 0, 'fixed ABV is not a visible input');
    await page.locator('[name="entry-name"]').fill('Tiny legal sample');
    await page.locator('#quick-capture-entry-form button[type="submit"]').click();
    await page.getByText('In diesem Durchgang erfasst: 1').waitFor();
    const collection = await api(base, '/api/collection');
    const result = collection.data.bottlings.find(item => item.name === 'Tiny legal sample');
    assert.ok(result);
    assert.equal(result.abv, 40.55);
    assert.equal(result.bottles[0].volumeMl, 0.5);
    assert.equal(result.bottles[0].purchaseDate, '2024-02-29');
  });
});
