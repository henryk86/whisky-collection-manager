import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {session, domOnly} from './support.js';
import {requestJson} from '../helpers/server.js';

const original = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAABgAAAAqCAIAAAAmpwwJAAAALUlEQVR4nO3MMQ0AMAgAsDFn2MAG/hNMwNcKaGT12/BXFpFIJBKJRCKRSHQSDaMuAWIphFaeAAAAAElFTkSuQmCC', 'base64');
const receipt = Buffer.from('%PDF-1.4\nEvidence fixture\n%%EOF\n');

/**
 * Reads the generator's native text streams in PDF page-tree order.
 * @param {string} pdf PDF bytes decoded as Latin-1.
 * @return {string[][]} Selectable WinAnsi text runs for each page.
 */
function pageText(pdf) {
  const kids = pdf.match(/\/Type \/Pages \/Count \d+ \/Kids \[([^\]]*)\]/)[1];
  return [...kids.matchAll(/(\d+) 0 R/g)].map(([, id]) => {
    const page = pdf.match(new RegExp(`(?:^|\\n)${id} 0 obj\\n([^\\n]+)`))[1];
    const streamId = page.match(/\/Contents (\d+) 0 R/)[1];
    const stream = pdf.match(new RegExp(`(?:^|\\n)${streamId} 0 obj\\n[^\\n]+\\nstream\\n([\\s\\S]*?)\\nendstream`))[1];
    return [...stream.matchAll(/<([a-f0-9]+)> Tj/g)].map(([, hex]) => Buffer.from(hex, 'hex').toString('latin1'));
  });
}

/**
 * Reads a real generated report in both browser transport modes. The normal
 * path still requires the native download event. DOM-only mode cannot navigate
 * to download URLs, so capture the application's anchor and read its actual
 * blob or one-use ZIP response instead.
 * @param {!Object} page Playwright page.
 * @param {!Object} button Visible export action.
 * @return {!Promise<{url: string, bytes: Buffer}>} Actual report bytes.
 */
async function readReportDownload(page, button) {
  if (!domOnly) {
    const [download] = await Promise.all([page.waitForEvent('download'), button.click()]);
    return {url: download.url(), bytes: fs.readFileSync(await download.path())};
  }
  await page.evaluate(() => {
    const click = HTMLAnchorElement.prototype.click;
    window.__insuranceDownload = null;
    HTMLAnchorElement.prototype.click = function() {
      if (!this.hasAttribute('download')) return click.call(this);
      HTMLAnchorElement.prototype.click = click;
      window.__insuranceDownload = {url: this.href, name: this.download};
    };
  });
  await button.click();
  await page.waitForFunction(() => window.__insuranceDownload !== null);
  const {url, name} = await page.evaluate(() => window.__insuranceDownload);
  assert.ok(name.endsWith(url.startsWith('blob:') ? '.pdf' : '.zip'));
  if (url.startsWith('blob:')) {
    const bytes = await page.evaluate(async href => Array.from(new Uint8Array(await (await fetch(href)).arrayBuffer())), url);
    return {url, bytes: Buffer.from(bytes)};
  }
  assert.match(url, /\/api\/insurance\/export\/[a-f0-9-]{36}$/);
  const response = await fetch(url);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /application\/zip/);
  return {url, bytes: Buffer.from(await response.arrayBuffer())};
}

