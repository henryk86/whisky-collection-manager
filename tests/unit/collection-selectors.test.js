import test from 'node:test';
import assert from 'node:assert/strict';
import {allBottles, findBottle} from '../../shared/collection-selectors.js';
import {allBottles as serverAllBottles, findBottle as serverFindBottle} from '../../server/domain/collection.js';
import {createSelectors} from '../../public/js/domain/selectors.js';

const first = {id: 'first', inventoryNumber: '000123'};
const second = {id: 'second', inventoryNumber: '000124'};
const duplicate = {id: 'first', inventoryNumber: '000125'};
const collection = {
  distilleries: [],
  bottlings: [
    {id: 'a', bottles: [first, second]},
    {id: 'b', bottles: []},
    {id: 'legacy'},
    {id: 'c', bottles: [duplicate]},
  ],
};

test('shared inventory selectors preserve collection order, first match and original references', () => {
  const before = structuredClone(collection);
  assert.equal(serverAllBottles, allBottles);
  assert.equal(serverFindBottle, findBottle);
  const result = allBottles(collection);
  assert.deepEqual(result, [first, second, duplicate]);
  assert.equal(result[0], first);
  assert.notEqual(result, collection.bottlings[0].bottles);
  const match = findBottle(collection, 'first');
  assert.equal(match.bottle, first);
  assert.equal(match.bottling, collection.bottlings[0]);
  assert.equal(findBottle(collection, 'missing'), null);
  assert.deepEqual(allBottles({bottlings: []}), []);
  assert.equal(findBottle({bottlings: []}, 'first'), null);
  result.pop();
  assert.deepEqual(collection, before);
});

test('client inventory selectors read the latest collection rather than caching records', () => {
  const state = {collection};
  const selectors = createSelectors(state);
  assert.deepEqual(selectors.allBottles(), serverAllBottles(collection));
  assert.equal(selectors.findBottle('first').bottle, first);
  assert.equal(selectors.findBottle('missing'), null);
  const replacement = {id: 'first', inventoryNumber: '000999'};
  const nextBottling = {id: 'replacement', bottles: [replacement]};
  state.collection = {distilleries: [], bottlings: [nextBottling]};
  assert.deepEqual(selectors.allBottles(), [replacement]);
  assert.equal(selectors.findBottle('first').bottle, replacement);
  assert.equal(selectors.findBottle('first').bottling, nextBottling);
  assert.equal(selectors.findBottle('second'), null);
});
