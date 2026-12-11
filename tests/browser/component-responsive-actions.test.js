import test from 'node:test';
import assert from 'node:assert/strict';
import {visibleComponentPage} from './component-dom.js';
import {actionButton, actionLink, exportActionGroup, fileAction} from '../../public/js/ui/buttons.js';
import {archiveIcon, backupIcon, copyIcon, downloadIcon, editIcon, lockIcon, resetIcon, searchIcon, transferIcon, unlockIcon, uploadIcon, verifyIcon, warehouseIcon} from '../../public/js/ui/action-icons.js';
import {composeMarkup} from '../../public/js/ui/render-plan.js';
import {actionToolbar} from '../../public/js/ui/content.js';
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


test('mobile action rows fill their available width without stretching compact or icon-only controls', async () => {
  for (const [language, labels] of [['de', ['Speichern', 'Abbrechen', 'Backup-Passwort ändern', 'Wiederherstellung vorbereiten', 'Fotos hinzufügen']], ['en', ['Save', 'Cancel', 'Change backup password', 'Prepare backup restoration', 'Add photos']]]) {
    const button = (action, label, options = {}) => actionButton({action, label, icon: editIcon, ...options});

    const row = (className, ...controls) => actionToolbar(composeMarkup(controls), {className});
    const page = await visibleComponentPage(composeMarkup(
      row('single-row', button('single', labels[2])),
      row('pair-row', button('first', labels[0]), button('second', labels[1])),
      row('wrapping-row', button('long-first', labels[2]), button('long-second', labels[3])),
      row('mixed-row', button('with-icon', labels[0]), button('icon', labels[1], {iconOnly: true, size: 'default'})),
      row('small-row', button('small', labels[0], {size: 'small'})),
      row('responsive-row', button('responsive', labels[1], {responsive: true})),
      row('text-row', button('text', labels[1], {variant: 'text'})),
      row('file-row', fileAction({label: labels[4], icon: editIcon, className: 'example-file', attributes: {multiple: true}})),
      row('link-row', actionLink({href: '/api/export/csv', icon: downloadIcon, label: 'CSV', attributes: {download: ''}})),
    ));
    try {
      for (const width of [320, 390, 600, 740, 741, 1360]) {
        await page.setViewportSize({width, height: 900});
        for (const theme of ['light', 'dark']) {
          await page.evaluate(value => {document.documentElement.dataset.theme = value;}, theme);
          const layout = await page.locator('#component-layout').evaluate(root => ({
            rows: [...root.querySelectorAll('.actions')].map(row => ({
              name: row.className, width: row.clientWidth,
              controls: [...row.children].map(node => {
                const rect = node.getBoundingClientRect();
                return {width: rect.width, height: rect.height, top: rect.top, left: rect.left, right: rect.right};
              }),
              overflow: row.scrollWidth - row.clientWidth,
            })),
            overflow: document.documentElement.scrollWidth - innerWidth,
          }));
          const context = `${language}/${theme}/${width}`;
          const [single, pair, wrapping, mixed, small, responsive, text, file, link] = layout.rows;
          const mobile = width <= 740;
          for (const row of layout.rows) assert.ok(row.overflow <= 1, `${context}: ${row.name} overflows`);
          assert.ok(layout.overflow <= 1, context);
          for (const row of [single, file, link]) {
            assert.equal(row.controls[0].height, 44, context);
            if (mobile) assert.ok(Math.abs(row.controls[0].width - row.width) <= 1, context);
            else assert.ok(row.controls[0].width < row.width, context);
          }
          assert.ok(Math.abs(pair.controls[0].top - pair.controls[1].top) <= 1, `${context}: short actions remain side by side`);
          if (mobile) {
            assert.ok(Math.abs(pair.controls[1].right - pair.controls[0].left - pair.width) <= 1, context);
            assert.equal(responsive.controls[0].width, 44, context);
            assert.ok(Math.abs(mixed.controls[1].right - mixed.controls[0].left - mixed.width) <= 1, context);
            if (width === 320) assert.ok(wrapping.controls[1].top > wrapping.controls[0].top, `${context}: long actions must wrap`);
            if (wrapping.controls[1].top > wrapping.controls[0].top) {
              for (const control of wrapping.controls) assert.ok(Math.abs(control.width - wrapping.width) <= 1, context);
            }
          }
          assert.equal(mixed.controls[1].width, 44, context);
          assert.equal(mixed.controls[1].height, 44, context);
          assert.equal(small.controls[0].height, 34, context);
          assert.ok(small.controls[0].width < small.width && text.controls[0].width < text.width, context);
        }
      }
      assert.equal(await page.locator('.example-file input[type="file"][multiple]').count(), 1);
      assert.equal(await page.locator('.link-row a[download]').getAttribute('href'), '/api/export/csv');
    } finally {
      await page.locator('#component-layout').evaluate(node => node.remove());
    }
  }
});
