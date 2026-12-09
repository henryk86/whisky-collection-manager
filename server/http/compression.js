import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {constants, createBrotliCompress, createGzip} from 'node:zlib';
import {HTTP_COMPRESSION_ENABLED} from '../config.js';

const minimumBytes = 1024;
const textTypes = /^(?:text\/[^;\s]+|application\/(?:json|manifest\+json|javascript)|image\/svg\+xml)(?:\s*;|$)/i;
/** @typedef {'br'|'gzip'} ContentCoding */
/** @typedef {Record<string, string|number>} ContentHeaders */

/**
 * Selects a supported coding, respecting explicit exclusions, wildcard weights
 * and an explicitly preferred identity representation. Missing or unsupported
 * headers retain the unencoded representation.
 * @param {string|undefined} header Accept-Encoding field value.
 * @return {ContentCoding|null} Selected coding or identity.
 */
export function selectContentCoding(header) {
  if (!header) return null;
  /** @type {Map<string, number>} */
  const weights = new Map();
  for (const item of header.split(',')) {
    const [name, ...parameters] = item.trim().toLowerCase().split(';');
    const coding = name.trim();
    if (!coding) continue;
    const quality = parameters.length === 0 ? 1 :
      parameters.length === 1 && /^\s*q\s*=\s*(?:0(?:\.\d{0,3})?|1(?:\.0{0,3})?)\s*$/.test(parameters[0]) ?
        Number(parameters[0].split('=')[1]) : 0;
    // Do not let a duplicate entry override an explicit rejection.
    weights.set(coding, Math.min(weights.get(coding) ?? 1, quality));
  }
  const br = weights.get('br') ?? weights.get('*') ?? 0;
  const gzip = weights.get('gzip') ?? weights.get('*') ?? 0;
  if (Math.max(br, gzip) === 0 || (weights.get('identity') ?? 0) > Math.max(br, gzip)) return null;
  return br >= gzip ? 'br' : 'gzip';
}

/**
 * Prepares negotiation headers before conditional validation or streaming.
 * Only callers that serve public assets or explicitly opted-in read-only
 * responses use this helper; authentication and token routes do not.
 * @param {import('node:http').IncomingMessage} req Incoming request.
 * @param {import('node:http').ServerResponse} res Outgoing response.
 * @param {ContentHeaders} headers Canonical response headers, updated in place.
 * @param {number} size Unencoded body size in bytes.
 * @return {ContentCoding|null} Selected coding or identity.
 */
export function prepareCompression(req, res, headers, size) {
  if (!textTypes.test(String(headers['Content-Type'] || ''))) return null;
  const vary = [res.getHeader('Vary'), headers.Vary].filter(Boolean).join(',');
  const fields = vary.split(',').map(value => value.trim()).filter(Boolean);
  if (!fields.includes('*') && !fields.some(value => value.toLowerCase() === 'accept-encoding')) fields.push('Accept-Encoding');
  headers.Vary = [...new Set(fields)].join(', ');
  if (!HTTP_COMPRESSION_ENABLED || size < minimumBytes || req.method !== 'GET' ||
    req.headers.range !== undefined || req.headers['if-range'] !== undefined ||
    headers['Content-Encoding'] || res.hasHeader('Content-Encoding') ||
    headers['Content-Range'] || res.hasHeader('Content-Range') ||
    /(?:^|,)\s*no-transform\s*(?:,|$)/i.test(String(headers['Cache-Control'] || res.getHeader('Cache-Control') || ''))) return null;
  const coding = selectContentCoding(req.headers['accept-encoding']);
  if (coding && typeof headers.ETag === 'string' && !headers.ETag.startsWith('W/')) {
    // The source hash is not a strong validator of compressed wire bytes.
    // Distinguish encoded immutable assets without changing store revisions.
    headers.ETag = `W/"${headers.ETag.slice(1, -1)}-${coding}"`;
  }
  return coding;
}

/**
 * Sends a successful body using asynchronous, backpressure-aware compression.
 * Files are never read into a whole-file buffer; disconnects destroy the pipeline.
 * @param {import('node:http').ServerResponse} res Outgoing response.
 * @param {ContentHeaders} headers Prepared response headers.
 * @param {string|Buffer|Readable} body Serialized data or source stream.
 * @param {ContentCoding|null} coding Negotiated coding.
 * @return {Promise<void>} Completion of the response or stream failure.
 */
export async function sendContent(res, headers, body, coding) {
  if (!coding) {
    res.writeHead(200, headers);
    if (body instanceof Readable) await pipeline(body, res);
    else res.end(body);
    return;
  }
  const compressor = coding === 'br' ? createBrotliCompress({params: {[constants.BROTLI_PARAM_QUALITY]: 3}}) : createGzip({level: 4});
  delete headers['Content-Length'];
  res.removeHeader('Content-Length');
  res.writeHead(200, {...headers, 'Content-Encoding': coding});
  await pipeline(body instanceof Readable ? body : Readable.from([body]), compressor, res);
}
