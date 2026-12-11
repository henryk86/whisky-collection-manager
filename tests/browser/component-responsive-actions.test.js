import test from 'node:test';
import assert from 'node:assert/strict';
import {visibleComponentPage} from './component-dom.js';
import {actionButton, actionLink, exportActionGroup} from '../../public/js/ui/buttons.js';
import {archiveIcon, backupIcon, copyIcon, downloadIcon, editIcon, lockIcon, resetIcon, searchIcon, transferIcon, unlockIcon, uploadIcon, verifyIcon, warehouseIcon} from '../../public/js/ui/action-icons.js';
import {composeMarkup} from '../../public/js/ui/render-plan.js';
import {insuranceExportActions} from '../../public/js/views/insurance-export-controls.js';
import {createWarehouseWorkspaceModel} from '../../public/js/views/models/warehouse.js';
import {renderWarehouseWorkspace} from '../../public/js/views/warehouse-workspace.js';

test('responsive actions and export disclosures retain native controls and keyboard access', async () => {
  const page = await visibleComponentPage(composeMarkup(
    actionButton({action: 'edit-example', label: 'Edit', icon: editIcon, responsive: true}),
    actionButton({action: 'copy-example', label: 'Copy', icon: copyIcon, size: 'small', responsive: true}),
    insuranceExportActions(1),
    exportActionGroup({id: 'lists', label: 'Export', accessibleLabel: 'Export lists', actions: actionLink({href: '/api/export/csv', label: 'CSV', icon: downloadIcon, attributes: {download: ''}})}),
    insuranceExportActions(0, 'disabled-exports'),
  ));
  try {
    await page.evaluate(async () => {
      const {bindExportGroups} = await import(new URL('/js/ui/buttons.js', document.baseURI).href);
      bindExportGroups(document.querySelector('#component-layout'));
    });
    for (const width of [320, 390, 740, 741, 1360]) {
      await page.setViewportSize({width, height: 900});
      const mobile = width <= 740;
      const edit = page.locator('[data-act="edit-example"]');
      assert.equal((await edit.boundingBox()).height, 44);
      assert.equal(await edit.locator('.ds-button-label').isVisible(), !mobile);
      assert.equal(await edit.getAttribute('aria-label'), 'Edit');
      if (mobile) assert.equal((await edit.boundingBox()).width, 44);
      const copy = page.locator('[data-act="copy-example"]');
      assert.equal((await copy.boundingBox()).height, 34);
      if (mobile) assert.equal((await copy.boundingBox()).width, 34);
      const toggle = page.locator('[aria-controls="insurance-export-formats"]');
      const items = page.locator('#insurance-export-formats');
      assert.equal(await toggle.isVisible(), mobile);
      assert.equal(await items.isVisible(), !mobile);
      assert.equal(await items.locator('button').count(), 3);
      assert.equal(await page.locator('#lists a[download]').count(), 1);
      assert.equal(await page.locator('[aria-controls="disabled-exports"]').isDisabled(), true);
      if (mobile) {
        await toggle.click();
        assert.equal(await items.isVisible(), true);
        await items.locator('button').first().focus();
        await page.keyboard.press('Escape');
        assert.equal(await items.isVisible(), false);
        assert.equal(await toggle.evaluate(node => node === document.activeElement), true);
        await toggle.click();
        await edit.click();
        assert.equal(await items.isVisible(), false);
      }
    }
  } finally {
    await page.locator('#component-layout').evaluate(node => node.remove());
  }
});

test('approved action icons keep their stroked geometry inside the viewBox', async () => {
  const icons = [archiveIcon, backupIcon, copyIcon, downloadIcon, lockIcon, resetIcon, searchIcon, transferIcon, unlockIcon, uploadIcon, verifyIcon, warehouseIcon];
  const page = await visibleComponentPage(composeMarkup(icons.map(icon => actionButton({label: 'Example', icon}))));
  try {
    const boxes = await page.locator('#component-layout svg').evaluateAll(nodes => nodes.map(node => {
      const box = node.getBBox();
      const halfStroke = Number(node.getAttribute('stroke-width')) / 2;
      return {minX: box.x - halfStroke, minY: box.y - halfStroke, maxX: box.x + box.width + halfStroke, maxY: box.y + box.height + halfStroke};
    }));
    assert.equal(boxes.length, icons.length);
    for (const box of boxes) assert.ok(box.minX >= 1 && box.minY >= 1 && box.maxX <= 23 && box.maxY <= 23, JSON.stringify(box));
  } finally {
    await page.locator('#component-layout').evaluate(node => node.remove());
  }
});

test('mobile room camera select retains the shared native select alignment', async () => {
  const room = {id: 'room', name: 'Room', width: 4, height: 3, furniture: [], doors: []};
  const warehouse = {rooms: [room], bottles: [], assignments: {}};
  const page = await visibleComponentPage(renderWarehouseWorkspace(createWarehouseWorkspaceModel(warehouse, {
    warehousePlanMode: '3d', warehousePlanCorner: 'nw',
  }, {section: 'rooms', room, selectedBottleIds: [], tray: {}, finder: {items: [], total: 0, page: 1, pages: 1}})));
  try {
    const camera = page.locator('#warehouse-plan-corner');
    const segments = page.locator('.warehouse-camera-toolbar');
    assert.equal(await camera.inputValue(), 'nw');
    assert.deepEqual(await camera.locator('option').evaluateAll(nodes => nodes.map(node => node.value)), ['nw', 'ne', 'se', 'sw']);
    for (const width of [320, 390, 530, 740, 741, 1360]) {
      await page.setViewportSize({width, height: 900});
      const mobile = width <= 740;
      assert.equal(await camera.isVisible(), mobile);
      assert.equal(await segments.isVisible(), !mobile);
      if (!mobile) continue;
      for (const theme of ['light', 'dark']) {
        await page.evaluate(value => {document.documentElement.dataset.theme = value;}, theme);
        const style = await camera.evaluate(node => {
          const css = getComputedStyle(node);
          return {appearance: css.appearance, display: css.display, alignItems: css.alignItems, height: node.getBoundingClientRect().height};
        });
        assert.equal(style.height, 44);
        if (style.appearance === 'base-select') {
          assert.ok(['flex', 'inline-flex'].includes(style.display), `${theme}/${width}: native select must retain its flex layout`);
          assert.equal(style.alignItems, 'center');
        }
      }
    }
  } finally {
    await page.locator('#component-layout').evaluate(node => node.remove());
  }
});
