import test from 'node:test';
import assert from 'node:assert/strict';
import {session, seed} from './support.js';
import {requestJson} from '../helpers/server.js';

test('browser: flight overview and planned and recorded flight header actions use the standard control height', async () => {
  await session(async ({page, open, base}) => {
    const entry = await seed(base, '00042');
    const planned = await requestJson(base, '/api/tasting-flights', 'POST', {
      name: 'Planned header', date: '2026-12-08', phase: 'planned',
      planItems: [{bottlingId: entry.bottling.id, bottleId: entry.bottle.id, reason: 'manual'}],
    });
    const recorded = await requestJson(base, '/api/tasting-flights', 'POST', {
      name: 'Recorded header', date: '2026-12-08',
    });
    assert.equal(planned.status, 201);
    assert.equal(recorded.status, 201);
    const cases = [
      ['overview', 'tastings', '.tasting-flight-home', ['tasting-flight-new', 'flight-plan-new']],
      ['planned', `tasting-flight&flight=${planned.data.id}`, '.tasting-flight-summary', ['tasting-flight-sheet', 'tasting-flight-edit', 'tasting-flight-delete']],
      ['recorded', `tasting-flight&flight=${recorded.data.id}`, '.tasting-flight-summary', ['tasting-flight-sheet', 'tasting-flight-edit', 'tasting-flight-delete']],
    ];
    for (const language of ['de', 'en']) {
      for (const [name, view, selector, actions] of cases) {
        await page.setViewportSize({width: 1440, height: 900});
        await open({query: `?view=${view}&lang=${language}`});
        const heading = page.locator(`${selector} .tasting-panel-heading`);
        await heading.waitFor({state: 'visible'});
        assert.equal(await page.locator('html').getAttribute('lang'), language);
        for (const width of [1440, 1024, 768, 741, 740, 600, 390, 320]) {
          await page.setViewportSize({width, height: 900});
          for (const theme of ['light', 'dark']) {
            await page.evaluate(theme => {document.documentElement.dataset.theme = theme;}, theme);
            const metrics = await heading.evaluate(node => {
              const box = node.getBoundingClientRect();
              const actions = node.querySelector('.ds-header-actions');
              return {
                headingWidth: box.width,
                headingLeft: box.left,
                headingRight: box.right,
                titleBottom: node.querySelector('h3').getBoundingClientRect().bottom,
                gap: actions ? parseFloat(getComputedStyle(actions).columnGap) : 0,
                target: parseFloat(getComputedStyle(node).getPropertyValue('--ds-control-height')),
                controls: [...node.querySelectorAll('.btn')].map(button => {
                  const rect = button.getBoundingClientRect();
                  return {action: button.dataset.act, height: rect.height, width: rect.width, left: rect.left, right: rect.right, top: rect.top, center: rect.top + rect.height / 2, fits: rect.left >= box.left - 1 && rect.right <= box.right + 1, labelFits: button.scrollWidth <= button.clientWidth + 1};
                }),
              };
            });
            assert.deepEqual(metrics.controls.map(control => control.action), actions);
            const context = `${name}/${language}/${width}/${theme}`;
            assert.equal(metrics.target, 44);
            assert.ok(metrics.controls.every(control => control.height === metrics.target), `${context}: ${JSON.stringify(metrics.controls)}`);
            assert.ok(metrics.controls.every(control => control.fits), `${context}: controls fit heading`);
            if (name === 'overview' && width <= 740) {
              const [documentFlight, planFlight] = metrics.controls;
              const expected = (metrics.headingWidth - metrics.gap) / 2;
              assert.ok(metrics.controls.every(control => Math.abs(control.width - expected) <= 1 && control.labelFits), `${context}: equal mobile widths and readable labels`);
              assert.ok(Math.abs(documentFlight.top - planFlight.top) <= 1 && documentFlight.top >= metrics.titleBottom - 1, `${context}: common row below heading`);
              assert.ok(Math.abs(documentFlight.left - metrics.headingLeft) <= 1 && Math.abs(planFlight.right - metrics.headingRight) <= 1, `${context}: row fills heading width`);
            }
            if (width === 1440) {
              assert.ok(metrics.controls.every(control => Math.abs(control.center - metrics.controls[0].center) <= 1), `${context}: aligned buttons`);
            }
            assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${context}: no page overflow`);
            if (language === 'de' && (width === 1440 || width === 390)) {
              await heading.screenshot({path: `test-artifacts/flight-header-${name}-${width}-${theme}.png`, animations: 'disabled'});
            }
          }
        }
      }
    }
  });
});

test('browser: planned flight choices omit the entire inventory suffix when the number is absent', async () => {
  await session(async ({page, open, base}) => {
    const selected = await seed(base, '00042');
    const without = await seed(base, '');
    const withNumber = await seed(base, '00043');
    assert.ok(!without.bottle.inventoryNumber);
    const result = await requestJson(base, '/api/tasting-flights', 'POST', {
      name: 'Inventory labels', date: '2026-12-08', phase: 'planned',
      planItems: [{bottlingId: selected.bottling.id, bottleId: selected.bottle.id, reason: 'manual'}],
    });
    assert.equal(result.status, 201);
    await open({query: `?view=tasting-flight&flight=${result.data.id}`});
    await page.locator('.flight-plan-members').waitFor({state: 'visible'});
    for (const selector of ['[data-flight-manual-add]', '[data-flight-replace]']) {
      const picker = page.locator(selector);
      assert.equal(await picker.locator(`option[value="${without.bottle.id}"]`).textContent(), without.bottling.fullName ?? without.bottling.name);
      assert.equal(await picker.locator(`option[value="${withNumber.bottle.id}"]`).textContent(), `${withNumber.bottling.fullName ?? withNumber.bottling.name} · #00043`);
      await picker.selectOption(without.bottle.id);
      assert.equal(await picker.inputValue(), without.bottle.id);
    }
  });
});
