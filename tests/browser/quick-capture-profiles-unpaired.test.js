import test from 'node:test';
import assert from 'node:assert/strict';
import {session} from './support.js';
import {requestJson as api} from '../helpers/server.js';

test('browser: profile entry works without a smartphone after explicitly starting a laptop session', async () => {
  await session(async ({page, open, base}) => {
    await open({query: '?view=quick-capture'});
    await page.locator('[name="captureProfileId"]').waitFor();
    assert.equal(await page.locator('.quick-capture-qr').count(), 0);
    await page.locator('[data-act="quick-capture-start"]').click();
    await page.locator('.quick-capture-qr').waitFor();
    await page.locator('[data-act="quick-capture-profile-manage"]').click();
    await page.locator('[data-act="quick-capture-profile-new"]').click();
    await page.locator('#quick-capture-profile-form').waitFor();
    await page.locator('[name="profileName"]').fill('Unpaired Samples');
    await page.locator('#quick-capture-profile-form button[type="submit"]').click();
    await page.locator('#quick-capture-entry-form').waitFor();
    assert.equal(await page.locator('.quick-capture-qr').count(), 1);
    assert.equal(await page.locator('[data-act="quick-capture-end"]').count(), 1);
    await page.locator('[name="entry-name"]').fill('Unpaired Test Sample');
    await page.locator('#quick-capture-entry-form button[type="submit"]').click();
    await page.getByText('In diesem Durchgang erfasst: 1').waitFor();
    const collection = await api(base, '/api/collection');
    const entry = collection.data.bottlings.find(item => item.name === 'Unpaired Test Sample');
    assert.ok(entry);
    assert.equal(entry.bottles[0].volumeType, 'sample');
    assert.equal(await page.locator('[data-act="quick-capture-end"]').count(), 1);
    await page.locator('[name="captureProfileId"]').selectOption('standard');
    assert.equal(await page.locator('#quick-capture-entry-form').count(), 0);
    assert.equal(await page.locator('.quick-capture-qr').count(), 1);
  });
});

test('browser: selecting an existing bottling hides immutable bottling fields and keeps bottle fields editable', async () => {
  await session(async ({page, open, base}) => {
    await open({query: '?view=quick-capture'});
    await page.locator('[name="captureProfileId"]').waitFor();
    await page.locator('[data-act="quick-capture-profile-manage"]').click();
    await page.locator('[data-act="quick-capture-profile-new"]').click();
    await page.locator('[name="profileName"]').fill('Existing Bottling Samples');
    await page.locator('#quick-capture-profile-form button[type="submit"]').click();
    await page.locator('#quick-capture-entry-form').waitFor();
    await page.locator('[name="entry-name"]').fill('Existing Sample Bottling');
    await page.locator('#quick-capture-entry-form button[type="submit"]').click();
    await page.getByText('In diesem Durchgang erfasst: 1').waitFor();
    const collection = await api(base, '/api/collection');
    const bottling = collection.data.bottlings.find(item => item.name === 'Existing Sample Bottling');
    assert.ok(bottling);
    const searchFeedback = page.locator('[data-capture-search-count]');
    assert.equal(await searchFeedback.isVisible(), false);
    await page.locator('[name="existingSearch"]').fill('E');
    assert.equal(await searchFeedback.isVisible(), true);
    assert.equal(await searchFeedback.innerText(), 'Mindestens 3 Zeichen eingeben');
    await page.locator('[name="existingSearch"]').fill('Ex');
    assert.equal(await searchFeedback.innerText(), 'Mindestens 3 Zeichen eingeben');
    assert.equal(await page.locator('[name="existingBottlingId"] option').count(), 1);
    await page.locator('[name="existingSearch"]').fill('no-such-bottling-98765');
    await page.getByText('Keine passenden Abfüllungen gefunden').waitFor();
    await page.locator('[name="existingSearch"]').fill('Existing Sample Bottling');
    await page.getByText('1 passende Abfüllung gefunden').waitFor();
    assert.equal(await page.locator('[name="existingBottlingId"] option').count(), 2);
    await page.locator('[name="existingSearch"]').fill('');
    assert.equal(await searchFeedback.isVisible(), false);
    assert.equal(await page.locator('[name="existingBottlingId"] option').count(), 1);
    await page.locator('[name="existingSearch"]').fill('Existing Sample Bottling');
    await page.locator('[name="existingBottlingId"]').selectOption(bottling.id);
    assert.equal(await page.locator('[name="entry-name"]').isVisible(), false);
    assert.equal(await page.locator('[name="entry-name"]').isDisabled(), true);
    assert.equal(await page.locator('[name="entry-volumeMl"]').isEnabled(), true);
    await page.locator('[name="existingBottlingId"]').selectOption('');
    assert.equal(await page.locator('[name="entry-name"]').isVisible(), true);
    assert.equal(await page.locator('[name="entry-name"]').isEnabled(), true);
    await page.locator('[name="existingBottlingId"]').selectOption(bottling.id);
    await page.locator('[name="entry-volumeMl"]').fill('30');
    await page.locator('#quick-capture-entry-form button[type="submit"]').click();
    await page.getByText('In diesem Durchgang erfasst: 2').waitFor();
    const updated = await api(base, '/api/collection');
    const result = updated.data.bottlings.find(item => item.id === bottling.id);
    assert.equal(result.name, 'Existing Sample Bottling');
    assert.equal(result.bottles.length, 2);
    assert.ok(result.bottles.some(item => item.volumeMl === 30));
  });
});

test('browser: last active capture profile survives reload and invalid saved IDs fall back', async () => {
  await session(async ({page, open}) => {
    await open({query: '?view=quick-capture'});
    await page.locator('[name="captureProfileId"]').waitFor();
    await page.locator('[data-act="quick-capture-profile-manage"]').click();
    await page.locator('[data-act="quick-capture-profile-new"]').click();
    await page.locator('[name="profileName"]').fill('Remembered Samples');
    await page.locator('#quick-capture-profile-form button[type="submit"]').click();
    await page.locator('#quick-capture-entry-form').waitFor();
    const selected = await page.locator('[name="captureProfileId"]').inputValue();
    assert.notEqual(selected, 'standard');
    await open({query: '?view=quick-capture'});
    await page.waitForFunction(id => document.querySelector('[name="captureProfileId"]')?.value === id, selected);
    await page.locator('#quick-capture-entry-form').waitFor();
    await page.locator('[name="captureProfileId"]').selectOption('standard');
    await open({query: '?view=quick-capture'});
    await page.waitForFunction(id => {
      const picker = document.querySelector('[name="captureProfileId"]');
      return picker?.querySelector(`option[value="${id}"]`) && picker.value === 'standard';
    }, selected);
    await page.locator('[name="captureProfileId"]').selectOption(selected);
    await page.locator('#quick-capture-entry-form').waitFor();
    // Simulate a profile removed from the account after it was last selected.
    await page.evaluate(id => localStorage.setItem('wcm-quick-capture-profile-guest', id + '-missing'), selected);
    await open({query: '?view=quick-capture'});
    await page.waitForFunction(id => {
      const picker = document.querySelector('[name="captureProfileId"]');
      return picker?.querySelector(`option[value="${id}"]`) && picker.value === 'standard';
    }, selected);
  });
});
