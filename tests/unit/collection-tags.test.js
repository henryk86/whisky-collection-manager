import test from 'node:test';
import assert from 'node:assert/strict';
import {collectionTags, entryTags, normalizeTags} from '../../shared/collection-tags.js';
import {collectionOverviewEntries} from '../../public/js/domain/collection-overview.js';
import {replaceCollectionTag, validateStoredTags} from '../../server/domain/tags.js';
import {normalizeSavedViews} from '../../shared/collection-saved-views.js';

const sample = () => ({bottlings: [
  {id: 'a', name: 'A', tags: ['Rarität'], bottles: [
    {id: 'a1', status: 'closed', volumeType: 'standard', tags: ['Verkauf']},
    {id: 'a2', status: 'open', volumeType: 'sample', tags: ['Geschenk', 'RARITÄT']},
    {id: 'a3', status: 'empty', tags: []},
  ]},
  {id: 'b', name: 'B', bottles: [{id: 'b1', status: 'closed'}]},
  {id: 'c', name: 'C', tags: ['Geschenk'], bottles: []},
  {id: 'd', name: 'D', bottles: []},
]});

const view = filters => ({id: 'tag-view', name: 'Tags', filters: {
  search: '', status: 'all', completion: 'all', distillery: 'all', rating: 'all', volumeType: 'all', flavorCriteria: [], profileMissing: false, ...filters,
}, display: {sort: 'name', view: 'cards', mode: 'bottlings', columns: {bottlings: ['name'], bottles: ['name']}}});

test('normalizes labels, deduplicates Unicode variants and preserves known spelling', () => {
  assert.deepEqual(normalizeTags(['  Rarität ', 'rarita\u0308t', 'RAriTÄT', 'Geschenk']), ['Rarität', 'Geschenk']);
  assert.deepEqual(normalizeTags(['rarität'], new Map([['rarität', 'Rarität']])), ['Rarität']);
  for (const value of [null, 'x', [null], [''], ['\u0001'], ['x'.repeat(61)], Array(31).fill('x')]) assert.throws(() => normalizeTags(value));
  assert.doesNotThrow(() => validateStoredTags(undefined));
  assert.throws(() => validateStoredTags(['x', 'X']));
});

test('catalog and card labels preserve assignment level without duplicate names', () => {
  const collection = sample();
  assert.deepEqual(collectionTags(collection).find(item => item.name === 'Rarität'), {name: 'Rarität', bottlings: 1, bottles: 1});
  assert.deepEqual(entryTags(collection.bottlings[0]), [
    {name: 'Rarität', bottling: true, bottle: true},
    {name: 'Verkauf', bottling: false, bottle: true},
    {name: 'Geschenk', bottling: false, bottle: true},
  ]);
  assert.deepEqual(entryTags(collection.bottlings[0], collection.bottlings[0].bottles[0]).map(item => item.name), ['Rarität', 'Verkauf']);
});

test('tag filters use the same physical bottle for AND and inventory criteria', () => {
  const collection = sample();
  const ids = options => collectionOverviewEntries(collection, options).map(item => item.bottle?.id || item.bottling.id);
  assert.deepEqual(ids({tags: ['Geschenk'], status: 'closed'}), []);
  assert.deepEqual(ids({tags: ['Geschenk'], volumeType: 'standard'}), []);
  assert.deepEqual(ids({tags: ['Geschenk', 'Verkauf']}), []);
  assert.deepEqual(ids({tags: ['Geschenk', 'Verkauf'], tagMatch: 'any'}), ['a', 'c']);
  assert.deepEqual(ids({tags: ['rarität', 'Geschenk'], mode: 'bottles'}), ['a2']);
  assert.deepEqual(ids({tags: ['Rarität'], mode: 'bottles', tagScope: 'bottle'}), ['a2']);
  assert.deepEqual(ids({tags: ['Geschenk'], tagScope: 'bottling'}), ['c']);
  assert.deepEqual(ids({tags: ['Geschenk'], search: 'Verkauf'}), []);
  assert.deepEqual(ids({tagsMissing: true}), ['b', 'd']);
  assert.deepEqual(ids({mode: 'bottles', tagScope: 'bottle', tagsMissing: true}), ['a3', 'b1']);
});

