/** Owns the work started by a test route handler, including its response body.
 * Playwright's unrouteAll({behavior: 'wait'}) only waits for invocations it
 * already knows about. Removing an interceptor from a live document can
 * continue a request while its asynchronous handler is still preparing a
 * response. Keep admission and completion under the harness's control.
 *
 * prepare returns fulfill options, or null to deliberately abort the request.
 * It must not call any of Playwright's terminal route methods itself.
 */
export function createRouteLifecycle(prepare) {
  const shutdown = new AbortController();
  const active = new Set();
  const errors = [];

  function recordError(request, stage, cause) {
    errors.push(new Error(`${stage}: ${request.method()} ${request.url()}`, {cause}));
  }

  async function respond(route) {
    const request = route.request();
    let response = null;
    if (!shutdown.signal.aborted) {
      try {
        response = await prepare(request, shutdown.signal);
      } catch (error) {
        // Only cancellation caused by our own shutdown is expected. Network,
        // file, assertion and Playwright errors are reported by assertHealthy.
        if (!shutdown.signal.aborted || (error !== shutdown.signal.reason && error?.name !== 'AbortError')) {
          recordError(request, 'Preparing intercepted response failed', error);
        }
      }
    }
    try {
      // A transport that ignores cancellation must not deliver its stale
      // response. Once a terminal operation has started, never try another.
      if (shutdown.signal.aborted || response === null) await route.abort('aborted');
      else await route.fulfill(response);
    } catch (error) {
      recordError(request, 'Completing intercepted request failed', error);
    }
  }

  function handle(route) {
    const task = respond(route);
    active.add(task);
    return task.finally(() => active.delete(task));
  }

  function stop() {
    shutdown.abort();
  }

  async function drain() {
    // New callbacks can enter while the previous batch is being settled.
    while (active.size) await Promise.all([...active]);
  }

  function assertHealthy() {
    if (errors.length) throw new AggregateError(errors, 'Intercepted requests failed');
  }

  return {handle, stop, drain, assertHealthy};
}

/**
 * Stops the document that produces requests while the interceptor is still
 * installed. Only then remove page-level test overrides. Context-level
 * forwarding stays installed until context.close(), so fallback handlers never
 * race the removal of the forwarding route.
 */
export async function quiesceRoutePage(page, lifecycle) {
  lifecycle.stop();
  await lifecycle.drain();
  if (!page.isClosed()) {
    await page.goto('about:blank?wcm-test-shutdown', {waitUntil: 'load'});
    await page.unrouteAll({behavior: 'wait'});
  }
  await lifecycle.drain();
}
