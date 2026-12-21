import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {collectionModeToggle} from '../../public/js/ui/collection-mode-toggle.js';
import {collectionMetadata} from '../../server/domain/bottling-metadata.js';
import {resourceDelta, applyResourceDelta} from '../../shared/resource-delta.js';

const counts = {bottlings: 4, bottles: 12, casks: 3};

test('shared collection navigation selects exactly one of three sections', () => {
  for (const mode of ['bottlings', 'bottles', 'casks']) {
    const plan = collectionModeToggle({mode, ...counts});
    const values = plan.values;
    assert.deepEqual([values.ariaPressed, values.bottlesModePressed, values.casksModePressed],
      ['bottlings', 'bottles', 'casks'].map(value => value === mode));
    assert.deepEqual([values.length, values.total, values.caskCount], ['4', '12', '3']);
    assert.match(plan.source, /data-act="goto-casks"/);
    assert.match(plan.source, /data-act="goto-collection-mode"/);
  }
});

test('collection projection provides only the cask count, not independent cask records', () => {
  const collection = {
    caskParticipations: [{id: 'one'}, {id: 'two'}],
    bottlings: [], externalTastings: [], tastingFlights: [], settings: {},
  };
  const result = collectionMetadata(collection);
  assert.equal(result.caskParticipationCount, 2);
  assert.equal(Object.hasOwn(result, 'caskParticipations'), false);
});

test('cask participation count stays current in incremental collection updates', () => {
  const before = {schemaVersion: 14, nextInventoryNumber: 1, reservedInventoryNumbers: [],
    settings: {}, distilleries: [], bottlings: [], externalTastings: [], tastingFlights: [],
    caskParticipationCount: 2};
  const after = {...before, caskParticipationCount: 3};
  const delta = resourceDelta('collection', before, after);
  assert.equal(delta.values.caskParticipationCount, 3);
  assert.equal(applyResourceDelta(before, delta).caskParticipationCount, 3);
});

test('saved view selector precedes the collection mode anchor in the header', () => {
  const template = readFileSync(new URL('../../public/templates/collection/home.html', import.meta.url), 'utf8');
  assert.match(template, /collection-heading-actions-primary[^>]*>\{\{content:savedViews\}\}\{\{content:modeToggle\}\}/);
});
