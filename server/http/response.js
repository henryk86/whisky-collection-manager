import {prepareCompression, sendContent} from './compression.js';

/**
 * Encodes a safe HTTP disposition with an ASCII fallback and the UTF-8 name.
 * @param {string} filename Suggested download name.
 * @param {boolean=} inline Whether to display the response inline.
 * @return {string} Content-Disposition header value.
 */
export function attachmentDisposition(filename, inline = false) {
  // HTTP response headers must stay ASCII; the RFC 5987 name preserves umlauts.
  const fallback = filename.replace(/[^\x20-\x7e]/g, '_').replace(/[\\";\r\n]/g, '_');
  return `${inline ? 'inline' : 'attachment'}; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}


/**
 * Consistent JSON responses and downloadable files.
 *
 * @param {!Object} res Outgoing HTTP response.
 * @param {*} status HTTP or entity status used for validation.
 * @param {!Object} data Input data for the operation.
 * @param {string=} type Response media type; determines whether the body is JSON-encoded.
 * @param {!Object=} extraHeaders Additional response headers, merged with the defaults.
 * @param {import('node:http').IncomingMessage=} request Opt-in request for compression of successful read-only responses.
 * @return {void|Promise<void>} Streaming completion when compression is enabled.
 */
export function send(
  res,
  status,
  data,
  type = 'application/json; charset=utf-8',
  extraHeaders = {},
  request = undefined
) {
  const headers = {
    'Content-Type': type,
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  };
  const body = type.startsWith('application/json') ? JSON.stringify(data) : data;
  if (request && status === 200 && (typeof body === 'string' || Buffer.isBuffer(body))) {
    const coding = prepareCompression(request, res, headers, Buffer.byteLength(body));
    return sendContent(res, headers, body, coding);
  }
  res.writeHead(status, headers);
  res.end(body);
}

/**
 * Sets download headers for a response attachment.
 *
 * @param {!Object} response Outgoing response.
 * @param {!Object} options2 Destructured options for this operation.
 * @param {{inline?: boolean, request?: import('node:http').IncomingMessage}=} options3 Inline disposition or explicitly opted-in compressible download.
 * @return {void|Promise<void>} Streaming completion for negotiated downloads.
 */
export function attachment(response, {filename, type, bytes},
  {inline = false, request} = {}) {
  const disposition = attachmentDisposition(filename, inline);
  const headers = {
    'Content-Type': type,
    'Content-Disposition': disposition,
    'Content-Length': Buffer.byteLength(bytes),
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store',
  };
  if (request) {
    const coding = prepareCompression(request, response, headers, Buffer.byteLength(bytes));
    return sendContent(response, headers, bytes, coding);
  }
  response.writeHead(200, headers);
  response.end(bytes);
}

/**
 * Resolves a single HTTP byte range. Multiple, malformed or unsatisfiable ranges are rejected.
 * @param {string|undefined} header Range header.
 * @param {number} size Verified file size in bytes.
 * @return {{start: number, end: number}|false|null} Inclusive range, invalid range, or no range.
 */
export function resolveByteRange(header, size) {
  if (header === undefined) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(header);
  if (!match || (!match[1] && !match[2]) || size <= 0) return false;
  const first = Number(match[1]), last = Number(match[2]);
  if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last)) return false;
  if (!match[1]) return last > 0 ? {start: Math.max(0, size - last), end: size - 1} : false;
  const end = match[2] ? Math.min(last, size - 1) : size - 1;
  return first < size && first <= end ? {start: first, end} : false;
}

/**
 * Stream large backups without reading the whole archive into Pi memory.
 *
 * @param {!Object} response Outgoing response.
 * @param {{filename: string, type: string, path: string, cleanup?: boolean, expectedSize?: number, range?: {start: number, end: number}, etag?: string}} options2 File descriptor and optional previously verified byte length.
 * @return {Promise<void>} Completed transfer or stream failure.
 */
export async function fileAttachment(response, {filename, type, path: file,
  cleanup = false, expectedSize = undefined, range = undefined, etag = undefined}) {
  const fs = await import('node:fs');
  const {pipeline} = await import('node:stream/promises');
  // Measure and stream the same open file, not two independent path lookups.
  const handle = await fs.promises.open(file, 'r');
  try {
    const stat = await handle.stat();
    const size = stat.size;
    if (!stat.isFile() || (expectedSize !== undefined && size !== expectedSize)) {
      throw Object.assign(new Error('Download source differs from the prepared file'), {code: 'ERR_FILE_LENGTH_MISMATCH'});
    }
    const start = range?.start ?? 0, end = range?.end ?? size - 1;
    if (range && (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end < start || end >= size)) throw Error('Invalid download byte range');
    const length = end - start + 1;
    response.writeHead(range ? 206 : 200, {
      'Content-Type': type,
      'Content-Disposition': attachmentDisposition(filename),
      'Content-Length': length,
      ...(etag ? {'ETag': etag, 'Accept-Ranges': 'bytes'} : {}),
      ...(range ? {'Content-Range': `bytes ${start}-${end}/${size}`} : {}),
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store, no-transform',
      'X-Accel-Buffering': 'no',
    });
    const source = handle.createReadStream(size > 0 ? {start, end} : {start: 0});
    await pipeline(source, async function* (chunks) {
      let transferred = 0;
      for await (const chunk of chunks) {
        transferred += chunk.length;
        if (transferred > length) throw Object.assign(new Error('Download source grew during transfer'), {code: 'ERR_FILE_LENGTH_MISMATCH'});
        yield chunk;
      }
      if (transferred !== length) throw Object.assign(new Error(`Incomplete download source: ${transferred} of ${length} bytes`), {code: 'ERR_FILE_LENGTH_MISMATCH'});
    }, response);
  } finally {
    await handle.close();
    if (cleanup) fs.rmSync(file, {force: true});
  }
}
