import {fail} from '../domain/errors.js';
import {ALLOWED_HOSTS} from '../config.js';

/** Chrome/Edge extension origins are limited to the image-staging API. */
const EXTENSION_ORIGIN = /^chrome-extension:\/\/([a-p]{32})$/;

/**
 * Checks whether an extension origin is allowed for the request.
 *
 * @param {*} origin Origin header presented by the browser extension.
 * @param {string=} configuredIds Comma-separated extension IDs; an empty list allows any valid extension ID.
 * @return {*} Value, or false when the operation cannot proceed.
 */
export function allowedExtensionOrigin(origin, configuredIds = process.env.EXTENSION_IDS || '') {
  const match = EXTENSION_ORIGIN.exec(origin);
  if (!match) return false;
  const allowed = configuredIds.split(',').map(id => id.trim()).filter(Boolean);
  return allowed.length === 0 || allowed.includes(match[1]);
}

/**
 * Reject cross-origin mutations even when the request is CORS-simple.
 *
 * @param {!Object} request Incoming request.
 * @param {URL} url Request URL verified against the actual Host and transport.
 * @param {!Object=} options3 Destructured options for this operation.
 */
export function requireSameOriginMutation(request, url, {extensionStage =
  false} = {}) {
  const method = request.method;
  if (!url.pathname.startsWith('/api/') || method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return;
  const origin = request.headers.origin;
  if (extensionStage && origin && allowedExtensionOrigin(origin)) return;
  const fetchSite = request.headers['sec-fetch-site'];
  if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none') {
    throw fail(
      'Schreibzugriff von fremder Webseite nicht erlaubt',
      403,
      "api.errors.writeAccessFromAnotherWebsiteIsNotAllowed"
    );
  }
  if (origin) {
    let supplied;
    try {supplied = new URL(origin);} catch {
      throw fail('Ungültiger Origin-Header', 403, "api.errors.invalidOriginHeader");
    }
    if (supplied.origin !== url.origin) {
      throw fail(
        'Schreibzugriff von fremder Webseite nicht erlaubt',
        403,
        "api.errors.writeAccessFromAnotherWebsiteIsNotAllowed"
      );
    }
  }
}

/**
 * Host validation prevents DNS rebinding of this intentionally unauthenticated
 * LAN app.
 */
const warnedHosts = new Set();
const MAX_HOST_WARNINGS = 20;
let warnedHostLimit = false;
const HOST_REJECTION_MESSAGE =
  'Nicht erlaubter Host. Adresse in ALLOWED_HOSTS oder CERT_DNS_NAMES/CERT_IP_ADDRESSES eintragen.';

/**
 * Transforms the reject host text with the required substitutions.
 *
 * @param {*} raw Original Host header, used for diagnostics if hostname parsing failed.
 * @param {*=} hostname Parsed hostname rejected by the host allowlist.
 */
function rejectHost(raw, hostname) {
  // Log once per rejected hostname, with a hard limit to prevent noisy requests
  // from flooding logs or growing an unbounded diagnostic cache.
  const label = String(hostname || raw || '(fehlend)').replace(/[\r\n\x00-\x1f\x7f]/g, '?').slice(0, 120);
  if (!warnedHosts.has(label)) {
    if (warnedHosts.size < MAX_HOST_WARNINGS) {
      warnedHosts.add(label);
      console.warn(
        `Abgelehnter HTTP-Host: ${label}. Erlaubte Adressen in ALLOWED_HOSTS oder CERT_DNS_NAMES/CERT_IP_ADDRESSES eintragen.`);
    } else if (!warnedHostLimit) {
      warnedHostLimit = true;
      console.warn(
        'Weitere abgelehnte Hosts werden nicht mehr einzeln protokolliert (Limit: 20). ALLOWED_HOSTS und CERT_DNS_NAMES/CERT_IP_ADDRESSES pruefen.');
    }
  }
  throw fail(
    HOST_REJECTION_MESSAGE,
    421,
    "api.errors.hostNotAllowedAddTheAddressToALLOWEDHOSTSOrCERTDNSNAMESCERTIPADDRESSES"
  );
}

/**
 * Validates the single Host header and resolves the request target against
 * that authority and the actual transport. An absolute or network-path target
 * must not replace the authority used by the Origin check.
 *
 * @param {import('node:http').IncomingMessage} request Incoming request.
 * @return {URL} Request URL with the verified origin, including the port.
 * @throws {import('../domain/errors.js').HttpError} For an invalid host or request target.
 */
export function requireAllowedHost(request) {
  const raw = request.headers.host || '';
  if (!/^(?:\[[a-f0-9:.]+\]|[a-z0-9.-]+)(?::\d{1,5})?$/i.test(raw) ||
    (request.headersDistinct?.host && request.headersDistinct.host.length !== 1)) rejectHost(raw);
  const scheme = 'encrypted' in request.socket && request.socket.encrypted ? 'https:' : 'http:';
  let base;
  try {
    base = new URL(`${scheme}//${raw}`);
  } catch {rejectHost(raw);}
  const hostname = base.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!ALLOWED_HOSTS.has(hostname)) rejectHost(raw, hostname);
  let url;
  try {
    url = new URL(request.url, base);
  } catch {throw fail('Invalid request target', 400, 'api.errors.invalidPath');}
  if (url.protocol !== base.protocol || url.origin !== base.origin || url.username || url.password) rejectHost(raw, url.hostname);
  return url;
}
