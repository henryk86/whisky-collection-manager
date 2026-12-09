import test from 'node:test';
import assert from 'node:assert/strict';
import {session, seed} from './support.js';
import {requestJson} from '../helpers/server.js';

test('browser: planned flight member actions match the standard select height', async () => {
  await session(async ({page, open, base}) => {
    const entries = [];
    for (let i = 0; i < 3; i++) {
      entries.push(await seed(base, `FLIGHT-HEIGHT-${i}`));
    }
    const planItems = entries.slice(0, 2).map(({bottling, bottle}) => ({
      bottlingId: bottling.id, bottleId: bottle.id, reason: 'manual',
    }));
    const {status, data: flight} = await requestJson(base, '/api/tasting-flights', 'POST', {
      name: 'Flight control geometry', date: '2026-12-08', phase: 'planned', planItems,
    });
    assert.equal(status, 201);
    await open({query: `?view=tasting-flight&flight=${flight.id}`});
    const rows = page.locator('.flight-plan-member');
    await rows.first().waitFor({state: 'visible'});
    assert.equal(await rows.count(), 2);
    for (const width of [1440, 1024, 768, 390, 320]) {
      await page.setViewportSize({width, height: 900});
      for (const theme of ['light', 'dark']) {
        await page.evaluate(theme => {document.documentElement.dataset.theme = theme;}, theme);
        const metrics = await rows.evaluateAll(items => items.map(row => {
          const box = row.getBoundingClientRect();
          const height = parseFloat(getComputedStyle(row).getPropertyValue('--ds-control-height'));
          const controls = [...row.querySelectorAll(':scope > .btn, .flight-plan-member-actions > :is(button, select)')].map(control => {
            const rect = control.getBoundingClientRect();
            return {action: control.dataset.act || 'replace-select', disabled: control.disabled, height: rect.height, center: rect.top + rect.height / 2, left: rect.left, right: rect.right};
          });
          return {height, controls, fits: controls.every(control => control.left >= box.left - 1 && control.right <= box.right + 1)};
        }));
        if (width === 1440 || width === 390) {
          await page.locator('.flight-plan-members').screenshot({path: `test-artifacts/flight-plan-control-heights-${width}-${theme}.png`, animations: 'disabled'});
        }
        for (const {height, controls, fits} of metrics) {
          assert.equal(controls.length, 6);
          assert.ok(controls.some(control => control.disabled), 'disabled move action is included');
          assert.ok(controls.every(control => Math.abs(control.height - height) <= 1), `${width}/${theme}: ${JSON.stringify(controls)}`);
          if (width === 1440) {
            assert.ok(controls.every(control => Math.abs(control.center - controls[0].center) <= 1), `${theme}: desktop controls must share a vertical center`);
          }
          assert.ok(fits, `${width}/${theme}: controls must remain inside the member row`);
        }
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${width}/${theme}: horizontal overflow`);
      }
    }
  });
});
