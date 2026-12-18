import test from 'node:test';
import assert from 'node:assert/strict';
import {createCaskView} from '../../public/js/views/casks.js';
import {renderDocumentAttachments} from '../../public/js/ui/bottle-attachments.js';
import {RenderPlan, SLOT, slotValue, scalarBinding} from '../../public/js/ui/render-plan.js';
import {t} from '../../public/js/i18n/index.js';

/** Recursively validates template bindings and yields the actual component plans.
 * @param {*} value Render content or a nested plan sequence.
 * @return {RenderPlan[]} Validated plans in display order.
 */
function plans(value) {
  if (!(value instanceof RenderPlan)) return [];
  const result = [value];
  if (value.parts) return result.concat(value.parts.flatMap(plans));
  for (const [, mode, key] of value.source.matchAll(SLOT)) {
    if (mode === 't') {
      assert.notEqual(t(key), key, `untranslated template: ${key}`);
      continue;
    }
    const child = slotValue(value, mode, key);
    if (mode === 'content') result.push(...plans(child));
    else if (mode === 'attrs') assert.ok(child && typeof child === 'object' && !Array.isArray(child), key);
    else scalarBinding(value, mode, key);
  }
  return result;
}

/** Returns a cask controller with stable, isolated model fixtures.
 * @param {!Object=} initial Contract values for the detail view.
 * @return {!Object} Render and modal capture methods.
 */
function fixture(initial = {}) {
  const record = {
    id: 'contract-id', name: 'Fassbundle', provider: 'Club', price: 250, currency: 'EUR', reference: 'Share 2',
    positions: [{id: 'position-id', name: 'Fass 1', kind: 'bottles', expected: 2, phase: 'maturing',
      percent: null, deliveries: [], expectedOn: '2029'}],
    files: [{id: 'document-id', name: 'share.pdf', size: 15}], ...initial,
  };
  const state = {selected: null, caskResource: {contracts: [record], distilleries: [], bottlings: []}};
  let page;
  let modal;
  const view = createCaskView({state, shell: value => {page = value;}, showModal: (_title, value) => {modal = value;}, navigate: () => {}});
  return {state, view, page: () => page, modal: () => modal};
}

test('cask page and detail reuse the shared headers and all template slots resolve', () => {
  const current = fixture();
  current.view.render();
  assert.ok(plans(current.page()).length > 15);
  current.state.selected = 'contract-id';
  current.view.render();
  assert.ok(plans(current.page()).length > 40);
  assert.ok(plans(current.page()).some(plan => plan.values.ownerAttributes?.['data-document-owner'] === 'cask'));
});

test('cask editor really defaults to EUR and contract documents use the shared multiple-file action', () => {
  const current = fixture();
  current.view.handleAction({dataset: {mode: 'add-contract'}});
  const parts = plans(current.modal());
  assert.ok(parts.some(plan => plan.values.props?.name === 'currency' && plan.values.value === 'EUR'));
  assert.ok(parts.some(plan => plan.values.attributes?.['data-cask-editor-files'] === '' && plan.values.attributes?.multiple === true));
  for (const mode of ['add-contract', 'edit-contract', 'add-position', 'edit-position', 'receive']) {
    current.view.handleAction({dataset: {mode, id: 'contract-id', child: 'position-id'}});
    const editor = plans(current.modal());
    assert.ok(editor.length > 15, mode);
    assert.ok(editor.some(plan => plan.source.includes('<div class="forms">{{content:fields}}</div>')), `${mode}: form grid must not contain the footer`);
    const footer = editor.find(plan => plan.source.includes('ds-modal-footer{{attr:className}}'));
    assert.equal(footer?.values.className, ' ds-modal-footer--form', `${mode}: shared editor footer`);
    const actions = editor.filter(plan => plan.values.typeAttributes?.type === 'submit' || plan.values.dataActAttributes?.['data-act'] === 'close-modal');
    assert.equal(actions.length, 2, `${mode}: cancel and submit use the shared button renderer`);
  }
});

test('receipt editor uses the shared required date field with a local-calendar default', () => {
  const current = fixture();
  current.view.handleAction({dataset: {mode: 'receive', id: 'contract-id', child: 'position-id'}});
  const date = plans(current.modal()).find(plan => plan.values.props?.name === 'date');
  assert.ok(date, 'receipt date is a standard labeled input');
  assert.equal(date.values.type, 'date');
  assert.equal(date.values.props.required, true);
  const today = new Date();
  const expected = [today.getFullYear(), String(today.getMonth() + 1).padStart(2, '0'),
    String(today.getDate()).padStart(2, '0')].join('-');
  assert.equal(date.values.value, expected);
});

test('bottle and cask document rows share the renderer while keeping actions isolated', () => {
  const files = [{id: 'document-id', name: 'file.txt', size: 123}];
  const cask = plans(renderDocumentAttachments('contract-id', files, {owner: 'cask'}));
  assert.ok(cask.some(plan => plan.values.ownerAttributes?.['data-document-owner'] === 'cask'));
  assert.ok(cask.some(plan => plan.values.typeAttributes?.href === '/api/cask-participations/contract-id/files/document-id'));
  assert.ok(cask.some(plan => plan.values.dataActAttributes?.['data-act'] === 'cask-action'));
  const bottle = plans(renderDocumentAttachments('bottle-id', files));
  assert.ok(bottle.some(plan => plan.values.typeAttributes?.href === '/api/bottles/bottle-id/files/document-id'));
  assert.ok(bottle.some(plan => plan.values.evidenceAttributes?.checked === false));
});

