import test from 'node:test';
import assert from 'node:assert/strict';
import {session, seed} from './support.js';
import {requestJson} from '../helpers/server.js';
import de from '../../public/locales/de.json' with {type: 'json'};
import en from '../../public/locales/en.json' with {type: 'json'};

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
    for (const [language, messages] of Object.entries({de, en})) {
      await page.setViewportSize({width: 1440, height: 900});
      await open({query: `?view=tasting-flight&flight=${flight.id}&lang=${language}`});
      const rows = page.locator('.flight-plan-member');
      await rows.first().waitFor({state: 'visible'});
      assert.equal(await rows.count(), 2);
      assert.equal(await page.locator('html').getAttribute('lang'), language);
      for (const width of [1440, 1024, 768, 741, 740, 600, 390, 320]) {
        await page.setViewportSize({width, height: 900});
        for (const theme of ['light', 'dark']) {
          await page.evaluate(theme => {document.documentElement.dataset.theme = theme;}, theme);
          const context = `${language}/${width}/${theme}`;
          const metrics = await rows.evaluateAll(items => items.map(row => {
            const box = row.getBoundingClientRect();
            const style = getComputedStyle(row);
            const height = parseFloat(style.getPropertyValue('--ds-control-height'));
            const left = box.left + parseFloat(style.paddingLeft) + parseFloat(style.borderLeftWidth);
            const right = box.right - parseFloat(style.paddingRight) - parseFloat(style.borderRightWidth);
            const controls = [...row.querySelectorAll(':scope > .btn, .flight-plan-member-actions > :is(button, select)')].map(control => {
              const rect = control.getBoundingClientRect();
              return {action: control.dataset.act || 'replace-select', disabled: control.disabled, height: rect.height, center: rect.top + rect.height / 2, left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom};
            });
            const details = row.querySelector('[data-act="flight-plan-open-bottling"]');
            const detailsLabel = details.innerText.trim();
            const detailsIcon = !!details.querySelector('svg');
            const infoBottom = Math.max(...[...row.querySelectorAll(':scope > :is(.flight-plan-number, .flight-plan-member-photo, .flight-plan-member-copy)')].map(node => node.getBoundingClientRect().bottom));
            const actionsTop = row.querySelector('.flight-plan-member-actions').getBoundingClientRect().top;
            return {height, controls, left, right, detailsLabel, detailsIcon, infoBottom, actionsTop, fits: controls.every(control => control.left >= box.left - 1 && control.right <= box.right + 1)};
          }));
          if (language === 'de' && (width === 1440 || width === 390)) {
            await page.locator('.flight-plan-members').screenshot({path: `test-artifacts/flight-plan-control-heights-${width}-${theme}.png`, animations: 'disabled'});
          }
          for (const {height, controls, fits, left, right, detailsLabel, detailsIcon, infoBottom, actionsTop} of metrics) {
            assert.equal(controls.length, 6);
            assert.ok(controls.some(control => control.disabled), 'disabled move action is included');
            assert.ok(controls.every(control => Math.abs(control.height - height) <= 1), `${context}: ${JSON.stringify(controls)}`);
            assert.ok(detailsIcon, `${context}: details icon retained`);
            assert.equal(detailsLabel, messages['tastings.openBottlingDetails'], `${context}: complete visible details label`);
            if (width <= 740) {
              const details = controls.find(control => control.action === 'flight-plan-open-bottling');
              assert.ok(Math.abs(details.left - left) <= 1 && Math.abs(details.right - right) <= 1, `${context}: details action fills its row`);
              assert.ok(details.top >= infoBottom && details.bottom <= actionsTop, `${context}: details action occupies its own row`);
            }
            if (width === 1440) {
              assert.ok(controls.every(control => Math.abs(control.center - controls[0].center) <= 1), `${context}: desktop controls must share a vertical center`);
            }
            assert.ok(fits, `${context}: controls must remain inside the member row`);
          }
          assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${context}: horizontal overflow`);
        }
      }
    }
  });
});
