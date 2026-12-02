/** Bounded, tab-local numeric diagnostics; no request payloads or log messages. */
export const SLOW_MS = 500;
const pages = {
  home: '/', detail: '/?bottling=:id', tastings: '/?bottling=:id&view=tastings',
  tasting: '/?bottling=:id&tasting=:id', 'external-tasting': '/?externalTasting=:id',
  'external-tastings': '/?view=tastings', 'tastings-home': '/?view=tastings',
  'tasting-flight': '/?view=tasting-flight&flight=:id', analytics: '/?view=analysis',
  warehouse: '/?view=warehouse', map: '/?view=map', settings: '/?view=settings', help: '/?view=help',
};
const sections = {
  analytics: ['overview', 'inventory', 'origins', 'profile', 'finance', 'timeline', 'quality', 'insurance'],
  warehouse: ['overview', 'rooms', 'shelves', 'find'],
};
const errorKinds = new Set(['Error', 'TypeError', 'RangeError', 'ReferenceError', 'SyntaxError', 'URIError', 'DOMException', 'EvalError', 'AggregateError', 'AbortError']);
const events = new Set(['exception', 'rejection', 'console.error', 'console.warn', 'resource', 'startup']);
const cacheKinds = new Set(['reused', 'shared', 'invalidated', 'entries', 'delta']);

/**
 * Redacts route identifiers, query values and private selection data.
 * @param {string} page Application route name, not a URL.
 * @param {string=} section Optional fixed analysis/warehouse section.
 * @return {{page: string, route: string}} Safe route labels.
 */
export function routeLabel(page, section) {
  const known = Object.hasOwn(pages, page) ? page : 'unknown';
  const sub = sections[known]?.includes(section) ? section : null;
  return {page: sub ? `${known} / ${sub}` : known, route: (pages[known] || '/') + (sub && sub !== 'overview' ? `&section=${sub}` : '')};
}

/**
 * Retains a small recent history without limiting the lifetime counters.
 * @param {Array<*>} list History ordered newest last.
 * @param {*} item Sanitized metric to retain.
 * @param {number} limit Maximum retained entries.
 */
function remember(list, item, limit) {
  list.push(item);
  if (list.length > limit) list.shift();
}

/**
 * Creates the diagnostics model. The injected monotonic clock also supports deterministic unit tests.
 * @param {() => number=} clock Monotonic time in milliseconds relative to navigation start.
 * @return {!Object} Numeric counters, instrumentation hooks and snapshot reader.
 */
