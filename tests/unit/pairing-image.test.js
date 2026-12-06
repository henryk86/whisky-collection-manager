import test from 'node:test';
import assert from 'node:assert/strict';
import {scanPairingImage} from '../../public/js/features/scanner/pairing-image.js';

const file = new File(['image'], 'pairing.png', {type: 'image/png'});
const noCode = Error('No MultiFormat Readers were able to detect the code.');

test('pairing image returns the original decoder result without transformations', async () => {
  const calls = [];
  const engine = {scanFile: async (...args) => {calls.push(args); return 'decoded';}};
  assert.equal(await scanPairingImage(engine, file, true), 'decoded');
  assert.deepEqual(calls, [[file, true]]);
});

test('pairing image does not retry an unrelated decoder failure', async () => {
  const error = Error('Decoder initialization failed');
  let calls = 0;
  const engine = {scanFile: async () => {calls++; throw error;}};
  await assert.rejects(scanPairingImage(engine, file, false), err => err === error);
  assert.equal(calls, 1);
});

test('superseded pairing scan does not start a decoder', async () => {
  const engine = {scanFile: async () => assert.fail('superseded decoder called')};
  assert.equal(await scanPairingImage(engine, file, false, () => false), undefined);
});

test('superseded pairing scan does not return a late success or start a fallback', async () => {
  for (const fail of [false, true]) {
    let current = true;
    let calls = 0;
    const engine = {scanFile: async () => {
      calls++;
      current = false;
      if (fail) throw noCode;
      return 'late decoded result';
    }};
    assert.equal(await scanPairingImage(engine, file, false, () => current), undefined);
    assert.equal(calls, 1);
  }
});
