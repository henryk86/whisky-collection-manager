import test from 'node:test';
import assert from 'node:assert/strict';
import {session} from './support.js';

/**
 * Reads the visible label, state and icon of a shared insurance/finance scope button.
 * @param {!Object} button Playwright locator of the current toggle.
 * @return {!Promise<{label: string, pressed: string, icon: string, classes: string}>} Button presentation.
 */
async function snapshot(button) {
  return {
    label: await button.innerText(),
    pressed: await button.getAttribute('aria-pressed'),
    icon: await button.locator('svg').first().evaluate(svg => svg.outerHTML),
    classes: await button.getAttribute('class'),
  };
}

test('browser: insurance, finance and settings use the same accessible opened-bottle scope', async () => {
  await session(async ({page, open}) => {
    await open({query: '?view=analysis'});
    await page.locator('[data-act="analytics-section"][data-section="insurance"]').first().click();
    const insurance = page.locator('[data-act="insurance-open"]');
    await insurance.waitFor({state: 'visible'});
    assert.ok(await insurance.evaluate(node => node.getBoundingClientRect().height >= 44), 'insurance scope uses the standard action height');
    const initial = await snapshot(insurance);
    assert.equal(initial.pressed, 'true');
    assert.equal(initial.label, 'Offene Flaschen ausschließen');
    const samples = page.locator('[data-act="insurance-samples"]');
    const samplesStart = await snapshot(samples);
    await insurance.click();
    await page.locator('[data-act="insurance-open"][aria-pressed="false"]').waitFor();
    const excluded = await snapshot(insurance);
    assert.equal(excluded.label, 'Offene Flaschen einschließen');
    assert.notEqual(excluded.icon, initial.icon);
    // Both scope switches pair the same icon with the same kind of action.
    await samples.click();
    await page.locator(`[data-act="insurance-samples"][aria-pressed="${samplesStart.pressed === 'true' ? 'false' : 'true'}"]`).waitFor();
    for (const state of [samplesStart, await snapshot(samples)]) {
      assert.equal(state.icon, state.pressed === 'true' ? initial.icon : excluded.icon);
      assert.match(state.label, state.pressed === 'true' ? /ausschließen/ : /einbeziehen/);
    }
    await page.locator('[data-act="analytics-section"][data-section="finance"]').first().click();
    const finance = page.locator('[data-act="finance-open"]');
    await finance.waitFor({state: 'visible'});
    assert.ok(await finance.evaluate(node => node.getBoundingClientRect().height >= 44), 'finance scope uses the standard action height');
    const financeStart = await snapshot(finance);
    assert.equal(financeStart.pressed, 'true');
    assert.equal(financeStart.label, initial.label);
    assert.equal(financeStart.icon, initial.icon);
    assert.equal(financeStart.classes, initial.classes);
    await finance.click();
    await page.locator('[data-act="finance-open"][aria-pressed="false"]').waitFor();
    assert.deepEqual(await snapshot(finance), {...financeStart, pressed: 'false', icon: excluded.icon, label: excluded.label});
    await page.locator('[data-act="analytics-section"][data-section="insurance"]').first().click();
    assert.equal(await insurance.getAttribute('aria-pressed'), 'false', 'finance does not override insurance state');
    await open({query: '?view=settings'});
    await page.locator('[data-settings-section="transfer"]').first().click();
    const settings = page.locator('[data-settings-panel="transfer"] [data-act="insurance-open"]');
    await settings.waitFor({state: 'visible'});
    const settingsState = await snapshot(settings);
    assert.equal(settingsState.label, initial.label);
    assert.equal(settingsState.icon, initial.icon);
    assert.equal(settingsState.pressed, 'true');
    await settings.click();
    await page.locator('[data-settings-panel="transfer"] [data-act="insurance-open"][aria-pressed="false"]').waitFor();
    assert.equal(await settings.innerText(), excluded.label);
    for (const [width, theme] of [[390, 'dark'], [1440, 'light']]) {
      await page.setViewportSize({width, height: 900});
      await page.evaluate(value => {document.documentElement.dataset.theme = value;}, theme);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true,
        `${width}px ${theme}: unexpected horizontal overflow`);
      assert.equal(await settings.isVisible(), true);
      assert.ok(await settings.evaluate(node => node.getBoundingClientRect().height >= 44), `${width}px ${theme}: settings scope uses the standard action height`);
      if (process.env.WCM_SCOPE_SCREENSHOT === 'true') {
        await page.screenshot({path: `test-artifacts/opened-scope-${width}-${theme}.png`});
      }
    }
  });
});
