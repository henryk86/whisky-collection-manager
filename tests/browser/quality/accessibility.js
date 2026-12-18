import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import {session, openSettingsFromMenu, enableSoftwareWebGL} from '../support.js';
import {json, warehouseFixture} from '../../helpers/quality-fixtures.js';

enableSoftwareWebGL();
const require = createRequire(import.meta.url);
const report = [];
test('WCAG A/AA automated audit of actual collection views and dialogs', {timeout: 480000}, async () => {
  const axe = process.env.WCM_AXE_CORE_PATH || require.resolve('axe-core/axe.min.js');
  fs.mkdirSync('test-artifacts', {recursive: true});
  try {
    await session(async ({page, peer, open, base}) => {
      const call = (url, method, body, headers) => json(base, url, method, body, headers);
      const site = await call('/api/distilleries', 'POST', {name: 'Accessibility distillery', latitude: 55.8, longitude: -6.4});
      assert.equal(site.status, 201);
      const distillery = site.data;
      const release = await call('/api/bottlings', 'POST', {name: 'Accessibility fixture', distilleryIds: [distillery.id], abv: 46, ageYears: 12, caskType: 'Oloroso Sherry', firstBottle: {inventoryNumber: 'A11Y-1'}});
      assert.equal(release.status, 201);
      const {bottling, bottle} = release.data;
      const participationResponse = await call('/api/cask-participations', 'POST', {name: 'Accessible cask', provider: 'Test provider'});
      assert.equal(participationResponse.status, 201);
      const participation = participationResponse.data;
      assert.equal((await call(`/api/cask-participations/${participation.id}/positions`, 'POST',
        {name: 'Accessible position', kind: 'bottles', expected: 2, phase: 'maturing', distilleryId: distillery.id})).status, 201);
      const warehouse = await warehouseFixture(call);
      const image = fs.readFileSync(new URL('../../fixtures/photo-import-reference.png', import.meta.url));
      assert.equal((await call(`/api/bottles/${bottle.id}/photos`, 'POST', {image: `data:image/png;base64,${image.toString('base64')}`})).status, 201);
      const tasting = await call(`/api/bottlings/${bottling.id}/tastings`, 'POST', {title: 'Accessibility tasting', tastedOn: '2026-11-16', rating: 85});
      assert.equal(tasting.status, 201);
      const flight = await call('/api/tasting-flights', 'POST', {name: 'Accessibility flight', date: '2026-11-16'});
      assert.equal(flight.status, 201);
      assert.equal((await call(`/api/tasting-flights/${flight.data.id}/tastings`, 'PUT', {tastingIds: [tasting.data.id]})).status, 200);
      const producer = await call('/api/quick-capture/start', 'POST', {});
      assert.equal(producer.status, 201);
      assert.ok((await call('/api/quick-capture/items', 'POST', {bottlingId: bottling.id, bottleId: bottle.id}, {'X-WCM-Capture': producer.data.token})).status < 300);
      const phone = await peer();
      await phone.open({query: `?view=quick-capture#wcm-capture=${producer.data.code}`});
      await phone.page.locator('.quick-capture-active [data-photo-tile]').waitFor();
      // Audit actual map controls and markers without external tile requests.
      await page.route('https://tile.openstreetmap.org/**', route => route.fulfill({status: 200, contentType: 'image/png', body: image}));

      async function scan(name, width, theme, target = page) {
        assert.equal(await target.locator('html').getAttribute('data-theme'), theme, `${name}: theme`);
        if (!await target.evaluate(() => Boolean(window.axe))) await target.evaluate(fs.readFileSync(axe, 'utf8'));
        const result = await target.evaluate(() => window.axe.run(document, {runOnly: {type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']}}));
        report.push({name, width, theme, violations: result.violations, incomplete: result.incomplete, passes: result.passes.length});
        assert.equal(await target.locator('html').getAttribute('data-theme'), theme, `${name}: theme changed during audit`);
      }

      async function navigate(action, selector) {
        await page.locator('header [data-act="toggle-menu"]').click();
        await page.locator(`#site-drawer [data-act="${action}"]`).click();
        await page.locator(selector).waitFor();
      }

      for (const width of [1366, 390]) for (const theme of ['light', 'dark']) {
        await page.setViewportSize({width, height: 900});
        await page.emulateMedia({colorScheme: theme});
        await open();
        await scan('collection', width, theme);
        await page.locator(`.whisky-card[data-id="${bottling.id}"]`).click();
        await page.locator('.detail-page-head').waitFor();
        await scan('detail', width, theme);
        await page.locator('[data-act="edit-bottling"]').click();
        await page.locator('#bottling-form').waitFor();
        await scan('edit dialog', width, theme);
        await page.locator('#bottling-form [data-act="close-modal"]').click();
        await page.locator('[data-act="photo-editor-open"]').click();
        await page.waitForFunction(() => document.querySelector('[data-photo-slider="exposure"]')?.disabled === false);
        await scan('photo editor', width, theme);
        await page.locator('#modal-root .ds-modal-close').click();
        await navigate('goto-help', '.help-page');
        await scan('help', width, theme);
        await openSettingsFromMenu(page);
        await scan('settings', width, theme);
        await navigate('goto-warehouse', '.warehouse-page');
        await scan('warehouse', width, theme);
        await open({query: `?view=warehouse&section=rooms&room=${warehouse.room.id}`});
        await page.locator('[data-act="warehouse-plan-mode"][data-mode="3d"]').click();
        await page.locator('.warehouse-three-canvas').waitFor();
        await scan('warehouse 3d', width, theme);
        await navigate('goto-analysis', '.analytics-section-grid');
        await scan('analysis', width, theme);
        await open({query: '?view=analysis&section=profile'});
        await page.locator('.analytics-cask-chart').waitFor();
        await page.locator('[data-cask-group="sherry"] > summary').click();
        await scan('analysis profile', width, theme);
        await navigate('goto-tastings-home', '.tasting-home-page');
        await scan('tastings', width, theme);
        await page.locator('.tasting-flight-home [data-act="flight-plan-new"]').click();
        await page.locator('#modal-root .flight-plan-form').waitFor();
        await scan('flight planner', width, theme);
        await page.locator('#modal-root .ds-modal-close').click();
        await open({query: `?bottling=${bottling.id}&tasting=${tasting.data.id}`});
        await page.locator('.tasting-readonly-content').waitFor();
        await scan('tasting detail', width, theme);
        await page.locator('[data-act="tasting-edit-start"]').click();
        await page.locator('.tasting-edit-meta-panel').waitFor();
        await scan('tasting editor', width, theme);
        await open({query: `?view=tasting-flight&flight=${flight.data.id}`});
        await page.locator('.tasting-flight-members').waitFor();
        await scan('flight detail', width, theme);
        await open({query: '?view=casks'});
        await page.locator('.cask-table').waitFor();
        await scan('cask overview', width, theme);
        await open({query: `?view=casks&participation=${participation.id}`});
        await page.locator('.cask-position').waitFor();
        await scan('cask detail', width, theme);
        await navigate('goto-map', '.map-layout');
        await page.locator('.map-marker').first().waitFor();
        await scan('map', width, theme);
        await phone.page.setViewportSize({width, height: 900});
        await phone.page.emulateMedia({colorScheme: theme});
        await phone.page.waitForFunction(value => document.documentElement.dataset.theme === value, theme);
        await scan('quick capture active', width, theme, phone.page);
      }
    });
    assert.equal(report.length, 76);
    assert.deepEqual(report.flatMap(item => item.violations.flatMap(rule => rule.nodes.map(node =>
      `${item.name}/${item.width}/${item.theme}: ${rule.id} (${JSON.stringify(node.target)})`))), [], 'See accessibility.json for affected nodes and manual-review findings');
  } finally {fs.writeFileSync('test-artifacts/accessibility.json', JSON.stringify(report, null, 2));}
});
