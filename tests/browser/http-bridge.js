import {createRouteLifecycle} from './route-lifecycle.js';

/**
 * Installs one forwarding handler per isolated browser context. Page-level
 * test overrides always take precedence, regardless of when open() is called.
 * In ordinary CI this bridge is not installed unless a test explicitly asks
 * for locale overrides, so the real HTTP cache and navigation stay intact.
 */
export async function installHttpBridge(context, base, fetchResponse = fetch) {
  let localeOverrides = {};
  const lifecycle = createRouteLifecycle(async (request, signal) => {
    const pathname = new URL(request.url()).pathname.replace(/^\/build\/[0-9a-f]{64}\/public\//, '/');
    if (Object.hasOwn(localeOverrides, pathname)) {
      return {
        status: 200, contentType: 'application/json',
        headers: {'Access-Control-Allow-Origin': '*'},
        body: JSON.stringify(localeOverrides[pathname]),
      };
    }
    const requestHeaders = request.headers();
    // Forward binary report uploads without converting their bytes to UTF-8.
    const postData = request.postDataBuffer();
    const response = await fetchResponse(request.url(), {
      method: request.method(),
      headers: {
        ...(postData ? {'Content-Type': requestHeaders['content-type'] || 'application/json'} : {}),
        ...(requestHeaders['x-wcm-state-delta'] === '1' ? {'X-WCM-State-Delta': '1'} : {}),
        ...(requestHeaders['if-none-match'] ? {'If-None-Match': requestHeaders['if-none-match']} : {}),
        ...(requestHeaders['if-match'] ? {'If-Match': requestHeaders['if-match']} : {}),
        ...(requestHeaders['x-wcm-capture'] ? {'X-WCM-Capture': requestHeaders['x-wcm-capture']} : {}),
        ...Object.fromEntries(['x-wcm-collection-etag', 'x-wcm-warehouse-etag', 'x-wcm-insurance-timestamp', 'x-wcm-insurance-language'].filter(name => Object.hasOwn(requestHeaders, name)).map(name => [name, requestHeaders[name]])),
      },
      body: postData || undefined,
      signal,
    });
    return {
      status: response.status,
      headers: {
        'Content-Type': response.headers.get('content-type') || 'text/plain',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Expose-Headers': 'ETag, X-WCM-Store-ETag, X-WCM-Collection-Revision, X-WCM-Warehouse-Revision, Server-Timing',
        ...Object.fromEntries(['x-wcm-collection-revision', 'x-wcm-warehouse-revision', 'server-timing'].filter(name => response.headers.has(name)).map(name => [name, response.headers.get(name)])),
        ...(response.headers.get('etag') ? {'ETag': response.headers.get('etag')} : {}),
        ...(response.headers.get('x-wcm-store-etag') ? {'X-WCM-Store-ETag': response.headers.get('x-wcm-store-etag')} : {}),
      },
      body: Buffer.from(await response.arrayBuffer()),
    };
  });
  await context.route(url => url.origin === base, lifecycle.handle);
  return {
    ...lifecycle,
    setLocaleOverrides(overrides = {}) {localeOverrides = overrides;},
  };
}
