import test from 'node:test';
import assert from 'node:assert/strict';
import {browserEngine, session, seed, openSettingsFromMenu, openSettingsSection} from './support.js';
import {requestJson} from '../helpers/server.js';

// Verify actual pointer interactions in production UI, not CSS source text.
async function fieldMetrics(locator) {
  return locator.evaluate(element => {
    const css = getComputedStyle(element);
    const swatch = document.createElement('span');
    swatch.style.color = 'var(--ds-color-accent)';
    element.parentElement.append(swatch);
    const expected = getComputedStyle(swatch).color;
    swatch.remove();
    const {width, height} = element.getBoundingClientRect();
    return {style: css.outlineStyle, color: css.outlineColor, expected, thickness: css.outlineWidth, offset: css.outlineOffset, width, height};
  });
}

function assertFrame(metrics, thickness, label) {
  assert.equal(metrics.style, 'solid', label);
  assert.equal(metrics.color, metrics.expected, label);
  assert.equal(metrics.thickness, `${thickness}px`, label);
  assert.equal(metrics.offset, `-${thickness}px`, label);
}

// Compare the visible date control (including the analytics wrapper) with
// the shared native select, not with duplicated hard-coded theme colors.
async function assertDateSurface(field, label) {
  const metrics = await field.evaluate(element => {
    const inner = element.querySelector('input[type="date"]');
    if (!element.matches('input[type="date"]') && !inner) return null;
    const reference = document.createElement('select');
    reference.style.position = 'absolute';
    reference.style.visibility = 'hidden';
    document.body.append(reference);
    const surface = node => {
      const css = getComputedStyle(node);
      return {background: css.backgroundColor, border: css.border, radius: css.borderRadius, text: css.color, height: node.getBoundingClientRect().height};
    };
    const result = {actual: surface(element), expected: surface(reference), inner: inner ? surface(inner) : null};
    reference.remove();
    return result;
  });
  if (!metrics) return false;
  assert.deepEqual(metrics.actual, metrics.expected, `${label}: date field surface matches select`);
  assert.equal(metrics.actual.height, 44, `${label}: standard control height`);
  if (metrics.inner) {
    assert.equal(metrics.inner.background, 'rgba(0, 0, 0, 0)', `${label}: only date wrapper paints a surface`);
    assert.equal(metrics.inner.radius, metrics.actual.radius, `${label}: date inner radius`);
  }
  return true;
}

async function checkFields(page, scope, label, expectedDates = 0) {
  await scope.waitFor({state: 'visible'});
  const fields = scope.locator('input:not([type="checkbox"], [type="radio"], [type="range"], [type="button"], [type="submit"], [type="reset"], [type="image"], [type="hidden"], .ds-file-action-input, .analytics-date-control input, .tasting-score-control input), select, textarea, .analytics-date-control, .tasting-score-control, [data-collection-picker] > summary, .collection-saved-menu > summary, .flight-plan-cask-refinement > summary');
  let checked = 0;
  let dates = 0;
  for (const field of await fields.all()) {
    if (!await field.isVisible()) continue;
    const skip = await field.evaluate(el => Boolean(el.closest('[inert]') || el.matches('[aria-invalid="true"]') || el.querySelector('[aria-invalid="true"]')));
    if (skip) continue;
    await page.evaluate(() => document.activeElement?.blur());
    await page.mouse.move(0, 0);
    const before = await fieldMetrics(field);
    const name = await field.evaluate(el => el.id || el.getAttribute('name') || el.className || el.tagName);
    if (await assertDateSurface(field, `${label}: ${name}`)) dates++;
    await field.hover();
    const hover = await fieldMetrics(field);
    const disabled = await field.evaluate(el => el.matches(':disabled') || Boolean(el.querySelector('input:disabled')));
    if (disabled) {
      assert.equal(hover.style, 'none', `${label}: disabled ${name}`);
      continue;
    }
    assertFrame(hover, 1, `${label}: hover ${name}`);
    assert.equal(hover.width, before.width, `${label}: width ${name}`);
    assert.equal(hover.height, before.height, `${label}: height ${name}`);
    const target = await field.evaluate(el => el.matches('.analytics-date-control, .tasting-score-control') ? 'input' : '');
    const focus = target ? field.locator(target) : field;
    await page.evaluate(() => document.documentElement.dataset.focusInput = 'pointer');
    await focus.focus();
    assertFrame(await fieldMetrics(field), 1, `${label}: pointer focus ${name}`);
    await page.evaluate(() => delete document.documentElement.dataset.focusInput);
    assertFrame(await fieldMetrics(field), 2, `${label}: keyboard focus ${name}`);
    if (target) assert.equal((await fieldMetrics(focus)).style, 'none', `${label}: only visible wrapper receives a frame`);
    checked++;
  }
  assert.ok(checked > 0, `${label}: rendered fields actually checked`);
  assert.ok(dates >= expectedDates, `${label}: expected at least ${expectedDates} date fields, checked ${dates}`);
}

