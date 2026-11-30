import {t} from '../../i18n/index.js';
import {MODEL_SIZE, segment} from './model.js';
import {analyzeBottleMask, cutoutOutputSize, tightenedCrop, visibleAlphaRows}
  from './crop.js';
import {sharpenCutoutAlpha} from './edge.js';
import {DEFAULT_PHOTO_DISPLAY_MAX_SIDE} from '../../../../shared/photo-images.js';

/**
 * Loads and decodes an image for local pixel processing.
 *
 * @param {*} url URL of the resource being processed.
 * @return {!Promise<*>} Decoded image element with nonzero intrinsic dimensions.
 */
async function loadImage(url) {
  const image = new Image();
  image.decoding = 'async';
  image.crossOrigin = 'anonymous';
  image.src = url;
  if (typeof image.decode === 'function') await image.decode();
  else await new Promise((resolve, reject) => {
    image.onload = resolve; image.onerror = reject;
  });
  if (!image.naturalWidth || !image.naturalHeight) throw new Error(t('errors.images.openFailed'));
  return image;
}

/**
 * Creates a canvas with the requested pixel dimensions.
 *
 * @param {*} width Width in pixels.
 * @param {*} height Height in pixels.
 * @return {*} Created DOM element.
 */
function canvas(width, height) {
  const result = document.createElement('canvas');
  result.width = width;
  result.height = height;
  return result;
}

/**
 * Limit display derivatives independently of the original photo resolution.
 * Keep smaller crops at native resolution and step down if needed.
 *
 * @param {number} cropHeight Height of the source crop in pixels.
 * @param {number=} maxSide Optional longest edge limit for the display variant.
 * @return {!Array<number>} Candidate maximum side lengths in pixels, ordered from largest to smallest.
 */
export function cutoutExportSizes(cropHeight, maxSide = DEFAULT_PHOTO_DISPLAY_MAX_SIDE) {
  const native = Math.max(1, Math.min(maxSide, Math.ceil(cropHeight)));
  return [native, 3200, 2800, 2400, 2000, 1600, 1280, 1024, 800].filter((size, index, all) => size > 0 && size <= native && all.indexOf(size) === index);
}

/**
 * Composite a precomputed segmentation mask; keeps inference separate from
 * image geometry.
 *
 * @param {HTMLImageElement} image Decoded source photograph with natural dimensions.
 * @param {*} rawMask Model segmentation mask, before normalization and compositing.
 * @param {number=} maxSide Optional longest edge limit for the display variant.
 * @return {string} Transparent PNG data URL of the composited and cropped image.
 */
export function composeCutout(image, rawMask, maxSide = DEFAULT_PHOTO_DISPLAY_MAX_SIDE) {
  if (maxSide < 3) throw Error(t('errors.images.invalidCrop'));
  const geometry = analyzeBottleMask(rawMask, MODEL_SIZE, MODEL_SIZE, image.naturalWidth, image.naturalHeight);
  const sourceMask = canvas(MODEL_SIZE, MODEL_SIZE);
  const maskContext = sourceMask.getContext('2d');
  const pixels = maskContext.createImageData(MODEL_SIZE, MODEL_SIZE);
  for (let i = 0; i < geometry.mask.length; i++) {
    pixels.data[i * 4] = pixels.data[i * 4 + 1] = pixels.data[i * 4 + 2] = 255;
    pixels.data[i * 4 + 3] = geometry.mask[i];
  }
  maskContext.putImageData(pixels, 0, 0);

  /**
   * Renders the image state.
   *
   * @param {*} crop Source-image crop rectangle to draw into the output canvas.
   * @param {{width: number, height: number}} size Output canvas dimensions in pixels.
   * @return {!HTMLCanvasElement} Canvas containing the rendered bottle cutout at the requested output size.
   */
  function render(crop, size) {
    const result = canvas(size.width, size.height);
    const context = result.getContext('2d', {willReadFrequently: true});
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'high';
    const scale = size.height / crop.height;
    // Both the photograph and its segmentation mask use precisely the same
    // transform.
    context.setTransform(scale, 0, 0, scale, -crop.x * scale, -crop.y * scale);
    context.translate(geometry.center.x, geometry.center.y);
    context.rotate(geometry.rotation);
    context.translate(-geometry.center.x, -geometry.center.y);
    context.drawImage(image, 0, 0, image.naturalWidth, image.naturalHeight);
    context.globalCompositeOperation = 'destination-in';
    context.drawImage(sourceMask, 0, 0, image.naturalWidth, image.naturalHeight);
    context.globalCompositeOperation = 'source-over';
    context.resetTransform();
    // The segmentation model produces a wide semi-transparent halo at glass
    // edges.
    // Refine the final-resolution alpha after resampling, but retain a narrow
    // antialias transition so rounded bottle edges do not become pixelated.
    const frame = context.getImageData(0, 0, size.width, size.height);
    sharpenCutoutAlpha(frame.data);
    context.putImageData(frame, 0, 0);
    return result;
  }

  // Start with the display-size crop and reduce further only if necessary.
  for (const exportSide of cutoutExportSizes(geometry.crop.height, maxSide)) {
    let crop = geometry.crop;
    let size = cutoutOutputSize(crop, exportSide);
    let output = render(crop, size);
    // Model-pixel boundaries and canvas interpolation can leave a blank output
    // row.
    // Check the actual alpha pixels and remove that row without changing the
    // 2:3 ratio.
    if (geometry.verticallyTight) {
      for (let pass = 0; pass < 2; pass++) {
        const context = output.getContext('2d', {willReadFrequently: true});
        const visible = visibleAlphaRows(context.getImageData(0, 0, size.width, size.height).data, size.width, size.height);
        const next = tightenedCrop(crop, size, visible, geometry.objectWidth);
        if (next === crop) break;
        crop = next;
        size = cutoutOutputSize(crop, exportSide);
        output = render(crop, size);
      }
    }
    const data = output.toDataURL('image/png');
    if (data.length < 13000000) return data;
  }
  throw new Error(t('errors.cutout.resultTooLarge'));
}

/**
 * Segment locally in the browser, then composite without changing the original
 * photo.
 *
 * @param {string} url URL of the requested resource.
 * @param {Function=} onProgress Receives processing stage names for the progress indicator.
 * @param {!Object=} options3 Destructured options for this operation.
 * @return {!Promise<string>} Data URL of the locally segmented and composited PNG image.
 */
export async function cutoutImage(url, onProgress = () => {},
  {segmentationUrl, maxSide} = {}) {
  onProgress('loading');
  const image = await loadImage(url);
  const input = canvas(MODEL_SIZE, MODEL_SIZE);
  const inputContext = input.getContext('2d', {willReadFrequently: true});
  // Segmentation sees the currently corrected colors; compositing uses the
  // untouched original, so slider corrections are applied once after cutting.
  const segmentationImage = segmentationUrl ? await loadImage(segmentationUrl) : image;
  inputContext.drawImage(segmentationImage, 0, 0, MODEL_SIZE, MODEL_SIZE);
  onProgress('segmenting');
  const mask = await segment(inputContext.getImageData(0, 0, MODEL_SIZE, MODEL_SIZE));
  onProgress('compositing');
  return composeCutout(image, mask, maxSide);
}
