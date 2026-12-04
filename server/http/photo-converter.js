// Run only as a short-lived Node child. Native decoder failures cannot take
// down the application, and the parent enforces a hard process deadline.
import sharp from 'sharp';
import {warehouseBottleSilhouette} from '../../shared/warehouse-bottle-contour.js';

sharp.cache(false);
sharp.concurrency(1);
// Do not permit auto-detection to reach SVG, PDF, TIFF or other decoders.
sharp.block({operation: ['VipsForeignLoad']});
sharp.unblock({operation: ['VipsForeignLoadJpeg', 'VipsForeignLoadPng', 'VipsForeignLoadWebp']});

const MAX_SOURCE = 20 * 1024 * 1024;
const MAX_PIXELS = 64 * 1024 * 1024;
const MAX_EDGE = 12000;

/**
 * Reads a bounded raster from stdin, never a filename or external URL.
 * @return {Promise<Buffer>} Encoded source image.
 */
async function readSource() {
  const chunks = [];
  let length = 0;
  for await (const chunk of process.stdin) {
    length += chunk.length;
    if (length > MAX_SOURCE) throw Error('Image exceeds decoder input limit');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, length);
}

/**
 * Converts a supported raster into a metadata-free, oriented WebP. Preserve
 * transparency, do not upscale, and decode only the first frame.
 * @param {string} format Expected validated source format.
 * @param {number} side Maximum output edge in pixels.
 * @param {boolean=} contour Return JSON silhouette statistics instead of an image.
 * @return {Promise<Buffer>} Encoded display image or JSON statistics.
 */
async function convert(format, side, contour = false) {
  if (!['jpeg', 'png', 'webp'].includes(format) || !Number.isInteger(side) || side < 1 || side > 4096) {
    throw Error('Invalid image conversion parameters');
  }
  const input = sharp(await readSource(), {limitInputPixels: MAX_PIXELS, pages: 1, failOn: 'warning'});
  const metadata = await input.metadata();
  if (metadata.format !== format || !metadata.width || !metadata.height || metadata.width > MAX_EDGE || metadata.height > MAX_EDGE || metadata.width * metadata.height > MAX_PIXELS) {
    throw Error('Unsupported or oversized raster');
  }
  const resized = input.autoOrient().resize(side, side, {fit: 'inside', withoutEnlargement: true}).timeout({seconds: 12});
  if (contour) {
    const {data, info} = await resized.toColourspace('srgb').ensureAlpha().raw().toBuffer({resolveWithObject: true});
    return Buffer.from(JSON.stringify({...warehouseBottleSilhouette(data, info.width, info.height), pixels: info.width * info.height}));
  }
  return resized.webp({quality: 82}).toBuffer();
}

try {
  const output = process.argv[2] === '--probe' ?
    await sharp({create: {width: 1, height: 1, channels: 3, background: 'white'}}).webp().toBuffer() :
    await convert(process.argv[2], Number(process.argv[3]), process.argv[4] === '--contour');
  process.stdout.write(output);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
