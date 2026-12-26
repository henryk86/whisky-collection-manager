import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {visibleComponentPage} from './component-dom.js';
import {initializeLanguage, t} from '../../public/js/i18n/index.js';
import {composeMarkup, RenderPlan} from '../../public/js/ui/render-plan.js';
import {loadTemplates} from '../../public/js/ui/templates.js';
import {actionButton} from '../../public/js/ui/buttons.js';
import {arrowRightIcon} from '../../public/js/ui/action-icons.js';
import {selectInput} from '../../public/js/ui/fields.js';
import {createTastingsView} from '../../public/js/views/tastings.js';
import {shelfPanel} from '../../public/js/views/warehouse-presentation.js';
import {createWarehouseWorkspaceModel} from '../../public/js/views/models/warehouse.js';
import {renderWarehouseWorkspace} from '../../public/js/views/warehouse-workspace.js';
import {renderPhotoEditor} from '../../public/js/features/photo-editor/presentation.js';

const auth = await loadTemplates('auth/controller.html');
const filters = await loadTemplates('collection/home.html');

/** @param {*} locator Rendered container. @param {string} selector Direct actions to measure. @return {Promise<void>} Checks the full-width stack. */
async function assertStack(locator, selector) {
  const layout = await locator.evaluate((node, selector) => {
    const rect = node.getBoundingClientRect();
    const style = getComputedStyle(node);
    const left = rect.left + parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft);
    const right = rect.right - parseFloat(style.borderRightWidth) - parseFloat(style.paddingRight);
    return {left, right, buttons: [...node.querySelectorAll(selector)].map(button => {
      const box = button.getBoundingClientRect();
      return {text: button.innerText.trim(), top: box.top, bottom: box.bottom, left: box.left, right: box.right, height: box.height};
    })};
  }, selector);
  assert.ok(layout.buttons.length, selector);
  for (const [index, button] of layout.buttons.entries()) {
    assert.ok(button.text && button.height >= 43.9, JSON.stringify(button));
    assert.ok(Math.abs(button.left - layout.left) <= 1 && Math.abs(button.right - layout.right) <= 1, JSON.stringify(layout));
    if (index) assert.ok(button.top > layout.buttons[index - 1].bottom, JSON.stringify(layout));
  }
}

