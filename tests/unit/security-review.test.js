import test from 'node:test';
import assert from 'node:assert/strict';
import {csv} from '../../server/exports/csv.js';
import {exportLocalization} from '../../server/exports/localization.js';
import {allowedExtensionOrigin} from '../../server/http/request-security.js';
import {createTranslator, t} from '../../public/js/i18n/index.js';

test(
  'CSV export escapes spreadsheet formulas without changing numeric negatives',
  () => {
    const output = csv([[
      '=HYPERLINK("https://example.test")',
      '+SUM(1,1)',
      '-5',
      '@import',
      '\tcmd',
      '\rformula',
      -5,
    ]], exportLocalization('de'));
    assert.ok(output.includes(`"'=HYPERLINK(""https://example.test"")"`));
    assert.ok(output.includes('"\'+SUM(1,1)"'));
    assert.ok(output.includes('"\'-5"'));
    assert.ok(output.includes('"-5"'));
    assert.ok(output.includes('"\'@import"'));
    assert.ok(output.includes('"\'\tcmd"'));
    assert.ok(output.includes('"\'\rformula"'));
  }
);

test(
  'optional Chrome extension allowlist does not trust unrelated extensions',
  () => {
    const first = `chrome-extension://${'a'.repeat(32)}`;
    const other = `chrome-extension://${'b'.repeat(32)}`;
    assert.equal(allowedExtensionOrigin(first, ''), true); // backwards compatible
    assert.equal(allowedExtensionOrigin(first, 'a'.repeat(32)), true);
    assert.equal(allowedExtensionOrigin(other, 'a'.repeat(32)), false);
    assert.equal(allowedExtensionOrigin('https://evil.example', ''), false);
  }
);

test('translation interpolation preserves literal user text for native DOM binding', () => {
  const input = '<img onerror=alert(1)> &lt; &amp;';
  const actual = t('warehouse.shelves.doorAcross', {from: input, to: 3});
  assert.ok(actual.includes(input));
  const lookup = createTranslator({demo: 'Hello {name}'});
  assert.equal(lookup('demo', {name: '<b>'}), 'Hello <b>');
});


test(
  'static streaming handles a source read failure without an unhandled event',
  async () => {
    const fs = await import('node:fs');
    const {Readable, Writable} = await import('node:stream');
    const {serveStatic} = await import('../../server/http/static-files.js');
    const original = fs.default.createReadStream;
    fs.default.createReadStream = () => Readable.from((async function*() {
      throw new Error('Simulated file removed during read');
    })());
    const response = new Writable({
      /**
       * Updates the write state for its caller.
       *
       * @param {*} _chunk Value used by this operation.
       * @param {*} _encoding Value used by this operation.
       * @param {function(...*): *} callback Callback invoked by the operation.
       */
      write(_chunk, _encoding, callback) {callback();},
    });
    response.writeHead = () => response;
    response.getHeader = () => undefined;
    response.hasHeader = () => false;
    response.removeHeader = () => {};
    try {
      await assert.rejects(
        // The entry point is now snapshotted in memory; the unversioned
        // stylesheet still exercises the actual streaming failure path.
        serveStatic({method: 'GET', headers: {}}, response, new URL('http://localhost/style.css')),
        /Simulated file removed during read/
      );
      assert.equal(response.destroyed, true);
    } finally {
      fs.default.createReadStream = original;
    }
  }
);

test('translation preserves ampersands and literal entity-like input', () => {
  const input = 'A&B &amp; &#39;';
  assert.ok(t('warehouse.shelves.doorAcross', {from: input, to: 3}).includes(input));
});
