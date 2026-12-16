import test from 'node:test';
import assert from 'node:assert/strict';
import {createVisualInterceptionScope, visualUpstreamURL} from '../../scripts/visual-interception.js';

const response = {responseCode: 200, responseHeaders: [], body: 'eA=='};
const paused = (id, networkId = id) => ({requestId: id, networkId, request: {
  url: `http://wcm-visual.test/${id}.webp`, method: 'GET', headers: {},
}});

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((ok, fail) => {resolve = ok; reject = fail;});
  return {promise, resolve, reject};
}

function fixture(send = async () => {}) {
  const commands = [];
  const problems = [];
  const stats = {cancelled: 0, expired: 0};
  const scope = createVisualInterceptionScope(async (method, params) => {
    commands.push([method, params]);
    await send(method, params);
  }, message => problems.push(message), stats);
  return {scope, commands, problems, stats};
}

const fulfil = async (signal, settle) => settle('Fetch.fulfillRequest', response);

test('visual interception: an aborted Network ID cancels only its own upstream read and prevents a late fulfill', async () => {
  const {scope, commands, problems, stats} = fixture();
  const late = deferred();
  let upstream;
  const running = scope.handle(paused('fetch-1', 'network-1'), async (signal, settle) => {
    upstream = signal;
    await late.promise; // Transport ignores abort and returns anyway.
    await settle('Fetch.fulfillRequest', response);
  });
  scope.networkFailed({requestId: 'network-2', canceled: true});
  scope.networkFailed({requestId: 'network-1', errorText: 'net::ERR_FAILED'});
  assert.equal(upstream.aborted, false);
  scope.networkFailed({requestId: 'network-1', canceled: true, errorText: 'net::ERR_ABORTED'});
  assert.equal(upstream.aborted, true);
  scope.networkFailed({requestId: 'network-1', canceled: true});
  late.resolve();
  await running;
  await scope.handle(paused('fetch-2', 'network-2'), fulfil);
  await scope.dispose();
  assert.deepEqual(commands, [['Fetch.fulfillRequest', {...response, requestId: 'fetch-2'}]]);
  assert.deepEqual(stats, {cancelled: 1, expired: 0});
  assert.deepEqual(problems, []);
});

test('visual interception: a browser cancellation aborts body preparation without sending a failure response', async () => {
  const {scope, commands, problems, stats} = fixture();
  const running = scope.handle(paused('fetch-1', 'network-1'), async signal => {
    await new Promise((resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason), {once: true}));
  });
  scope.networkFailed({requestId: 'network-1', errorText: 'net::ERR_ABORTED'});
  await running;
  assert.deepEqual(commands, []);
  assert.deepEqual(problems, []);
  assert.equal(stats.cancelled, 1);
});

test('visual interception: expired Chromium interception IDs are terminal even when cancellation is delivered late', async () => {
  const command = deferred();
  const {scope, commands, problems, stats} = fixture(async () => command.promise);
  const event = paused('fetch-1', 'network-1');
  const handling = scope.handle(event, fulfil);
  await scope.handle(event, fulfil); // Duplicate paused event must not fulfill twice.
  command.reject(Object.assign(new Error('Invalid InterceptionId.'), {code: -32602}));
  await handling;
  scope.networkFailed({requestId: 'network-1', canceled: true});
  await scope.handle(event, fulfil);
  assert.deepEqual(commands, [['Fetch.fulfillRequest', {...response, requestId: 'fetch-1'}]]);
  assert.deepEqual(problems, []);
  assert.deepEqual(stats, {cancelled: 0, expired: 1});
  await scope.dispose();
});

test('visual interception: cancellation racing with an already submitted terminal command does not hide unrelated CDP errors', async () => {
  for (const error of [Object.assign(new Error('Invalid InterceptionId.'), {code: -32000}), Object.assign(new Error('Invalid parameters'), {code: -32602}), new Error('Fetch.fulfillRequest timed out')]) {
    const command = deferred();
    const {scope, commands, problems, stats} = fixture(async () => command.promise);
    const running = scope.handle(paused('fetch-1', 'network-1'), fulfil);
    scope.networkFailed({requestId: 'network-1', canceled: true});
    command.reject(error);
    await running;
    assert.deepEqual(commands, [['Fetch.fulfillRequest', {...response, requestId: 'fetch-1'}]]);
    assert.equal(problems.length, 1);
    assert.ok(problems[0].includes('GET http://wcm-visual.test/fetch-1.webp'));
    assert.ok(problems[0].includes(error.message));
    assert.deepEqual(stats, {cancelled: 1, expired: 0});
    await scope.dispose();
  }
});

