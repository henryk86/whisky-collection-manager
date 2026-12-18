import test from 'node:test';
import assert from 'node:assert/strict';
import {session, domOnly} from './support.js';

test('browser: create cask bundle, receive bottles, revisit and fit mobile detail', async () => {
  await session(async ({page, open}) => {
    await open();
    // The collection view loads asynchronously after the shared shell is mounted.
    await page.locator('.collection-heading-actions [data-act="goto-casks"]').waitFor();
    const drawerLinkColors = await page.locator('.site-nav').evaluate(nav => {
      const root = document.documentElement;
      const originalTheme = root.getAttribute('data-theme');
      root.setAttribute('data-theme', 'dark');
      const colors = [...nav.querySelectorAll('a')].map(link => getComputedStyle(link).color);
      if (originalTheme === null) root.removeAttribute('data-theme');
      else root.setAttribute('data-theme', originalTheme);
      return colors;
    });
    assert.ok(drawerLinkColors.length > 0);
    assert.ok(drawerLinkColors.every(color => color === 'rgb(255, 255, 255)'), 'dark drawer links use white text and icons');
    assert.equal(await page.locator('.collection-heading-actions [data-act="goto-casks"]').count(), 1);
    assert.equal(await page.locator('.collection-related-links').count(), 0, 'no extra cask row below the KPI tiles');
    assert.equal(await page.locator('.collection-heading-actions-secondary .collection-cask-hint').innerText(),
      'Noch nicht abgefüllt? Fässer und Beteiligungen verwalten.');
    assert.equal(await page.locator('.collection-heading-actions-secondary [data-act="goto-casks"]').count(), 1);
    const caskLink = page.locator('.collection-heading-actions-secondary [data-act="goto-casks"]');
    assert.ok((await caskLink.getAttribute('class')).includes('ds-button'), 'cask action uses the shared button renderer');
    assert.equal((await caskLink.getAttribute('class')).includes('ds-button--text'), false, 'cask action is a standard button in both themes');
    assert.equal(await caskLink.evaluate(element => getComputedStyle(element).minHeight), '44px', 'standard link has the shared minimum action height');
    const actionLayout = await page.locator('.collection-heading-actions').evaluate(node => {
      const primary = node.querySelector('.collection-heading-actions-primary').getBoundingClientRect();
      const link = node.querySelector('[data-act="goto-casks"]').getBoundingClientRect();
      const header = node.closest('.ds-page-header').getBoundingClientRect();
      return {primaryBottom: primary.bottom, linkTop: link.top, linkBottom: link.bottom, headerBottom: header.bottom};
    });
    assert.ok(actionLayout.linkTop >= actionLayout.primaryBottom, 'cask link occupies the second header action row');
    assert.ok(actionLayout.linkBottom <= actionLayout.headerBottom, 'cask link fits within the shared page header');
    await page.locator('[data-act="goto-casks"]').click();
    await page.locator('.cask-page.analytics-page').waitFor();
    const heading = page.locator('.cask-page > .ds-page-header');
    assert.equal(await page.locator('.cask-page.analytics-page').count(), 1);
    assert.equal(await page.locator('.cask-page .cask-stack.ds-section-stack').count(), 1, 'contract cards use the shared section stack');
    assert.equal(await heading.locator('.eyebrow').innerText(), 'DEINE ANTEILE IM BLICK');
    assert.equal(await heading.locator('h2').innerText(), 'Fassanteile.');
    assert.equal(await heading.locator('.intro').innerText(), 'Vom einzelnen Flaschenanspruch bis zum ganzen Fass – alle deine Beteiligungen an einem Ort.');
    const introLines = await heading.locator('.intro').evaluate(node => {
      const range = document.createRange();
      range.selectNodeContents(node);
      return range.getClientRects().length;
    });
    assert.equal(introLines, 1, 'the overview introduction fits on one line at desktop width');
    assert.equal(await heading.locator('[data-mode="add-contract"]').count(), 0);
    assert.equal(await page.locator('.cask-page > .ds-back-nav [data-act="goto-home"]').count(), 1);
    assert.equal(await page.locator('.cask-page [data-ds-empty-state="collection"]').count(), 1);
    const statistics = page.locator('.cask-page > .stats > .stat');
    assert.equal(await statistics.count(), 4, 'participations, casks, bottles and transfers use the shared KPI panels');
    assert.deepEqual(await statistics.locator('span').allTextContents(), ['Beteiligungen', 'Fässer', 'Flaschen', 'Überführte Flaschen']);
    assert.deepEqual(await statistics.locator('strong').allTextContents(), ['0', '0', '0', '0']);
    assert.equal(await page.locator('.cask-page .ds-section-header [data-mode="add-contract"]').count(), 1);
    assert.equal(await page.locator('.cask-page > section.ds-section-stack > .ds-section-header').count(), 1,
      'the overview groups its shared heading and existing cards without an enclosing panel');
    assert.equal(await page.locator('.cask-page > section.ds-section-stack > [data-ds-panel]').count(), 0,
      'the overview section adds no nested outer panel');
    await page.locator('[data-mode="add-contract"]').click();
    let form = page.locator('#cask-form');
    const checkEditorFooter = async () => {
      const footer = form.locator(':scope > .ds-modal-footer');
      assert.equal(await form.locator(':scope > .forms').count(), 1, 'form fields use the same grid wrapper as the bottle editor');
      assert.equal(await form.locator('.forms .ds-modal-footer').count(), 0, 'footer must not occupy a form-grid column');
      assert.equal(await footer.getAttribute('class'), 'actions ds-modal-footer ds-modal-footer--form');
      assert.equal(await footer.locator(':scope > button').count(), 2);
      assert.equal(await footer.locator('[data-act="close-modal"] svg').count(), 1, 'cancel uses the shared close icon');
      assert.equal(await footer.locator('button[type="submit"] svg').count(), 1, 'save uses the shared success icon');
      const desktop = await footer.evaluate(node => ({
        width: node.getBoundingClientRect().width,
        align: getComputedStyle(node).justifyContent,
        gap: Number.parseFloat(getComputedStyle(node).marginTop),
        buttons: [...node.children].map(element => ({height: element.getBoundingClientRect().height, width: element.getBoundingClientRect().width})),
      }));
      assert.ok(desktop.width > 500, 'footer spans both form columns');
      assert.ok(['flex-end', 'flow-end'].includes(desktop.align), 'logical and physical flex-end alignments are equivalent');
      assert.equal(desktop.gap, 23, 'footer uses the existing form-footer spacing');
      assert.ok(desktop.buttons.every(button => button.height === 44), 'shared buttons retain their 44 px height');
    };
    await checkEditorFooter();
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
    assert.match(await form.locator('[data-cask-selection-summary]').innerText(), /share\.pdf.*invoice\.txt.*correspondence\.eml/);
    await page.setViewportSize({width: 390, height: 900});
    const mobileFooter = await form.locator(':scope > .ds-modal-footer').evaluate(node => {
      const buttons = [...node.children].map(element => element.getBoundingClientRect());
      return {footerWidth: node.getBoundingClientRect().width, buttonWidths: buttons.map(item => item.width), buttonTops: buttons.map(item => item.top),
        heights: buttons.map(item => item.height)};
    });
    assert.ok(mobileFooter.buttonWidths.every(width => Math.abs(width - mobileFooter.footerWidth) < 1), 'modal actions use full mobile width');
    assert.ok(mobileFooter.buttonTops[1] > mobileFooter.buttonTops[0], 'shared dialog footer stacks actions on mobile');
    assert.ok(mobileFooter.heights.every(height => height === 44));
    const selectedWidth = await form.locator('[data-cask-selected-files] .document-list').evaluate(node => node.getBoundingClientRect().width);
    assert.ok(selectedWidth > 200, 'the draft document table must not collapse inside the editor');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
    await page.setViewportSize({width: 1366, height: 900});
    await form.locator('[type=submit]').click();
    await page.locator('.cask-page [data-mode="edit-contract"]').waitFor();
    assert.equal(await page.locator('.cask-page > .ds-back-nav--inline [data-act="goto-casks"]').count(), 1);
    assert.equal(await heading.locator('h2').innerText(), 'Fassbundle');
    assert.equal(await heading.locator('.heading-period').count(), 0);
    await page.locator('[data-mode="edit-contract"]').click();
    form = page.locator('#cask-form');
    await checkEditorFooter();
    await form.locator('[data-act="close-modal"]').click();
    assert.equal(await page.locator('.cask-detail-sections.ds-section-stack').count(), 1, 'contract details use the shared section stack');
    const participationPanel = page.locator('.cask-detail-sections > section:first-child > [data-ds-panel="standard"]');
    assert.equal(await participationPanel.count(), 1, 'participation details use one shared facts panel');
    assert.equal(await participationPanel.locator(':scope > .ds-section-header h3').innerText(), 'Beteiligungsdetails');
    assert.equal(await participationPanel.locator('[data-ds-detail-grid="2"]').count(), 1,
      'participation heading and facts live inside the same panel');
    assert.equal(await page.locator('.cask-detail-sections [data-document-owner="cask"]').count(), 3);
    const documentSection = page.locator('.cask-detail-sections .ds-document-section');
    assert.equal(await documentSection.locator('.document-add').count(), 1);
    assert.equal(await documentSection.locator('.document-add').evaluate(node => node.previousElementSibling.matches('[data-ds-document-list]')), true,
      'the cask document action follows the shared table, as it does for bottles');
    await page.locator('.cask-detail-sections [data-file-name="invoice.txt"]').click();
    await page.locator('.document-preview-text').waitFor();
    assert.match(await page.locator('.document-preview-text').innerText(), /Acquired share/);
    await page.locator('#modal-root [data-act="close-modal"]').click();
    await page.locator('[data-mode="add-position"]').click();
    form = page.locator('#cask-form');
    await checkEditorFooter();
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
    await page.locator('[data-mode="edit-position"]').first().click();
    form = page.locator('#cask-form');
    await checkEditorFooter();
    await form.locator('[data-act="close-modal"]').click();
    assert.equal(await page.locator('.cask-position').first().locator('[data-ds-divider]').count(), 1,
      'a known expected bottling date has a fact section with its separator');
    await page.locator('[data-mode="add-position"]').click();
    form = page.locator('#cask-form');
    await checkEditorFooter();
    await form.locator('[name=kind]').selectOption('full');
    assert.equal(await form.locator('[name=expected]').getAttribute('required'), null, 'whole cask yield may be unknown');
    await form.locator('[name=name]').fill('Whole cask');
    await form.locator('[type=submit]').click();
    await page.locator('.cask-position').nth(1).waitFor();
    assert.equal(await page.locator('.cask-position').nth(1).locator('[data-ds-divider]').count(), 0,
      'a position without facts or deliveries must not show a divider');
    await page.locator('[data-mode="receive"]').first().click();
    form = page.locator('#cask-form');
    const receiveDate = form.locator('[name=date]');
    assert.equal(await receiveDate.getAttribute('type'), 'date');
    assert.equal(await receiveDate.getAttribute('required'), '');
    assert.match(await receiveDate.inputValue(), /^\d{4}-\d{2}-\d{2}$/);
    await receiveDate.fill('2026-12-14');
    await form.locator('[name=count]').fill('1');
    await form.locator('[type=submit]').click();
    await page.locator('.cask-status-partial').waitFor();
    assert.match(await page.locator('.cask-statusline').first().innerText(), /1 \/ 2/);
    await page.locator('input[data-cask-files]').setInputFiles([{name: 'receipt.csv', mimeType: 'text/csv', buffer: Buffer.from('receipt,one')}]);
    await page.locator('.cask-detail-sections [data-document-owner="cask"]').nth(3).waitFor();
    for (const width of [390, 320]) {
      await page.setViewportSize({width, height: 900});
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
      assert.equal(await documentSection.locator('.document-add').evaluate(node => Number.parseFloat(getComputedStyle(node).fontSize)), 14);
      assert.equal(await page.locator('[data-mode="add-position"]').evaluate(node => Number.parseFloat(getComputedStyle(node).fontSize)), 14);
      const pickerWidth = await documentSection.locator('.document-add').evaluate(node => node.getBoundingClientRect().width);
      const sectionWidth = await documentSection.evaluate(node => node.getBoundingClientRect().width -
        Number.parseFloat(getComputedStyle(node).paddingLeft) - Number.parseFloat(getComputedStyle(node).paddingRight));
      assert.ok(Math.abs(pickerWidth * 2 + 8 - sectionWidth) < 3, 'mobile file chooser uses the shared half-width rule');
    }
    // DOM-only mode uses about:blank and cannot reload its bridged document.
    if (!domOnly) {
      await page.reload();
      await page.locator('.cask-status-partial').waitFor();
    }
    assert.equal(await page.locator('.cask-detail-sections [data-document-owner="cask"]').count(), 4);
    await page.locator('[data-act="goto-casks"]').click();
    await page.locator('.cask-table-row').first().waitFor();
    assert.equal(await heading.locator('.eyebrow').innerText(), 'DEINE ANTEILE IM BLICK');
    assert.equal(await page.locator('.cask-page > .ds-back-nav [data-act="goto-home"]').count(), 1);
    assert.deepEqual(await statistics.locator('strong').allTextContents(), ['1', '2']);
    const kpiColumns = await statistics.evaluateAll(cards => cards.map(card => {
      const rect = card.getBoundingClientRect();
      return {x: rect.x, width: rect.width, y: rect.y};
    }));
    assert.ok(Math.abs(kpiColumns[0].y - kpiColumns[1].y) < 1, 'KPI cards must share one row');
    assert.ok(Math.abs(kpiColumns[0].width - kpiColumns[1].width) < 1, 'KPI cards must have equal width');
    await page.setViewportSize({width: 320, height: 900});
    const mobileTable = await page.locator('.cask-table').first().evaluate(node => ({
      viewport: node.clientWidth,
      content: node.scrollWidth,
      firstColumn: node.querySelector('td').getBoundingClientRect().width,
    }));
    assert.ok(mobileTable.content > mobileTable.viewport, 'the narrow cask table must scroll rather than crush names');
    assert.ok(mobileTable.firstColumn >= 260, 'cask names must stay legible');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
    assert.match((await page.locator('.cask-table-row').allInnerTexts()).join(' '), /Fass A/);
  });
});

