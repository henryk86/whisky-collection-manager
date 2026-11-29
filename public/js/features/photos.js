import {t} from '../i18n/index.js';
import {request} from '../api.js';
import {imageUrl} from '../ui/format.js';
import {cutoutImage} from './cutout/image.js';
import {autoPhotoAdjustments, EMPTY_PHOTO_ADJUSTMENTS, validatePhotoAdjustments} from './photo-editor/adjustments.js';
import {encodePhotoExport} from './photo-editor/export-image.js';
import {canvasFromImage, imageDataFromCanvas, MAX_PREVIEW_SIDE} from './photo-editor/image-io.js';
/**
 * Reads image dimensions or pixel data for photo processing.
 *
 * @param {*} file Source file or file name being processed.
 * @return {!Promise<*>} Decoded image dimensions and RGBA pixel data.
 */
export async function imageData(file) {
  if (file.size > 10000000) {
    throw Error(t('features.validation.photoTooLarge'));
  }
  if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.type)) {
    throw Error(t('features.validation.photoUnsupported'));
  }
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(Error(t('features.validation.photoUnreadable')));
    r.readAsDataURL(file);
  });
}

/**
 * Applies the existing reversible editor pipeline to a newly stored original.
 * @param {string} bottleId Identifier of the physical bottle.
 * @param {{id: string, path: string}} photo Newly uploaded photo metadata.
 * @param {{cutout?: boolean, adjustments?: boolean}} preferences Enabled automation options.
 * @return {!Promise<void>} Completion of saving the requested derivatives.
 */
async function automatePhoto(bottleId, photo, preferences) {
  const endpoint = `/api/bottles/${encodeURIComponent(bottleId)}/photos/${encodeURIComponent(photo.id)}`;
  const pendingCutout = await cutoutImage(imageUrl(photo.path));
  let image;
  if (preferences.adjustments === true) {
    image = new Image();
    image.src = pendingCutout;
    await image.decode();
  }
  const settings = preferences.adjustments === true
    ? validatePhotoAdjustments(autoPhotoAdjustments(imageDataFromCanvas(canvasFromImage(image, MAX_PREVIEW_SIDE))))
    : EMPTY_PHOTO_ADJUSTMENTS;
  const {hasEdits, cutoutDataUrl, imageDataUrl} = await encodePhotoExport({image, pendingCutout, maskStrokes: []}, settings);
  await request(`${endpoint}/cutout`, {
    method: 'PUT', body: JSON.stringify({image: cutoutDataUrl, ...(hasEdits ? {adjustment: {image: imageDataUrl, settings}} : {})}),
  });
}

/**
 * Uploads selected images and updates the relevant bottle state.
 *
 * @param {string} bottleId Identifier of the physical bottle.
 * @param {!Array<*>} files Files selected for the operation.
 * @param {{cutout?: boolean, adjustments?: boolean}=} preferences Collection-wide automation options.
 * @return {!Promise<number>} Number of photos saved but not fully processed.
 */
export async function uploadPhotos(bottleId, files, preferences = {}) {
  let failed = 0;
  for (const file of files) {
    const photo = await request(`/api/bottles/${encodeURIComponent(bottleId)}/photos`, {
      method: 'POST', body: JSON.stringify({image: await imageData(file), }),
    });
    if (preferences.cutout === true) {
      try {await automatePhoto(bottleId, photo, preferences);}
      catch {failed++;} // The original has already been committed. Never retry its POST.
    }
  }
  return failed;
}
