import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {brotliDecompressSync, gunzipSync} from 'node:zlib';
import {startTestServer, requestJson} from '../helpers/server.js';

// Native HTTP does not transparently decompress as fetch does. Compare actual
// transmitted bytes and headers, then verify the decoded body byte-for-byte.
function rawGet(base, path, headers = {}) {
  return new Promise((resolve, reject) => {
    const request = http.get(base + path, {headers}, response => {
      const chunks = [];
      response.on('data', chunk => chunks.push(chunk));
      response.on('error', reject);
      response.on('end', () => resolve({status: response.statusCode, headers: response.headers, bytes: Buffer.concat(chunks)}));
    });
    request.on('error', reject);
  });
}

function decoded(response) {
  return response.headers['content-encoding'] === 'br' ? brotliDecompressSync(response.bytes) : gunzipSync(response.bytes);
}

async function checkVariants(base, path) {
  const identity = await rawGet(base, path);
  assert.equal(identity.status, 200);
  assert.equal(identity.headers['content-encoding'], undefined);
  assert.match(identity.headers.vary, /Accept-Encoding/i);
  for (const coding of ['br', 'gzip']) {
    const encoded = await rawGet(base, path, {'Accept-Encoding': coding});
    assert.equal(encoded.status, 200);
    assert.equal(encoded.headers['content-encoding'], coding);
    assert.equal(encoded.headers['content-length'], undefined);
    assert.match(encoded.headers.vary, /Accept-Encoding/i);
    assert.deepEqual(decoded(encoded), identity.bytes);
    assert.ok(encoded.bytes.length < identity.bytes.length);
  }
  return identity;
}

test('collection and CSV negotiate wire compression without changing revisions or exported data', async t => {
  const ctx = await startTestServer();
  t.after(() => ctx.stop());
  const created = await requestJson(ctx.base, '/api/bottlings', 'POST', {name: 'Compression fixture', firstBottle: {inventoryNumber: '000101', comment: 'Whisky ÄÖÜ '.repeat(400)}});
  assert.equal(created.status, 201);
  const identity = await checkVariants(ctx.base, '/api/collection');
  const br = await rawGet(ctx.base, '/api/collection', {'Accept-Encoding': 'br'});
  assert.equal(br.headers.etag, identity.headers.etag);
  assert.equal(br.headers['x-wcm-collection-revision'], identity.headers['x-wcm-collection-revision']);
  for (const encoding of ['br', 'gzip', 'identity']) {
    const cached = await rawGet(ctx.base, '/api/collection', {'Accept-Encoding': encoding, 'If-None-Match': identity.headers.etag});
    assert.equal(cached.status, 304);
    assert.equal(cached.bytes.length, 0);
    assert.equal(cached.headers['content-encoding'], undefined);
    assert.equal(cached.headers.etag, identity.headers.etag);
    assert.equal(cached.headers['x-wcm-collection-revision'], identity.headers['x-wcm-collection-revision']);
    assert.match(cached.headers.vary, /Accept-Encoding/i);
  }
  const csv = await checkVariants(ctx.base, '/api/export/csv');
  const encoded = await rawGet(ctx.base, '/api/export/csv', {'Accept-Encoding': 'gzip'});
  assert.equal(encoded.headers['content-disposition'], csv.headers['content-disposition']);
  for (const path of ['/api/version', '/api/auth/session', '/api/export/xlsx', '/apple-touch-icon.png', '/api/not-found']) {
    const response = await rawGet(ctx.base, path, {'Accept-Encoding': 'br, gzip'});
    assert.equal(response.status, path === '/api/not-found' ? 404 : 200);
    assert.equal(response.headers['content-encoding'], undefined, path);
  }
  const range = await rawGet(ctx.base, '/api/export/csv', {'Accept-Encoding': 'br', Range: 'bytes=1-'});
  assert.equal(range.headers['content-encoding'], undefined);
  assert.equal(Number(range.headers['content-length']), csv.bytes.length);
  assert.deepEqual(range.bytes, csv.bytes);
});

test('build and live assets retain cache policies, CSP and correct conditional validators', async t => {
  const ctx = await startTestServer();
  t.after(() => ctx.stop());
  const index = await checkVariants(ctx.base, '/');
  const entry = index.bytes.toString().match(/src="(\/build\/[0-9a-f]{64}\/public\/app\.js)"/)[1];
  const script = await checkVariants(ctx.base, entry);
  const transferLog = path.join(ctx.dir, 'test-build-transfers.ndjson');
  fs.writeFileSync(transferLog, '');
  const br = await rawGet(ctx.base, entry, {'Accept-Encoding': 'br'});
  // The client's end event may precede the server's finish notification.
  const deadline = Date.now() + 2000;
  while (!fs.statSync(transferLog).size && Date.now() < deadline) await delay(10);
  const transfer = JSON.parse(fs.readFileSync(transferLog, 'utf8').trim());
  assert.equal(transfer.bodyBytes, br.bytes.length);
  assert.match(script.headers.etag, /^"[a-f0-9]+"$/);
  assert.notEqual(br.headers.etag, script.headers.etag);
  assert.match(br.headers.etag, /^W\//);
  assert.match(br.headers['cache-control'], /immutable/);
  const cached = await rawGet(ctx.base, entry, {'Accept-Encoding': 'br', 'If-None-Match': br.headers.etag});
  assert.equal(cached.status, 304);
  assert.equal(cached.bytes.length, 0);
  assert.equal(cached.headers.etag, br.headers.etag);
  assert.match(cached.headers.vary, /Accept-Encoding/i);
  const other = await rawGet(ctx.base, entry, {'Accept-Encoding': 'gzip', 'If-None-Match': br.headers.etag});
  assert.equal(other.status, 200);
  assert.equal(other.headers['content-encoding'], 'gzip');
  assert.deepEqual(decoded(other), script.bytes);
  const unversioned = await checkVariants(ctx.base, '/app.js');
  const dated = await rawGet(ctx.base, '/app.js', {'Accept-Encoding': 'br', 'If-Modified-Since': unversioned.headers['last-modified']});
  assert.equal(dated.status, 304);
  assert.match(dated.headers.vary, /Accept-Encoding/i);
  const live = await startTestServer({liveAssets: true});
  t.after(() => live.stop());
  const liveIndex = await checkVariants(live.base, '/');
  const liveBr = await rawGet(live.base, '/', {'Accept-Encoding': 'br'});
  assert.equal(liveBr.headers['cache-control'], 'no-store');
  assert.equal(liveBr.headers['content-security-policy'], liveIndex.headers['content-security-policy']);
});


test('compression can be disabled for the server without a reverse proxy', async t => {
  const original = process.env.HTTP_COMPRESSION_ENABLED;
  process.env.HTTP_COMPRESSION_ENABLED = 'false';
  let ctx;
  try {
    ctx = await startTestServer({liveAssets: true});
  } finally {
    if (original === undefined) delete process.env.HTTP_COMPRESSION_ENABLED;
    else process.env.HTTP_COMPRESSION_ENABLED = original;
  }
  t.after(() => ctx.stop());
  const response = await rawGet(ctx.base, '/app.js', {'Accept-Encoding': 'br, gzip'});
  assert.equal(response.status, 200);
  assert.equal(response.headers['content-encoding'], undefined);
  assert.deepEqual(response.bytes, fs.readFileSync('public/app.js'));
  assert.match(response.headers.vary, /Accept-Encoding/i);
});
