/**
 * Consistent JSON responses and downloadable files.
 *
 * @param {!Object} res Outgoing HTTP response.
 * @param {*} status HTTP or entity status used for validation.
 * @param {!Object} data Input data for the operation.
 * @param {string=} type Response media type; determines whether the body is JSON-encoded.
 * @param {!Object=} extraHeaders Additional response headers, merged with the defaults.
 */
export function send(
  res,
  status,
  data,
  type = 'application/json; charset=utf-8',
  extraHeaders = {}
) {
  res.writeHead(status, {
    'Content-Type': type,
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(type.startsWith('application/json') ? JSON.stringify(data) : data);
}

/**
 * Sets download headers for a response attachment.
 *
 * @param {!Object} response Outgoing response.
 * @param {!Object} options2 Destructured options for this operation.
 * @param {!Object=} options3 Destructured options for this operation.
 */
export function attachment(response, {filename, type, bytes},
  {inline = false} = {}) {
  // HTTP response headers must stay ASCII; the RFC 5987 name preserves umlauts.
  const fallback = filename.replace(/[^\x20-\x7e]/g, '_').replace(/[\\";\r\n]/g, '_');
  const disposition = `${inline ? 'inline' : 'attachment'}; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
  response.writeHead(200, {
    'Content-Type': type,
    'Content-Disposition': disposition,
    'Content-Length': Buffer.byteLength(bytes),
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store',
  });
  response.end(bytes);
}

/**
 * Stream large backups without reading the whole archive into Pi memory.
 *
 * @param {!Object} response Outgoing response.
 * @param {{filename: string, type: string, path: string, cleanup?: boolean, expectedSize?: number}} options2 File descriptor and optional previously verified byte length.
 * @return {Promise<void>} Completed transfer or stream failure.
 */
export async function fileAttachment(response, {filename, type, path: file,
  cleanup = false, expectedSize = undefined}) {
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
    const fallback = filename.replace(/[^\x20-\x7e]/g, '_').replace(/[\\";\r\n]/g, '_');
    response.writeHead(200, {
      'Content-Type': type,
      'Content-Disposition': `attachment; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
      'Content-Length': size,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store, no-transform',
      'X-Accel-Buffering': 'no',
    });
    const source = handle.createReadStream(size > 0 ? {start: 0, end: size - 1} : {start: 0});
    await pipeline(source, async function* (chunks) {
      let transferred = 0;
      for await (const chunk of chunks) {
        transferred += chunk.length;
        if (transferred > size) throw Object.assign(new Error('Download source grew during transfer'), {code: 'ERR_FILE_LENGTH_MISMATCH'});
        yield chunk;
      }
      if (transferred !== size) throw Object.assign(new Error(`Incomplete download source: ${transferred} of ${size} bytes`), {code: 'ERR_FILE_LENGTH_MISMATCH'});
    }, response);
  } finally {
    await handle.close();
    if (cleanup) fs.rmSync(file, {force: true});
  }
}
