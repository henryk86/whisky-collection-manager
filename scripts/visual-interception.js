/**
 * Owns paused CDP requests for one isolated visual capture target. Chromium may
 * cancel a request while its forwarded response is still being prepared.
 */

/** @typedef {{requestId: string, networkId?: string, request: {url: string, method: string, headers: Record<string, string>, postData?: string}}} PausedRequest */
/** @typedef {'Fetch.fulfillRequest'|'Fetch.failRequest'} TerminalMethod */
/** @typedef {{responseCode: number, responseHeaders: Array<{name: string, value: string}>, body?: string}|{errorReason: string}} TerminalParams */
/** @typedef {(method: TerminalMethod, params: TerminalParams) => Promise<void>} SettleRequest */
/** @typedef {{cancelled: number, expired: number}} InterceptionStats */

/**
 * Resolves a paused browser URL against the isolated test server. Only the
 * server's own origin and the synthetic capture origin may reach the upstream.
 * Path and query are assigned separately so even a path beginning with two
 * slashes cannot replace the trusted authority.
 * @param {string} base Address of the locally started test server.
 * @param {string} captureOrigin Synthetic origin used by paired captures.
 * @param {URL} url Parsed, untrusted browser request URL.
 * @return {URL} URL on the isolated test server.
 * @throws {Error} If the request is outside the capture's trusted origins.
 */
export function visualUpstreamURL(base, captureOrigin, url) {
  const target = new URL(base);
  if ((url.origin !== target.origin && url.origin !== captureOrigin) || url.username || url.password) {
    throw new Error('Unexpected origin in visual capture request.');
  }
  target.pathname = url.pathname;
  target.search = url.search;
  return target;
}

/**
 * Recognizes only Chromium's terminal error for an expired interception ID.
 * Other invalid-parameter responses are genuine protocol failures.
 * @param {unknown} error CDP command rejection.
 * @return {boolean} Whether the paused request no longer exists.
 */
function expiredInterception(error) {
  return error instanceof Error && 'code' in error && error.code === -32602 &&
    /^Invalid InterceptionId\.?$/.test(error.message);
}

/**
 * Creates a target-local interception scope. A request can receive at most one
 * terminal CDP command, even when forwarding, cancellation and tab disposal race.
 * @param {(method: TerminalMethod, params: TerminalParams & {requestId: string}) => Promise<unknown>} send Target-bound CDP command.
 * @param {(message: string) => void} reportFailure Records unexpected errors as blocking capture issues.
 * @param {InterceptionStats} stats Capture-wide diagnostics for expected cancellations and expired IDs.
 * @return {{handle: (event: PausedRequest, forward: (signal: AbortSignal, settle: SettleRequest) => Promise<void>) => Promise<void>, networkFailed: (event: {requestId: string, canceled?: boolean, errorText?: string}) => void, dispose: () => Promise<void>}} Request lifecycle for this target.
 */
export function createVisualInterceptionScope(send, reportFailure, stats) {
  /** @type {Map<string, {networkId: string|undefined, controller: AbortController}>} */
  const active = new Map();
  /** @type {Set<string>} */
  const seen = new Set();
  /** @type {Set<Promise<void>>} */
  const tasks = new Set();
  let disposed = false;

  /**
   * Forwards a paused request, ignoring only browser-confirmed cancellation or
   * the precise expired-ID response from its terminal CDP command.
   * @param {PausedRequest} event Paused request and optional Network-domain ID.
   * @param {(signal: AbortSignal, settle: SettleRequest) => Promise<void>} forward Prepares the response or deliberately holds the request for the scenario.
   * @return {Promise<void>} Completion of forwarding and any terminal command.
   */
  async function handle(event, forward) {
    const {requestId, networkId, request} = event;
    if (disposed || seen.has(requestId)) return;
    seen.add(requestId);
    const controller = new AbortController();
    active.set(requestId, {networkId, controller});
    let attempted = false;

    /**
     * Sends the sole terminal command, unless Chromium has already cancelled it.
     * @param {TerminalMethod} method Terminal CDP method.
     * @param {TerminalParams} params Response or network failure details.
     * @return {Promise<void>} Completion of the attempted command.
     */
    async function settle(method, params) {
      if (disposed || controller.signal.aborted || attempted) return;
      attempted = true;
      try {
        await send(method, {...params, requestId});
      } catch (error) {
        if (disposed && error instanceof Error && 'code' in error && error.code === 'WCM_CAPTURE_TARGET_DISCONNECTED') return;
        if (!expiredInterception(error)) throw error;
        // Network.loadingFailed may arrive after the terminal CDP rejection,
        // or may not have a corresponding Network ID (e.g. some redirects).
        stats.expired++;
        controller.abort();
      }
    }

    /**
     * Reports request context without obscuring the original error.
     * @param {unknown} error Unexpected forwarding or protocol error.
     * @param {string} stage Operation that failed.
     */
    function report(error, stage) {
      const message = error instanceof Error ? error.message : String(error);
      reportFailure(`CDP intercepted request (${request.method} ${request.url}, ${requestId}, ${stage}): ${message}`);
    }

    const task = (async () => {
      try {
        await forward(controller.signal, settle);
      } catch (error) {
        if (controller.signal.aborted && (error === controller.signal.reason || (error instanceof Error && error.name === 'AbortError'))) return;
        report(error, attempted ? 'terminal command' : 'forwarding');
        // Only fail a request if no terminal operation was already attempted.
        // A timed-out fulfill command might in fact have reached Chromium.
        if (!attempted) {
          try {await settle('Fetch.failRequest', {errorReason: 'Failed'});}
          catch (cleanupError) {report(cleanupError, 'failure response');}
        }
      }
    })();
    tasks.add(task);
    try {await task;}
    finally {tasks.delete(task); active.delete(requestId);}
  }

  /**
   * Cancels upstream response preparation for a matching aborted browser request.
   * Non-cancellation network failures are not treated as expected aborts.
   * @param {{requestId: string, canceled?: boolean, errorText?: string}} event Network.loadingFailed event.
   */
  function networkFailed(event) {
    if (disposed || (event.canceled !== true && event.errorText !== 'net::ERR_ABORTED')) return;
    for (const entry of active.values()) {
      if (entry.networkId !== event.requestId || entry.controller.signal.aborted) continue;
      stats.cancelled++;
      entry.controller.abort();
    }
  }

  /**
   * Stops accepting requests, aborts upstream reads and waits for active handlers
   * before the isolated test server is stopped or replaced.
   * @return {Promise<void>} Completion of all active forwarding tasks.
   */
  async function dispose() {
    disposed = true;
    for (const entry of active.values()) entry.controller.abort();
    await Promise.all(tasks);
    seen.clear();
  }

  return {handle, networkFailed, dispose};
}
