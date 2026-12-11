import test from 'node:test';
import assert from 'node:assert/strict';
import {session} from './support.js';
import {requestJson} from '../helpers/server.js';

// Inspect the real rendered action group, not only its CSS class or the
// declared width. Disabled actions must keep the same geometry as enabled ones.
async function assertStackedActions(page, group, count, context, previousField = null, allowWrappedMobile = false) {
  await group.waitFor({state: 'visible'});
  for (const width of [1440, 768, 741, 740, 390, 320]) {
    await page.setViewportSize({width, height: 900});
    for (const theme of ['light', 'dark']) {
      await page.evaluate(value => {document.documentElement.dataset.theme = value;}, theme);
      const layout = await group.evaluate((node, previousField) => {
        const box = node.getBoundingClientRect();
        const field = previousField && node.parentElement.querySelector(previousField);
        return {
          left: box.left, right: box.right,
          fieldGap: field ? box.top - field.getBoundingClientRect().bottom : null,
          buttons: [...node.querySelectorAll(':scope > button')].map(button => {
            const rect = button.getBoundingClientRect();
            const textRange = document.createRange();
            textRange.selectNodeContents(button);
            const textRects = [...textRange.getClientRects()];
            const textFits = textRects.every(item => item.left >= rect.left - 1 && item.right <= rect.right + 1 && item.top >= rect.top - 1 && item.bottom <= rect.bottom + 1);
            return {left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, height: rect.height,
              text: button.innerText.trim(), icon: Boolean(button.querySelector('svg')), fits: textFits && button.scrollWidth <= button.clientWidth + 1 && button.scrollHeight <= button.clientHeight + 1};
          }),
        };
      }, previousField);
      const message = `${context}/${width}/${theme}: ${JSON.stringify(layout)}`;
      assert.equal(layout.buttons.length, count, message);
      assert.ok(layout.buttons.every(button => button.height >= 44 && (button.height === 44 || width === 320 || (allowWrappedMobile && width <= 740)) && button.fits && button.icon && button.text.length > 0), message);
      if (previousField) assert.ok(Math.abs(layout.fieldGap - 20) <= 1, message);
      if (width <= 740) {
        assert.ok(layout.buttons.every((button, index) => Math.abs(button.left - layout.left) <= 1 && Math.abs(button.right - layout.right) <= 1 && (!index || button.top > layout.buttons[index - 1].bottom)), message);
      } else {
        assert.ok(layout.buttons.every(button => button.right - button.left < layout.right - layout.left), message);
      }
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${message}: document overflow`);
      if (width === 390 && theme === 'dark') {
        await group.screenshot({path: `test-artifacts/mobile-dialog-actions-${context}.png`, animations: 'disabled'});
      }
    }
  }
}

test('browser: flight creation, planner, pairing scanner, existing import and external assignment have full-width mobile actions', async () => {
  await session(async ({page, open, base}) => {
    const created = await requestJson(base, '/api/bottlings', 'POST', {
      name: 'Action layout reference', whiskybaseId: '54321', firstBottle: {inventoryNumber: '000301'},
    });
    assert.equal(created.status, 201);
    const external = await requestJson(base, '/api/external-tastings', 'POST', {bottling: {name: 'External reference'}, tastedOn: '2026-11-20', rating: 88});
    assert.equal(external.status, 201);
    for (const language of ['de', 'en']) {
      await page.setViewportSize({width: 1440, height: 900});
      await open({query: `?view=tastings&lang=${language}`});
      await page.locator('.tasting-flight-home [data-act="flight-plan-new"]').click();
      const plan = page.locator('#modal-root .flight-plan-form');
      assert.equal(await plan.locator('[data-act="flight-plan-create"]').isDisabled(), true);
      await assertStackedActions(page, plan.locator('.actions:has(> [data-act="flight-plan-generate"])'), 1, `planner-generate-${language}`);
      await assertStackedActions(page, plan.locator('.actions:has(> [data-act="flight-plan-create"])'), 2, `planner-footer-${language}`);
      await plan.locator('[data-act="close-modal"]').click();
      await page.locator('#modal-root .dialog').waitFor({state: 'detached'});
      await page.locator('.tasting-flight-home [data-act="tasting-flight-new"]').click();
      const flight = page.locator('#modal-root .tasting-flight-form');
      await assertStackedActions(page, flight.locator('.actions'), 2, `flight-new-${language}`);
      await flight.locator('[data-act="close-modal"]').click();
      await page.locator('#modal-root .dialog').waitFor({state: 'detached'});
      await open({query: `?view=quick-capture&lang=${language}`});
      await page.locator('[data-act="quick-capture-switch-role"]').click();
      await page.locator('[data-act="quick-capture-scan"]').click();
      const scanner = page.locator('#modal-root .scan-manual-actions');
      await assertStackedActions(page, scanner, 1, `pairing-scanner-${language}`);
      await scanner.locator('[data-act="close-modal"]').click();
      await page.locator('#modal-root .dialog').waitFor({state: 'detached'});
      await open({query: `?lang=${language}`});
      await page.evaluate(() => {
        location.hash = '#wcm-import=' + encodeURIComponent(JSON.stringify({version: 2, source: 'external', fields: {whiskybaseId: '54321', name: 'Action layout reference'}}));
      });
      const existing = page.locator('#modal-root .panel .actions:has(> [data-act="import-existing-edit"])');
      await assertStackedActions(page, existing, 3, `existing-import-${language}`);
      await existing.locator('[data-act="close-modal"]').click();
      await page.locator('#modal-root .dialog').waitFor({state: 'detached'});
      await open({query: `?externalTasting=${external.data.id}&lang=${language}`});
      await page.locator('[data-act="tasting-external-assign"]').click();
      const assign = page.locator('#modal-root .tasting-assign-actions');
      await assertStackedActions(page, assign, 2, `external-assign-${language}`);
      await assign.locator('[data-act="close-modal"]').click();
      await page.locator('#modal-root .dialog').waitFor({state: 'detached'});
    }
  });
});

test('browser: edit conflict review keeps the choice field separated from its full-width mobile action', async () => {
  await session(async ({page, open, base}) => {
    for (const language of ['de', 'en']) {
      const created = await requestJson(base, '/api/bottlings', 'POST', {name: `Conflict ${language}`, firstBottle: {inventoryNumber: language === 'de' ? '000302' : '000303'}});
      assert.equal(created.status, 201);
      const {bottling} = created.data;
      await page.setViewportSize({width: 1440, height: 900});
      await open({query: `?bottling=${bottling.id}&lang=${language}`});
      await page.locator('[data-act="edit-bottling"]').click();
      const form = page.locator('#bottling-form');
      await form.locator('[name="name"]').fill('Local name');
      assert.equal((await requestJson(base, `/api/bottlings/${bottling.id}`, 'PATCH', {name: 'Remote name'})).status, 200);
      await form.locator('[type="submit"]').click();
      const review = form.locator('[data-edit-resolution]');
      await review.locator('[data-edit-choice="name"]').waitFor();
      const action = review.locator('.actions:has(> [data-apply-edit-resolution])');
      await assertStackedActions(page, action, 1, `edit-conflict-${language}`, '[data-edit-choice="name"]');
      await review.locator('[data-edit-choice="name"]').selectOption('draft');
      await action.locator('[data-apply-edit-resolution]').click();
      await review.waitFor({state: 'detached'});
      assert.equal(await form.locator('[name="name"]').inputValue(), 'Local name');
      assert.equal((await requestJson(base, `/api/bottlings/${bottling.id}`)).data.bottling.name, 'Remote name');
      await form.locator('[type="submit"]').click();
      await form.waitFor({state: 'detached'});
      assert.equal((await requestJson(base, `/api/bottlings/${bottling.id}`)).data.bottling.name, 'Local name');
    }
  });
});

test('browser: saved-view dialogs, scanner and distillery search follow the common mobile action layout', async () => {
  await session(async ({page, open, base}) => {
    for (const language of ['de', 'en']) {
      await page.setViewportSize({width: 1440, height: 900});
      await open({query: `?lang=${language}`});
      const saved = page.locator('#collection-saved-views');
      await saved.locator('summary').click();
      await saved.locator('[data-act="collection-view-save"]').click();
      const save = page.locator('#modal-root .actions:has(> [data-act="collection-view-save-confirm"])');
      await assertStackedActions(page, save, 2, `saved-view-save-${language}`);
      await page.locator('[data-view-name]').fill(`View ${language}`);
      await save.locator('[data-act="collection-view-save-confirm"]').click();
      await saved.locator('summary', {hasText: `View ${language}`}).waitFor();
      await saved.locator('summary').click();
      await saved.locator('[data-act="collection-view-rename"]').click();
      const rename = page.locator('#modal-root .actions:has(> [data-act="collection-view-rename-confirm"])');
      await assertStackedActions(page, rename, 2, `saved-view-rename-${language}`);
      await page.locator('[data-view-name]').fill(`Renamed ${language}`);
      await rename.locator('[data-act="collection-view-rename-confirm"]').click();
      await saved.locator('summary', {hasText: `Renamed ${language}`}).waitFor();
      assert.ok((await requestJson(base, '/api/collection')).data.settings.savedViews.some(view => view.name === `Renamed ${language}`));
      await page.setViewportSize({width: 1440, height: 900});
      await page.locator('header [data-act="scan"]').click();
      const scanner = page.locator('#modal-root .scan-manual-actions');
      await assertStackedActions(page, scanner, 2, `inventory-scanner-${language}`);
      await scanner.locator('[data-act="close-modal"]').click();
      await page.locator('#modal-root .dialog').waitFor({state: 'detached'});
      await page.setViewportSize({width: 1440, height: 900});
      await open({query: `?view=settings&lang=${language}`});
      await page.locator('[data-settings-section="distilleries"]').click();
      await page.locator('[data-act="add-distillery"]').click();
      const form = page.locator('#distillery-form');
      const search = form.locator('.actions:has(> [data-act="find-distillery-location"])');
      await assertStackedActions(page, search, 1, `distillery-search-${language}`);
      await form.locator('[data-act="close-modal"]').click();
      await form.waitFor({state: 'detached'});
    }
  });
});

test('browser: tasting and flight metadata editors use stacked mobile actions without resizing history controls', async () => {
  await session(async ({page, open, base}) => {
    const created = await requestJson(base, '/api/bottlings', 'POST', {
      name: 'Metadata layout reference', firstBottle: {inventoryNumber: '000304'},
    });
    assert.equal(created.status, 201);
    const {bottling, bottle} = created.data;
    const tasting = await requestJson(base, `/api/bottlings/${bottling.id}/tastings`, 'POST', {tastedOn: '2026-11-20', title: 'Metadata layout'});
    assert.equal(tasting.status, 201);
    const external = await requestJson(base, '/api/external-tastings', 'POST', {bottling: {name: 'External metadata'}, tastedOn: '2026-11-20', rating: 88});
    assert.equal(external.status, 201);
    const recorded = await requestJson(base, '/api/tasting-flights', 'POST', {name: 'Recorded metadata', date: '2026-11-20'});
    const planned = await requestJson(base, '/api/tasting-flights', 'POST', {
      name: 'Planned metadata', date: '2026-11-20', phase: 'planned',
      planItems: [{bottlingId: bottling.id, bottleId: bottle.id, reason: 'manual'}],
    });
    assert.equal(recorded.status, 201);
    assert.equal(planned.status, 201);
    for (const language of ['de', 'en']) {
      await page.setViewportSize({width: 1440, height: 900});
      await open({query: `?bottling=${bottling.id}&tasting=${tasting.data.id}&lang=${language}`});
      await page.locator('[data-act="tasting-edit-start"]').click();
      const editor = page.locator('.tasting-editor-actions');
      await editor.waitFor({state: 'visible'});
      const history = editor.locator('.flavor-history-actions');
      const sizes = () => history.locator('button').evaluateAll(nodes => nodes.map(node => ({width: node.offsetWidth, height: node.offsetHeight})));
      const desktop = await sizes();
      assert.equal(desktop.length, 2);
      await assertStackedActions(page, editor, 3, `tasting-editor-${language}`);
      assert.deepEqual(await sizes(), desktop);
      assert.ok(await history.evaluate(node => node.getBoundingClientRect().bottom < node.nextElementSibling.getBoundingClientRect().top));
      await editor.locator('[data-act="tasting-edit-cancel"]').click();
      await open({query: `?bottling=${bottling.id}&lang=${language}`});
      await page.locator('[data-act="tastings-new"]').click();
      await assertStackedActions(page, page.locator('.tasting-create-actions'), 2, `tasting-create-${language}`);
      await page.setViewportSize({width: 1440, height: 900});
      await open({query: `?externalTasting=${external.data.id}&lang=${language}`});
      await page.locator('[data-act="tasting-external-edit"]').click();
      await assertStackedActions(page, page.locator('.tasting-external-actions'), 2, `external-editor-${language}`);
      for (const [phase, flight] of [['recorded', recorded.data], ['planned', planned.data]]) {
        await page.setViewportSize({width: 1440, height: 900});
        await open({query: `?view=tasting-flight&flight=${flight.id}&lang=${language}`});
        await page.locator('[data-act="tasting-flight-edit"]').click();
        await assertStackedActions(page, page.locator('.tasting-flight-form .actions'), 2, `flight-editor-${phase}-${language}`);
      }
    }
  });
});

test('browser: staged import and unsaved editor actions keep their spacing and mobile widths', async () => {
  await session(async ({page, open, base}) => {
    const created = await requestJson(base, '/api/bottlings', 'POST', {
      name: 'Import layout reference', whiskybaseId: '54322', firstBottle: {inventoryNumber: '000305'},
    });
    assert.equal(created.status, 201);
    const image = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/fG8AAAAASUVORK5CYII=';
    for (const language of ['de', 'en']) {
      await page.setViewportSize({width: 1440, height: 900});
      await open({query: `?lang=${language}`});
      const staged = await requestJson(base, '/api/import-image/stage', 'POST', {image});
      assert.equal(staged.status, 201);
      await page.evaluate(token => {
        location.hash = '#wcm-import=' + encodeURIComponent(JSON.stringify({version: 2, source: 'external', fields: {whiskybaseId: '54322', name: 'Import layout reference'}, imageToken: token}));
      }, staged.data.token);
      const attachment = page.locator('#modal-root .import-existing-photo .actions');
      await assertStackedActions(page, attachment, 1, `import-photo-${language}`, 'select', true);
      assert.equal(await page.locator('#import-existing-photo-bottle').inputValue(), created.data.bottle.id);
      await page.locator('#modal-root .panel > .actions [data-act="close-modal"]').click();
      await page.locator('#modal-root .dialog').waitFor({state: 'detached'});
      await page.setViewportSize({width: 1440, height: 900});
      await open({query: `?bottling=${created.data.bottling.id}&lang=${language}`});
      await page.locator('[data-act="edit-bottling"]').click();
      await page.locator('#bottling-form [name="name"]').fill('Unsaved local draft');
      await page.evaluate(() => {
        location.hash = '#wcm-import=' + encodeURIComponent(JSON.stringify({version: 2, source: 'external', fields: {name: 'Other imported reference', abv: 46}}));
      });
      const conflict = page.locator('#modal-root .actions:has(> [data-act="import-continue"])');
      await assertStackedActions(page, conflict, 2, `import-unsaved-${language}`, null, true);
      await conflict.locator('[data-act="close-modal"]').click();
      assert.equal(await page.locator('#bottling-form [name="name"]').inputValue(), 'Unsaved local draft');
    }
  });
});

test('browser: door-range controls and tasting list actions fill their mobile rows', async () => {
  await session(async ({page, open, base}) => {
    const created = await requestJson(base, '/api/bottlings', 'POST', {
      name: 'List action reference', firstBottle: {inventoryNumber: '000306'},
    });
    assert.equal(created.status, 201);
    const tasting = await requestJson(base, `/api/bottlings/${created.data.bottling.id}/tastings`, 'POST', {tastedOn: '2026-11-20', title: 'List action'});
    assert.equal(tasting.status, 201);
    const room = await requestJson(base, '/api/warehouse/rooms', 'POST', {name: 'Door range reference', width: 5, height: 4});
    assert.equal(room.status, 201);
    const rack = await requestJson(base, `/api/warehouse/rooms/${room.data.id}/furniture`, 'POST', {
      name: 'Reference rack', type: 'regal', x: .3, y: .3, width: 1, depth: .5, itemHeight: 1.8,
    });
    assert.equal(rack.status, 201);
    for (const name of ['Shelf A', 'Shelf B']) {
      assert.equal((await requestJson(base, `/api/warehouse/furniture/${rack.data.id}/shelves`, 'POST', {name, capacity: 5})).status, 201);
    }
    for (const language of ['de', 'en']) {
      await page.setViewportSize({width: 1440, height: 900});
      await open({query: `?view=warehouse&section=shelves&room=${room.data.id}&lang=${language}`});
      await page.locator(`.warehouse-wall-furniture-edit[data-id="${rack.data.id}"]`).click();
      await page.locator('#modal-root [data-act="warehouse-furniture-edit"]').click();
      const add = page.locator('#modal-root .warehouse-door-ranges > .actions');
      await assertStackedActions(page, add, 1, `door-add-${language}`);
      await add.locator('.warehouse-door-range-add').click();
      const row = page.locator('#modal-root .warehouse-door-range');
      await row.waitFor();
      for (const width of [320, 390, 540, 740]) {
        await page.setViewportSize({width, height: 900});
        const layout = await row.evaluate(node => {
          const button = node.querySelector('.warehouse-door-range-remove');
          const rect = button.getBoundingClientRect();
          const bounds = node.getBoundingClientRect();
          const style = getComputedStyle(node);
          const left = bounds.left + parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft);
          const right = bounds.right - parseFloat(style.borderRightWidth) - parseFloat(style.paddingRight);
          const alone = [...node.children].filter(child => child !== button).every(child => child.getBoundingClientRect().bottom <= rect.top);
          return {height: rect.height, left: rect.left, right: rect.right, availableLeft: left, availableRight: right, alone};
        });
        assert.equal(layout.height, 44);
        if (layout.alone) {
          assert.ok(Math.abs(layout.left - layout.availableLeft) <= 1 && Math.abs(layout.right - layout.availableRight) <= 1, JSON.stringify(layout));
        }
      }
      await row.locator('.warehouse-door-range-remove').click();
      await row.waitFor({state: 'detached'});
      await open({query: `?bottling=${created.data.bottling.id}&view=tastings&lang=${language}`});
      const actions = page.locator('.tasting-entry-actions');
      await actions.waitFor();
      for (const width of [320, 390, 540, 741, 1440]) {
        await page.setViewportSize({width, height: 900});
        const layout = await actions.evaluate(node => {
          const button = node.querySelector('button');
          const rect = button.getBoundingClientRect();
          const style = getComputedStyle(node);
          return {height: rect.height, width: rect.width, available: node.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)};
        });
        assert.equal(layout.height, 44);
        if (width <= 540) assert.ok(Math.abs(layout.width - layout.available) <= 1, JSON.stringify(layout));
      }
    }
  });
});
