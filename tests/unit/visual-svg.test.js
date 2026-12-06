import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {comparePNG, encodeRGB} from '../../scripts/visual-png.js';
import {fingerprintSVGRegions, isSVGRoundingNoise, recordSVGAsset, validSVGRegions} from '../../scripts/visual-svg.js';

const width = 400;
const height = 400;
const regions = [{bounds: [20, 20, 100, 380], digest: 'a'.repeat(64)}];

function edgePair() {
  const a = Buffer.alloc(width * height * 3, 10);
  for (let y = 40; y < 342; y++) {
    const offset = (y * width + 50) * 3;
    a.set([65, 72, 75], offset);
    a.set([230, 195, 132], offset + 3);
  }
  const b = Buffer.from(a);
  // The actual CI header error was a 302-pixel change by a single RGB level.
  for (let y = 40; y < 342; y++) b[(y * width + 50) * 3 + 2]++;
  return {a, b};
}

function classify(a, b, before = regions, after = regions) {
  return isSVGRoundingNoise(encodeRGB(width, height, a), encodeRGB(width, height, b), before, after);
}

test('302 edge pixels changing by one RGB level are separately classified', () => {
  const {a, b} = edgePair();
  assert.equal(comparePNG(encodeRGB(width, height, a), encodeRGB(width, height, b), 0).changed, 302);
  assert.equal(classify(a, b), true);
  assert.equal(classify(b, a), true);
  assert.equal(classify(a, a), false);
});

test('one unexplained pixel rejects the entire additional SVG exception', () => {
  const {a, b} = edgePair();
  b[(200 * width + 50) * 3 + 2]++;
  assert.equal(classify(a, b), false, 'two-level color change');
  b[(200 * width + 50) * 3 + 2]--;
  b[(200 * width + 10) * 3]++;
  assert.equal(classify(a, b), false, 'pixel outside SVG bounds');
  b[(200 * width + 10) * 3]--;
  b[(200 * width + 70) * 3]++;
  assert.equal(classify(a, b), false, 'flat pixel inside SVG bounds');
});

test('changed SVG source, computed styles, position or missing evidence cannot establish noise', () => {
  const {a, b} = edgePair();
  assert.equal(classify(a, b, regions, [{...regions[0], digest: 'b'.repeat(64)}]), false);
  assert.equal(classify(a, b, regions, [{...regions[0], bounds: [21, 20, 101, 380]}]), false);
  assert.equal(classify(a, b, [], []), false);
  assert.equal(classify(a, b, null, regions), false);
  assert.equal(classify(a, b, regions, [{bounds: [0, 0, 400, 400], digest: 'invalid'}]), false);
});

test('full-page SVG differences are checked below the initial viewport', () => {
  const h = 1800;
  const a = Buffer.alloc(width * h * 3, 10);
  const b = Buffer.from(a);
  for (let y = 1300; y < 1600; y++) {
    const offset = (y * width + 50) * 3;
    a.set([65, 72, 75], offset);
    b.set([65, 72, 76], offset);
  }
  const evidence = [{bounds: [20, 1250, 100, 1700], digest: 'c'.repeat(64)}];
  assert.equal(isSVGRoundingNoise(encodeRGB(width, h, a), encodeRGB(width, h, b), evidence, evidence), true);
  b[(1705 * width + 50) * 3]++;
  assert.equal(isSVGRoundingNoise(encodeRGB(width, h, a), encodeRGB(width, h, b), evidence, evidence), false);
});

test('actual standalone logo and bottle placeholder responses certify external SVG bytes', () => {
  const assets = new Map();
  const logo = 'http://localhost:9001/assets/logo.svg';
  const bottle = 'http://localhost:9001/assets/photo-placeholder.svg';
  const placeholderBytes = readFileSync(new URL('../../public/assets/photo-placeholder.svg', import.meta.url));
  recordSVGAsset(assets, logo, 'image/svg+xml', readFileSync(new URL('../../public/assets/logo.svg', import.meta.url)));
  recordSVGAsset(assets, bottle, 'image/svg+xml; charset=utf-8', placeholderBytes);
  const measured = [
    {bounds: [0, 0, 50, 50], state: 'logo', sources: [logo]},
    {bounds: [0, 50, 100, 250], state: 'placeholder img', sources: [bottle]},
    {bounds: [100, 50, 200, 250], state: 'placeholder background', sources: [bottle]},
  ];
  const evidence = fingerprintSVGRegions(measured, assets);
  assert.ok(validSVGRegions(evidence));
  assert.equal(evidence.length, 3);
  assert.equal(new Set(evidence.map(region => region.digest)).size, 3);
  assert.deepEqual(fingerprintSVGRegions(measured, assets), evidence);
  recordSVGAsset(assets, bottle, 'image/svg+xml', placeholderBytes);
  assert.deepEqual(fingerprintSVGRegions(measured, assets), evidence);
  const changedAssets = new Map();
  recordSVGAsset(changedAssets, bottle, 'image/svg+xml', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><path fill="#fff"/></svg>'));
  assert.notDeepEqual(fingerprintSVGRegions(measured.slice(1), changedAssets), fingerprintSVGRegions(measured.slice(1), assets));
  recordSVGAsset(assets, bottle, 'image/svg+xml', Buffer.from('<svg/>'));
  assert.equal(fingerprintSVGRegions(measured, assets).length, 1, 'different bodies at same URL cannot be certified');
});

test('linked or unknown resources do not provide evidence', () => {
  const assets = new Map();
  const src = 'http://localhost:9001/assets/linked.svg';
  const measured = [{bounds: [0, 0, 50, 50], state: 'external', sources: [src]}];
  assert.deepEqual(fingerprintSVGRegions(measured, assets), []);
  recordSVGAsset(assets, src, 'image/svg+xml', Buffer.from('<svg><image href="photo.png"/></svg>'));
  assert.deepEqual(fingerprintSVGRegions(measured, assets), []);
  assert.deepEqual(fingerprintSVGRegions([{...measured[0], sources: ['data:image/svg+xml,%3Csvg%2F%3E']}], assets), []);
});