test('browser: insurance checklist, purchase evidence, local PDF and streamed ZIP downloads', async () => {
  await session(async ({base, page, open}) => {
    const created = await requestJson(base, '/api/bottlings', 'POST', {name: 'Insurance Whisky – Größe 山崎', firstBottle: {inventoryNumber: '000123', purchasePrice: 25, currency: 'EUR', purchaseDate: '2026-11-01'}});
    assert.equal(created.status, 201);
    const id = created.data.bottle.id;
    assert.equal((await requestJson(base, `/api/bottles/${id}/photos`, 'POST', {image: `data:image/png;base64,${original.toString('base64')}`})).status, 201);
    assert.equal((await requestJson(base, `/api/bottles/${id}/files`, 'POST', {filename: 'Rechnung.pdf', data: `data:application/pdf;base64,${receipt.toString('base64')}`})).status, 201);
    assert.equal((await requestJson(base, '/api/bottles', 'POST', {bottlingId: created.data.bottling.id, inventoryNumber: '000124', volumeType: 'sample', volumeMl: 30})).status, 201);
    await open({query: `?bottling=${created.data.bottling.id}`});
    const mark = page.locator('[data-act="mark-purchase-evidence"]');
    await mark.click();
    await page.locator('[data-act="mark-purchase-evidence"]:checked').waitFor();
    await page.locator('#menu-button').click();
    await page.locator('#site-drawer [data-act="goto-analysis"]').click();
    await page.locator('[data-act="analytics-section"][data-section="insurance"]').first().click();
    await page.locator('[data-act="insurance-export"][data-format="summary"]').waitFor();
    assert.match(await page.locator('.analytics-section-title').innerText(), /Versicherungsdokumentation/);
    assert.equal(await page.locator('.analytics-metric').first().locator('strong').innerText(), '1');
    assert.equal(await page.locator('[data-act="insurance-missing"][data-key="receipt"]').count(), 0);
    await page.locator('[data-act="insurance-samples"]').click();
    assert.equal(await page.locator('.analytics-metric').first().locator('strong').innerText(), '2');
    await page.locator('[data-act="insurance-missing"][data-key="receipt"]').click();
    assert.match(await page.locator('.analytics-table').innerText(), /000124/);
    assert.doesNotMatch(await page.locator('.analytics-table').innerText(), /000123/);
    await page.locator('[data-act="insurance-samples"]').click();
    await page.setViewportSize({width: 390, height: 900});
    assert.ok(await page.evaluate(() => document.body.scrollWidth <= window.innerWidth));
    const exportToggle = page.locator('[aria-controls="insurance-export-formats"]');
    assert.equal(await exportToggle.isVisible(), true);
    assert.equal(await page.locator('#insurance-export-formats').isVisible(), false);
    for (const format of ['summary', 'detail', 'zip']) {
      await exportToggle.click();
      assert.equal(await page.locator('#insurance-export-formats').isVisible(), true);
      const {url, bytes} = await readReportDownload(page, page.locator(`[data-act="insurance-export"][data-format="${format}"]`));
      if (format === 'zip') {
        assert.match(url, /\/api\/insurance\/export\/[a-f0-9-]{36}$/);
        assert.equal(bytes.readUInt32LE(0), 0x04034b50);
        assert.ok(bytes.includes(original));
        assert.ok(bytes.includes(receipt));
        assert.ok(bytes.includes(Buffer.from('manifest.json')));
        assert.ok(bytes.includes(Buffer.from('000123 - Insurance Whisky – Größe 山崎/Fotos/000123 - Insurance Whisky – Größe 山崎 - 01.png')));
        assert.ok(bytes.includes(Buffer.from('000123 - Insurance Whisky – Größe 山崎/Dokumente/Rechnung.pdf')));
        assert.ok(bytes.includes(Buffer.from('Versicherungsdokumentation.pdf')));
        assert.ok(bytes.includes(Buffer.from(Buffer.from('Zugehöriger Archivordner', 'latin1').toString('hex'))));
      } else {
        assert.match(url, /^blob:/);
        assert.equal(bytes.subarray(0, 8).toString(), '%PDF-1.4');
        const pdf = bytes.toString('latin1');
        assert.match(pdf, /BT \/F\d+ /);
        assert.ok(pdf.includes(Buffer.from('Versicherungsdokumentation').toString('hex')));
        const containsText = text => pdf.includes(Buffer.from(text, 'latin1').toString('hex'));
        assert.ok(containsText('Sammlungsinventar'));
        assert.equal(containsText('Zugehöriger Archivordner'), false);
        assert.ok(containsText('THE PRIVATE RESERVE'));
        assert.match(pdf, /\/BaseFont \/Times-Roman/);
        assert.match(pdf, /0\.7412 0\.5961 0\.3843 rg/);
        for (const excluded of ['Vollständig dokumentiert', 'Fehlende Nachweise und Angaben', 'Eigene Originalfotos', 'Kaufpreis mit Währung', 'Samples ausgeschlossen', 'Samples einbezogen']) {
          assert.equal(containsText(excluded), false, `PDF must not include ${excluded}`);
        }
        // The original logo is the only summary image; the full header appears only on page one.
        assert.equal((pdf.match(/\/Subtype \/Image/g) || []).length, format === 'summary' ? 1 : 2);
        const pages = pageText(pdf);
        assert.ok(pages[0].includes('THE PRIVATE RESERVE'));
        for (const text of pages.slice(1)) {
          assert.equal(text.includes('THE PRIVATE RESERVE'), false);
          assert.ok(text.includes('WHISKY'));
        }
        assert.equal(pages.some(text => text.includes('Inventarverzeichnis')), format === 'detail');
        if (format === 'detail') {
          assert.ok(pages[1].includes('Inventarverzeichnis'));
          assert.ok(pages[1].includes('000123'));
          assert.ok(pages[1].includes('4'));
          assert.ok(pages[2].includes('Anschaffungspreise geschlossener Flaschen'));
          assert.ok(pages[2].includes('000123'));
          assert.ok(pages[2].includes('Summe'));
          assert.ok(pages[3].includes('Inventarnummer 000123'));
          assert.ok(pages[3].includes('Seite 4'));
          assert.ok(pdf.includes(Buffer.from('Insurance Whisky').toString('hex')));
          assert.match(pdf, /<01> <5c71>/);
          assert.match(pdf, /<01> <5d0e>/);
          assert.ok(containsText('Rechnung.pdf'));
          assert.ok(containsText('Markierter Kaufnachweis'));
          assert.equal(containsText('Händler'), false);
          assert.equal(containsText('Lagerort'), false);
          assert.equal(containsText('000124'), false);
        }
      }
      assert.equal(await page.locator('dialog.operation-statuses').count(), 0);
      assert.equal(await page.locator('#insurance-export-formats').isVisible(), false);
    }
    await page.locator('[data-act="insurance-samples"]').click();
    await exportToggle.click();
    const withSamples = await readReportDownload(page, page.locator('[data-act="insurance-export"][data-format="detail"]'));
    const pdf = withSamples.bytes.toString('latin1');
    assert.ok(pdf.includes(Buffer.from('Inventarnummer 000124').toString('hex')));
    assert.match(pdf, /\/Count 5 /);
    const pages = pageText(pdf);
    assert.ok(pages.every(text => !text.includes('Samples einbezogen') && !text.includes('Samples ausgeschlossen')));
    assert.ok(pages[1].includes('000124'));
    assert.ok(pages[1].includes('5'));
    assert.ok(pages[4].includes('Inventarnummer 000124'));
    assert.ok(pages[4].includes('Seite 5'));
    assert.equal((pdf.match(/\/Subtype \/Image/g) || []).length, 2);
    // A bottle without a photo or attachments must not add another image or document section.
    assert.equal(pdf.split(Buffer.from('Zugeordnete Dokumente').toString('hex')).length - 1, 1);
  });
});


