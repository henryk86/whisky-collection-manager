import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {visibleComponentPage} from './component-dom.js';
import {initializeLanguage} from '../../public/js/i18n/index.js';
import {composeMarkup} from '../../public/js/ui/render-plan.js';
import {tagManagement} from '../../public/js/ui/tags.js';
import {pagerHtml} from '../../public/js/views/collection-presentation.js';
import {shelfPanel} from '../../public/js/views/warehouse-presentation.js';
import {renderWarehouseFinderResults} from '../../public/js/views/warehouse-finder.js';
import {renderUnassignedTrayPage} from '../../public/js/views/warehouse-unassigned-tray.js';

test('pagination, navigation, tag actions and the five compartment actions use compact shared controls', async () => {
  const furniture = {id: 'f', name: 'Regal', type: 'regal', width: 1, depth: .5, itemHeight: 1.5, rotation: 0, shelves: [{id: 's1', name: 'Fach 1', capacity: 10}, {id: 's2', name: 'Fach 2', capacity: 10}]};
  const room = {id: 'r', name: 'Lager', width: 4, height: 4, furniture: [furniture]};
  const bottles = Array.from({length: 40}, (_, i) => ({id: `b${i}`, bottlingId: `release-${i}`, name: `Whisky ${i}`, number: String(i + 1)}));
  const warehouse = {rooms: [room], bottles, assignments: {b0: 's1'}};
  const compact = '.warehouse-shelf-head .actions button, .collection-pagination [data-page-to], [data-act="warehouse-find-prev"], [data-act="warehouse-find-next"], [data-act="warehouse-unassigned-prev"], [data-act="warehouse-unassigned-next"], .tag-management-table .ds-button';
  const regular = '.warehouse-panel-head .actions button, .warehouse-furniture-actions button, [data-act="warehouse-assign"], .warehouse-finder-card a.ds-button';
  const originalLocation = globalThis.location;
  /** @param {string} url Locale asset URL. @return {Promise<*>} Local locale response. */
  const fetchLocale = async url => ({ok: true, json: async () => JSON.parse(fs.readFileSync(new URL(`../../public${url}`, import.meta.url), 'utf8'))});
  try {
    for (const language of ['de', 'en']) {
      globalThis.location = {search: `?lang=${language}`};
      assert.equal(await initializeLanguage(fetchLocale), language);
      const page = await visibleComponentPage(composeMarkup(
        shelfPanel(warehouse, room, furniture, {managementOnly: true}),
        pagerHtml({page: 2, pageCount: 5, total: 60, from: 13, to: 24}, 12),
        renderWarehouseFinderResults({items: [{bottle: bottles[0], place: {label: 'Regal / Fach 1'}}], total: 40, page: 1, pages: 4}),
        renderUnassignedTrayPage(warehouse),
        tagManagement({}, [{name: 'Favorit', bottlings: 2, bottles: 3}]),
      ));
      try {
        const shelfButtons = await page.locator('#component-layout .warehouse-shelf-head .actions button').evaluateAll(nodes => nodes.map(node => node.dataset.act));
        assert.deepEqual(shelfButtons, Array.from({length: 2}, () => ['warehouse-shelf-up', 'warehouse-shelf-down', 'warehouse-shelf-copy', 'warehouse-shelf-edit', 'warehouse-shelf-delete']).flat());
        assert.equal(await page.locator('#component-layout .collection-pagination [data-page-to][aria-current="page"]').count(), 1);
        assert.equal(await page.locator('#component-layout [data-act="warehouse-find-prev"]').isDisabled(), true);
        for (const width of [320, 390, 768, 1024, 1440]) {
          await page.setViewportSize({width, height: 900});
          for (const theme of ['light', 'dark']) {
            await page.evaluate(value => {document.documentElement.dataset.theme = value;}, theme);
            const controls = await page.locator('#component-layout').evaluate((root, {compact, regular}) => {
              /** @param {string} selector Controls to measure. @return {Array<*>} Actual dimensions and component ownership. */
              const measure = selector => [...root.querySelectorAll(selector)].map(node => ({action: node.dataset.act || node.dataset.pageTo, height: node.getBoundingClientRect().height, width: node.getBoundingClientRect().width, iconOnly: node.matches('.ds-button--icon'), shared: node.matches('.ds-button'), small: node.matches('.small')}));
              const select = root.querySelector('#pagination-size');
              return {compact: measure(compact), regular: measure(regular), pageSize: {height: select.getBoundingClientRect().height, small: select.matches('.ds-field--small')}};
            }, {compact, regular});
            assert.ok(controls.compact.length >= 21);
            assert.deepEqual(controls.pageSize, {height: 34, small: true}, `${language}/${theme}/${width}: compact page-size select`);
            assert.ok(controls.regular.length >= 6);
            for (const control of controls.compact) {
              assert.ok(control.shared && control.small, control.action);
              assert.ok(control.height >= 33.9 && control.height < 44, `${language}/${theme}/${width}: ${control.action} = ${control.height}px`);
              if (control.iconOnly) {
                assert.equal(control.height, 34, control.action);
                assert.equal(control.width, control.height, `${control.action}: square compact icon action`);
              }
            }
            for (const control of controls.regular) {
              assert.ok(control.shared && !control.small, control.action);
              assert.ok(control.height >= 43.9, `${language}/${theme}/${width}: ${control.action} = ${control.height}px`);
              if (control.iconOnly) {
                assert.equal(control.height, 44, control.action);
                assert.equal(control.width, control.height, `${control.action}: square standard icon action`);
              }
            }
          }
        }
        if (language === 'de' && process.env.WCM_COMPACT_SCREENSHOT) {
          await page.locator('.warehouse-furniture-panel').screenshot({path: process.env.WCM_COMPACT_SCREENSHOT, animations: 'disabled'});
        }
      } finally {
        await page.locator('#component-layout').evaluate(node => node.remove());
      }
    }
  } finally {
    globalThis.location = {search: '?lang=de'};
    await initializeLanguage(fetchLocale);
    if (originalLocation === undefined) delete globalThis.location;
    else globalThis.location = originalLocation;
  }
});
