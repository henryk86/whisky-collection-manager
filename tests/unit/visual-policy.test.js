import test from 'node:test';
import assert from 'node:assert/strict';
import {assessCapture, browserWarning, compareGeometry, pixelMode}
  from '../../scripts/visual-policy.js';

const rect = [0, 80, 360, 50];
const baseline = {
  overflow: 0, main: rect, header: rect, heading: null, panel: null,
  grid: null, field: null, dialog: null, footer: null,
};

/**
 * Derives the capture result from the supplied values.
 *
 * @param {!Object=} overrides Value used by this operation.
 * @return {!Array<*>} Resulting entries in their output order.
 */
function capture(overrides = {}) {
  return {
    before: baseline, after: baseline, dimensions: [390, 1100, 390, 1100],
    changed: 140, mode: 'diagnostic', ...overrides,
  };
}

test(
  'visual pixel policy defaults to diagnosis and requires explicit opt-in for strict',
  () => {
    assert.equal(pixelMode([], {}), 'diagnostic');
    assert.equal(pixelMode(['--strict-pixels'], {}), 'strict');
    assert.equal(pixelMode([], {WCM_VISUAL_PIXEL_MODE: 'strict'}), 'strict');
    assert.throws(() => pixelMode([], {WCM_VISUAL_PIXEL_MODE: 'disabled'}), /Invalid pixel mode/);
  }
);

test(
  'different browser versions give one actionable warning or abort strict comparison',
  () => {
    assert.match(browserWarning('Chrome/159', 'Chrome/144', 'diagnostic'), /browser mismatch/);
    assert.equal(browserWarning('Chrome/144', 'Chrome/144', 'strict'), null);
    assert.throws(
      () => browserWarning('Chrome/159', 'Chrome/144', 'strict'),
      /Strict pixel verification was not started/
    );
  }
);

test(
  'high pixel difference with unchanged geometry is diagnostic, not a failed PR gate',
  () => {
    assert.deepEqual(assessCapture(capture()), {
      geometryErrors: [],
      pixelChanged: true,
      blocking: false,
      status: 'diagnostic',
    });
    assert.equal(assessCapture(capture({mode: 'strict'})).status, 'failed');
    assert.equal(assessCapture(capture({changed: 1})).pixelChanged, true);
    assert.equal(assessCapture(capture({changed: 0, mode: 'strict'})).status, 'passed');
  }
);

test(
  'changed component geometry and horizontal overflow still fail regardless of pixel mode',
  () => {
    const shifted = {...baseline, header: [5, 80, 360, 50]};
    assert.match(compareGeometry(baseline, shifted).join(''), /header moved/);
    assert.equal(assessCapture(capture({after: shifted, changed: 0})).status, 'failed');
    assert.match(compareGeometry(baseline, {...baseline, overflow: 15}).join(''), /horizontal overflow/);
    assert.equal(assessCapture(capture({after: {...baseline, overflow: 15}})).blocking, true);
    assert.equal(assessCapture(capture({dimensions: [390, 1100, 390, 1080]})).blocking, true);
    assert.equal(assessCapture(capture({before: null})).blocking, true);
  }
);


test('local viewport geometry gate ignores only invisible page extent', () => {
  const before = {...baseline, main: [0, 103, 390, 7699], panel: [0, 1500, 200, 50], dialog: [10, 100, 360, 800]};
  const after = {...before, main: [0, 103, 390, 7751], panel: [0, 2000, 200, 80]};
  const options = {before, after, changed: 0, viewportOnly: true, mode: 'strict'};
  assert.equal(assessCapture(capture(options)).blocking, false);
  assert.equal(assessCapture(capture({...options, viewportOnly: false})).blocking, true);
  for (const delta of [{main: [0, 110, 390, 7751]}, {panel: [0, 1000, 200, 80]},
    {dialog: [10, 100, 360, 810]}, {overflow: 2}]) {
    assert.equal(assessCapture(capture({...options, after: {...after, ...delta}})).blocking, true);
  }
  assert.equal(assessCapture(capture({...options, changed: 1})).blocking, true);
  assert.equal(assessCapture(capture({...options, dimensions: [390, 1100, 390, 1200]})).blocking, true);
});
