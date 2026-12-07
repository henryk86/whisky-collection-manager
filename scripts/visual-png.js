/** Dependency-free PNG comparator for Chromium RGB/RGBA (8 bit) screenshots. */
import {inflateSync, deflateSync} from 'node:zlib';
const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const crcTable = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let n = i; for (let j = 0; j < 8; j++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; crcTable[i] = n >>> 0;
}
/**
 * Calculates the PNG chunk checksum with the PNG CRC-32 polynomial.
 * @param {Uint8Array} data Bytes covered by the checksum.
 * @return {number} Unsigned 32-bit CRC.
 */
function crc32(data) {
  let crc = 0xffffffff; for (const byte of data) crc = crcTable[(crc ^ byte) & 255] ^ (crc >>> 8); return (crc ^ 0xffffffff) >>> 0;
}

/**
 * Encodes a PNG chunk with its length, type, data and CRC.
 * @param {string} type Four-character chunk type.
 * @param {Buffer} data Chunk payload.
 * @return {Buffer} Complete binary chunk.
 */
function chunk(type, data) {
  const header = Buffer.from(type, 'ascii'); const length = Buffer.alloc(4); length.writeUInt32BE(data.length);
  const check = Buffer.alloc(4); check.writeUInt32BE(crc32(Buffer.concat([header, data])));
  return Buffer.concat([length, header, data, check]);
}

/**
 * Parses png for visual png.
 *
 * @param {Buffer} bytes PNG screenshot bytes, including the PNG signature and chunks.
 * @return {!Object} Decoded image width, height, channel count and pixel buffer.
 */
export function decodePNG(bytes) {
  if (!bytes.subarray(0, 8).equals(sig)) throw new Error('Not a PNG screenshot');
  let offset = 8, width = 0, height = 0, channels = 0, bitDepth = 0, interlace = 0;
  const idat = [];
  while (offset < bytes.length) {
    const size = bytes.readUInt32BE(offset); const type = bytes.toString('ascii', offset + 4, offset + 8);
    const data = bytes.subarray(offset + 8, offset + 8 + size); offset += size + 12;
    if (type === 'IHDR') {
      width = data.readUInt32BE(0); height = data.readUInt32BE(4); bitDepth = data[8]; channels = data[9] === 2 ? 3 : data[9] === 6 ? 4 : 0; interlace = data[12];
    }
    else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
  }
  if (!channels || bitDepth !== 8 || interlace !== 0 || !width || !height) throw new Error('Unsupported PNG format (expected 8-bit noninterlaced RGB/RGBA)');
  const input = inflateSync(Buffer.concat(idat)); const stride = width * channels;
  const output = Buffer.allocUnsafe(stride * height); let pos = 0;
  for (let row = 0; row < height; row++) {
    const filter = input[pos++]; const at = row * stride;
    for (let x = 0; x < stride; x++) {
      const val = input[pos++]; const left = x >= channels ? output[at + x - channels] : 0;
      const top = row ? output[at - stride + x] : 0;
      const topLeft = row && x >= channels ? output[at - stride + x - channels] : 0;
      let pred = 0;
      if (filter === 1) pred = left;
      else if (filter === 2) pred = top;
      else if (filter === 3) pred = Math.floor((left + top) / 2);
      else if (filter === 4) {
        const p = left + top - topLeft;
        const a = Math.abs(p - left), b = Math.abs(p - top), c = Math.abs(p - topLeft);
        pred = a <= b && a <= c ? left : b <= c ? top : topLeft;
      } else if (filter !== 0) throw new Error(`Unsupported PNG filter ${filter}`);
      output[at + x] = (val + pred) & 255;
    }
  }
  return {width, height, channels, pixels: output};
}

/**
 * Rejects an expanded-modal screenshot with exposed, undimmed background pixels.
 * A backdrop composited over white bounds each RGB channel regardless of the
 * underlying page content. Exclude the dialog and its antialiased edges.
 * @param {Buffer} bytes Captured PNG at device scale 1.
 * @param {number} width Expected viewport width in pixels.
 * @param {number} height Expected viewport height in pixels.
 * @param {number[]} dialog Dialog bounds as left, top, right, bottom.
 * @param {number[]} maximum Brightest possible backdrop RGB channels.
 * @throws {Error} If dimensions differ or a pixel exceeds the backdrop bound.
 */
