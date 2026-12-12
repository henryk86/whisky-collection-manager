/** Compare fresh captures and write a portable HTML review report. */
import {createHash} from 'node:crypto';
import {
  readFileSync, writeFileSync, mkdirSync, readdirSync,
  copyFileSync
} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {scenarios} from './visual-scenarios.js';
import {comparePNG, decodePNG} from './visual-png.js';
import {viewportGeometry} from './visual-policy.js';
import {isSVGRoundingNoise, validSVGRegions} from './visual-svg.js';

/**
 * Distinguishes document captures from intentional viewport-only screenshots.
 * @param {string} id Stable screenshot identifier.
 * @return {boolean} Whether the entire document is required.
 */
function isFullPageCapture(id) {
  return !id.startsWith('modal-') && !id.startsWith('menu-') &&
    !scenarios.find(scenario => scenario.name === id.split('__')[0])?.overlay;
}

/**
 * Load a complete capture set, rejecting missing or unexpected images.
 * @param {string} directory Capture output directory.
 * @return {!Object} Capture metadata and images indexed by ID.
 */
export function loadCaptures(directory) {
  const report = JSON.parse(readFileSync(path.join(directory, 'report.json'), 'utf8'));
  if (report.failed !== 0 || !report.browser || !report.results?.length) {
    throw new Error('Capture failed or is empty');
  }
  const entries = new Map();
  for (const {id} of report.results) {
    if (!/^[a-z0-9-]+__\d+__(light|dark)$/.test(id) || entries.has(id)) {
      throw new Error(`Invalid or duplicate screenshot ID: ${id}`);
    }
    const image = readFileSync(path.join(directory, `${id}.png`));
    const {svgEvidence, ...geometry} = JSON.parse(readFileSync(path.join(directory, `${id}.json`), 'utf8'));
    if (svgEvidence !== undefined && !validSVGRegions(svgEvidence)) throw new Error(`Invalid SVG evidence: ${id}`);
    const decoded = decodePNG(image);
    const modal = id.startsWith('modal-');
    const fullPage = isFullPageCapture(id);
    const expectedHeight = fullPage || id.startsWith('modal-flight-expanded__') ? geometry.captureHeight : modal ? (geometry.captureHeight ?? 1100) : 1100;
    if ((fullPage && (!Number.isInteger(geometry.documentHeight) ||
      geometry.documentHeight < 1 || geometry.documentHeight > 20000 ||
      expectedHeight !== Math.max(1100, geometry.documentHeight))) ||
      (!fullPage && geometry.documentHeight !== undefined)) {
      throw new Error(`Invalid full-page capture coverage: ${id}`);
    }
    if (decoded.width !== Number(id.split('__')[1]) || !Number.isInteger(expectedHeight) || expectedHeight < 1100 ||
      decoded.height !== expectedHeight ||
      !Number.isFinite(geometry.overflow)) {
      throw new Error(`Invalid capture dimensions or geometry: ${id}`);
    }
    entries.set(id, {image, geometry, svgEvidence});
  }
  if (readdirSync(directory).filter(n => n.endsWith('.png')).length !== entries.size) throw new Error('Unexpected captures');
  if (report.expectedIds && (new Set(report.expectedIds).size !== report.expectedIds.length || entries.size !== report.expectedIds.length || report.expectedIds.some(id => !entries.has(id)))) throw new Error('Incomplete planned capture set');
  return {report, entries};
}

/**
 * Serialize geometry independently of property insertion order.
 * @param {!Object} geometry Measured bounding rectangles and overflow.
 * @return {string} Stable geometry representation.
 */
function geometryJSON(geometry) {
  return JSON.stringify(Object.fromEntries(Object.entries(geometry).sort(([a], [b]) => a.localeCompare(b))));
}

/**
 * Hash rendered pixels and comparable geometry, not PNG compression metadata
 * or invisible background extent. Use decoded image dimensions, not the
 * nominal viewport or the document height, to establish the capture bounds.
 * @param {string} id Stable screenshot identifier.
 * @param {?Object} entry Screenshot and geometry, or null if absent.
 * @return {{digest: string, geometry: ?Object}} Fingerprint and comparable geometry.
 */
function fingerprint(id, entry) {
  if (!entry) return {digest: 'absent', geometry: null};
  const {width, height, channels, pixels} = decodePNG(entry.image);
  const geometry = isFullPageCapture(id) ? entry.geometry : viewportGeometry(entry.geometry, width, height);
  const digest = createHash('sha256').update(`${width}:${height}:${channels}:`).update(pixels).update(geometryJSON(geometry)).digest('hex');
  return {digest, geometry};
}

/**
 * Accept small pixel differences with identical image dimensions.
 * @param {!Object} difference Exact PNG comparison result.
 * @return {boolean} Whether the differences are below the pixel budget.
 */
function isRenderingNoise(difference) {
  const [aw, ah, bw, bh] = difference.dimensions;
  if (aw !== bw || ah !== bh || difference.changed > aw * Math.min(ah, 1100) * 0.0001) {
    return false;
  }
  return true;
}

/**
 * Produce reviewable differences. Overflow is a hard failure, not approval.
 * @param {!Object} before Loaded base captures.
 * @param {!Object} after Loaded candidate captures.
 * @param {string} output Report directory.
 * @param {!Array<!Object>=} ignored Output records for tolerated noise.
 * @return {!Array<!Object>} Changed capture records.
 */