test('browser: global field states across collection panels, editor, analysis, settings and warehouse', async () => {
  await session(async ({page, open, base}) => {
    page.setDefaultTimeout(5000);
    const {bottling} = await seed(base);
    for (const [theme, width] of [['light', 1440], ['dark', 390]]) {
      await page.setViewportSize({width, height: 900});
      await open();
      await page.evaluate(value => document.documentElement.dataset.theme = value, theme);
      await page.locator('[data-act="toggle-collection-filters"]').click();
      for (const panel of ['general', 'cask', 'inventory', 'flavor', 'tags']) {
        await page.locator(`[data-act="toggle-collection-filter-panel"][data-filter-panel="${panel}"]`).click();
        await checkFields(page, page.locator('.toolbar'), `${theme}/${width} collection ${panel}`, panel === 'inventory' ? 2 : 0);
      }
      await open({query: `?bottling=${bottling.id}`});
      await page.evaluate(value => document.documentElement.dataset.theme = value, theme);
      await page.locator('[data-act="edit-bottling"]').click();
      await checkFields(page, page.locator('#bottling-form'), `${theme}/${width} bottling editor`, 2);
      await page.locator('#modal-root .ds-modal-close').click();
      await page.locator('[data-act="tastings-new"]').click();
      await checkFields(page, page.locator('[data-flavor-detail]'), `${theme}/${width} tasting editor`, 1);
      await open({query: '?view=analysis'});
      await page.evaluate(value => document.documentElement.dataset.theme = value, theme);
      if (width < 740) await page.locator('[data-section-switch="analytics"]').selectOption('timeline');
      else await page.locator('.section-nav-item[data-section="timeline"]').click();
      // The desktop action is loaded asynchronously; main is already visible on the overview.
      await page.locator('.section-nav-item.active[data-section="timeline"]').waitFor({state: 'attached'});
      await page.locator('#analytics-start-date').waitFor({state: 'visible'});
      await page.locator('#analytics-end-date').waitFor({state: 'visible'});
      await checkFields(page, page.locator('main'), `${theme}/${width} analysis`, 2);
      await openSettingsFromMenu(page);
      await openSettingsSection(page, 'distilleries');
      await checkFields(page, page.locator('[data-settings-panel="distilleries"]'), `${theme}/${width} settings`);
      await page.locator('header [data-act="toggle-menu"]').click();
      await page.locator('#site-drawer [data-act="goto-warehouse"]').click();
      if (width < 740) await page.locator('[data-section-switch="warehouse"]').selectOption('find');
      else await page.locator('.warehouse-tabs [data-section="find"]').click();
      await page.locator('#warehouse-search').waitFor({state: 'visible'});
      await checkFields(page, page.locator('main'), `${theme}/${width} warehouse finder`);
    }
  });
});

// Chromium exposes the real native date parts through CDP, not page selectors.
function findDatePart(node, pseudo) {
  const attributes = node.attributes ?? [];
  if (attributes.includes('pseudo') && attributes[attributes.indexOf('pseudo') + 1] === pseudo) return node;
  for (const child of [...(node.children ?? []), ...(node.shadowRoots ?? [])]) {
    const part = findDatePart(child, pseudo);
    if (part) return part;
  }
  return null;
}