test('browser: insurance index uses actual pages across index and detail continuations', async () => {
  await session(async ({page, open}) => {
    await open();
    const bytes = await page.evaluate(async () => {
      const {buildInsuranceExport} = await import(new URL('/js/features/insurance/export.js', document.baseURI).href);
      const bottles = Array.from({length: 55}, (_, i) => ({
        id: `index-${i}`, inventoryNumber: String(i + 1).padStart(6, '0'), status: 'closed', volumeType: 'standard',
        merchant: i === 0 ? 'Long merchant '.repeat(400) : '',
      }));
      const {file} = await buildInsuranceExport({collection: {bottlings: [{id: 'index', name: 'Index whisky', bottles}]}, warehouse: {}, insuranceIncludeSamples: false}, 'detail');
      return Array.from(new Uint8Array(await file.arrayBuffer()));
    });
    const pages = pageText(Buffer.from(bytes).toString('latin1'));
    const indexPages = pages.filter(text => text.includes('Inventarverzeichnis'));
    assert.ok(indexPages.length > 1);
    for (const [pageIndex, text] of pages.entries()) {
      assert.ok(text.includes(`Seite ${pageIndex + 1}`));
      assert.equal(text.includes('THE PRIVATE RESERVE'), pageIndex === 0);
    }
    for (let i = 1; i <= 55; i++) {
      const number = String(i).padStart(6, '0');
      const index = indexPages.find(text => text.includes(number));
      assert.ok(index, `Index entry for ${number}`);
      const start = pages.findIndex(text => text.includes(`Inventarnummer ${number}`));
      assert.ok(start > indexPages.length);
      assert.deepEqual(index.slice(index.indexOf(number), index.indexOf(number) + 3), [number, 'Index whisky', String(start + 1)]);
    }
    const first = pages.findIndex(text => text.includes('Inventarnummer 000001'));
    const second = pages.findIndex(text => text.includes('Inventarnummer 000002'));
    assert.ok(second > first + 1, 'First bottle spans multiple detail pages');
  });
});