test('visual interception: unexpected forwarding failures are recorded and the request receives one failure command', async () => {
  const {scope, commands, problems} = fixture();
  await scope.handle(paused('fetch-1'), async () => {throw new Error('test server connection reset');});
  assert.deepEqual(commands, [['Fetch.failRequest', {requestId: 'fetch-1', errorReason: 'Failed'}]]);
  assert.match(problems[0], /GET .*fetch-1\.webp.*forwarding.*connection reset/);
  assert.equal(problems.length, 1);
  await scope.dispose();
});

test('visual interception: unexpected failure-response errors remain blocking; expired IDs are not retried', async () => {
  for (const expired of [false, true]) {
    const {scope, commands, problems, stats} = fixture(async () => {
      throw Object.assign(new Error(expired ? 'Invalid InterceptionId.' : 'Invalid error reason'), {code: -32602});
    });
    await scope.handle(paused('fetch-1'), async () => {throw new Error('upstream failure');});
    assert.deepEqual(commands, [['Fetch.failRequest', {requestId: 'fetch-1', errorReason: 'Failed'}]]);
    assert.equal(problems.length, expired ? 1 : 2);
    assert.match(problems[0], /upstream failure/);
    if (!expired) assert.match(problems[1], /failure response.*Invalid error reason/);
    assert.equal(stats.expired, expired ? 1 : 0);
    await scope.dispose();
  }
});

test('visual interception: tab disposal aborts reads, refuses new work and drains delayed handlers', async () => {
  const {scope, commands, problems} = fixture();
  const delayed = deferred();
  let upstream;
  const running = scope.handle(paused('fetch-1'), async (signal, settle) => {
    upstream = signal;
    await delayed.promise;
    await settle('Fetch.fulfillRequest', response);
  });
  let drained = false;
  const disposal = scope.dispose().then(() => {drained = true;});
  assert.equal(upstream.aborted, true);
  await scope.handle(paused('late'), async () => assert.fail('forwarded after disposal'));
  assert.equal(drained, false);
  delayed.resolve();
  await Promise.all([running, disposal]);
  assert.equal(drained, true);
  assert.deepEqual(commands, []);
  assert.deepEqual(problems, []);
});

test('visual interception: genuine forwarding failures are reported even during disposal', async () => {
  const {scope, commands, problems} = fixture();
  const delayed = deferred();
  const running = scope.handle(paused('fetch-1'), async () => delayed.promise);
  const disposal = scope.dispose();
  delayed.reject(new Error('unexpected upstream error'));
  await Promise.all([running, disposal]);
  assert.deepEqual(commands, []);
  assert.equal(problems.length, 1);
  assert.match(problems[0], /unexpected upstream error/);
});

test('visual interception: teardown drains an in-flight CDP command and accepts only the expected disconnect', async () => {
  for (const expected of [true, false]) {
    const command = deferred();
    const {scope, commands, problems} = fixture(async () => command.promise);
    const running = scope.handle(paused('fetch-1'), fulfil);
    let drained = false;
    const disposal = scope.dispose().then(() => {drained = true;});
    await Promise.resolve();
    assert.equal(drained, false);
    command.reject(Object.assign(new Error(expected ? 'capture target disconnected' : 'unexpected CDP failure'), {code: expected ? 'WCM_CAPTURE_TARGET_DISCONNECTED' : -32000}));
    await Promise.all([running, disposal]);
    assert.equal(drained, true);
    assert.equal(commands.length, 1);
    assert.equal(problems.length, expected ? 0 : 1);
  }
});

test('visual interception: held fixture requests can be discarded without a terminal command', async () => {
  const {scope, commands, problems} = fixture();
  await scope.handle(paused('held'), async () => {});
  await scope.dispose();
  assert.deepEqual(commands, []);
  assert.deepEqual(problems, []);
});

test('visual upstream accepts only the test server and synthetic capture origin', () => {
  const base = 'http://127.0.0.1:3100';
  const capture = 'http://wcm.visual.test';
  for (const origin of [base, capture]) {
    for (const path of ['/api/collection?view=full', '//other.example/path?x=1', '/%2F%2Fother.example/path', '/api/photo?url=https%3A%2F%2Fother.example']) {
      const target = visualUpstreamURL(base, capture, new URL(origin + path));
      assert.equal(target.origin, base);
      assert.equal(target.href, base + path);
    }
  }
  for (const url of [
    'http://127.0.0.1:3101/api/collection',
    'http://localhost:3100/api/collection',
    'https://wcm.visual.test/api/collection',
    'http://wcm.visual.test.other.example/',
    'http://other.example/?origin=http://wcm.visual.test',
    'http://wcm.visual.test@other.example/',
    'http://user:password@wcm.visual.test/',
    'file:///etc/hosts',
  ]) {
    assert.throws(() => visualUpstreamURL(base, capture, new URL(url)), /Unexpected origin/);
  }
});