test('missing cask values omit complete detail fields and overview date cells', () => {
  const current = fixture({provider: '', reference: ' ', price: null,
    positions: [{id: 'position-id', name: 'Fass 1', kind: 'full', expected: null,
      phase: 'maturing', percent: 100, deliveries: [], volume: 0}]});
  current.view.render();
  const overview = plans(current.page());
  assert.ok(!overview.some(plan => plan.source === '<td>{{text:date}}</td>'));
  assert.ok(!overview.some(plan => plan.source === '<th scope="col">{{t:cask.expectedOn}}</th>'));
  current.state.selected = 'contract-id';
  current.view.render();
  const detail = plans(current.page());
  const labels = detail.filter(plan => plan.values.labelTag === 'dt').map(plan => plan.values.label);
  for (const key of ['provider', 'reference', 'price', 'expected', 'expectedOn', 'distilledOn', 'caskType']) {
    assert.ok(!labels.includes(t('cask.' + key)), key);
  }
  assert.ok(labels.includes(t('cask.volume')));
  assert.ok(labels.includes(t('cask.received')));
});

test('cask actions appear in shared heading groups instead of panel footers', () => {
  const current = fixture();
  current.state.selected = 'contract-id';
  current.view.render();
  const detail = plans(current.page());
  const headingGroups = detail.filter(plan => plan.source.includes('ds-header-actions'));
  const toolbars = detail.filter(plan => plan.source.includes('data-ds-action-toolbar'));
  const modes = group => plans(group).filter(plan => plan.values.dataAttributes?.['data-mode']).map(plan => plan.values.dataAttributes['data-mode']);
  assert.ok(headingGroups.some(group => JSON.stringify(modes(group)) === JSON.stringify(['edit-contract', 'remove-contract'])));
  assert.ok(toolbars.some(group => JSON.stringify(modes(group)) === JSON.stringify(['receive', 'edit-position', 'remove-position'])));
  const documentPanels = detail.filter(plan => plan.values.className === 'panel ds-document-section');
  assert.equal(documentPanels.length, 1);
  const documentParts = plans(documentPanels[0]);
  assert.ok(documentParts.some(plan => plan.values.ownerAttributes?.['data-document-owner'] === 'cask'));
  assert.ok(documentParts.some(plan => plan.values.attributes?.['data-cask-files'] === '' || plan.values.attributes?.['data-cask-files'] === 'contract-id'));
  assert.ok(!headingGroups.some(group => plans(group).some(plan => plan.values.attributes?.['data-cask-files'])));
  for (const mode of ['remove-contract', 'remove-position']) {
    const buttons = detail.filter(plan => plan.values.dataAttributes?.['data-mode'] === mode);
    assert.equal(buttons.length, 1);
    assert.match(buttons[0].values.classes, /\bdanger\b/);
    assert.match(buttons[0].values.classes, /\bds-button--responsive\b/);
  }
  assert.ok(!detail.some(plan => plan.source.includes('cask-contract-actions')));
});

test('cask overview renders the shared two-metric cards with localized counts', () => {
  const current = fixture({positions: [
    {id: 'p1', name: 'Fass 1', kind: 'bottles', expected: 2, phase: 'maturing', deliveries: []},
    {id: 'p2', name: 'Fass 2', kind: 'bottles', expected: 2, phase: 'maturing', deliveries: []},
  ]});
  current.view.render();
  const overview = plans(current.page());
  const values = overview.filter(plan => [t('cask.contracts'), t('cask.positions')].includes(plan.values.label));
  assert.deepEqual(values.map(plan => [plan.values.label, plan.values.value]), [
    [t('cask.contracts'), '1'], [t('cask.positions'), '2'],
  ]);
  assert.equal(overview.filter(plan => Object.hasOwn(plan.values, 'cards')).length, 1);
});

test('cask detail title shows distinct known distilleries above the contract name', () => {
  const current = fixture({positions: [
    {id: 'p1', name: 'First barrel', distilleryId: 'd1', kind: 'bottles', expected: 2, phase: 'maturing', deliveries: []},
    {id: 'p2', name: 'Second barrel', distilleryId: 'd1', kind: 'bottles', expected: 2, phase: 'maturing', deliveries: []},
    {id: 'p3', name: 'Third barrel', distilleryId: 'd2', kind: 'full', expected: null, phase: 'maturing', deliveries: []},
    {id: 'p4', name: 'Unknown barrel', distilleryId: 'not-in-catalog', kind: 'full', expected: null, phase: 'maturing', deliveries: []},
  ]});
  current.state.caskResource.distilleries = [{id: 'd1', name: 'Finglassie'}, {id: 'd2', name: 'Auchroisk'}];
  current.state.selected = 'contract-id';
  current.view.render();
  const detail = plans(current.page());
  assert.ok(detail.some(plan => plan.values.originLabel === 'Finglassie, Auchroisk'));
  assert.ok(detail.some(plan => plan.values.title === 'Fassbundle'));
  current.state.caskResource.distilleries = [];
  current.view.render();
  assert.ok(!plans(current.page()).some(plan => Object.hasOwn(plan.values, 'originLabel')));
});
