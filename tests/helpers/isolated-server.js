/**
 * Entry point used only by integration tests. The OS binds an ephemeral port
 * atomically; unlike probing and releasing a "free" port, no other test
 * process can acquire this address before our server starts listening.
 *
 * Production startup and its explicit PORT configuration are not affected.
 */
import {collectionRoutes} from '../../server/routes/collection.js';
import {collectionFixtureRoutes} from './collection-fixtures.js';
import fs from 'node:fs';
import path from 'node:path';

// API-only fixtures avoid copying large model files into each temporary root.
// A dedicated startup test exercises the production eager-initialization path.
const developmentRequest = process.env.WCM_TEST_DEBUG_TOOLBAR === '1' ?
  (await import('../../scripts/dev-debug/server.js')).createDevelopmentRequest() : undefined;
collectionRoutes.push(...collectionFixtureRoutes);
const {createServer} = await import('../../server/app.js');
const server = createServer({
  developmentRequest,
  prepareAssets: process.env.WCM_TEST_PREPARE_ASSETS === '1',
  liveAssets: process.env.WCM_TEST_LIVE_ASSETS === '1',
});
// Opt-in network observation for the native cache regression test. A log
// created by the parent enables tracing without intercepting browser requests
// (Playwright routing would disable the actual HTTP cache).
const transferLog = path.join(process.env.WHISKY_DATA_DIR, 'test-build-transfers.ndjson');
server.prependListener('request', (req, res) => {
  if (req.method !== 'GET' || !/^\/build\/[0-9a-f]{64}\//.test(req.url) || !fs.existsSync(transferLog)) return;
  let bodyBytes = 0;
  let cacheControl = '';
  const writeHead = res.writeHead;
  res.writeHead = function(status, ...args) {
    const headers = args.find(arg => arg && typeof arg === 'object') || {};
    cacheControl = headers['Cache-Control'] || '';
    return writeHead.call(this, status, ...args);
  };
  // Count actual wire body chunks, including compressed/chunked responses.
  const write = res.write;
  const end = res.end;
  res.write = function(chunk, ...args) {
    bodyBytes += Buffer.byteLength(chunk, typeof args[0] === 'string' ? args[0] : undefined);
    return write.call(this, chunk, ...args);
  };
  res.end = function(chunk, ...args) {
    if (typeof chunk === 'string' || Buffer.isBuffer(chunk) || ArrayBuffer.isView(chunk)) {
      bodyBytes += Buffer.byteLength(chunk, typeof args[0] === 'string' ? args[0] : undefined);
    }
    return end.call(this, chunk, ...args);
  };
  res.once('finish', () => {
    fs.appendFileSync(transferLog, JSON.stringify({path: req.url, status: res.statusCode, bodyBytes, cacheControl}) + '\n');
  });
});
server.on('error', error => {
  console.error('Isolated test server failed:', error);
  process.exitCode = 1;
});
server.listen(0, '127.0.0.1', () => {
  const address = server.address();
  if (!address || typeof address === 'string' || !process.send) {
    console.error('Isolated test server requires an IPC channel and a TCP port.');
    server.close();
    process.exitCode = 1;
    return;
  }
  process.send({type: 'test-server-ready', port: address.port});
});

// Only the opt-in test child exposes memory diagnostics, never the HTTP server.
if (process.env.WCM_TEST_MEASURE_MEMORY === '1') process.on('message', message => {
  if (message?.type !== 'test-memory-sample') return;
  global.gc?.();
  process.send({type: 'test-memory-sample', memory: process.memoryUsage()});
});
