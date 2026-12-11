import test from 'node:test';
import assert from 'node:assert/strict';
import {session} from './support.js';
import {requestJson} from '../helpers/server.js';

// Inspect the real rendered action group, not only its CSS class or the
// declared width. Disabled actions must keep the same geometry as enabled ones.
async function assertStackedActions(page, group, count, context, previousField = null) {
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
      assert.ok(layout.buttons.every(button => button.height >= 44 && (button.height === 44 || width === 320) && button.fits && button.icon && button.text.length > 0), message);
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
