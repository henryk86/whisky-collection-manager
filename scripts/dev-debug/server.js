/** Development-only HTTP middleware; this directory is outside public/ and Docker. */
import fs from 'node:fs';

const prefix = '/__wcm_debug/';
const assets = new Map([
  ['bootstrap.js', 'text/javascript; charset=utf-8'],
  ['metrics.js', 'text/javascript; charset=utf-8'],
  ['network.js', 'text/javascript; charset=utf-8'],
  ['panels.js', 'text/javascript; charset=utf-8'],
  ['toolbar.js', 'text/javascript; charset=utf-8'],
  ['toolbar.css', 'text/css; charset=utf-8'],
]);
const loopback = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const hosts = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * Rejects non-local peers, forwarded traffic and cross-origin browser requests.
 * Host alone is insufficient: use the actual socket peer, never forwarded IPs.
 * @param {import('node:http').IncomingMessage} request Incoming HTTP request.
 * @param {URL} url URL parsed by the central host-validated request handler.
 * @return {boolean} Whether local developer diagnostics may be exposed.
 */
export function allowsDevelopmentRequest(request, url) {
  if (!loopback.has(request.socket.remoteAddress) || !hosts.has(url.hostname)) return false;
  let host;
  try {host = new URL(`http://${request.headers.host}`);} catch {return false;}
  if (!hosts.has(host.hostname) || host.host !== url.host) return false;
  if (Object.keys(request.headers).some(name => /^(?:forwarded|x-forwarded(?:-|$)|x-real-ip|via$)/i.test(name))) return false;
  const site = request.headers['sec-fetch-site'];
  if (site && site !== 'same-origin' && site !== 'none') return false;
  const origin = request.headers.origin;
  const scheme = Reflect.get(request.socket, 'encrypted') ? 'https:' : 'http:';
  return !origin || origin === new URL(`${scheme}//${url.host}`).origin;
}

/**
 * Measures elapsed server processing until response headers are committed.
 * This does not claim to measure the duration of a streamed response body.
 * @param {import('node:http').ServerResponse} response HTTP response to instrument.
 */
function measureResponse(response) {
  const started = performance.now();
  const original = response.writeHead;
  response.writeHead = function(status, ...args) {
    if (!this.headersSent) this.setHeader('Server-Timing', `wcm;dur=${Math.max(0, performance.now() - started).toFixed(2)}`);
    return Reflect.apply(original, this, [status, ...args]);
  };
}

/**
 * Replaces the app module entry with a local-only bootstrap, keeping CSP intact.
 * @param {string} html Original live index document.
 * @return {string} HTML with the dev-only stylesheet and bootstrap module.
 */
function transformIndex(html) {
  return html.replace('<script type="module" src="/app.js"></script>',
    '<link rel="stylesheet" href="/__wcm_debug/toolbar.css"><script type="module" src="/__wcm_debug/bootstrap.js"></script>');
}

/**
 * Serves the fixed diagnostic allowlist; never accepts a filesystem path from a request.
 * @param {import('node:http').ServerResponse} response HTTP response.
 * @param {number} status HTTP status.
 * @param {string} type Response media type.
 * @param {string|Buffer} body Public development-only content.
 */
function sendDebug(response, status, type, body) {
  response.writeHead(status, {'Content-Type': type, 'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff', 'Cross-Origin-Resource-Policy': 'same-origin', 'Referrer-Policy': 'no-referrer'});
  response.end(body);
}

/**
 * Creates the optional request hook. It exposes only numeric process metrics
 * and version labels, never request content, environment variables or sessions.
 * @return {(request: import('node:http').IncomingMessage, response: import('node:http').ServerResponse, url: URL) => {handled?: boolean, transformIndex?: (html: string) => string}|undefined} Dev middleware result.
 */
export function createDevelopmentRequest() {
  if (process.env.NODE_ENV === 'production' || process.env.WCM_DEBUG_TOOLBAR !== 'true') throw new Error('Debug toolbar is not enabled.');
  const version = JSON.parse(fs.readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).version;
  return (request, response, url) => {
    const allowed = allowsDevelopmentRequest(request, url);
    if (url.pathname.startsWith(prefix)) {
      const name = url.pathname.slice(prefix.length);
      if (!allowed || request.method !== 'GET' || url.search || (name !== 'info' && !assets.has(name))) {
        sendDebug(response, 404, 'text/plain; charset=utf-8', 'Not found');
      } else if (name === 'info') {
        const {rss, heapUsed, heapTotal, external} = process.memoryUsage();
        sendDebug(response, 200, 'application/json; charset=utf-8', JSON.stringify({version, node: process.version,
          mode: 'development', storage: 'json', memory: {rss, heapUsed, heapTotal, external}}));
      } else {
        sendDebug(response, 200, assets.get(name), fs.readFileSync(new URL(name, import.meta.url)));
      }
      return {handled: true};
    }
    if (!allowed) return;
    if (url.pathname.startsWith('/api/')) measureResponse(response);
    return {transformIndex};
  };
}
