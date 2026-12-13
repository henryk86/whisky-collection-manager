import test from 'node:test';
import assert from 'node:assert/strict';
import {aggregateCasks} from '../../public/js/domain/analytics-casks.js';
import {analyzeCollection} from '../../public/js/domain/analytics.js';
import {classifyCask, CASK_GROUPS, CASK_DIMENSIONS, CASK_PHASES, caskMatches} from '../../public/js/domain/cask-classification.js';
import {classifyCask as flightClassifyCask} from '../../public/js/domain/flight-casks.js';
import {overviewCaskGroups} from '../../public/js/domain/collection-extra-fields.js';
import {createAnalyticsViewModel} from '../../public/js/views/models/analytics.js';
import {createActionLoader, registerDeferredActionGroups} from '../../public/js/events/action-loader.js';

const descriptions = [
  'Ex-Bourbon Barrel', 'Bourbon Hogshead', 'Bourbon Cask + Bourbon Barrel',
  'Bourbon matured, Oloroso Finish', 'PX Sherry Butt / Pedro Ximénez Cask',
  'Sherry', 'Sherry matured / PX Finish', 'Sauternes Finish',
  'Colheita Port', 'Refill Sherry Hogshead / Hermitage Cask Finish',
  'American White Oak', '', 'Red Wine Cask / White Wine Finish',
];
const records = descriptions.map((caskType, i) => ({
  id: `release${i}`, caskType, bottles: [{id: `bottle${i}`, status: 'closed', volumeType: 'standard'}, {id: `sample${i}`, status: 'open', volumeType: 'sample'}],
}));
const collection = {bottlings: records, distilleries: []};
const groupCounts = rows => Object.fromEntries(rows.map(row => [row.name, row.count]));

const dimensionCounts = (rows, group, dimension) => groupCounts(rows.find(row => row.name === group).dimensions[dimension]);

test('analytics uses unique unweighted family and subtype counts per bottling', () => {
  const before = structuredClone(collection);
  const result = analyzeCollection(collection).profile;
  assert.equal(result.caskBottlingCount, records.length);
  assert.deepEqual(groupCounts(result.casks), {sherry: 5, bourbon: 4, wine: 3, unknown: 2, port: 1});
  assert.deepEqual(dimensionCounts(result.casks, 'sherry', 'style'), {px: 2, oloroso: 1, unspecified: 2});
  assert.deepEqual(dimensionCounts(result.casks, 'wine', 'color'), {whiteWine: 2, redWine: 1, unspecified: 1});
  assert.deepEqual(dimensionCounts(result.casks, 'wine', 'designation'), {hermitage: 1, sauternes: 1, unspecified: 1});
  assert.deepEqual(dimensionCounts(result.casks, 'port', 'style'), {colheita: 1, tawny: 1});
  assert.deepEqual(collection, before);
});

test('phase selection uses the same classified cask entry for the family and each feature', () => {
  const maturation = aggregateCasks(records, 'maturation');
  const finish = aggregateCasks(records, 'finish');
  assert.deepEqual(groupCounts(maturation), {bourbon: 4, sherry: 4, port: 1, wine: 1});
  assert.deepEqual(groupCounts(finish), {wine: 3, sherry: 2});
  assert.deepEqual(dimensionCounts(maturation, 'sherry', 'style'), {px: 1, unspecified: 3});
  assert.deepEqual(dimensionCounts(finish, 'sherry', 'style'), {oloroso: 1, px: 1});
  assert.deepEqual(dimensionCounts(finish, 'wine', 'color'), {whiteWine: 2, unspecified: 1});
  assert.deepEqual(aggregateCasks(records, 'invalid'), aggregateCasks(records));
  assert.deepEqual(aggregateCasks([{caskType: ''}], 'finish'), []);
  assert.deepEqual(aggregateCasks([]), []);
});

test('every analytics group and feature agrees with flight matching and overview groups', () => {
  assert.equal(flightClassifyCask, classifyCask);
  for (const phase of CASK_PHASES) {
    const rows = aggregateCasks(records, phase);
    for (const group of CASK_GROUPS) {
      const count = records.filter(record => caskMatches(classifyCask(record.caskType), {[group]: {}}, phase)).length;
      assert.equal(rows.find(row => row.name === group)?.count || 0, count, `${phase}/${group}`);
      for (const [dimension, values] of Object.entries(CASK_DIMENSIONS[group])) {
        for (const value of values) {
          const count = records.filter(record => caskMatches(classifyCask(record.caskType), {[group]: {[dimension]: [value]}}, phase)).length;
          const groupRow = rows.find(row => row.name === group);
          assert.equal(groupRow?.dimensions[dimension]?.find(row => row.name === value)?.count || 0, count, `${phase}/${group}/${dimension}/${value}`);
        }
      }
    }
  }
  for (const record of records) {
    assert.deepEqual(new Set(aggregateCasks([record]).map(row => row.name)), new Set(overviewCaskGroups(record.caskType)));
  }
});

test('analysis filters operate on the same physical bottle and phase affects only cask counts', () => {
  const filters = {status: 'closed', volumeType: 'standard'};
  const all = analyzeCollection(collection, filters);
  const finish = analyzeCollection(collection, {...filters, caskPhase: 'finish'});
  assert.equal(all.profile.caskBottlingCount, records.length);
  assert.deepEqual(finish.profile.casks, aggregateCasks(records, 'finish'));
  assert.deepEqual({...finish, profile: {...finish.profile, casks: all.profile.casks}}, all);
  assert.deepEqual(analyzeCollection(collection, {status: 'closed', volumeType: 'sample'}).profile.casks, []);
});

test('phase action validates its value and the view model forwards it to aggregation', async () => {
  const state = {collection, selected: 'profile', analyticsFilters: {status: 'open'}, analyticsCaskPhase: 'any'};
  let renders = 0;
  const loader = createActionLoader({state, controllers: {}, ensureResources: async () => {}});
  registerDeferredActionGroups(loader, {state, render: () => {renders++;}, navigate: () => assert.fail('Unexpected navigation')}, false);
  const selectPhase = await loader.prepare('analytics-cask-phase');
  selectPhase({dataset: {phase: 'finish'}});
  selectPhase({dataset: {phase: 'invalid'}});
  assert.equal(renders, 1);
  assert.equal(state.analyticsCaskPhase, 'finish');
  assert.deepEqual(state.analyticsFilters, {status: 'open'});
  assert.deepEqual(createAnalyticsViewModel(state, [{id: 'profile'}]).data.profile.casks, aggregateCasks(records, 'finish'));
});
