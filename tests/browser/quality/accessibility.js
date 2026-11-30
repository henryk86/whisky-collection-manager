import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import {session, openSettingsFromMenu} from '../support.js';
import {json, warehouseFixture} from '../../helpers/quality-fixtures.js';

const require = createRequire(import.meta.url);
const report = [];
test('WCAG A/AA automated audit of actual collection views and dialogs', {timeout: 240000}, async () => {
  const axe = process.env.WCM_AXE_CORE_PATH || require.resolve('axe-core/axe.min.js');
  fs.mkdirSync('test-artifacts', {recursive: true});
  try {
    await session(async ({page, open, base}) => {
      const call = (url, method, body) => json(base, url, method, body);
      const release = await call('/api/bottlings', 'POST', {name: 'Accessibility fixture', firstBottle: {inventoryNumber: 'A11Y-1'}});
      assert.equal(release.status, 201);
      await warehouseFixture(call);
      async function scan(name, width, theme) {
        if (!await page.evaluate(() => Boolean(window.axe))) await page.evaluate(fs.readFileSync(axe, 'utf8'));
        const result = await page.evaluate(() => window.axe.run(document, {runOnly: {type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']}}));
        report.push({name, width, theme, violations: result.violations, incomplete: result.incomplete, passes: result.passes.length});
      }

      async function navigate(action, selector) {
        await page.locator('header [data-act="toggle-menu"]').click();
        await page.locator(`#site-drawer [data-act="${action}"]`).click();
        await page.locator(selector).waitFor();
      }
      for (const width of [1366, 390]) for (const theme of ['light', 'dark']) {
        await page.setViewportSize({width, height: 900});
        await open();
        await page.evaluate(value => localStorage.setItem('whisky-theme', value), theme);
        await open();
        assert.equal(await page.locator('html').getAttribute('data-theme'), theme);
        await scan('collection', width, theme);
        await page.locator(`.whisky-card[data-id="${release.data.bottling.id}"]`).click();
        await page.locator('.detail-page-head').waitFor();
        await scan('detail', width, theme);
        await page.locator('[data-act="edit-bottling"]').click();
        await page.locator('#bottling-form').waitFor();
        await scan('edit dialog', width, theme);
        await page.locator('#bottling-form [data-act="close-modal"]').click();
        await navigate('goto-help', '.help-page');
        await scan('help', width, theme);
        await openSettingsFromMenu(page);
        await scan('settings', width, theme);
        await navigate('goto-warehouse', '.warehouse-page');
        await scan('warehouse', width, theme);
      }
    });
    assert.equal(report.length, 24);
    assert.deepEqual(report.flatMap(item => item.violations.map(rule => `${item.name}/${item.width}/${item.theme}: ${rule.id}`)), [], 'See accessibility.json for affected nodes and manual-review findings');
  } finally {fs.writeFileSync('test-artifacts/accessibility.json', JSON.stringify(report, null, 2));}
});
