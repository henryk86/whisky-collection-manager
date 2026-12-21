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
