import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {createRouteLifecycle, quiesceRoutePage} from './route-lifecycle.js';
import {installHttpBridge} from './http-bridge.js';
import {session} from './support.js';

function deferred() {
  let resolve;
  const promise = new Promise(done => {resolve = done;});
  return {promise, resolve};
}

function fakeRoute(complete = async () => {}) {
  const calls = [];
  return {
    calls,
    request: () => ({method: () => 'GET', url: () => 'http://wcm-bridge.test/photo.webp'}),
    abort: async reason => {calls.push(['abort', reason]);},
    fulfill: async response => {
      calls.push(['fulfill', response]);
      await complete();
    },
  };
}

const imageResponse = {status: 200, body: Buffer.from('synthetic image')};

test('route lifecycle: shutdown cancels transport and rejects new work before forwarding', async () => {
  const started = deferred();
  let preparations = 0;
  const lifecycle = createRouteLifecycle(async (request, signal) => {
    preparations++;
    return new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), {once: true});
      started.resolve();
    });
  });
  const active = fakeRoute();
  const late = fakeRoute();
  const running = lifecycle.handle(active);
  await started.promise;
  lifecycle.stop();
  await lifecycle.handle(late);
  await lifecycle.drain();
  await running;
  assert.equal(preparations, 1);
  assert.deepEqual(active.calls, [['abort', 'aborted']]);
  assert.deepEqual(late.calls, [['abort', 'aborted']]);
  lifecycle.assertHealthy();
});

test('route lifecycle: a late response from a transport ignoring cancellation cannot fulfill', async () => {
  const response = deferred();
  const lifecycle = createRouteLifecycle(() => response.promise);
  const route = fakeRoute();
  const handling = lifecycle.handle(route);
  lifecycle.stop();
  response.resolve(imageResponse);
  await handling;
  await lifecycle.drain();
  assert.deepEqual(route.calls, [['abort', 'aborted']]);
  lifecycle.assertHealthy();
});

test('route lifecycle: teardown waits for terminal operations already in progress', async () => {
  const started = deferred();
  const complete = deferred();
  const route = fakeRoute(async () => {
    started.resolve();
    await complete.promise;
  });
  const lifecycle = createRouteLifecycle(async () => imageResponse);
  const handling = lifecycle.handle(route);
  await started.promise;
  lifecycle.stop();
  let drained = false;
  const drain = lifecycle.drain().then(() => {drained = true;});
  await Promise.resolve();
  assert.equal(drained, false);
  complete.resolve();
  await Promise.all([handling, drain]);
  assert.deepEqual(route.calls, [['fulfill', imageResponse]]);
  lifecycle.assertHealthy();
});

test('route lifecycle: transport failures remain visible even during shutdown', async () => {
  const response = deferred();
  const failure = new Error('test server connection reset');
  const lifecycle = createRouteLifecycle(async () => {
    await response.promise;
    throw failure;
  });
  const route = fakeRoute();
  const handling = lifecycle.handle(route);
  lifecycle.stop();
  response.resolve();
  await handling;
  await lifecycle.drain();
  assert.deepEqual(route.calls, [['abort', 'aborted']]);
  assert.throws(() => lifecycle.assertHealthy(), error => {
    assert.ok(error instanceof AggregateError);
    assert.equal(error.errors.length, 1);
    assert.equal(error.errors[0].cause, failure);
    return true;
  });
});

test('route lifecycle: an unsuccessful fulfill is reported without a second terminal operation', async () => {
  const failure = new Error('Route is already handled!');
  const route = fakeRoute(async () => {throw failure;});
  const lifecycle = createRouteLifecycle(async () => imageResponse);
  await lifecycle.handle(route);
  lifecycle.stop();
  await lifecycle.drain();
  assert.deepEqual(route.calls, [['fulfill', imageResponse]]);
  assert.throws(() => lifecycle.assertHealthy(), error => {
    assert.ok(error instanceof AggregateError);
    assert.equal(error.errors.length, 1);
    assert.equal(error.errors[0].cause, failure);
    return true;
  });
});

// A real Chromium context plus a real HTTP server verifies the ordering that
// the deterministic route doubles cannot cover. The server deliberately never
// finishes its first response body until the harness closes the connection.
test('browser: bridge drains a partial HTTP response and a delayed fallback before closing', {timeout: 30000}, async () => {
  await session(async ({page: outerPage}) => {
    const bodyStarted = deferred();
    const bodyClosed = deferred();
    const fallbackStarted = deferred();
    const releaseFallback = deferred();
    const requests = [];
    const server = createServer((request, response) => {
      requests.push(request.url);
      if (request.url === '/pending') {
        response.once('close', bodyClosed.resolve);
        response.writeHead(200, {'Content-Type': 'text/plain'});
        response.write('partial');
        bodyStarted.resolve();
      } else {
        response.writeHead(200, {'Content-Type': 'text/plain'});
        response.end('upstream');
      }
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = `http://127.0.0.1:${server.address().port}`;
    let context;
    let bridge;
    let page;
    try {
      context = await outerPage.context().browser().newContext();
      page = await context.newPage();
      // Registered BEFORE the bridge, exactly like a fixture installed before
      // session.open(). A context fallback must not steal this request.
      await page.route(`${base}/override`, route => route.fulfill({
        status: 200, body: 'mock', headers: {'Access-Control-Allow-Origin': '*'},
      }));
      await page.route(`${base}/fallback`, async route => {
        fallbackStarted.resolve();
        await releaseFallback.promise;
        await route.fallback();
      });
      bridge = await installHttpBridge(context, base);
      await page.goto('about:blank?wcm-test-fixture');
      assert.equal(await page.evaluate(async url => (await fetch(url)).text(), `${base}/override`), 'mock');
      assert.equal(await page.evaluate(async url => (await fetch(url)).text(), `${base}/forward`), 'upstream');
      await page.evaluate(base => {
        for (const path of ['/pending', '/fallback']) fetch(`${base}${path}`).catch(() => {});
      }, base);
      await Promise.all([bodyStarted.promise, fallbackStarted.promise]);
      // Release a test override only after the old document has stopped
      // producing requests. It must not be forwarded to the server anymore.
      page.on('framenavigated', frame => {
        if (frame === page.mainFrame() && frame.url() === 'about:blank?wcm-test-shutdown') releaseFallback.resolve();
      });
      await quiesceRoutePage(page, bridge);
      await bodyClosed.promise;
      await context.close();
      await bridge.drain();
      bridge.assertHealthy();
      assert.deepEqual(requests, ['/forward', '/pending']);
    } finally {
      releaseFallback.resolve();
      bridge?.stop();
      try {await bridge?.drain();}
      finally {
        try {await context?.close();}
        finally {
          server.closeAllConnections();
          await new Promise(resolve => server.close(resolve));
        }
      }
    }
  });
});
