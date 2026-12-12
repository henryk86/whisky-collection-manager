import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, mkdirSync, rmSync, existsSync, writeFileSync, readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {compareCaptures, loadCaptures} from '../../scripts/visual-compare.js';
import {decodePNG, encodeRGB} from '../../scripts/visual-png.js';

/**
 * Build a small, deterministic rendered capture for comparator tests.
 * @param {number} value RGB value.
 * @param {number=} overflow Horizontal overflow.
 * @param {number=} x Geometry coordinate.
 * @return {!Object} Capture image and geometry.
 */
function capture(value, overflow = 0, x = 0) {
  return {
    image: encodeRGB(1, 1, Buffer.from([value, value, value])),
    geometry: {overflow, main: [x, 0, 1, 1]},
  };
}

const report = {
  browser: 'Chrome/test', snapshotClock: 'fixed',
  timezone: 'Europe/Berlin', locale: 'de-DE',
};
const id = 'modal-edit__390__light';
const other = 'modal-new__390__dark';

test('comparison classifies changed, new, removed and identical captures',
  () => {
    const output = mkdtempSync(path.join(tmpdir(), 'wcm-comparison-'));
    try {
      const before = {
        report, entries: new Map([
          [id, capture(100)], [other, capture(42)],
          ['help__390__dark', capture(22)],
        ]),
      };
      const after = {
        report, entries: new Map([
          [id, capture(101)], ['settings__390__dark', capture(10)],
          ['help__390__dark', capture(22)],
        ]),
      };
      const changes = compareCaptures(before, after, output);
      assert.deepEqual(changes.map(c => c.kind), ['changed', 'removed', 'new']);
      assert.equal(changes[0].percent, 100);
      assert.ok(existsSync(path.join(output, `${id}-diff.png`)));
      assert.ok(!existsSync(path.join(output, `${other}-after.png`)));
      assert.deepEqual(compareCaptures(before, after, output), changes);
      after.entries.set(id, capture(102));
      assert.notEqual(compareCaptures(before, after, output)[0].digest, changes[0].digest);
    } finally {
      rmSync(output, {recursive: true, force: true});
    }
  });

test('geometry changes require review while overflow and environment fail',
  () => {
    const output = mkdtempSync(path.join(tmpdir(), 'wcm-comparison-'));
    try {
      const before = {report, entries: new Map([[id, capture(42)]])};
      const after = {report, entries: new Map([[id, capture(42, 0, 4)]])};
      const [change] = compareCaptures(before, after, output);
      assert.equal(change.percent, 0);
      assert.equal(change.geometryChanged, true);
      assert.ok(existsSync(path.join(output, `${id}-geometry.json`)));
      after.entries.set(id, capture(42, 2));
      assert.throws(() => compareCaptures(before, after, output), /overflow/);
      after.report = {...report, browser: 'Chrome/other'};
      assert.throws(() => compareCaptures(before, after, output), /browser/);
    } finally {
      rmSync(output, {recursive: true, force: true});
    }
  });

/**
 * Create a screenshot with deliberately changed pixel coordinates.
 * @param {!Array<number>} positions Changed pixel indices.
 * @param {number=} x Geometry coordinate.
 * @return {!Object} Capture.
 */
function noisyCapture(positions, x = 0) {
  const pixels = Buffer.alloc(400 * 400 * 3, 100);
  for (const pos of positions) pixels.fill(101, pos * 3, pos * 3 + 3);
  return {
    image: encodeRGB(400, 400, pixels),
    geometry: {overflow: 0, main: [x, 0, 400, 400]},
  };
}