export function createMetrics(clock = () => performance.now()) {
  const model = {
    page: 'loading', route: '/', initialMs: null, routeMs: null, renderMs: null, renders: 0,
    api: {total: 0, pending: 0, failed: 0, slow: 0, cancelled: 0, headerMs: 0, serverMs: 0, serverCount: 0, transfers: 0, transferMs: 0},
    requests: [], errors: [], errorCount: 0, warningCount: 0,
    cache: {reused: 0, shared: 0, invalidated: 0, entries: 0, delta: 0, resourceCount: 0, zeroTransfer: 0},
  };
  let routeStarted = 0;
  let routePending = true;
  let routeEpoch = 0;

  /**
   * Publishes the requested route template without copying selection IDs.
   * @param {string} page Route enum.
   * @param {string=} section Fixed section name, if applicable.
   */
  function setRoute(page, section) {model.route = routeLabel(page, section).route;}

  /**
   * Starts a new route measurement without retaining its record ID.
   * @param {string} page Route enum.
   * @param {string=} section Fixed section name, if applicable.
   */
  function startRoute(page, section) {
    setRoute(page, section);
    routeStarted = clock(); routePending = true; routeEpoch++;
    model.routeMs = null;
  }

  /**
   * Times the actual synchronous route render and records route readiness on successful completion.
   * @param {string} page Safe application page enum.
   * @param {string=} section Optional fixed section name.
   * @return {(success: boolean) => void} Completion callback, including render failure.
   */
  function beginRender(page, section) {
    const started = clock();
    const epoch = routeEpoch;
    return success => {
      if (epoch !== routeEpoch) return;
      if (!success) return;
      const finished = clock();
      Object.assign(model, routeLabel(page, section));
      model.renderMs = Math.max(0, finished - started);
      model.renders++;
      if (routePending) {
        model.routeMs = Math.max(0, finished - routeStarted);
        routePending = false;
      }
      if (model.initialMs === null) model.initialMs = finished;
    };
  }

  /**
   * Accounts for each fetch from invocation through response headers or rejection.
   * @param {string} method Fixed HTTP verb or OTHER.
   * @param {string} endpoint Already redacted API route template.
   * @return {(status: number|null, serverMs: number|null, cancelled?: boolean) => void} Idempotent request completion callback.
   */
  function beginRequest(method, endpoint) {
    const started = clock();
    model.api.total++;
    model.api.pending++;
    const row = {method, endpoint, started, status: null, duration: null, serverMs: null, transferMs: null,
      pending: true, cancelled: false, failed: false, slow: false};
    remember(model.requests, row, 100);
    return (status, serverMs, cancelled = false) => {
      if (!row.pending) return;
      row.pending = false;
      const duration = Math.max(0, clock() - started);
      const failed = !cancelled && (status === null || status >= 400);
      const slow = !cancelled && Math.max(duration, row.transferMs ?? 0) >= SLOW_MS;
      model.api.pending--;
      if (failed) model.api.failed++;
      if (slow) model.api.slow++;
      if (cancelled) model.api.cancelled++;
      model.api.headerMs += duration;
      if (serverMs !== null) {model.api.serverMs += serverMs; model.api.serverCount++;}
      Object.assign(row, {status, duration, serverMs, cancelled, failed, slow});
    };
  }

  /**
   * Counts completed browser resource transfers and likely browser-cache reuse.
   * @param {string|null} endpoint Redacted API label, null for a non-API resource.
   * @param {number} duration Full transfer duration reported by Resource Timing.
   * @param {boolean} zeroTransfer True for a decoded resource with zero reported transfer bytes.
   * @param {number=} fetchStart Monotonic fetch start, only for fetch-initiated entries.
   */
  function resource(endpoint, duration, zeroTransfer, fetchStart) {
    if (endpoint) {
      model.api.transfers++;
      model.api.transferMs += duration;
      // A timing entry has no request ID. Associate only an unambiguous
      // nearby fetch with the same redacted route; otherwise report totals
      // without claiming a per-call transfer duration.
      if (Number.isFinite(fetchStart)) {
        const candidates = model.requests.filter(row => row.endpoint === endpoint && row.transferMs === null &&
          Math.abs(row.started - fetchStart) <= 10);
        if (candidates.length === 1) {
          const row = candidates[0];
          row.transferMs = duration;
          if (!row.pending && !row.cancelled && !row.slow && duration >= SLOW_MS) {
            row.slow = true;
            model.api.slow++;
          }
        }
      }
    } else {model.cache.resourceCount++; if (zeroTransfer) model.cache.zeroTransfer++;}
  }

  /**
   * Records only approved numeric cache events, not cache keys or payloads.
   * @param {string} kind Fixed cache counter name.
   * @param {number=} entries Current validated-response count, when available.
   */
  function cache(kind, entries) {
    if (!cacheKinds.has(kind)) return;
    if (kind !== 'entries') model.cache[kind]++;
    if (Number.isSafeInteger(entries) && entries >= 0) model.cache.entries = entries;
  }

  /**
   * Records a redacted diagnostic event. Arbitrary strings and error messages are not retained.
   * @param {string} event Fixed event category.
   * @param {string=} name Standard JavaScript error class, otherwise redacted.
   * @param {number=} line Source line, without filename or source text.
   */
  function error(event, name, line) {
    if (!events.has(event)) return;
    if (event === 'console.warn') model.warningCount++;
    else model.errorCount++;
    remember(model.errors, {event, name: errorKinds.has(name) ? name : null,
      line: Number.isSafeInteger(line) && line > 0 ? line : null, at: Math.max(0, clock())}, 50);
  }

  /**
   * Returns only the bounded metrics, never request/response bodies or DOM state.
   * @return {!Object} Independent diagnostic snapshot.
   */
  function snapshot() {return structuredClone(model);}
  return {setRoute, startRoute, beginRender, beginRequest, resource, cache, error, snapshot};
}
