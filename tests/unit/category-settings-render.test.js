import test from 'node:test';
import assert from 'node:assert/strict';
import {createSettingsView} from '../../public/js/views/settings.js';
import {RenderPlan, SLOT, slotValue} from '../../public/js/ui/render-plan.js';
import {categoryLabels} from '../../shared/custom-categories.js';
import {WHISKY_TYPE_LABELS} from '../../shared/bottle-status.js';

/**
 * Validates template bindings throughout a nested immutable render plan.
 * @param {*} value Source plan or nested render content.
 */
function verify(value) {
  if (Array.isArray(value)) return value.forEach(verify);
  if (!(value instanceof RenderPlan)) return;
  if (value.parts) return value.parts.forEach(verify);
  for (const [, mode, key] of value.source.matchAll(SLOT)) verify(slotValue(value, mode, key));
}

test('settings categories panel binds custom categories and canonical labels', () => {
  const settings = {customCategories: [{id: 'custom_17219328-2e95-47fb-9142-9088ed91cc6a', name: 'Vodka'}]};
  const state = {settingsSection: 'categories', collection: {distilleries: [], bottlings: [], settings}};
  const plan = createSettingsView(state)();
  assert.doesNotThrow(() => verify(plan));
  assert.equal(categoryLabels(settings)['custom_17219328-2e95-47fb-9142-9088ed91cc6a'], 'Vodka');
  assert.deepEqual(Object.keys(categoryLabels()), Object.keys(WHISKY_TYPE_LABELS));
});

test('category management uses the existing list-and-dialog editing pattern', async () => {
  const {createSettingsController} = await import('../../public/js/features/settings-controller.js');
  const id = 'custom_17219328-2e95-47fb-9142-9088ed91cc6a';
  const state = {collection: {settings: {customCategories: [{id, name: 'Vodka'}]}}};
  const dialogs = [];
  const previousDocument = globalThis.document;
  globalThis.document = {querySelector: () => null};
  try {
    const controller = createSettingsController({state, action: async () => ({ok: true}),
      closeModal: () => {}, showModal: (title, content) => dialogs.push({title, content})});
    controller.promptCategory();
    controller.promptCategory(id);
    assert.equal(dialogs.length, 2);
    assert.match(dialogs[0].content.source, /id="custom-category-form"/);
    assert.match(dialogs[1].content.source, /id="custom-category-form"/);
    assert.equal(dialogs[0].content.values.id, '');
    assert.equal(dialogs[1].content.values.id, id);
    assert.equal(dialogs[1].content.values.name, 'Vodka');
    assert.doesNotThrow(() => verify(dialogs[0].content));
    assert.doesNotThrow(() => verify(dialogs[1].content));
  } finally {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  }
});

test('category search keeps built-in and custom rows in one shared filter', () => {
  const state = {settingsSection: 'categories', categorySearch: 'Vodka', collection: {
    distilleries: [], bottlings: [], settings: {customCategories: [
      {id: 'custom_17219328-2e95-47fb-9142-9088ed91cc6a', name: 'Vodka'},
    ]},
  }};
  const plans = [];
  const scan = value => {
    if (Array.isArray(value)) return value.forEach(scan);
    if (!(value instanceof RenderPlan)) return;
    if (value.source.includes('data-category-row')) plans.push(value);
    if (value.parts) scan(value.parts);
    for (const entry of Object.values(value.values || {})) scan(entry);
  };
  scan(createSettingsView(state)());
  assert.ok(plans.some(plan => plan.values.name === 'Vodka' && !plan.values.hiddenAttributes.hidden));
  assert.ok(plans.some(plan => plan.values.name === 'Single Malt Scotch Whisky' && plan.values.hiddenAttributes.hidden));
});