test('login, heading creation actions, running flights and furniture actions follow the approved alignment', async () => {
  const originalLocation = globalThis.location;
  /** @param {string} url Locale asset. @return {Promise<*>} Locale response. */
  const fetchLocale = async url => ({ok: true, json: async () => JSON.parse(fs.readFileSync(new URL(`../../public${url}`, import.meta.url), 'utf8'))});
  const furniture = {id: 'f', name: 'Cabinet', type: 'regal', width: 1, depth: .5, itemHeight: 1.5, rotation: 0, shelves: [{id: 's1', name: 'Shelf', capacity: 10}]};
  const room = {id: 'r', name: 'Room', width: 4, height: 4, furniture: [furniture]};
  const warehouse = {rooms: [room], bottles: [], assignments: {}};
  const empty = {rooms: [], bottles: [], assignments: {}};
  const collection = {distilleries: [], externalTastings: [], settings: {savedViews: []}, bottlings: [{id: 'b1', name: 'Islay Malt', abv: 46, bottles: [{id: 'x1', inventoryNumber: '10', status: 'open', volumeType: 'standard'}], tastings: [], completionStatus: 'complete'}], tastingFlights: [{id: 'flight', name: 'Flight', date: '2026-11-22', notes: '', tastingIds: [], phase: 'inProgress', planItems: [{bottlingId: 'b1', bottleId: 'x1', reason: 'manual'}]}, {id: 'historic', name: 'Historic', date: '2026-11-22', notes: '', tastingIds: []}]};
  let content;
  const state = {page: 'tasting-flight', selected: 'flight', collection};
  const view = createTastingsView({state, shell: value => {content = value;}, navigate() {}, refresh() {}, selectors: {coverPhoto: () => null}});
  try {
    for (const language of ['de', 'en']) {
      globalThis.location = {search: `?lang=${language}`};
      await initializeLanguage(fetchLocale);
      view.flight();
      const running = content;
      state.selected = 'historic'; view.flight();
      const historic = content;
      state.selected = 'flight';
      const page = await visibleComponentPage(composeMarkup(
        auth('authLoginForm', {field: '', passwordField: '', errorText: '', actionButton: actionButton({type: 'submit', icon: arrowRightIcon, label: t('auth.signIn'), className: 'auth-submit', variant: 'primary'}), content: ''}),
        renderWarehouseWorkspace(createWarehouseWorkspaceModel(empty, {}, {section: 'overview', room: null, selectedBottleIds: [], tray: {}, finder: {items: [], total: 0, page: 1, pages: 1}})),
        shelfPanel(warehouse, room, furniture, {managementOnly: true}),
        running, historic,
      ));
      try {
        for (const width of [320, 390, 600, 740, 741, 1360]) {
          await page.setViewportSize({width, height: 1000});
          for (const theme of ['light', 'dark']) {
            await page.evaluate(value => {document.documentElement.dataset.theme = value;}, theme);
            const login = page.locator('#auth-login-form .actions');
            if (width > 740) {
              const [row, button] = await Promise.all([login.boundingBox(), login.locator('button').boundingBox()]);
              assert.ok(Math.abs(row.x + row.width - button.x - button.width) <= 1, 'desktop login right aligned');
              continue;
            }
            await assertStack(page.locator('.warehouse-overview-heading'), 'button');
            await assertStack(page.locator('.tasting-flight-members .tasting-panel-heading:has([data-act="tasting-flight-toggle-add"])'), '[data-act="tasting-flight-toggle-add"]');
            const addTasting = page.locator('[data-act="tasting-flight-toggle-add"]');
            assert.equal((await addTasting.innerText()).trim(), t('tastingFlights.add').replace(/^\+\s*/, ''));
            await assertStack(page.locator('.flight-plan-member--in-progress'), 'button');
            await assertStack(page.locator('.warehouse-furniture-actions'), 'button');
            const header = page.locator('.warehouse-panel-head');
            const [name, actions] = await Promise.all([header.locator('h3').boundingBox(), header.locator('.actions').boundingBox()]);
            assert.ok(name.x + name.width <= actions.x + 1 && name.y < actions.y + actions.height && actions.y < name.y + name.height, 'furniture header actions beside title');
            assert.deepEqual(await header.locator('.actions button').evaluateAll(nodes => nodes.map(node => [node.getBoundingClientRect().width, node.getBoundingClientRect().height])), [[44, 44], [44, 44], [44, 44]]);
          }
        }
      } finally {await page.locator('#component-layout').evaluate(node => node.remove());}
    }
  } finally {
    globalThis.location = {search: '?lang=de'};
    await initializeLanguage(fetchLocale);
    if (originalLocation === undefined) delete globalThis.location;
    else globalThis.location = originalLocation;
  }
});

test('photo editor uses shared icons for its labelled controls without replacing specialized zoom and picker controls', async () => {
  const page = await visibleComponentPage(renderPhotoEditor({cutout: {selected: true}}));
  try {
    const actions = ['photo-editor-auto', 'photo-editor-reset', 'close-modal', 'photo-editor-save', 'photo-editor-before', 'photo-editor-cutout', 'photo-editor-toggle-cutout', 'photo-editor-remove-cutout', 'photo-editor-brush-mode', 'photo-editor-brush-undo'];
    for (const action of actions) {
      const buttons = page.locator(`button[data-act="${action}"]`);
      assert.ok(await buttons.count(), action);
      assert.equal(await buttons.locator(':scope > svg').count(), await buttons.count(), action);
    }
    for (const width of [320, 390, 1360]) {
      await page.setViewportSize({width, height: 900});
      assert.ok(await page.locator('#component-layout').evaluate(node => node.scrollWidth <= node.clientWidth + 1));
    }
  } finally {await page.locator('#component-layout').evaluate(node => node.remove());}
});