test('small pixel differences are tolerated and remain reviewable', () => {
  const output = mkdtempSync(path.join(tmpdir(), 'wcm-noise-'));
  try {
    const before = {report, entries: new Map([[id, noisyCapture([])]])};
    const after = {report, entries: new Map([[id, noisyCapture([0, 1, 800])]])};
    const ignored = [];
    assert.deepEqual(compareCaptures(before, after, output, ignored), []);
    assert.equal(ignored.length, 1);
    assert.equal(ignored[0].kind, 'rendering-noise');
    assert.ok(existsSync(path.join(output, `${id}-diff.png`)));
    for (const positions of [[0, 1, 2], [0, 401, 802],
    Array.from({length: 16}, (_, i) => i)]) {
      after.entries.set(id, noisyCapture(positions));
      assert.deepEqual(compareCaptures(before, after, output), []);
    }
    after.entries.set(id, noisyCapture(Array.from({length: 17}, (_, i) => i)));
    assert.equal(compareCaptures(before, after, output).length, 1);
    after.entries.set(id, noisyCapture([0], 2));
    assert.equal(compareCaptures(before, after, output)[0].geometryChanged, true);
  } finally {
    rmSync(output, {recursive: true, force: true});
  }
});


test('expanded planner captures use their measured full viewport height',
  () => {
    const directory = mkdtempSync(path.join(tmpdir(), 'wcm-expanded-'));
    try {
      const expanded = 'modal-flight-expanded__390__dark';
      const height = 1800;
      const image = encodeRGB(390, height, Buffer.alloc(390 * height * 3));
      writeFileSync(path.join(directory, 'report.json'), JSON.stringify({
        ...report, failed: 0, results: [{id: expanded}],
      }));
      writeFileSync(path.join(directory, `${expanded}.png`), image);
      const geometryPath = path.join(directory, `${expanded}.json`);
      writeFileSync(geometryPath, JSON.stringify({
        overflow: 0, captureHeight: height,
      }));
      assert.equal(loadCaptures(directory).entries.size, 1);
      writeFileSync(geometryPath, JSON.stringify({
        overflow: 0, captureHeight: 1100,
      }));
      assert.throws(() => loadCaptures(directory), /Invalid capture dimensions/);
      writeFileSync(geometryPath, JSON.stringify({overflow: 0}));
      assert.throws(() => loadCaptures(directory), /Invalid capture dimensions/);
    } finally {
      rmSync(directory, {recursive: true, force: true});
    }
  });

test('full-page captures validate coverage and detect changes only at the bottom', () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'wcm-full-page-'));
  try {
    const pageId = 'settings__390__light';
    const width = 390, height = 3300;
    const pixels = Buffer.alloc(width * height * 3, 100);
    const geometry = {overflow: 0, captureHeight: height, documentHeight: height};
    const geometryPath = path.join(directory, `${pageId}.json`);
    const imagePath = path.join(directory, `${pageId}.png`);
    writeFileSync(path.join(directory, 'report.json'), JSON.stringify({
      ...report, failed: 0, results: [{id: pageId}],
    }));
    writeFileSync(geometryPath, JSON.stringify(geometry));
    writeFileSync(imagePath, encodeRGB(width, height, pixels));
    const before = loadCaptures(directory);
    // 60 changed pixels exceed the original viewport noise budget (42.9),
    // but would be ignored by a budget calculated from the entire page.
    pixels.fill(200, pixels.length - 60 * 3);
    writeFileSync(imagePath, encodeRGB(width, height, pixels));
    const after = loadCaptures(directory);
    const changes = compareCaptures(before, after, path.join(directory, 'review'));
    assert.equal(changes.length, 1);
    assert.equal(changes[0].geometryChanged, false);
    assert.equal(changes[0].kind, 'changed');
    writeFileSync(geometryPath, JSON.stringify({...geometry, documentHeight: height + 1}));
    assert.throws(() => loadCaptures(directory), /Invalid full-page capture coverage/);
    writeFileSync(geometryPath, JSON.stringify(geometry));
    writeFileSync(imagePath, encodeRGB(width, 1100, Buffer.alloc(width * 1100 * 3)));
    assert.throws(() => loadCaptures(directory), /Invalid capture dimensions/);
    // A viewport-only page is not a valid fresh PR capture, even on the base.
    writeFileSync(geometryPath, JSON.stringify({overflow: 0}));
    assert.throws(() => loadCaptures(directory), /Invalid full-page capture coverage/);
    // A genuinely short page still has a full-page coverage record.
    writeFileSync(geometryPath, JSON.stringify({overflow: 0, captureHeight: 1100, documentHeight: 1100}));
    const short = loadCaptures(directory);
    const [heightChange] = compareCaptures(before, short, path.join(directory, 'review'));
    assert.equal(heightChange.kind, 'changed');
    assert.equal(heightChange.geometryChanged, true);
  } finally {
    rmSync(directory, {recursive: true, force: true});
  }
});

