import test from 'node:test';
import assert from 'node:assert/strict';
import {session} from './support.js';
import {requestJson} from '../helpers/server.js';

test('browser: document table shows confirmed purchase evidence and keeps actions aligned in both languages', async () => {
  for (const language of ['de', 'en']) {
    await session(async ({base, page, open}) => {
      const created = await requestJson(base, '/api/bottlings', 'POST', {name: 'Document fixture',
        firstBottle: {inventoryNumber: 'DOC-1'}});
      assert.equal(created.status, 201);
      const id = created.data.bottle.id;
      const names = ['Rechnung.pdf', 'Zertifikat mit einem sehr langen Dateinamen.pdf'];
      for (const [index, name] of names.entries()) {
        const response = await requestJson(base, `/api/bottles/${id}/files`, 'POST', {
          filename: name, data: 'data:application/pdf;base64,JVBERi0xLjQKJSVFT0YK', purchaseEvidence: index === 0,
        });
        assert.equal(response.status, 201);
      }
      await open({query: `?bottling=${created.data.bottling.id}&lang=${language}`});
      const table = page.locator('.document-list table');
      const rows = table.locator('tbody tr');
      const marks = table.locator('input[type="checkbox"]');
      await marks.first().waitFor();
      assert.equal(await rows.count(), 2);
      assert.equal(await marks.first().isChecked(), true);
      assert.equal(await marks.last().isChecked(), false);
      assert.equal(await marks.first().getAttribute('aria-label'), (language === 'de' ? 'Kaufnachweis: ' : 'Purchase evidence: ') + names[0]);
      for (const theme of ['light', 'dark']) {
        await page.evaluate(value => {document.documentElement.dataset.theme = value;}, theme);
        for (const width of [320, 390, 768, 1024, 1440]) {
          await page.setViewportSize({width, height: 900});
          const geometry = await table.evaluate(node => {
            const wrap = node.parentElement;
            return {overflow: wrap.scrollWidth - wrap.clientWidth, rows: [...node.tBodies[0].rows].map(row => {
              const input = row.querySelector('input');
              const rect = input.getBoundingClientRect();
              const label = input.closest('label').getBoundingClientRect();
              const buttons = [...row.querySelectorAll('.ds-button')].map(button => button.getBoundingClientRect());
              return {checkbox: rect.width, target: label.height, buttons: buttons.map(button => button.height),
                sameAxis: buttons.every(button => Math.abs(button.top + button.height / 2 - (rect.top + rect.height / 2)) < 1)};
            })};
          });
          assert.ok(geometry.overflow <= 1, JSON.stringify({language, theme, width, geometry}));
          for (const row of geometry.rows) {
            assert.equal(row.checkbox, 18);
            assert.ok(row.target >= 44);
            assert.deepEqual(row.buttons, [44, 44]);
            assert.ok(row.sameAxis, JSON.stringify({language, theme, width, row}));
          }
        }
      }
      await page.setViewportSize({width: 390, height: 900});
      // Reject a mutation and verify that the native visual state never
      // advertises an unconfirmed purchase-evidence designation.
      const checkbox = marks.last();
      await page.route('**/api/bottles/*/files/*', async route => {
        if (route.request().method() === 'PATCH') {
          await route.fulfill({status: 503, contentType: 'application/json', body: JSON.stringify({error: 'temporary failure'})});
        } else await route.fallback();
      });
      await Promise.all([
        page.waitForResponse(response => response.request().method() === 'PATCH' && response.status() === 503),
        checkbox.click(),
      ]);
      await page.waitForFunction(() => document.querySelectorAll('.document-list input')[1]?.disabled === false);
      assert.equal(await checkbox.isChecked(), false);
      assert.equal((await requestJson(base, '/api/collection')).data.bottlings[0].bottles[0].files[1].purchaseEvidence, false);
      await page.unroute('**/api/bottles/*/files/*');
      await checkbox.focus();
      await page.keyboard.press('Space');
      await table.locator('tbody tr').last().locator('input:checked').waitFor();
      assert.equal(await marks.first().isChecked(), true);
      await page.reload();
      await table.locator('tbody tr').last().locator('input:checked').waitFor();
      await marks.first().click();
      await table.locator('tbody tr').first().locator('input:not(:checked)').waitFor();
      assert.deepEqual((await requestJson(base, '/api/collection')).data.bottlings[0].bottles[0].files.map(file => file.purchaseEvidence), [false, true]);
    });
  }
});