test('browser: native tasting calendar is centered at the right field edge', {skip: browserEngine !== 'chromium'}, async () => {
  await session(async ({page, open, base}) => {
    const {bottling} = await seed(base);
    await open({query: `?bottling=${bottling.id}`});
    await page.locator('[data-act="tastings-new"]').click();
    const selector = 'input[data-tasting-date]';
    const field = page.locator(selector);
    await field.waitFor({state: 'visible'});
    await field.fill('2026-11-16');
    const cdp = await page.context().newCDPSession(page);
    try {
      for (const theme of ['light', 'dark']) {
        await page.evaluate(value => document.documentElement.dataset.theme = value, theme);
        for (const width of [320, 390, 1440]) {
          await page.setViewportSize({width, height: 900});
          const {root} = await cdp.send('DOM.getDocument', {depth: 0});
          const {nodeId} = await cdp.send('DOM.querySelector', {nodeId: root.nodeId, selector});
          const {node} = await cdp.send('DOM.describeNode', {nodeId, depth: -1, pierce: true});
          const indicator = findDatePart(node, '-webkit-calendar-picker-indicator');
          const text = findDatePart(node, '-webkit-datetime-edit-fields-wrapper');
          assert.ok(indicator && text, 'native calendar and editable date must remain present');
          const box = (await cdp.send('DOM.getBoxModel', {nodeId})).model.border;
          const icon = (await cdp.send('DOM.getBoxModel', {backendNodeId: indicator.backendNodeId})).model.border;
          const value = (await cdp.send('DOM.getBoxModel', {backendNodeId: text.backendNodeId})).model.border;
          const inset = await field.evaluate(el => parseFloat(getComputedStyle(el).paddingRight) + parseFloat(getComputedStyle(el).borderRightWidth));
          const label = `${theme}/${width}`;
          assert.ok(Math.abs(box[2] - icon[2] - inset) <= 1, `${label}: calendar aligned to right padding`);
          assert.ok(Math.abs((box[1] + box[5]) / 2 - (icon[1] + icon[5]) / 2) <= 1, `${label}: calendar vertically centered`);
          assert.ok(icon[0] > value[2], `${label}: calendar does not overlap date text`);
          assert.equal(await field.inputValue(), '2026-11-16');
        }
      }
    }
    finally {
      await cdp.detach();
    }
  });
});

test('browser: shared collection pickers close on outside interaction and stay closed after rendering', async () => {
  await session(async ({page, open, base}) => {
    page.setDefaultTimeout(5000);
    const {bottling} = await seed(base);
    const distilleries = (await requestJson(base, '/api/collection')).data.distilleries;
    assert.equal((await requestJson(base, `/api/bottlings/${bottling.id}`, 'PATCH', {distilleryIds: [distilleries[0].id], bottler: 'Independent Bottler'})).status, 200);
    await open();
    await page.locator('[data-display-view="table"]').click();
    await page.locator('[data-act="toggle-collection-filters"]').click();
    const openPickers = page.locator('[data-collection-picker][open], .collection-saved-menu[open]');
    const distillery = page.locator('[data-overview-dropdown="distilleries"]');
    const bottler = page.locator('[data-overview-dropdown="bottler"]');
    const columns = page.locator('.collection-table-columns');
    const saved = page.locator('#collection-saved-views');
    const search = page.locator('#search');
    await distillery.locator('summary').click();
    await distillery.locator('input').first().check();
    assert.equal(await distillery.getAttribute('open'), '');
    assert.equal(await openPickers.count(), 1);
    assertFrame(await fieldMetrics(distillery.locator('summary')), 1, 'open picker remains highlighted');
    await search.click();
    assert.equal(await openPickers.count(), 0);
    await search.fill('Browser');
    assert.equal(await openPickers.count(), 0, 'outside closure survives filtering render');
    await search.fill('');
    await distillery.locator('summary').click();
    await bottler.locator('summary').click();
    assert.equal(await openPickers.count(), 1);
    assert.equal(await bottler.getAttribute('open'), '');
    await page.keyboard.press('Escape');
    assert.equal(await openPickers.count(), 0);
    assert.equal(await bottler.locator('summary').evaluate(el => el === document.activeElement), true);
    await distillery.locator('summary').click();
    await page.locator('[data-act="toggle-collection-filter-panel"][data-filter-panel="cask"]').click();
    assert.equal(await openPickers.count(), 0);
    const cask = page.locator('[data-overview-dropdown="caskGroups"]');
    await cask.locator('summary').click();
    await search.focus();
    assert.equal(await openPickers.count(), 0, 'keyboard focus outside closes');
    await columns.locator('summary').click();
    await columns.locator('[data-collection-column="editing"]').check();
    assert.equal(await columns.getAttribute('open'), '');
    await saved.locator('summary').click();
    assert.equal(await openPickers.count(), 1);
    assert.equal(await saved.getAttribute('open'), '');
    await search.click();
    await search.fill('Browser');
    assert.equal(await openPickers.count(), 0, 'no stale column state survives redraw');
  });
});
