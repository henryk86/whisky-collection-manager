/** @typedef {import('../../../shared/warehouse-bottle-contour.js').BottleSilhouette} BottleSilhouette */

// Five millimetres of free space on each side of the estimated bottle envelope.
export const WAREHOUSE_BOTTLE_PADDING = 0.005;

/**
 * Estimates a round bottle's physical envelope from its visible profile and
 * nominal fill volume. Glass, headspace and neck occupy part of the outer
 * volume; 70% is an illustrative, not manufacturer-specific, fill fraction.
 * @param {{volumeMl?: number|null, volumeType?: string}} bottle Physical bottle data.
 * @param {?BottleSilhouette=} silhouette Measured cutout, if available.
 * @return {{width: number, height: number, depth: number}} Estimated dimensions in metres.
 */
export function estimateWarehouseBottleSize(bottle, silhouette = null) {
  const specified = Number(bottle.volumeMl);
  const ml = Number.isFinite(specified) && specified > 0 ? specified : bottle.volumeType === 'sample' ? 50 : 700;
  if (silhouette && silhouette.width > 0 && silhouette.height > 0 && silhouette.volume > 0) {
    const scale = Math.cbrt(ml / 1e6 / (0.7 * silhouette.volume));
    const width = silhouette.width * scale, height = silhouette.height * scale;
    // Reject implausible non-bottle silhouettes rather than independently clamping axes.
    if (width / height >= 0.08 && width / height <= 1.5 && Number.isFinite(width + height)) {
      return {width, height, depth: width};
    }
  }
  const scale = Math.cbrt(ml / 700);
  return {width: 0.08 * scale, height: 0.29 * scale, depth: 0.08 * scale};
}

/**
 * Fits a bottle uniformly to one compartment, then packs variable-size rows
 * with fixed padding. Width, height and depth are never scaled independently.
 * Earlier bottles keep priority; smaller bottles may fill an earlier row.
 * @param {Array<{bottle: *, size: {width: number, height: number, depth: number}}>} entries Estimated bottle envelopes.
 * @param {number} width Clear compartment width in metres.
 * @param {number} depth Clear compartment depth in metres.
 * @param {number} height Clear compartment height in metres.
 * @return {Array<{bottle: *, width: number, height: number, depth: number, along: number, forward: number}>} Positioned envelopes in shelf-local coordinates.
 */
export function packWarehouseBottles(entries, width, depth, height) {
  const padding = WAREHOUSE_BOTTLE_PADDING;
  const tolerance = 1e-9;
  if (Math.min(width, depth) <= 2 * padding || height <= 0) return [];
  /** @type {Array<{width: number, depth: number, bottles: Array<{bottle: *, width: number, height: number, depth: number}>}>} */
  const rows = [];
  let usedDepth = 0;
  for (const {bottle, size} of entries) {
    const scale = Math.min(1, height / size.height, (width - 2 * padding) / size.width, (depth - 2 * padding) / size.depth);
    const item = {bottle, width: size.width * scale, height: size.height * scale, depth: size.depth * scale};
    const slotWidth = item.width + 2 * padding, slotDepth = item.depth + 2 * padding;
    let row = rows.find(row => row.width + slotWidth <= width + tolerance &&
      usedDepth + Math.max(0, slotDepth - row.depth) <= depth + tolerance);
    if (!row) {
      if (usedDepth + slotDepth > depth + tolerance) continue;
      row = {width: 0, depth: 0, bottles: []};
      rows.push(row);
    }
    usedDepth += Math.max(0, slotDepth - row.depth);
    row.depth = Math.max(row.depth, slotDepth);
    row.width += slotWidth;
    row.bottles.push(item);
  }
  let occupiedDepth = 0;
  const result = [];
  for (const row of rows) {
    let offset = -row.width / 2;
    for (const item of row.bottles) {
      result.push({...item, along: offset + padding + item.width / 2,
        forward: depth / 2 - occupiedDepth - padding - item.depth / 2});
      offset += item.width + 2 * padding;
    }
    occupiedDepth += row.depth;
  }
  return result;
}
