import test from 'node:test';
import assert from 'node:assert/strict';
import {cameraConfig, scannerFormatNames, supportedFormats}
  from '../../public/js/features/scanner/config.js';
import {createScanner} from '../../public/js/features/scanner/controller.js';
import {captureCodeFromUrl, captureDeviceInfo} from '../../public/js/features/quick-capture-client.js';
import {createCodeResolver}
  from '../../public/js/features/scanner/resolve-code.js';
import {lookupInventoryNumber} from '../../public/js/domain/selectors.js';
import {collectionFixture} from '../helpers/fixtures.js';
function lookupResponse(collection, url) {
  const match = lookupInventoryNumber(collection, new URL(url, 'http://localhost').searchParams.get('number'));
  return {match: match ? {bottlingId: match.bottling.id, bottleId: match.bottle.id} : null};
}

/**
 * Derives the resolver context result from the supplied values.
 *
 * @param {!Object=} extra Additional context or configuration.
 * @return {!Array<*>} Resulting entries in their output order.
 */
function resolverContext(extra = {}) {
  const calls = [];
  const state = {
    collection: collectionFixture(), scanReturn: null,
  };
  const resolve = createCodeResolver({
    state,
    getJson: async url => lookupResponse(state.collection, url),
    /**
     * Derives the navigate result from the supplied values.
     *
     * @param {!Array<*>} args Arguments forwarded to the operation.
     * @return {number} Calculated numeric value.
     */
    navigate: (...args) => calls.push(['navigate', ...args]),
    /**
     * Derives the toast result from the supplied values.
     *
     * @param {!Array<*>} args Arguments forwarded to the operation.
     * @return {number} Calculated numeric value.
     */
    toast: (...args) => calls.push(['toast', ...args]),
    /**
     * Performs the close modal lifecycle action.
     * @return {number} Calculated numeric value.
     */
    closeModal: () => calls.push(['close']),
    /**
     * Renders modal in the current view.
     * @return {number} Calculated numeric value.
     */
    renderModal: () => calls.push(['modal']),
    ...extra,
  });
  return {
    state, calls, resolve,
  };
}
test('scanner retains the 0.5.5 formats and scan-area settings', () => {
  assert.deepEqual(
    scannerFormatNames,
    [
      'QR_CODE',
      'CODE_128',
      'CODE_39',
      'CODE_93',
      'EAN_13',
      'EAN_8',
      'UPC_A',
      'UPC_E',
      'ITF',
      'DATA_MATRIX',
      'CODABAR',
    ]
  );
  const options = cameraConfig();
  assert.equal(options.fps, 12);
  assert.deepEqual(options.qrbox(390, 600), {
    width: 358, height: 232,
  });
  assert.deepEqual(options.qrbox(600, 390), {
    width: 331, height: 215,
  });
  assert.deepEqual(supportedFormats({
    QR_CODE: 0, CODE_128: 1,
  }), [0, 1]);
  assert.throws(() => supportedFormats({}), /Scannerformate/);
});
test('pairing scanner uses only QR codes and a square camera frame', () => {
  assert.deepEqual(supportedFormats({QR_CODE: 0, CODE_128: 1}, true), [0]);
  assert.deepEqual(cameraConfig(true).qrbox(390, 600), {width: 358, height: 358});
  assert.deepEqual(cameraConfig(true).qrbox(600, 390), {width: 331, height: 331});
});
test('quick capture recognizes coarse phone and browser families without a hardware identifier', () => {
  assert.deepEqual(captureDeviceInfo({userAgent: 'Mozilla/5.0 (iPhone) Version/18.0 Mobile Safari/604.1'}), {type: 'iphone', browser: 'Safari'});
  assert.deepEqual(captureDeviceInfo({userAgent: 'Mozilla/5.0 (Macintosh) Version/18.0 Safari/605.1', platform: 'MacIntel', maxTouchPoints: 5}), {type: 'ipad', browser: 'Safari'});
  assert.deepEqual(captureDeviceInfo({userAgent: 'Mozilla/5.0 (Linux; Android 15) Chrome/133.0 Mobile Safari/537.36'}), {type: 'android', browser: 'Chrome'});
  assert.deepEqual(captureDeviceInfo({userAgent: 'Mozilla/5.0 (iPhone) CriOS/133.0 Mobile Safari/604.1'}), {type: 'iphone', browser: 'Chrome'});
  assert.deepEqual(captureDeviceInfo({userAgent: 'Mozilla/5.0 (Windows NT 10.0) Chrome/133.0 Safari/537.36 Edg/133.0'}), {type: 'computer', browser: 'Edge'});
  assert.deepEqual(captureDeviceInfo({userAgent: 'Mozilla/5.0 (Linux; Android 15) Chrome/133.0 Safari/537.36'}), {type: 'android-tablet', browser: 'Chrome'});
  assert.deepEqual(captureDeviceInfo({userAgent: 'Mozilla/5.0 (Mobile; KaiOS) Firefox/48.0'}), {type: 'mobile', browser: 'Firefox'});
  assert.deepEqual(captureDeviceInfo({userAgent: 'Unrecognized browser'}), {type: 'unknown', browser: ''});
});
test('pairing QR accepts only a valid same-origin capture link without navigating', () => {
  const base = 'https://whisky.example:3543/';
  const code = 'abcdef1234567890';
  const link = `${base}?view=quick-capture#wcm-capture=${code}`;
  assert.equal(captureCodeFromUrl(link, base), code);
  for (const invalid of [code, '000123', link.replace('whisky.example', 'foreign.example'),
    link.replace('3543', '3544'), link.replace('https:', 'http:'), link.replace('view=quick-capture', 'view=collection'),
    link.replace('/?', '/other?'), link.replace('?view', '?x=1&view'), link + 'x', link.replace('https://', 'https://user@'),
    'javascript:alert(1)']) assert.equal(captureCodeFromUrl(invalid, base), null);
});
test(
  'known inventory number navigates and highlights without opening any editor',
  async () => {
    const {resolve, calls} = resolverContext();
    await resolve(' 000123 ');
    assert.deepEqual(calls, [['navigate', 'detail', 'bottling-a', {
      highlightBottleId: 'bottle-a',
    }]]);
  }
);
test('inventory number lookup preserves leading zeroes', () => {
  assert.equal(lookupInventoryNumber(collectionFixture(), '123'), null);
  assert.equal(lookupInventoryNumber(collectionFixture(), '000123').bottle.id, 'bottle-a');
});
test(
  'unknown code only reports the result and never opens an editor',
  async () => {
    const {resolve, calls} = resolverContext();
    await resolve('unknown');
    assert.equal(calls[0][0], 'close');
    assert.equal(calls[1][0], 'toast');
    assert.equal(calls.filter(call => call[0] === 'navigate').length, 0);
  }
);
test('assigning an existing inventory number is rejected', async () => {
  const {resolve, calls} = resolverContext();
  await resolve('000123', true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], 'toast');
  assert.match(calls[0][1], /bereits/);
});
test(
  'assigning an unused code restores the bottle form and its unsaved text',
  async () => {
    const form = {
      elements: {
        inventoryNumber: {value: '', }, comment: {value: '', },
      },
    };
    const {state, resolve, calls} = resolverContext({
      /**
       * Derives the query result from the supplied values.
       * @return {!Object} Result computed from the supplied inputs.
       */
      query: () => form,
    });
    state.scanReturn = {
      modal: {title: 'Edit', }, values: {comment: 'Unsaved', },
    };
    await resolve('009999', true);
    assert.equal(form.elements.inventoryNumber.value, '009999');
    assert.equal(form.elements.comment.value, 'Unsaved');
    assert.equal(state.scanReturn, null);
    assert.deepEqual(calls, [['close'], ['modal']]);
  }
);
test('each scan resolves the inventory number on the server without downloading the collection', async () => {
  const original = collectionFixture();
  const current = structuredClone(original);
  current.bottlings[0].bottles[0].inventoryNumber = '009999';
  const requests = [];
  const {state, resolve, calls} = resolverContext({
    getJson: async url => {
      requests.push(url);
      return lookupResponse(requests.length === 1 ? current : original, url);
    },
  });
  await resolve('009999');
  assert.equal(state.collection, null);
  assert.equal(calls[0][0], 'navigate');
  await resolve('009999');
  assert.equal(state.collection, null);
  assert.equal(calls[1][0], 'close');
  assert.equal(calls[2][0], 'toast');
  assert.deepEqual(requests, ['/api/bottles/lookup?number=009999', '/api/bottles/lookup?number=009999']);
});