test('rename, merge and delete affect both entity levels and saved filters', () => {
  const collection = sample();
  collection.settings = {savedViews: [view({tags: ['Rarität', 'Geschenk'], tagScope: 'both', tagMatch: 'all'})]};
  const renamed = replaceCollectionTag(collection, 'RARITÄT', 'geschenk', '2026-11-28');
  assert.deepEqual(renamed, {name: 'Geschenk', bottlings: 1, bottles: 1});
  assert.deepEqual(collection.bottlings[0].tags, ['Geschenk']);
  assert.deepEqual(collection.bottlings[0].bottles[1].tags, ['Geschenk']);
  assert.deepEqual(collection.settings.savedViews[0].filters.tags, ['Geschenk']);
  assert.equal(collection.bottlings[0].bottles[0].updatedAt, undefined);
  replaceCollectionTag(collection, 'geschenk', 'GESCHENK', '2026-11-29');
  assert.deepEqual(collection.bottlings[0].tags, ['GESCHENK']);
  replaceCollectionTag(collection, 'Geschenk', null, '2026-11-30');
  assert.deepEqual(collection.bottlings[0].tags, []);
  assert.deepEqual(collection.settings.savedViews[0].filters.tags, []);
  assert.deepEqual(collectionTags(collection).map(item => item.name), ['Verkauf']);
});

test('saved views support optional validated tag filters without changing legacy shape', () => {
  assert.deepEqual(normalizeSavedViews([view({})]), [view({})]);
  assert.deepEqual(normalizeSavedViews([view({tags: ['A', 'a'], tagScope: 'bottle', tagMatch: 'any', tagsMissing: false})])[0].filters.tags, ['A']);
  for (const filters of [{tags: ['']}, {tagScope: 'invalid'}, {tagMatch: 'invalid'}, {tagsMissing: 'yes'}, {tags: ['a'], tagsMissing: true}]) assert.throws(() => normalizeSavedViews([view(filters)]));
});

test('deleting the final tag removes only that filter, while AND and OR can change in different directions', () => {
  const collection = sample();
  collection.settings = {savedViews: [
    view({tags: ['Rarität', 'Geschenk'], tagMatch: 'all'}),
    view({tags: ['Rarität', 'Geschenk'], tagMatch: 'any', tagScope: 'bottling'}),
    view({tags: ['RARITÄT'], tagMatch: 'all', status: 'closed'}),
    view({tagsMissing: true}),
    view({tags: ['Verkauf']}),
  ]};
  const results = () => collection.settings.savedViews.map(saved => collectionOverviewEntries(collection, saved.filters).map(item => item.bottling.id));
  assert.deepEqual(results(), [['a'], ['a', 'c'], ['a'], ['b', 'd'], ['a']]);
  replaceCollectionTag(collection, 'rarität', null, '2026-11-30');
  assert.deepEqual(results(), [['a', 'c'], ['c'], ['a', 'b'], ['b', 'd'], ['a']]);
  assert.deepEqual(collection.settings.savedViews[2].filters.tags, []);
  assert.equal(collection.settings.savedViews[2].filters.status, 'closed');
  assert.equal(collection.settings.savedViews[3].filters.tagsMissing, true);
  assert.deepEqual(collection.settings.savedViews[4].filters.tags, ['Verkauf']);
});

test('large derived tag catalog retains all unique names and correct counts across inventory levels', () => {
  const collection = {bottlings: Array.from({length: 400}, (_, i) => ({
    id: `b-${i}`, name: `Whisky ${i}`, tags: ['Shared', `Release ${i}`],
    bottles: [{id: `p-${i}`, tags: ['shared', `Bottle ${i}`], status: 'closed'}],
  }))};
  const catalog = collectionTags(collection);
  assert.equal(catalog.length, 801);
  assert.deepEqual(catalog.find(item => item.name === 'Shared'), {name: 'Shared', bottlings: 400, bottles: 400});
  assert.deepEqual(collectionOverviewEntries(collection, {tags: ['Shared', 'Bottle 399']}).map(item => item.bottling.id), ['b-399']);
  assert.deepEqual(collectionOverviewEntries(collection, {tags: ['Bottle 399'], tagScope: 'bottling'}), []);
  assert.deepEqual(collectionOverviewEntries(collection, {tags: ['Removed label']}), []);
  replaceCollectionTag(collection, 'shared', 'Common', '2026-11-30');
  assert.deepEqual(collectionTags(collection).find(item => item.name === 'Common'), {name: 'Common', bottlings: 400, bottles: 400});
});