test('menu captures use the viewport and cannot silently omit planned screenshots', () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'wcm-menu-'));
  try {
    const menu = 'menu-drawer-admin__390__dark';
    const geometry = path.join(directory, `${menu}.json`);
    const reportFile = path.join(directory, 'report.json');
    writeFileSync(path.join(directory, `${menu}.png`), encodeRGB(390, 1100, Buffer.alloc(390 * 1100 * 3)));
    writeFileSync(geometry, JSON.stringify({overflow: 0, captureHeight: 1100}));
    writeFileSync(reportFile, JSON.stringify({...report, failed: 0, results: [{id: menu}], expectedIds: [menu]}));
    assert.equal(loadCaptures(directory).entries.size, 1);
    writeFileSync(geometry, JSON.stringify({overflow: 0, captureHeight: 1100, documentHeight: 1100}));
    assert.throws(() => loadCaptures(directory), /Invalid full-page capture coverage/);
    writeFileSync(geometry, JSON.stringify({overflow: 0, captureHeight: 1100}));
    writeFileSync(reportFile, JSON.stringify({...report, failed: 0, results: [{id: menu}], expectedIds: [menu, 'menu-drawer-user__390__dark']}));
    assert.throws(() => loadCaptures(directory), /Incomplete planned capture set/);
  } finally {
    rmSync(directory, {recursive: true, force: true});
  }
});


test('declared transient overlays use a viewport without weakening normal page coverage', () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'wcm-overlay-'));
  try {
    const overlay = 'operation-photo-upload__390__dark';
    const geometryPath = path.join(directory, `${overlay}.json`);
    writeFileSync(path.join(directory, `${overlay}.png`), encodeRGB(390, 1100, Buffer.alloc(390 * 1100 * 3)));
    writeFileSync(path.join(directory, 'report.json'), JSON.stringify({...report, failed: 0, results: [{id: overlay}], expectedIds: [overlay]}));
    writeFileSync(geometryPath, JSON.stringify({overflow: 0, captureHeight: 1100}));
    assert.equal(loadCaptures(directory).entries.size, 1);
    writeFileSync(geometryPath, JSON.stringify({overflow: 0, captureHeight: 1100, documentHeight: 1100}));
    assert.throws(() => loadCaptures(directory), /Invalid full-page capture coverage/);
  } finally {rmSync(directory, {recursive: true, force: true});}
});