export function compareCaptures(before, after, output, ignored = []) {
  for (const key of ['browser', 'snapshotClock', 'timezone', 'locale']) {
    if (before.report[key] !== after.report[key]) {
      throw new Error(`Incompatible capture environment: ${key}`);
    }
  }
  for (const key of ['rasterFlags', 'architecture', 'platform']) {
    if (JSON.stringify(before.report.rendering?.[key]) !== JSON.stringify(after.report.rendering?.[key])) {
      throw new Error(`Incompatible capture environment: rendering ${key}`);
    }
  }
  mkdirSync(output, {recursive: true});
  const ids = [...new Set([...before.entries.keys(), ...after.entries.keys()])].sort();
  const changes = [];
  for (const id of ids) {
    const a = before.entries.get(id);
    const b = after.entries.get(id);
    if (b && b.geometry.overflow > 1) {
      throw new Error(`${id}: horizontal overflow`);
    }
    const {digest: left, geometry: leftGeometry} = fingerprint(id, a);
    const {digest: right, geometry: rightGeometry} = fingerprint(id, b);
    if (left === right) continue;
    const difference = a && b ? comparePNG(a.image, b.image, 0) : null;
    const kind = !a ? 'new' : !b ? 'removed' : 'changed';
    const digest = createHash('sha256').update(`${id}:${left}:${right}`).digest('hex');
    if (a) writeFileSync(path.join(output, `${id}-before.png`), a.image);
    if (b) writeFileSync(path.join(output, `${id}-after.png`), b.image);
    if (difference) writeFileSync(path.join(output, `${id}-diff.png`), difference.diff);
    const geometryChanged = Boolean(a && b && geometryJSON(leftGeometry) !== geometryJSON(rightGeometry));
    if (geometryChanged) {
      writeFileSync(path.join(output, `${id}-geometry.json`),
        JSON.stringify({before: leftGeometry, after: rightGeometry}, null, 2));
    }
    const record = {
      id, kind, digest, geometryChanged,
      percent: difference?.percent ?? null,
      rgbDelta: difference?.rgbDelta ?? null,
    };
    if (difference && !geometryChanged && isRenderingNoise(difference)) {
      ignored.push({...record, kind: 'rendering-noise'});
    } else if (difference && !geometryChanged && isSVGRoundingNoise(a.image, b.image, a.svgEvidence, b.svgEvidence)) {
      ignored.push({...record, kind: 'svg-rounding-noise'});
    } else if (difference && !geometryChanged && difference.sparseEdgeRounding) {
      ignored.push({...record, kind: 'edge-rounding-noise'});
    } else {
      changes.push(record);
    }
  }
  return changes;
}

/**
 * Write the report, including individual before, after and diff images.
 * @param {!Array<!Object>} changes Changed capture records.
 * @param {string} output Report directory.
 * @param {!Array<!Object>} ignored Tolerated rendering noise.
 */
function htmlReport(changes, output, ignored) {
  const rows = [...changes, ...ignored].map(({id, kind, percent, geometryChanged, rgbDelta}) => {
    const images = ['before', 'after', 'diff'].map(label => {
      if ((kind === 'new' && label !== 'after') || (kind === 'removed' && label !== 'before')) return '<div></div>';
      return `<div>${label}<br><a href="${id}-${label}.png">` + `<img src="${id}-${label}.png" loading="lazy"></a></div>`;
    }).join('');
    const geometry = geometryChanged ? `<p><a href="${id}-geometry.json">Geometry changed (JSON)</a></p>` : '';
    const color = rgbDelta ? `<p>Exact RGB differences: maximum ${rgbDelta.maximum}/255 per channel; ` +
      `${rgbDelta.one} pixel(s) at 1, ${rgbDelta.two} at 2, ${rgbDelta.aboveTwo} above 2; ` +
      `${rgbDelta.outsideImage} outside the shared image area.</p>` : '';
    return `<section><h2>${id} (${kind}, ${percent ?? '-'}%)</h2>` + `${geometry}${color}<article>${images}</article></section>`;
  }).join('');
  const style = 'body{font:16px sans-serif;margin:24px}article{display:grid;' +
    'grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;align-items:start}' +
    'img{display:block;width:100%;height:auto;box-sizing:border-box;border:1px solid #aaa}section{margin-bottom:32px}';
  writeFileSync(path.join(output, 'index.html'), '<!doctype html>' + '<meta charset="utf-8"><title>Visual comparison</title>' +
    `<style>${style}</style><h1>${changes.length} visual changes</h1>` +
    `<p>${ignored.length} tolerated rendering differences</p>${rows}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [base, head, output] = process.argv.slice(2);
  const before = loadCaptures(base);
  const after = loadCaptures(head);
  const ignored = [];
  const changes = compareCaptures(before, after, output, ignored);
  htmlReport(changes, output, ignored);
  copyFileSync(path.join(base, 'report.json'), path.join(output, 'base-report.json'));
  copyFileSync(path.join(head, 'report.json'), path.join(output, 'head-report.json'));
  writeFileSync(path.join(output, 'changes.json'), JSON.stringify({
    total: after.entries.size, changes, ignored,
  }));
  console.log(`${changes.length} visual changes; ${ignored.length} tolerated`);
}
