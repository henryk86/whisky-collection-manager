/** Network and error collection installed only by the local development bootstrap. */
// Match fixed route templates rather than retaining the original URL. Never
// display a query string, fragment, account name, record ID or unknown path.
const templates = [
  'version', 'auth/session', 'auth/login', 'auth/logout', 'auth/password', 'auth/users', 'auth/config',
  'auth/users/:id/role', 'auth/users/:id/reset-password', 'auth/users/:id',
  'collection', 'collection/settings', 'collection/map', 'tags', 'suggest-number', 'settings', 'settings/saved-views',
  'bottlings', 'bottlings/:id', 'bottlings/:id/storage', 'bottlings/:id/tastings', 'bottlings/:id/tastings/:id',
  'bottles', 'bottles/lookup', 'bottles/:id', 'bottles/:id/photos', 'bottles/:id/photos/order', 'bottles/:id/photos/from-stage',
  'bottles/:id/photos/:id', 'bottles/:id/photos/:id/cutout', 'bottles/:id/photos/:id/adjustments',
  'bottles/:id/files', 'bottles/:id/files/:id', 'bottles/:id/files/:id/preview',
  'warehouse', 'warehouse/rooms', 'warehouse/rooms/export', 'warehouse/rooms/import', 'warehouse/rooms/import/preview',
  'warehouse/rooms/:id', 'warehouse/rooms/:id/furniture', 'warehouse/furniture/bulk', 'warehouse/furniture/bulk/delete',
  'warehouse/furniture/:id', 'warehouse/furniture/:id/photos', 'warehouse/furniture/:id/photos/order',
  'warehouse/furniture/:id/photos/:id', 'warehouse/furniture/:id/copy', 'warehouse/furniture/:id/shelves',
  'warehouse/shelves/:id', 'warehouse/shelves/:id/move', 'warehouse/shelves/:id/copy', 'warehouse/bottles/bulk', 'warehouse/bottles/:id',
  'distilleries', 'distilleries/:id', 'map/find-distillery', 'import/json', 'export/json', 'export/csv', 'export/zip',
  'import-image/stage', 'import-image/stage/:id', 'backups', 'backups/password', 'backups/import-zip', 'backups/import-zip/:id',
  'backups/import-zip/:id/unlock', 'backups/import-zip/:id/download', 'backups/import-zip/:id/apply',
  'backups/:id', 'backups/:id/run', 'backups/:id/check', 'backups/:id/test', 'backups/:id/snapshots', 'backups/:id/restore', 'backups/:id/prepare', 'backups/:id/files/:file',
  'tasting-flights', 'tasting-flights/:id', 'tasting-flights/:id/tastings', 'external-tastings', 'external-tastings/:id', 'external-tastings/:id/assign',
  'insurance/export/standard', 'insurance/export/all', 'insurance/export/:id',
].sort((a, b) => a.split(':').length - b.split(':').length).map(template => ({label: `/api/${template}`,
  pattern: new RegExp(`^/api/${template.replace(/:id|:file/g, '[^/]+')}$`)}));
const methods = new Set(['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'HEAD', 'OPTIONS']);

/**
 * Returns a known, redacted endpoint label or a generic label for unknown routes.
 * @param {string} pathname URL pathname without query or fragment.
 * @return {string} Fixed template, never the original pathname.
 */
export function apiLabel(pathname) {return templates.find(item => item.pattern.test(pathname))?.label || '/api/(other)';}

/**
 * Parses only our numeric Server-Timing metric; ignores all descriptions and other metrics.
 * @param {string|null} header Raw Server-Timing value, not retained.
 * @return {number|null} Server milliseconds until headers, if available.
 */
export function serverDuration(header) {
  const value = /^wcm;dur=(\d+(?:\.\d+)?)$/.exec(header || '')?.[1];
  return value && Number.isFinite(Number(value)) ? Number(value) : null;
}

/**
 * Installs local fetch instrumentation and bounded browser diagnostics. Fetch
 * is not cloned and response bodies are never read by the observer.
 * @param {!Object} metrics Diagnostic hooks provided by the tab-local model.
 * @param {Window=} browser Browser containing native fetch and console.
 */
export function installNetworkDiagnostics(metrics, browser = window) {
  const originalFetch = browser.fetch.bind(browser);
  const base = new URL(browser.document.baseURI);
  browser.fetch = (input, init) => {
    let endpoint;
    try {
      const url = new URL(input instanceof Request ? input.url : String(input), base);
      if (url.origin === base.origin && url.pathname.startsWith('/api/')) endpoint = apiLabel(url.pathname);
    } catch { /* Leave invalid input handling to native fetch. */ }
    if (!endpoint) return originalFetch(input, init);
    const verb = String(init?.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();
    const complete = metrics.beginRequest(methods.has(verb) ? verb : 'OTHER', endpoint);
    return originalFetch(input, init).then(response => {
      complete(response.status, serverDuration(response.headers.get('Server-Timing')));
      return response;
    }, error => {
      complete(null, null, error?.name === 'AbortError');
      throw error;
    });
  };
  // Only collect timing/transfer counters from same-origin entries. An API
  // transfer includes the body; fetch completion itself is time to headers.
  if (typeof PerformanceObserver === 'function') {
    try {
      const observer = new PerformanceObserver(list => {
        for (const raw of list.getEntries()) {
          const entry = /** @type {PerformanceResourceTiming} */ (raw);
          const url = new URL(entry.name);
          if (url.origin !== base.origin || url.pathname.startsWith('/__wcm_debug/')) continue;
          const endpoint = url.pathname.startsWith('/api/') ? apiLabel(url.pathname) : null;
          metrics.resource(endpoint, entry.duration, entry.transferSize === 0 && entry.decodedBodySize > 0,
            entry.initiatorType === 'fetch' ? entry.startTime : undefined);
        }
      });
      observer.observe({type: 'resource', buffered: true});
    } catch { /* Older browsers may not implement Resource Timing. */ }
  }
  browser.addEventListener('error', event => {
    if (event instanceof ErrorEvent) metrics.error('exception', event.error?.name, event.lineno);
    else metrics.error('resource');
  }, true);
  browser.addEventListener('unhandledrejection', event => metrics.error('rejection', event.reason?.name));
  // Console messages may contain passwords, tokens or user data. Preserve
  // normal developer-console behavior but retain only the event category.
  for (const level of ['warn', 'error']) {
    const original = console[level].bind(console);
    console[level] = (...args) => {metrics.error(`console.${level}`); return original(...args);};
  }
}