test('viewport header comparison ignores the reported invisible 52px page growth', () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'wcm-header-extent-'));
  try {
    const headerId = 'capture-header-long-name__320__dark';
    const geometry = {
      overflow: 0, main: [0, 103, 320, 7699], header: [0, 0, 320, 103],
      heading: [14, 594.97, 292, 187.75], panel: [14, 794.72, 141.5, 105],
      grid: null, field: null, dialog: null, footer: null, scrollbar: 0, captureHeight: 1100,
    };
    const image = encodeRGB(320, 1100, Buffer.alloc(320 * 1100 * 3, 42));
    for (const [side, mainHeight] of [['base', 7699], ['head', 7751]]) {
      const captures = path.join(directory, side);
      mkdirSync(captures);
      writeFileSync(path.join(captures, 'report.json'), JSON.stringify({...report, failed: 0, results: [{id: headerId}], expectedIds: [headerId]}));
      writeFileSync(path.join(captures, `${headerId}.png`), image);
      writeFileSync(path.join(captures, `${headerId}.json`), JSON.stringify({...geometry, main: [0, 103, 320, mainHeight]}));
    }
    const output = path.join(directory, 'review');
    const base = path.join(directory, 'base');
    const head = path.join(directory, 'head');
    execFileSync(process.execPath, ['scripts/visual-compare.js', base, head, output]);
    const result = JSON.parse(readFileSync(path.join(output, 'changes.json'), 'utf8'));
    assert.deepEqual(result, {total: 1, changes: [], ignored: []});
    assert.equal(existsSync(path.join(output, `${headerId}-geometry.json`)), false);
    assert.equal(existsSync(path.join(output, `${headerId}-diff.png`)), false);
    assert.deepEqual(loadCaptures(base).entries.get(headerId).geometry, geometry, 'raw capture measurements are retained');
    assert.equal(loadCaptures(head).entries.get(headerId).geometry.main[3], 7751);
    const before = loadCaptures(base);
    const after = loadCaptures(head);
    const original = after.entries.get(headerId);
    const moved = {...original, geometry: {...original.geometry, header: [0, 0, 320, 104]}};
    after.entries.set(headerId, moved);
    const [change] = compareCaptures(before, after, output);
    assert.equal(change.percent, 0);
    assert.equal(change.geometryChanged, true, 'visible geometry is reviewed even at zero pixel difference');
    const measured = JSON.parse(readFileSync(path.join(output, `${headerId}-geometry.json`), 'utf8'));
    assert.deepEqual(measured.before.main, [0, 103, 320, 997]);
    assert.deepEqual(measured.after.main, measured.before.main);
    after.entries.set(headerId, {...moved, geometry: {...moved.geometry, main: [0, 103, 320, 8000]}});
    assert.equal(compareCaptures(before, after, output)[0].digest, change.digest, 'invisible extent does not invalidate approval');
    after.entries.set(headerId, {...original, geometry: {...original.geometry, overflow: 2}});
    assert.throws(() => compareCaptures(before, after, output), /horizontal overflow/);
    after.entries.set(headerId, {...original, geometry: {...original.geometry, scrollbar: 1}});
    assert.equal(compareCaptures(before, after, output)[0].geometryChanged, true);
  } finally {rmSync(directory, {recursive: true, force: true});}
});

test('menus, overlays and fitted modals ignore offscreen geometry but review visible edges and pixels', () => {
  const output = mkdtempSync(path.join(tmpdir(), 'wcm-viewport-extent-'));
  try {
    for (const [captureId, height] of [
      ['menu-drawer-admin__390__dark', 1100],
      ['operation-photo-upload__390__dark', 1100],
      ['modal-flight-expanded__390__dark', 1800],
    ]) {
      const width = 390;
      const pixels = Buffer.alloc(width * height * 3, 42);
      const image = encodeRGB(width, height, pixels);
      const geometry = {overflow: 0, captureHeight: height, main: [0, -20, width, height + 1000],
        panel: [10, height - 20, 200, 80], grid: [10, height + 5, 200, 10], field: null,
        dialog: [10, 10, 360, 500], footer: [10, 460, 360, 44]};
      const before = {report, entries: new Map([[captureId, {image, geometry}]])};
      const changed = {...geometry, main: [0, -40, width, height + 2000],
        panel: [10, height - 20, 200, 200], grid: [20, height + 100, 250, 20], field: [10, height, 20, 10]};
      const after = {report, entries: new Map([[captureId, {image, geometry: changed}]])};
      assert.deepEqual(compareCaptures(before, after, output), [], captureId);
      for (const delta of [
        {main: [0, 20, width, height + 2000]},
        {panel: [10, height - 20, 200, 10]},
        {grid: [10, height - 1, 200, 20]},
        {dialog: [10, 10, 360, 501]},
        {footer: [10, 460, 360, 43]},
      ]) {
        after.entries.set(captureId, {image, geometry: {...changed, ...delta}});
        assert.equal(compareCaptures(before, after, output)[0].geometryChanged, true, captureId + JSON.stringify(delta));
      }
      pixels.fill(200, 0, 300);
      after.entries.set(captureId, {image: encodeRGB(width, height, pixels), geometry: changed});
      const [change] = compareCaptures(before, after, output);
      assert.equal(change.kind, 'changed');
      assert.equal(change.geometryChanged, false, 'pixel difference is independent of invisible geometry');
      assert.ok(change.percent > 0);
    }
  } finally {rmSync(output, {recursive: true, force: true});}
});