test('long native select and multiselect trigger text is contained while native options and form values remain intact', async () => {
  const long = 'Extra long selected option '.repeat(15) + 'X'.repeat(100);
  const content = composeMarkup(selectInput('Select', 'long-select', [['long', long], ['short', 'Short']], 'long'),
    filters('collectionCheckboxPicker', {pickerAttributes: {class: 'collection-filter-picker'}, openAttributes: {}, summaryAttributes: {}, summary: long, icon: '', menuClass: 'collection-filter-picker-menu', label: 'Choices', choices: filters('collectionCheckboxChoice', {choiceClass: 'collection-filter-option', label: long, inputAttributes: {value: 'long', checked: true}, count: '', countAttributes: {}}), footer: ''}));
  const page = await visibleComponentPage(new RenderPlan('<form>{{content:body}}</form>', {body: content}));
  try {
    const field = page.locator('[name="long-select"]');
    const summary = page.locator('[data-collection-picker] > summary');
    for (const width of [320, 390, 740, 1360]) {
      await page.setViewportSize({width, height: 900});
      for (const theme of ['light', 'dark']) {
        await page.evaluate(value => {document.documentElement.dataset.theme = value;}, theme);
        assert.equal(await field.inputValue(), 'long');
        const info = await field.evaluate(node => {
          const box = node.getBoundingClientRect();
          const css = getComputedStyle(node);
          const label = node.querySelector('selectedcontent');
          const rect = label?.getBoundingClientRect();
          return {appearance: css.appearance, height: box.height, overflow: node.scrollWidth - node.clientWidth,
            label: label ? {text: label.textContent, ellipsis: getComputedStyle(label).textOverflow, overflow: label.scrollWidth - label.clientWidth, right: rect.right, top: rect.top, bottom: rect.bottom, fieldRight: box.right, fieldTop: box.top, fieldBottom: box.bottom} : null};
        });
        assert.equal(info.height, 44);
        if (info.appearance === 'base-select') {
          assert.ok(info.label, 'native customizable select trigger');
          assert.equal(info.label.text, long);
          assert.equal(info.label.ellipsis, 'ellipsis');
          assert.ok(info.label.overflow > 0 && info.overflow <= 1, JSON.stringify(info));
          assert.ok(info.label.right <= info.label.fieldRight - 15 && info.label.top >= info.label.fieldTop && info.label.bottom <= info.label.fieldBottom, JSON.stringify(info));
        }
        const picker = await summary.evaluate(node => {
          const label = node.querySelector('[data-collection-picker-trigger-label]');
          const box = node.getBoundingClientRect(), arrow = node.querySelector('svg').getBoundingClientRect();
          return {text: label.textContent, ellipsis: getComputedStyle(label).textOverflow, overflow: label.scrollWidth - label.clientWidth, arrowRight: arrow.right, right: box.right};
        });
        assert.equal(picker.text, long);
        assert.equal(picker.ellipsis, 'ellipsis');
        assert.ok(picker.overflow > 0 && picker.arrowRight <= picker.right, JSON.stringify(picker));
      }
    }
    await field.selectOption('short');
    assert.equal(await field.evaluate(node => new FormData(node.form).get(node.name)), 'short');
    assert.equal(await field.locator('option[value="long"]').textContent(), long);
    if (await field.evaluate(node => getComputedStyle(node).appearance === 'base-select')) {
      assert.equal(await field.locator('selectedcontent').textContent(), 'Short');
      await field.focus();
      await page.keyboard.press('Tab');
      assert.equal(await summary.evaluate(node => node === document.activeElement), true, 'no extra native trigger tab stop');
      const replacements = await field.evaluate(async node => {
        const {replaceContent} = await import(new URL('/js/ui/dom-renderer.js', document.baseURI).href);
        const {RenderPlan} = await import(new URL('/js/ui/render-plan.js', document.baseURI).href);
        const trigger = node.querySelector(':scope > button');
        return Array.from({length: 5}, (_, i) => {
          replaceContent(node, new RenderPlan('<option value="replacement">{{text:label}}</option>', {label: `Replacement ${i}`}));
          return {value: node.value, label: node.querySelector('selectedcontent').textContent, sameTrigger: trigger === node.querySelector(':scope > button')};
        });
      });
      assert.deepEqual(replacements, Array.from({length: 5}, (_, i) => ({value: 'replacement', label: `Replacement ${i}`, sameTrigger: true})));
    }
    await page.emulateMedia({forcedColors: 'active'});
    assert.equal(await field.evaluate(node => getComputedStyle(node).appearance), 'auto');
    assert.equal(await field.evaluate(node => new FormData(node.form).get(node.name)), await field.inputValue());
  } finally {
    await page.emulateMedia({forcedColors: 'none'});
    await page.locator('#component-layout').evaluate(node => node.remove());
  }
});