test('browser: settings exports reuse insurance sample scope and report download', async () => {
  await session(async ({page, base, open}) => {
    const created = await requestJson(base, '/api/bottlings', 'POST', {name: 'Settings report', firstBottle: {inventoryNumber: '000333', volumeType: 'sample', volumeMl: 30}});
    assert.equal(created.status, 201);
    await open({query: '?view=settings'});
    await page.locator('[data-settings-section="transfer"]').first().click();
    const panel = page.locator('[data-settings-panel="transfer"]');
    await panel.waitFor({state: 'visible'});
    assert.equal(await panel.locator('[data-act="insurance-export"]').count(), 3);
    const detail = panel.locator('[data-act="insurance-export"][data-format="detail"]');
    assert.equal(await detail.isDisabled(), true);
    await panel.locator('[data-act="insurance-samples"]').click();
    // The feature-specific renderer may finish asynchronously after the click.
    await panel.locator('[data-act="insurance-samples"][aria-pressed="true"]').waitFor();
    assert.equal(await detail.isEnabled(), true);
    assert.equal(await panel.locator('[data-act="insurance-samples"]').evaluate(button => document.activeElement === button), true);
    await panel.locator('[data-act="insurance-samples"]').click();
    await panel.locator('[data-act="insurance-samples"][aria-pressed="false"]').waitFor();
    assert.equal(await detail.isDisabled(), true);
    await panel.locator('[data-act="insurance-samples"]').click();
    await panel.locator('[data-act="insurance-samples"][aria-pressed="true"]').waitFor();
    assert.equal(await detail.isEnabled(), true);
    if (!domOnly) {
      const [download] = await Promise.all([page.waitForEvent('download'), detail.click()]);
      const pdf = fs.readFileSync(await download.path()).toString('latin1');
      assert.ok(pdf.includes(Buffer.from('Inventarnummer 000333').toString('hex')));
      assert.equal(await page.locator('dialog.operation-statuses').count(), 0);
    }
    for (const format of ['csv', 'xlsx']) {
      const link = panel.locator(`a[href="/api/export/${format}?lang=de"][download]`);
      await link.waitFor({state: 'visible'});
      if (!domOnly) {
        const [list] = await Promise.all([page.waitForEvent('download'), link.click()]);
        assert.ok(list.suggestedFilename().endsWith(`.${format}`));
      }
    }
  });
});
