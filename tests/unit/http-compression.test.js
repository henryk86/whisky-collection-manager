import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareCompression, selectContentCoding} from '../../server/http/compression.js';

test('content coding negotiation honors explicit preferences, exclusions and wildcards', () => {
  for (const [header, expected] of [
    [undefined, null], ['', null], ['identity', null], ['deflate', null],
    ['gzip', 'gzip'], ['gzip, br', 'br'], ['gzip;q=1, br;q=0.5', 'gzip'],
    ['gzip;q=0.2, br;q=0.7', 'br'], ['br;q=0, *;q=1', 'gzip'],
    ['gzip;q=0, *;q=1', 'br'], ['*;q=0', null], ['br;q=0, gzip;q=0', null],
    ['gzip;q=0.5, identity;q=1', null], ['gzip;q=0, gzip', null],
    ['BR; Q=0.500', 'br'], ['gzip;q=invalid', null], ['br;q=1.1', null],
  ]) assert.equal(selectContentCoding(header), expected, String(header));
});

test('compression preserves Vary and excludes small, binary, encoded, range and no-transform responses', () => {
  const req = {method: 'GET', headers: {'accept-encoding': 'br'}};
  const res = {getHeader: name => name === 'Vary' ? 'Origin' : undefined, hasHeader: () => false};
  for (const [extra, size, request] of [
    [{}, 1023, req], [{'Content-Type': 'image/png'}, 2048, req],
    [{'Content-Encoding': 'gzip'}, 2048, req], [{'Content-Range': 'bytes 1-2048/2049'}, 2048, req],
    [{'Cache-Control': 'private, no-transform'}, 2048, req],
    [{}, 2048, {...req, headers: {...req.headers, range: 'bytes=1-'}}],
    [{}, 2048, {...req, method: 'POST'}],
  ]) {
    const headers = {'Content-Type': 'application/json', ...extra};
    assert.equal(prepareCompression(request, res, headers, size), null);
  }
  const headers = {'Content-Type': 'text/html', Vary: 'Accept-Encoding', ETag: '"abc"'};
  assert.equal(prepareCompression(req, res, headers, 1024), 'br');
  assert.equal(headers.Vary, 'Origin, Accept-Encoding');
  assert.equal(headers.ETag, 'W/"abc-br"');
  const revision = {'Content-Type': 'application/json', ETag: 'W/"collection-test"'};
  assert.equal(prepareCompression(req, res, revision, 1024), 'br');
  assert.equal(revision.ETag, 'W/"collection-test"');
});