test('browser: existing certificate becomes the participation image in detail and overview', async () => {
  await session(async ({page, base, open}) => {
    const root = '/api/cask-participations';
    const post = async (url, body, method = 'POST') => {
      const response = await fetch(base + url, {method, headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
      assert.equal(response.status, method === 'POST' ? 201 : 200);
      return response.json();
    };
    const contract = await post(root, {name: 'Finglassie', provider: 'The Caskhound'});
    const bytes = Buffer.from('89504e470d0a1a0a0000000d4948445200000002000000020802000000fdd49a730000001649444154789c63fcffff3f030303130303030303030024060301fc35de9b0000000049454e44ae426082', 'hex');
    await post(`${root}/${contract.id}/files`, {filename: 'Ownership certificate.png', data: `data:image/png;base64,${bytes.toString('base64')}`});
    await open({query: '?view=casks'});
    await page.locator('.cask-card [data-mode=open]').click();
    assert.equal(await page.locator('.cask-detail-sections .cask-cover').count(), 0);
    const select = page.locator('.ds-document-section [data-mode=set-primary-image]');
    assert.equal(await select.count(), 1);
    assert.equal(await select.getAttribute('aria-pressed'), 'false');
    assert.equal(await select.locator('svg.ui-symbol').count(), 1, 'cover action uses the shared SVG icon');
    assert.equal(await select.evaluate(el => Math.round(el.getBoundingClientRect().height)), 44, 'cover action uses the standard button height');
    await select.click();
    const cover = page.locator('.cask-detail-sections .cask-cover img');
    await cover.waitFor();
    assert.equal(await cover.getAttribute('alt'), 'Ownership certificate.png');
    assert.ok((await cover.getAttribute('src')).endsWith('/image'));
    assert.equal(await cover.evaluate(img => img.decode().then(() => img.naturalWidth)), 2, 'selected image is decodable in the browser');
    await page.locator('.cask-detail-sections [data-cask-cover]').click({force: true, timeout: 5000});
    await page.locator('.photo-lightbox').waitFor();
    assert.match(await page.locator('.dialog .dialog-head').innerText(), /Finglassie/);
    await page.locator('.dialog .dialog-head [data-act=close-modal]').click();
    const activeStar = page.locator('.ds-document-section [data-mode=clear-primary-image]');
    assert.equal(await activeStar.count(), 1);
    assert.equal(await activeStar.getAttribute('aria-pressed'), 'true');
    assert.equal(await activeStar.locator('svg.ui-symbol path[fill=currentColor]').count(), 1, 'selected cover action uses the filled SVG star');
    await page.locator('.ds-back-nav [data-act=goto-casks]').click();
    const overview = page.locator('.cask-card .cask-cover img');
    await overview.waitFor();
    assert.equal(await overview.getAttribute('alt'), 'Ownership certificate.png');
    await page.setViewportSize({width: 320, height: 900});
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  });
});
