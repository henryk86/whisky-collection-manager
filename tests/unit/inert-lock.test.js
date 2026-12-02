import test from 'node:test';
import assert from 'node:assert/strict';
import {acquireInert} from '../../public/js/ui/inert-lock.js';

for (const reverse of [false, true]) {
  test(`interaction locks release independently (${reverse ? 'reverse' : 'acquisition'} order)`, () => {
    const element = {inert: false};
    const releaseFirst = acquireInert(element);
    const releaseSecond = acquireInert(element);
    assert.equal(element.inert, true);
    const releases = reverse ? [releaseSecond, releaseFirst] : [releaseFirst, releaseSecond];
    releases[0]();
    releases[0]();
    assert.equal(element.inert, true, 'a repeated release must not unlock another owner');
    releases[1]();
    assert.equal(element.inert, false);
    const next = acquireInert(element);
    releases[1]();
    assert.equal(element.inert, true, 'an old release must not affect a subsequent lock');
    next();
    assert.equal(element.inert, false);
  });
}

test('interaction locks preserve pre-existing inert state and isolate elements', () => {
  const inactive = {inert: true};
  const active = {inert: false};
  const releaseInactive = acquireInert(inactive);
  const releaseActive = acquireInert(active);
  releaseInactive();
  assert.equal(inactive.inert, true);
  assert.equal(active.inert, true);
  releaseActive();
  assert.equal(active.inert, false);
});
