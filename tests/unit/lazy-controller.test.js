import test from 'node:test';
import assert from 'node:assert/strict';
import {lazyController} from '../../public/js/ui/lazy-controller.js';

test('lazy feature initialization shares the pending factory and retries rejected factories', async () => {
  let calls = 0;
  const instance = {run: () => 42};
  const feature = lazyController(async () => {
    if (++calls === 1) throw Error('temporary');
    return instance;
  });
  assert.equal(feature.current(), undefined);
  assert.equal(calls, 0);
  await assert.rejects(feature.load(), /temporary/);
  const a = feature.load(), b = feature.load();
  assert.equal(a, b);
  assert.equal(await a, instance);
  assert.equal(feature.methods.run(), 42);
  assert.equal(feature.current(), instance);
  assert.equal(calls, 2);
});