test('full-page capture geometry stays reviewable below the ordinary viewport', () => {
  const output = mkdtempSync(path.join(tmpdir(), 'wcm-full-page-extent-'));
  try {
    const pageId = 'settings__390__dark';
    const height = 2200;
    const image = encodeRGB(390, height, Buffer.alloc(390 * height * 3));
    const geometry = {overflow: 0, captureHeight: height, documentHeight: height, panel: [14, 1600, 362, 100]};
    const before = {report, entries: new Map([[pageId, {image, geometry}]])};
    const after = {report, entries: new Map([[pageId, {image, geometry: {...geometry, panel: [14, 1652, 362, 100]}}]])};
    const [change] = compareCaptures(before, after, output);
    assert.equal(change.geometryChanged, true);
    assert.equal(change.percent, 0);
  } finally {rmSync(output, {recursive: true, force: true});}
});


test('SVG edge rounding is separately reviewable without increasing the ordinary pixel budget', () => {
  const output = mkdtempSync(path.join(tmpdir(), 'wcm-svg-rounding-'));
  try {
    const width = 400, height = 400;
    const a = Buffer.alloc(width * height * 3, 10);
    const b = Buffer.from(a);
    for (let y = 10; y < 312; y++) {
      const at = (y * width + 50) * 3;
      a.set([65, 72, 75], at);
      b.set([65, 72, 76], at);
    }
    const svgEvidence = [{bounds: [40, 0, 60, 350], digest: 'a'.repeat(64)}];
    const geometry = {overflow: 0, main: [0, 0, width, height]};
    const before = {report, entries: new Map([[id, {image: encodeRGB(width, height, a), geometry, svgEvidence}]])};
    const entry = {image: encodeRGB(width, height, b), geometry, svgEvidence};
    const after = {report, entries: new Map([[id, entry]])};
    const ignored = [];
    assert.deepEqual(compareCaptures(before, after, output, ignored), []);
    assert.equal(ignored[0].kind, 'svg-rounding-noise');
    assert.equal(ignored[0].percent, 0.189);
    const diff = decodePNG(readFileSync(path.join(output, `${id}-diff.png`)));
    const at = (10 * width + 50) * 3;
    assert.deepEqual([...diff.pixels.subarray(at, at + 3)], [255, 29, 45], 'exact difference remains visible');
    after.entries.set(id, {...entry, svgEvidence: undefined});
    assert.equal(compareCaptures(before, after, output)[0].kind, 'changed');
    after.entries.set(id, {...entry, svgEvidence: [{...svgEvidence[0], digest: 'b'.repeat(64)}]});
    assert.equal(compareCaptures(before, after, output)[0].kind, 'changed');
    after.entries.set(id, {...entry, geometry: {...geometry, main: [1, 0, width, height]}});
    assert.equal(compareCaptures(before, after, output)[0].geometryChanged, true);
  } finally {rmSync(output, {recursive: true, force: true});}
});


test('fresh captures require matching raster profile and report CPU-independent color diagnostics', () => {
  const output = mkdtempSync(path.join(tmpdir(), 'wcm-raster-profile-'));
  try {
    const rendering = {rasterFlags: ['--disable-skia-runtime-opts'], architecture: 'x64', platform: 'linux', cpu: 'first CPU'};
    const before = {report: {...report, rendering}, entries: new Map([[id, capture(100)]])};
    const after = {report: {...report, rendering: {...rendering, cpu: 'other CPU'}}, entries: new Map([[id, capture(101)]])};
    const [change] = compareCaptures(before, after, output);
    // Equal rendering profile does not make an actual color change exempt.
    assert.equal(change.kind, 'changed');
    assert.deepEqual(change.rgbDelta, {maximum: 1, one: 1, two: 0, aboveTwo: 0, outsideImage: 0});
    after.report.rendering.rasterFlags = [];
    assert.throws(() => compareCaptures(before, after, output), /rendering rasterFlags/);
    after.report.rendering = {...rendering, architecture: 'arm64'};
    assert.throws(() => compareCaptures(before, after, output), /rendering architecture/);
    after.report = report;
    assert.throws(() => compareCaptures(before, after, output), /rendering rasterFlags/);
  } finally {rmSync(output, {recursive: true, force: true});}
});


