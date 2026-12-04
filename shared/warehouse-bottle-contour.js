export const WAREHOUSE_BOTTLE_ALPHA_TEST = 0.45;

/**
 * @typedef {{left: number, top: number, width: number, height: number, volume: number, transparent: number}} BottleSilhouette
 * Bounds in pixels and rotational envelope volume in cubic pixels.
 */

/**
 * Measures the visible silhouette and integrates circular cross sections across
 * its height. Transparent margins and holes inside the glass are not volume.
 * @param {Uint8Array|Uint8ClampedArray} pixels RGBA pixels in row-major order.
 * @param {number} width Source width in pixels.
 * @param {number} height Source height in pixels.
 * @return {?BottleSilhouette} Visible bounds and approximate outer volume, or null for an empty image.
 */
export function warehouseBottleSilhouette(pixels, width, height) {
  let left = width, top = height, right = -1, bottom = -1, transparent = 0, volume = 0;
  for (let y = 0; y < height; y++) {
    let rowLeft = width, rowRight = -1;
    for (let x = 0; x < width; x++) {
      const alpha = pixels[(y * width + x) * 4 + 3];
      if (alpha < 128) transparent++;
      if (alpha < WAREHOUSE_BOTTLE_ALPHA_TEST * 255) continue;
      rowLeft = Math.min(rowLeft, x);
      rowRight = x;
    }
    if (rowRight < rowLeft) continue;
    left = Math.min(left, rowLeft);
    right = Math.max(right, rowRight);
    top = Math.min(top, y);
    bottom = y;
    volume += Math.PI / 4 * (rowRight - rowLeft + 1) ** 2;
  }
  if (right < left || bottom < top) return null;
  return {left, top, width: right - left + 1, height: bottom - top + 1, volume, transparent};
}