test('assigning a code newly used on another device is rejected', async () => {
  const current = collectionFixture();
  current.bottlings[0].bottles[0].inventoryNumber = '009999';
  const {state, resolve, calls} = resolverContext({getJson: async url => lookupResponse(current, url)});
  state.scanReturn = {modal: {title: 'Edit'}, values: {comment: 'Unsaved'}};
  await resolve('009999', true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], 'toast');
  assert.match(calls[0][1], /bereits/);
  assert.equal(state.scanReturn.values.comment, 'Unsaved');
});

test('failed revalidation does not navigate using stale data or discard the form', async () => {
  const {state, resolve, calls} = resolverContext({getJson: async () => {throw new Error('Offline');}});
  const original = state.collection;
  state.scanReturn = {modal: {title: 'Edit'}, values: {comment: 'Unsaved'}};
  await resolve('000123');
  await resolve('009999', true);
  assert.equal(state.collection, original);
  assert.equal(state.scanReturn.values.comment, 'Unsaved');
  assert.equal(calls.length, 2);
  assert.ok(calls.every(call => call[0] === 'toast' && /aktualisiert/.test(call[1]) && call[2] === true));
});

test('closing the scan dialog while revalidation is pending prevents late navigation', async () => {
  let finish;
  const {state, resolve, calls} = resolverContext({getJson: () => new Promise(resolve => {finish = resolve;})});
  state.modal = {title: 'Scan'};
  const pending = resolve('000123');
  state.modal = null;
  finish(lookupResponse(collectionFixture(), '/api/bottles/lookup?number=000123'));
  await pending;
  assert.deepEqual(calls, []);
});

test(
  'stopping the scanner releases the engine and clears scanner state',
  async () => {
    const calls = [];
    const state = {
      scanner: {
        engine: {
          /**
           * Performs the stop lifecycle action.
           * @return {!Promise<*>} Promise for the asynchronous operation.
           */
          stop: async () => calls.push('stop'),
          /**
           * Derives the clear result from the supplied values.
           * @return {!Promise<*>} Promise for the asynchronous operation.
           */
          clear: async () => calls.push('clear'),
        },
      },
    };
    const scanner = createScanner({
      state,
      /**
       * Renders modal in the current view.
       */
      showModal() {
      },
      /**
       * Updates the resolve code state for its caller.
       */
      resolveCode() {
      },
    });
    await scanner.stopScan();
    assert.equal(state.scanner, null);
    assert.deepEqual(calls, ['stop', 'clear']);
    await scanner.stopScan();
    assert.deepEqual(calls, ['stop', 'clear']);
  }
);