test('native select reconciliation preserves browser-owned labels across render plans and selection changes', async () => {
  const page = await visibleComponentPage(new RenderPlan('<select name="choice"><option value="one">First choice</option><option value="two">Second choice</option></select>', {}));
  try {
    const field = page.locator('#component-layout select');
    if (await field.evaluate(node => getComputedStyle(node).appearance !== 'base-select')) return;
    await field.selectOption('two');
    const result = await field.evaluate(async node => {
      const {materialize} = await import(new URL('/js/ui/dom-renderer.js', document.baseURI).href);
      const {reconcileChildren} = await import(new URL('/js/ui/dom-reconcile.js', document.baseURI).href);
      const {RenderPlan} = await import(new URL('/js/ui/render-plan.js', document.baseURI).href);
      const host = node.parentElement;
      const label = node.querySelector('selectedcontent');
      const before = label.textContent;
      const reconcile = (/** @type {string} */ first, /** @type {string} */ second) => {
        const next = materialize(new RenderPlan('<select name="choice"><option value="one">{{text:first}}</option><option value="two">{{text:second}}</option></select>', {first, second}), document, host);
        // Detached plans need not contain the browser-owned selected label.
        next.querySelector('selectedcontent').replaceChildren();
        reconcileChildren(host, next);
      };
      reconcile('First choice', 'Second choice');
      const unchanged = {value: node.value, label: label.textContent, sameNode: host.querySelector('select') === node};
      reconcile('First choice', 'Updated second choice');
      return {before, unchanged, updated: {value: node.value, label: label.textContent, option: node.selectedOptions[0].textContent}};
    });
    assert.equal(result.before, 'Second choice');
    assert.deepEqual(result.unchanged, {value: 'two', label: 'Second choice', sameNode: true});
    assert.deepEqual(result.updated, {value: 'two', label: 'Updated second choice', option: 'Updated second choice'});
    await field.selectOption('one');
    assert.equal(await field.locator('selectedcontent').textContent(), 'First choice');
  } finally {await page.locator('#component-layout').evaluate(node => node.remove());}
});


test('controlled select reconciliation resets the live value after repeated selections', async () => {
  const page = await visibleComponentPage(new RenderPlan('<select name="status"><option value="all" selected>All</option><option value="closed">Closed</option><option value="open">Open</option></select>', {}));
  try {
    const field = page.locator('#component-layout select[name="status"]');
    for (const status of ['closed', 'open']) {
      await field.selectOption(status);
      const result = await field.evaluate(async (node, status) => {
        const {materialize} = await import(new URL('/js/ui/dom-renderer.js', document.baseURI).href);
        const {reconcileChildren} = await import(new URL('/js/ui/dom-reconcile.js', document.baseURI).href);
        const {RenderPlan} = await import(new URL('/js/ui/render-plan.js', document.baseURI).href);
        const host = node.parentElement;
        const html = selected => `<select name="status"><option value="all"${selected === 'all' ? ' selected' : ''}>All</option><option value="closed"${selected === 'closed' ? ' selected' : ''}>Closed</option><option value="open"${selected === 'open' ? ' selected' : ''}>Open</option></select>`;
        reconcileChildren(host, materialize(new RenderPlan(html(status), {}), document, host));
        const selected = node.value;
        reconcileChildren(host, materialize(new RenderPlan(html('all'), {}), document, host));
        return {selected, reset: node.value, sameNode: host.querySelector('select') === node};
      }, status);
      assert.deepEqual(result, {selected: status, reset: 'all', sameNode: true});
    }
  } finally {await page.locator('#component-layout').evaluate(node => node.remove());}
});
