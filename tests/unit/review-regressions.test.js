import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeBottlingReferences, safeWhiskybaseUrl} from '../../shared/bottling-references.js';
import {safeBoundUrl} from '../../public/js/ui/bindings.js';
import {countListenerReferences} from '../../scripts/javascript-ast.js';

const url = 'https://www.whiskybase.com/whiskies/whisky/123/example';

test('Whiskybase metadata validates both independent reference fields and their identity', () => {
  assert.deepEqual(normalizeBottlingReferences({whiskybaseUrl: ` ${url} `, whiskybaseId: 123}), {whiskybaseUrl: url, whiskybaseId: '123'});
  assert.deepEqual(normalizeBottlingReferences({whiskybaseUrl: url}), {whiskybaseUrl: url});
  assert.deepEqual(normalizeBottlingReferences({whiskybaseId: '123'}), {whiskybaseId: '123'});
  assert.deepEqual(normalizeBottlingReferences({whiskybaseId: null, whiskybaseUrl: ''}), {});
  for (const invalid of ['javascript:alert(1)', 'java\tscript:alert(1)', 'data:text/html,test', 'vbscript:msgbox(1)', 'https://evil.example/whiskies/whisky/123', 'https://whiskybase.com.evil.example/whiskies/whisky/123', 'http://whiskybase.com/whiskies/whisky/123', 'https://user@whiskybase.com/whiskies/whisky/123', 'https://whiskybase.com:444/whiskies/whisky/123', 'https://whiskybase.com/']) {
    assert.throws(() => normalizeBottlingReferences({whiskybaseUrl: invalid}));
    assert.equal(safeWhiskybaseUrl({whiskybaseUrl: invalid}), null);
  }
  assert.throws(() => normalizeBottlingReferences({whiskybaseUrl: url, whiskybaseId: '456'}));
  assert.equal(safeWhiskybaseUrl({whiskybaseUrl: url, whiskybaseId: '456'}), null);
  assert.equal(safeWhiskybaseUrl({whiskybaseUrl: url, whiskybaseId: 'WB-123'}), url, 'valid URL of a historical record remains available');
});

test('dynamic URL policy preserves actual local routes and image/download schemes but rejects executable URLs', () => {
  for (const name of ['href', 'src', 'xlink:href', 'action', 'formaction', 'poster']) {
    for (const url of ['javascript:alert(1)', ' \nJaVaScRiPt:alert(1)', 'jav\tascript:alert(1)', 'data:text/html,<script>1</script>', 'vbscript:msgbox(1)', 'file:///etc/passwd']) assert.equal(safeBoundUrl(name, url), false, `${name}: ${url}`);
  }
  for (const value of ['#detail/123', '/api/bottles/123/files/test', 'images/test.jpg', 'https://whiskybase.com/whiskies/whisky/123']) assert.equal(safeBoundUrl('href', value), true);
  const blob = 'blob:https://example.invalid/abc';
  assert.equal(safeBoundUrl('href', blob), true);
  assert.equal(safeBoundUrl('src', blob), true);
  assert.equal(safeBoundUrl('action', blob), false);
  assert.equal(safeBoundUrl('src', 'data:image/png;base64,AAAA'), true);
  assert.equal(safeBoundUrl('href', 'data:image/png;base64,AAAA'), false);
  assert.equal(safeBoundUrl('src', 'data:image/svg+xml;base64,AAAA'), false);
  assert.equal(safeBoundUrl('srcset', 'https://example.invalid/a.png 1x'), false);
  assert.equal(safeBoundUrl('title', 'javascript:example'), true);
});

test('view listener analysis sees optional, computed and aliased registrations without matching comments or strings', () => {
  const source = `
    node.addEventListener('a', cb);
    node?.addEventListener('a', cb);
    node.addEventListener?.('a', cb);
    node?.addEventListener?.('a', cb);
    node['addEventListener']('a', cb);
    const add = node.addEventListener.bind(node);
    add('a', cb);
    const {addEventListener: other} = node;
    other('a', cb);
    // node.addEventListener('a', cb);
    const text = "node.addEventListener('a', cb)";
  `;
  assert.equal(countListenerReferences('fixture.js', source), 7);
});


test('view listener analysis resolves literal templates and lexically visible const keys', () => {
  const cases = [
    ['el[`addEventListener`](cb)', 1],
    ['const m = "addEventListener"; el[m](cb)', 1],
    ['const m = `addEventListener`; el?.[m]?.(cb)', 1],
    ['const { [`addEventListener`]: add } = el; add(cb)', 1],
    ['const m = "addEventListener"; const {[m]: add} = el; add(cb)', 1],
    ['const m = "addEventListener"; function nested() { el[m](cb) }', 1],
    ['const m = "other"; { const m = "addEventListener"; el[m](cb) } el[m](cb)', 1],
    ['const m = "addEventListener"; { const m = "other"; el[m](cb) } el[m](cb)', 1],
    ['const m = "addEventListener"; function nested(m) { el[m](cb) }', 0],
    ['const m = "addEventListener"; function nested() { { var m; } el[m](cb) }', 0],
    ['const m = "addEventListener"; { let m; el[m](cb) }', 0],
    ['const m = "addEventListener"; try {} catch (m) { el[m](cb) }', 0],
    ['const m = "addEventListener"; { const {m} = obj; el[m](cb) }', 0],
    ['const m = "addEventListener"; for (const m of keys) { el[m](cb) } el[m](cb)', 1],
    ['let m = "addEventListener"; el[m](cb)', 0],
    ['el[`add${part}`](cb)', 0],
    ['el[`removeEventListener`](cb)', 0],
    ['el["add" + "EventListener"](cb)', 0],
    ['const m = "addEventListener"; el.onclick = cb', 0],
  ];
  for (const [source, expected] of cases) assert.equal(countListenerReferences('fixture.js', source), expected, source);
});