export function assertModalBackdrop(bytes, width, height, dialog, maximum) {
  const image = decodePNG(bytes);
  if (image.width !== width || image.height !== height) {
    throw new Error(`Expanded flight screenshot dimensions ${image.width}x${image.height} != ${width}x${height}`);
  }
  const [left, top, right, bottom] = dialog;
  const edge = 2;
  // Allow minor rounding differences between Canvas and Chromium compositing.
  const tolerance = 3;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (x >= left - edge && x < right + edge && y >= top - edge && y < bottom + edge) continue;
      const offset = (y * width + x) * image.channels;
      for (let channel = 0; channel < 3; channel++) {
        if (image.pixels[offset + channel] > maximum[channel] + tolerance) {
          throw new Error(`Expanded flight backdrop is not fully rendered at ${x},${y}`);
        }
      }
    }
  }
}

/**
 * Encodes packed RGB pixels as a PNG image.
 * @param {number} width Image width in pixels.
 * @param {number} height Image height in pixels.
 * @param {Buffer} rgb Packed RGB data in row order.
 * @return {Buffer} Encoded PNG bytes.
 */
export function encodeRGB(width, height, rgb) {
  const header = Buffer.alloc(13); header.writeUInt32BE(width);
  header.writeUInt32BE(height, 4); header[8] = 8; header[9] = 2;
  const rows = Buffer.allocUnsafe((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    const start = y * (width * 3 + 1); rows[start] = 0; rgb.copy(rows, start + 1, y * width * 3, (y + 1) * width * 3);
  }
  return Buffer.concat([
    sig,
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows, {level: 4})),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/**
 * Recognizes scattered rasterization differences at existing high-contrast
 * edges. Every eight-connected group must fit within four by four pixels;
 * every changed pixel must be within two pixels of an unchanged contrasting
 * pixel in both screenshots. A centered 17 by 17 pixel neighborhood may
 * contain at most 16 differing pixels, irrespective of total image area.
 * This rejects continuous lines, dense scattered changes and flat-color changes.
 * @param {{width: number, height: number, channels: number, pixels: Buffer}} a Base screenshot.
 * @param {{width: number, height: number, channels: number, pixels: Buffer}} b Candidate screenshot.
 * @return {boolean} Whether all groups satisfy the edge and size constraints.
 */
function hasSmallEdgeClusters(a, b) {
  const {width, height, channels} = a;
  // Retain every exact RGB difference, independently of the legacy pixel budget.
  // A byte per pixel bounds memory even for very long or densely changed captures.
  const mask = new Uint8Array(width * height);
  for (let pos = 0; pos < mask.length; pos++) {
    const at = pos * channels;
    if (a.pixels[at] !== b.pixels[at] || a.pixels[at + 1] !== b.pixels[at + 1] ||
      a.pixels[at + 2] !== b.pixels[at + 2]) mask[pos] = 1;
  }
  for (let start = 0; start < mask.length; start++) {
    if (mask[start] !== 1) continue;
    mask[start] = 2;
    const group = [start];
    let left = width, right = -1, top = height, bottom = -1;
    for (let i = 0; i < group.length; i++) {
      const pos = group[i];
      const x = pos % width, y = Math.floor(pos / width);
      left = Math.min(left, x); right = Math.max(right, x);
      top = Math.min(top, y); bottom = Math.max(bottom, y);
      if (right - left >= 4 || bottom - top >= 4) return false;
      let edge = false;
      let localCount = 1;
      const at = pos * channels;
      for (let dy = -8; dy <= 8; dy++) {
        for (let dx = -8; dx <= 8; dx++) {
          if ((!dx && !dy) || x + dx < 0 || x + dx >= width || y + dy < 0 || y + dy >= height) continue;
          const neighbor = pos + dy * width + dx;
          const distance = Math.max(Math.abs(dx), Math.abs(dy));
          if (mask[neighbor]) {
            if (++localCount > 16) return false;
            if (distance <= 1 && mask[neighbor] === 1) {
              mask[neighbor] = 2;
              group.push(neighbor);
            }
          } else if (!edge && distance <= 2) {
            const other = neighbor * channels;
            for (let c = 0; c < 3; c++) {
              if (Math.abs(a.pixels[at + c] - a.pixels[other + c]) >= 8 &&
                Math.abs(b.pixels[at + c] - b.pixels[other + c]) >= 8) edge = true;
            }
          }
        }
      }
      if (!edge) return false;
    }
  }
  return true;
}

/**
 * Compares PNG dimensions and changed pixels for screenshot diagnosis.
 *
 * @param {Buffer} beforeBytes Baseline PNG screenshot.
 * @param {Buffer} afterBytes Candidate PNG screenshot.
 * @param {number=} delta Validated changes to apply to the resource.
 * @return {!Object} Pixel comparison statistics for the two PNG images.
 */
export function comparePNG(beforeBytes, afterBytes, delta = 36) {
  const a = decodePNG(beforeBytes), b = decodePNG(afterBytes);
  const width = Math.max(a.width, b.width), height = Math.max(a.height, b.height);
  const diff = Buffer.allocUnsafe(width * height * 3);
  let changed = 0;
  let alphaChanged = false;
  const rgbDelta = {maximum: 0, one: 0, two: 0, aboveTwo: 0, outsideImage: 0};
  const changedPositions = [];
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const pos = (y * width + x) * 3;
    const inA = x < a.width && y < a.height, inB = x < b.width && y < b.height;
    const ai = (y * a.width + x) * a.channels, bi = (y * b.width + x) * b.channels;
    const shared = inA && inB;
    if (shared && a.channels === 4 && b.channels === 4 && a.pixels[ai + 3] !== b.pixels[bi + 3]) alphaChanged = true;
    const red = shared ? Math.abs(a.pixels[ai] - b.pixels[bi]) : 0;
    const green = shared ? Math.abs(a.pixels[ai + 1] - b.pixels[bi + 1]) : 0;
    const blue = shared ? Math.abs(a.pixels[ai + 2] - b.pixels[bi + 2]) : 0;
    const mismatch = !shared || red + green + blue > delta;
    if (mismatch) {
      changed++;
      if (!shared) rgbDelta.outsideImage++;
      else {
        const maximum = Math.max(red, green, blue);
        rgbDelta.maximum = Math.max(rgbDelta.maximum, maximum);
        if (maximum === 1) rgbDelta.one++;
        else if (maximum === 2) rgbDelta.two++;
        else if (maximum > 2) rgbDelta.aboveTwo++;
      }
      if (changed <= width * height * 0.0001) changedPositions.push(pos / 3);
      diff[pos] = 255; diff[pos + 1] = 29; diff[pos + 2] = 45;
    }
    else {
      for (let c = 0; c < 3; c++) diff[pos + c] = Math.min(255, Math.round(b.pixels[bi + c] * 0.35 + 170));
    }
  }
  const positions = new Set(changedPositions);
  // Every changed pixel may have at most one adjacent changed pixel.
  // This permits isolated points and pairs, but no connected larger shape.
  const isolated = changed === positions.size && changedPositions.every(pos => {
    const x = pos % width, y = Math.floor(pos / width);
    let neighbors = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if ((!dx && !dy) || x + dx < 0 || x + dx >= width || y + dy < 0 || y + dy >= height) continue;
      if (positions.has(pos + dy * width + dx)) neighbors++;
    }
    return neighbors <= 1;
  });
  // Only the exact PR comparator may use this additional allowance.
  // The ordinary viewport budget remains unchanged. Classify scattered edge
  // rounding by local density and shape, not by the number of repeated controls.
  const sparseEdgeRounding = delta === 0 && a.width === b.width && a.height === b.height &&
    a.channels === b.channels && !alphaChanged && changed > 0 && rgbDelta.maximum <= 2 &&
    hasSmallEdgeClusters(a, b);
  return {
    changed, isolated, rgbDelta, sparseEdgeRounding,
    percent: Math.round(changed / (width * height) * 100000) / 1000,
    dimensions: [a.width, a.height, b.width, b.height],
    diff: encodeRGB(width, height, diff),
  };
}