test('scattered two-level corner rounding in tall captures needs no approval', () => {
  const output = mkdtempSync(path.join(tmpdir(), 'wcm-edge-rounding-'));
  try {
    const width = 390, height = 2800;
    const a = Buffer.alloc(width * height * 3, 25);
    const b = Buffer.from(a);
    // Eighteen small groups of three antialiased edge pixels reproduce the
    // reported 54-pixel, 0.005% difference on a long mobile edit dialog.
    const positions = [];
    for (let group = 0; group < 18; group++) {
      const pos = (1100 + Math.floor(group / 2) * 60) * width + (group % 2 ? 350 : 30);
      positions.push(pos, pos + 1, pos + width);
    }
    for (const [i, pos] of positions.entries()) {
      a.fill(65, pos * 3, pos * 3 + 3);
      b.fill(65 + (i < 6 ? 2 : 1), pos * 3, pos * 3 + 3);
    }
    const geometry = {overflow: 0, captureHeight: height, main: [0, 0, width, height]};
    const before = {report, entries: new Map([[id, {image: encodeRGB(width, height, a), geometry}]])};
    const entry = {image: encodeRGB(width, height, b), geometry};
    const after = {report, entries: new Map([[id, entry]])};
    const ignored = [];
    assert.deepEqual(compareCaptures(before, after, output, ignored), []);
    assert.equal(ignored.length, 1);
    assert.equal(ignored[0].kind, 'edge-rounding-noise');
    assert.equal(ignored[0].percent, 0.005);
    assert.deepEqual(ignored[0].rgbDelta, {maximum: 2, one: 48, two: 6, aboveTwo: 0, outsideImage: 0});
    assert.deepEqual(readFileSync(path.join(output, `${id}-before.png`)), before.entries.get(id).image);
    assert.deepEqual(readFileSync(path.join(output, `${id}-after.png`)), entry.image);
    const diff = decodePNG(readFileSync(path.join(output, `${id}-diff.png`)));
    const at = positions[0] * 3;
    assert.deepEqual([...diff.pixels.subarray(at, at + 3)], [255, 29, 45]);
    after.entries.set(id, {...entry, geometry: {...geometry, main: [1, 0, width, height]}});
    assert.equal(compareCaptures(before, after, output)[0].geometryChanged, true);
    b[at] = 68;
    after.entries.set(id, {...entry, image: encodeRGB(width, height, b)});
    assert.equal(compareCaptures(before, after, output)[0].kind, 'changed');
    b[at] = 67;
    after.entries.set(id, {...entry, image: encodeRGB(width, height - 1, b)});
    assert.equal(compareCaptures(before, after, output)[0].kind, 'changed');
  } finally {rmSync(output, {recursive: true, force: true});}
});


test('edge rounding does not excuse long lines, flat regions or dense scattered changes', () => {
  const output = mkdtempSync(path.join(tmpdir(), 'wcm-edge-guards-'));
  try {
    const width = 390, height = 2800;
    const geometry = {overflow: 0, captureHeight: height};
    const row = 1500 * width;
    for (const [name, positions, edge] of [
      ['continuous line', Array.from({length: 54}, (_, i) => row + 30 + i), true],
      ['flat region', Array.from({length: 54}, (_, i) => row + 5 * i), false],
      ['dense scattered changes', Array.from({length: 49}, (_, i) => row + 30 + 2 * (i % 7) + 2 * width * Math.floor(i / 7)), true],
    ]) {
      const a = Buffer.alloc(width * height * 3, 25);
      const b = Buffer.from(a);
      for (const pos of positions) {
        const value = edge ? 65 : 25;
        a.fill(value, pos * 3, pos * 3 + 3);
        b.fill(value + 1, pos * 3, pos * 3 + 3);
      }
      const before = {report, entries: new Map([[id, {image: encodeRGB(width, height, a), geometry}]])};
      const after = {report, entries: new Map([[id, {image: encodeRGB(width, height, b), geometry}]])};
      const ignored = [];
      assert.equal(compareCaptures(before, after, output, ignored)[0].kind, 'changed', name);
      assert.equal(ignored.length, 0, name);
    }
  } finally {rmSync(output, {recursive: true, force: true});}
});



