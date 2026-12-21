import test from 'node:test';
import assert from 'node:assert/strict';
import {createSettingsView} from '../../public/js/views/settings.js';
import {insuranceSection} from '../../public/js/views/insurance.js';

/**
 * Traverses nested render plans without a browser or HTML serialization.
 * @param {*} value Nested render plan or binding value.
 * @param {Function} visit Callback receiving each source fragment.
 */
function visitPlans(value, visit) {
  if (!value || typeof value !== 'object') return;
  if (typeof value.source === 'string') visit(value);
  for (const child of Object.values(value.values || {})) visitPlans(child, visit);
  for (const child of value.parts || []) visitPlans(child, visit);
}

/**
 * Finds fragments whose static template includes the supplied marker.
 * @param {*} plan Render plan.
 * @param {string} marker Static template marker.
 * @return {!Array<*>} Matching render fragments.
 */
function plansWith(plan, marker) {
  const found = [];
  visitPlans(plan, item => {if (item.source.includes(marker)) found.push(item);});
  return found;
}

test('settings lists show only one page of filtered results and retain their totals', () => {
  const state = {
    settingsSection: 'distilleries',
    distillerySearch: 'Distillery',
    collection: {bottlings: [], distilleries: Array.from({length: 30}, (_, i) => ({
      id: `d${i}`, name: `Distillery ${String(i).padStart(2, '0')}`,
    })), settings: {customCategories: []}},
  };
  const first = createSettingsView(state)();
  const rows = plansWith(first, 'data-i18n-ignore>{{text:name}}');
  const visible = rows.filter(row => !row.values.hiddenAttributes?.hidden);
  assert.equal(visible.length, 12);
  const pager = plansWith(first, 'data-list-pager="{{attr:list}}"').find(item => item.values.list === 'distillery');
  assert.equal(pager.values.pageLabel, 'Seite 1 von 3');
  assert.equal(pager.values.hiddenAttributes.hidden, undefined);
  state.distilleryPage = 3;
  const third = createSettingsView(state)();
  assert.equal(plansWith(third, 'data-i18n-ignore>{{text:name}}').filter(row => !row.values.hiddenAttributes?.hidden).length, 6);
});

test('categories paginate both lists separately and show the genuine empty custom state', () => {
  const state = {settingsSection: 'categories', collection: {bottlings: [], distilleries: [], settings: {customCategories: []}}};
  const first = createSettingsView(state)();
  const empty = plansWith(first, '{{t:settings.categories.noCustom}}');
  assert.equal(empty.length, 1);
  assert.equal(empty[0].values.noCustomAttributes.hidden, undefined);
  const builtinPager = plansWith(first, 'data-list-pager="{{attr:list}}"').find(item => item.values.list === 'builtin');
  assert.ok(builtinPager);
  state.collection.settings.customCategories = Array.from({length: 29}, (_, i) => ({id: `custom_${i}`, name: `Custom ${i}`}));
  state.categoryCustomPage = 2;
  const second = createSettingsView(state)();
  const customRows = plansWith(second, 'data-category-id="{{attr:id}}"');
  assert.equal(customRows.filter(row => !row.values.hiddenAttributes?.hidden).length, 12);
  const customPager = plansWith(second, 'data-list-pager="{{attr:list}}"').find(item => item.values.list === 'custom');
  assert.equal(customPager.values.pageLabel, 'Seite 2 von 3');
});

test('insurance missing-evidence list paginates without changing global metrics', () => {
  const state = {insurancePage: 2, insuranceMissing: 'all', collection: {bottlings: [{
    id: 'release', name: 'Test', bottles: Array.from({length: 38}, (_, i) => ({
      id: `b${i}`, inventoryNumber: `${i}`, status: 'closed', volumeType: 'standard',
    })),
  }]}, warehouse: {rooms: [], assignments: {}}};
  const plan = insuranceSection(state);
  const pager = plansWith(plan, 'class="list-pagination"');
  assert.equal(pager.length, 1);
  assert.equal(pager[0].values.pageLabel, 'Seite 2 von 3');
  assert.equal(plansWith(plan, '{{content:cells}}').length, 15);
});

test('insurance pager advances and missing-evidence filters reset the page', async () => {
  const {createAnalyticsActions} = await import('../../public/js/events/analytics-actions.js');
  const state = {insurancePage: 2, insuranceMissing: 'all'};
  let renders = 0;
  const actions = createAnalyticsActions({navigate() {}, state, render() {renders++;}});
  actions['insurance-page']({dataset: {direction: 'next'}});
  assert.equal(state.insurancePage, 3);
  actions['insurance-page']({dataset: {direction: 'prev'}});
  assert.equal(state.insurancePage, 2);
  actions['insurance-missing']({dataset: {key: 'receipt'}});
  assert.equal(state.insurancePage, 1);
  assert.equal(state.insuranceMissing, 'receipt');
  assert.equal(renders, 3);
});
