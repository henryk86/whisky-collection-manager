import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// Keep the full URL on the request object for cache measurements. Normalize
// only for grouping and reporting, not for de-duplicating network requests.
export function resourcePath(url) {
  return new URL(url).pathname.replace(/^\/build\/[0-9a-f]{64}\/(?:public\/)?/, '/');
}

function category(path) {
  if (/\.(?:m?js)$/.test(path)) return 'js';
  if (path.startsWith('/templates/')) return 'templates';
  if (path.startsWith('/locales/')) return 'locales';
  if (path.endsWith('.css')) return 'css';
  if (path.startsWith('/api/')) return 'api';
  if (/\.(?:wasm|onnx)$/.test(path)) return 'models';
  return null;
}

// Measure actual response bodies in both the HTTP browser and the local DOM
// bridge. These are decoded payload bytes, NOT necessarily wire bytes.
export function observePayloads(page) {
  const requests = [];
  page.on('request', request => {
    const group = category(resourcePath(request.url()));
    if (group && request.method() === 'GET') requests.push({request, group});
  });
  return async ({includeApi = true} = {}) => {
    const snapshot = requests.filter(({group}) => includeApi || group !== 'api');
    const totals = {js: 0, templates: 0, locales: 0, css: 0, api: 0, models: 0};
    await Promise.all(snapshot.map(async ({request, group}) => {
      const response = await request.response();
      assert.ok(response, `No response for ${request.url()}`);
      assert.equal(response.status(), 200, request.url());
      const bytes = (await response.body()).byteLength;
      totals[group] += bytes;
    }));
    return totals;
  };
}

// A fresh HTTP page has its own Resource Timing buffer. Use browser-provided
// transfer sizes rather than assuming a request event means a network fetch.
export async function versionedTransfers(page) {
  const entries = (await page.evaluate(() => performance.getEntriesByType('resource').filter(entry =>
    new URL(entry.name).origin === location.origin && /^\/build\/[0-9a-f]{64}\//.test(new URL(entry.name).pathname)
  ).map(entry => ({url: entry.name, transfer: entry.transferSize, decoded: entry.decodedBodySize})))).filter(entry => category(resourcePath(entry.url)));
  assert.ok(entries.some(entry => resourcePath(entry.url) === '/app.js' && entry.decoded > 0), 'Missing app.js Resource Timing entry');
  assert.ok(entries.some(entry => resourcePath(entry.url).startsWith('/templates/') && entry.decoded > 0), 'Missing template Resource Timing entries');
  return {
    entries,
    transfer: entries.reduce((sum, entry) => sum + entry.transfer, 0),
    decoded: entries.reduce((sum, entry) => sum + entry.decoded, 0),
  };
}


// Observe finished HTTP responses at the isolated server rather than relying
// on Resource Timing entries for memory/disk cache hits. The server sees all
// actual transfers, even when WebKit omits entries for reused resources.
export function observeBuildTransfers(directory) {
  const file = path.join(directory, 'test-build-transfers.ndjson');
  fs.writeFileSync(file, '');
  let cursor = 0;
  return () => {
    const all = fs.readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map(line => JSON.parse(line));
    const responses = all.slice(cursor);
    cursor = all.length;
    for (const response of responses) {
      assert.ok([200, 304].includes(response.status), `Unexpected build response ${response.status}: ${response.path}`);
      assert.ok(Number.isInteger(response.bodyBytes) && (response.status === 200 ? response.bodyBytes > 0 : response.bodyBytes === 0), `Missing response length: ${response.path}`);
      assert.match(response.cacheControl, /immutable/, response.path);
    }
    return {responses, bodyBytes: responses.reduce((sum, response) => sum + response.bodyBytes, 0)};
  };
}

// CPU timings are diagnostics only: absolute durations depend on runner load,
// engine, and hardware. CDP provides actual script time on Chromium.
export async function startCpuMeasurement(page, engine) {
  if (engine !== 'chromium') return async () => ({scriptMs: null, taskMs: null});
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  const before = new Map((await cdp.send('Performance.getMetrics')).metrics.map(({name, value}) => [name, value]));
  return async () => {
    try {
      const after = new Map((await cdp.send('Performance.getMetrics')).metrics.map(({name, value}) => [name, value]));
      const duration = name => Math.round(((after.get(name) || 0) - (before.get(name) || 0)) * 1000);
      return {scriptMs: duration('ScriptDuration'), taskMs: duration('TaskDuration')};
    } finally {await cdp.detach();}
  };
}
