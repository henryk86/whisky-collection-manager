import test from 'node:test';
import assert from 'node:assert/strict';
import {session} from './support.js';

test('browser: create cask bundle, receive bottles, revisit and fit mobile detail', async () => {
  await session(async ({page, open}) => {
    await open();
    // The collection view loads asynchronously after the shared shell is mounted.
    await page.locator('.collection-related-links [data-act="goto-casks"]').waitFor();
    assert.equal(await page.locator('.collection-related-links [data-act="goto-casks"]').count(), 1);
    assert.equal(await page.locator('.collection-heading-actions [data-act="goto-casks"]').count(), 0);
    await page.locator('[data-act="goto-casks"]').click();
    const heading = page.locator('.cask-page > .ds-page-header');
    assert.equal(await page.locator('.cask-page.analytics-page').count(), 1);
    assert.equal(await heading.locator('.eyebrow').innerText(), 'DEINE FÄSSER IM BLICK');
    assert.match(await heading.locator('h2').innerText(), /^Fassverwaltung/);
    assert.equal(await heading.locator('[data-mode="add-contract"]').count(), 0);
    assert.equal(await page.locator('.cask-page > .ds-back-nav').count(), 0);
    assert.equal(await page.locator('.cask-page [data-ds-empty-state="collection"]').count(), 1);
    assert.equal(await page.locator('.cask-page .ds-section-header [data-mode="add-contract"]').count(), 1);
    await page.locator('[data-mode="add-contract"]').click();
    let form = page.locator('#cask-form');
    await form.locator('[name=name]').fill('Fassbundle');
    await form.locator('[name=provider]').fill('Whisky Club');
    assert.equal(await form.locator('[name=currency]').inputValue(), 'EUR', 'EUR must be a value, not just a placeholder');
    const picker = form.locator('input[data-cask-editor-files]');
    assert.equal(await picker.getAttribute('multiple'), '', 'the shared file action supports several documents');
    await picker.setInputFiles([
      {name: 'share.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF\n')},
      {name: 'invoice.txt', mimeType: 'text/plain', buffer: Buffer.from('Acquired share')},
    ]);
    await picker.setInputFiles([{name: 'correspondence.eml', mimeType: 'text/plain', buffer: Buffer.from('Subject: Ownership')}]);
    assert.equal(await form.locator('[data-cask-selected-files] .document-list tbody tr').count(), 3);
    await form.locator('[type=submit]').click();
    assert.equal(await page.locator('.cask-page > .ds-back-nav--inline').count(), 1);
    assert.equal(await heading.locator('h2').innerText(), 'Fassbundle');
    assert.equal(await heading.locator('.heading-period').count(), 0);
    assert.equal(await page.locator('.cask-detail-sections [data-document-owner="cask"]').count(), 3);
    await page.locator('.cask-detail-sections [data-file-name="invoice.txt"]').click();
    await page.locator('.document-preview-text').waitFor();
    assert.match(await page.locator('.document-preview-text').innerText(), /Acquired share/);
    await page.locator('#modal-root [data-act="close-modal"]').click();
    await page.locator('[data-mode="add-position"]').click();
    form = page.locator('#cask-form');
    assert.equal(await form.locator('[name=expected]').getAttribute('required'), '', 'bottle entitlement requires a visible quantity');
    assert.equal(await form.locator('[data-cask-condition="fraction"]').isHidden(), true);
    await form.locator('[name=name]').fill('Fass A');
    await form.locator('[name=expected]').fill('2');
    await form.locator('[name=expectedOn]').fill('2026-12');
    assert.equal(await form.locator('[name=phase] option[value=completed]').getAttribute('disabled'), '',
      'completion must not be selectable before an expected delivery');
    await form.locator('[type=submit]').click();
    await page.locator('.cask-position').waitFor();
    assert.equal(await page.locator('.cask-position .tasting-panel-heading').count(), 1);
    assert.equal(await page.locator('.cask-position [data-ds-divider]').count(), 0, 'empty cask facts must not leave a separator');
    await page.locator('[data-mode="add-position"]').click();
    form = page.locator('#cask-form');
    await form.locator('[name=kind]').selectOption('full');
    assert.equal(await form.locator('[name=expected]').getAttribute('required'), null, 'whole cask yield may be unknown');
    await form.locator('[name=name]').fill('Whole cask');
    await form.locator('[type=submit]').click();
    await page.locator('.cask-position').nth(1).waitFor();
    await page.locator('[data-mode="receive"]').first().click();
    await form.locator('[name=count]').fill('1');
    await form.locator('[type=submit]').click();
    await page.locator('.cask-status-partial').waitFor();
    assert.match(await page.locator('.cask-statusline').first().innerText(), /1 \/ 2/);
    await page.locator('input[data-cask-files]').setInputFiles([{name: 'receipt.csv', mimeType: 'text/csv', buffer: Buffer.from('receipt,one')}]);
    await page.locator('.cask-detail-sections [data-document-owner="cask"]').nth(3).waitFor();
    await page.setViewportSize({width: 390, height: 900});
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
    await page.reload();
    await page.locator('.cask-status-partial').waitFor();
    assert.equal(await page.locator('.cask-detail-sections [data-document-owner="cask"]').count(), 4);
    await page.locator('[data-act="goto-casks"]').click();
    await page.locator('.cask-table-row').waitFor();
    assert.equal(await heading.locator('.eyebrow').innerText(), 'DEINE FÄSSER IM BLICK');
    assert.equal(await page.locator('.cask-page > .ds-back-nav').count(), 0);
    assert.match((await page.locator('.cask-table-row').allInnerTexts()).join(' '), /Fass A/);
  });
});
