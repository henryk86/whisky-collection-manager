import test from 'node:test';
import assert from 'node:assert/strict';
import {createPhotoWorkQueue} from '../../server/http/photo-work-queue.js';

test('photo work is bounded, deduplicated and reserves admission and execution priority for thumbnails', async () => {
  const queue = createPhotoWorkQueue({concurrency: 1, maxPending: 4, thumbnailReserve: 1});
  const order = [];
  let release;
  const running = queue.enqueue('active', 'display', () => new Promise(resolve => {release = resolve;}));
  const display = key => async () => {order.push(key); return key;};
  const first = queue.enqueue('first', 'display', display('first'));
  const second = queue.enqueue('second', 'display', display('second'));
  assert.equal(queue.enqueue('extra', 'display', display('extra')), undefined);
  assert.equal(queue.enqueue('first', 'display', display('duplicate')), first);
  assert.equal(queue.enqueue('warm', 'thumb', display('warm'), true), undefined);
  const thumb = queue.enqueue('thumb', 'thumb', display('thumb'));
  assert.equal(queue.size, 4);
  assert.equal(queue.enqueue('extra-thumb', 'thumb', display('extra-thumb')), undefined);
  await Promise.resolve();
  release('done');
  assert.deepEqual(await Promise.all([running, first, second, thumb]), ['done', 'first', 'second', 'thumb']);
  assert.deepEqual(order, ['thumb', 'first', 'second']);
  assert.equal(queue.size, 0);
  const failure = queue.enqueue('failure', 'thumb', async () => {throw Error('conversion failed');});
  await assert.rejects(failure, /conversion failed/);
  assert.equal(queue.size, 0);
  assert.equal(await queue.enqueue('warm', 'thumb', display('warm'), true), 'warm');
});