test('repeated form corners remain reviewable without a global pixel budget', () => {
  const output = mkdtempSync(path.join(tmpdir(), 'wcm-edge-repeated-corners-'));
  try {
    // The first case reproduces the exact counts from the mobile new-bottle
    // capture: 26 L-shaped 2-by-2 corner groups, 46 one-level and 32 two-level
    // differences in a 390-by-1850 image (0.011%). The remaining cases greatly
    // exceed the former 0.01% budget on both short and very long pages.
    for (const [height, groups] of [[1850, 26], [1100, 100], [10000, 800]]) {
      const width = 390;
      const geometry = {overflow: 0, captureHeight: height};
      const a = Buffer.alloc(width * height * 3, 251);
      const b = Buffer.from(a);
      const positions = [];
      for (let group = 0; group < groups; group++) {
        const x = 25 + 35 * (group % 10);
        const y = 30 + 80 * Math.floor(group / 10);
        const pos = y * width + x;
        positions.push(pos, pos + 1, pos + width);
      }
      for (const [i, pos] of positions.entries()) {
        a.fill(220, pos * 3, pos * 3 + 3);
        b.fill(220 + (i < 32 ? 2 : 1), pos * 3, pos * 3 + 3);
      }
      const before = {report, entries: new Map([[id, {image: encodeRGB(width, height, a), geometry}]])};
      const after = {report, entries: new Map([[id, {image: encodeRGB(width, height, b), geometry}]])};
      const ignored = [];
      assert.deepEqual(compareCaptures(before, after, output, ignored), []);
      assert.equal(ignored.length, 1);
      assert.equal(ignored[0].kind, 'edge-rounding-noise');
      assert.deepEqual(ignored[0].rgbDelta, {maximum: 2, one: groups * 3 - 32, two: 32, aboveTwo: 0, outsideImage: 0});
      if (height === 1850) assert.equal(ignored[0].percent, 0.011);
    }
  } finally {rmSync(output, {recursive: true, force: true});}
});

test('HTML comparison keeps full screenshots in the document scroll flow', () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'wcm-html-report-'));
  try {
    const pageId = 'settings__390__light';
    const width = 390, height = 2200;
    for (const [name, value] of [['base', 100], ['head', 200]]) {
      const captureDirectory = path.join(directory, name);
      mkdirSync(captureDirectory);
      writeFileSync(path.join(captureDirectory, 'report.json'), JSON.stringify({
        ...report, failed: 0, results: [{id: pageId}],
      }));
      writeFileSync(path.join(captureDirectory, `${pageId}.json`), JSON.stringify({
        overflow: 0, captureHeight: height, documentHeight: height,
      }));
      writeFileSync(path.join(captureDirectory, `${pageId}.png`), encodeRGB(width, height, Buffer.alloc(width * height * 3, value)));
    }
    const output = path.join(directory, 'review');
    execFileSync(process.execPath, ['scripts/visual-compare.js', path.join(directory, 'base'), path.join(directory, 'head'), output]);
    const html = readFileSync(path.join(output, 'index.html'), 'utf8');
    const articleStyle = /article\{([^}]+)\}/.exec(html)?.[1];
    assert.ok(articleStyle);
    assert.match(articleStyle, /grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/);
    assert.doesNotMatch(articleStyle, /(?:max-height|overflow|height):/);
    assert.match(html, /img\{[^}]*height:auto/);
    for (const label of ['before', 'after', 'diff']) {
      assert.ok(html.includes(`href="${pageId}-${label}.png"`));
      assert.ok(existsSync(path.join(output, `${pageId}-${label}.png`)));
    }
  } finally {
    rmSync(directory, {recursive: true, force: true});
  }
});
