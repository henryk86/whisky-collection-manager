import {t} from '../i18n/index.js';
import {request} from '../api.js';
import {startOperationStatus} from '../ui/notifications.js';
import {imageUrl} from '../ui/format.js';
import {cutoutImage} from './cutout/image.js';
import {autoPhotoAdjustments, EMPTY_PHOTO_ADJUSTMENTS, validatePhotoAdjustments} from './photo-editor/adjustments.js';
import {encodePhotoExport} from './photo-editor/export-image.js';
import {canvasFromImage, imageDataFromCanvas, blobFromCanvas, loadSourceImage, MAX_PREVIEW_SIDE} from './photo-editor/image-io.js';
/**
 * Reads image dimensions or pixel data for photo processing.
 *
 * @param {Blob} file Source image file.
 * @param {number|null=} maxSide Optional longest edge in pixels; null preserves original bytes.
 * @return {!Promise<*>} Upload data URL, with resizing performed before the upload byte limit.
 */
export async function imageData(file, maxSide = null) {
  if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.type)) {
    throw Error(t('features.validation.photoUnsupported'));
  }
  if (maxSide !== null) {
    if (!Number.isSafeInteger(maxSide) || maxSide < 1) throw Error(t('settings.photoAutomation.invalidMaxSide'));
    const url = URL.createObjectURL(file);
    try {
      const image = new Image();
      image.src = url;
      await image.decode();
      if (Math.max(image.naturalWidth, image.naturalHeight) > maxSide) {
        file = await blobFromCanvas(canvasFromImage(image, maxSide));
      }
    } finally {URL.revokeObjectURL(url);}
  }
  if (file.size > 10000000) {
    throw Error(t('features.validation.photoTooLarge'));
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
 * @param {(stage: string) => void} report Reports the current processing stage identifier.
 * @return {!Promise<void>} Completion of saving the requested derivatives.
 */
async function automatePhoto(bottleId, photo, preferences, report) {
  const endpoint = `/api/bottles/${encodeURIComponent(bottleId)}/photos/${encodeURIComponent(photo.id)}`;
  let pendingCutout;
  if (preferences.cutout === true) {
    report('cutout');
    await new Promise(resolve => setTimeout(resolve, 0));
    pendingCutout = await cutoutImage(imageUrl(photo.path));
  }
  let image;
  if (preferences.adjustments === true) {
    report('adjustments');
    await new Promise(resolve => setTimeout(resolve, 0));
    if (pendingCutout) {
      image = new Image();
      image.src = pendingCutout;
      await image.decode();
    } else {
      image = await loadSourceImage(photo.path);
    }
  }
  const settings = preferences.adjustments === true
    ? validatePhotoAdjustments(autoPhotoAdjustments(imageDataFromCanvas(canvasFromImage(image, MAX_PREVIEW_SIDE))))
    : EMPTY_PHOTO_ADJUSTMENTS;
  report('saving');
  await new Promise(resolve => setTimeout(resolve, 0));
  const {hasEdits, cutoutDataUrl, imageDataUrl} = await encodePhotoExport({image, pendingCutout, maskStrokes: []}, settings);
  if (preferences.cutout === true) {
    await request(`${endpoint}/cutout`, {
      method: 'PUT', body: JSON.stringify({image: cutoutDataUrl, ...(hasEdits ? {adjustment: {image: imageDataUrl, settings}} : {})}),
    });
  } else if (hasEdits) {
    await request(`${endpoint}/adjustments`, {
      method: 'PUT', body: JSON.stringify({image: imageDataUrl, settings}),
    });
  }
}

/**
 * Uploads selected images and updates the relevant bottle state.
 *
 * @param {string} bottleId Identifier of the physical bottle.
 * @param {!Array<*>} files Files selected for the operation.
 * @param {{cutout?: boolean, adjustments?: boolean, maxSide?: number|null}=} preferences Collection-wide automation and resize options.
 * @param {(stage: string, index: number) => void=} report Visual stage identifier and zero-based file index.
 * @return {!Promise<number>} Number of photos saved but not fully processed.
 */
export async function uploadPhotos(bottleId, files, preferences = {}, report = () => {}) {
  let failed = 0;
  for (const [index, file] of files.entries()) {
    report('preparing', index);
    const image = await imageData(file, preferences.maxSide ?? null);
    report('uploading', index);
    const photo = await request(`/api/bottles/${encodeURIComponent(bottleId)}/photos`, {
      method: 'POST', body: JSON.stringify({image}),
    });
    if (preferences.cutout === true || preferences.adjustments === true) {
      try {await automatePhoto(bottleId, photo, preferences, stage => report(stage, index));}
      catch {failed++;} // The original has already been committed. Never retry its POST.
    }
  }
  if (files.length) report('refreshing', files.length - 1);
  return failed;
}

/**
 * Creates a photo upload indicator shared by camera, file selection and editor forms.
 * The caller closes it after the action and its subsequent view refresh finish.
 * @param {number} count Number of selected images.
 * @return {{report: (stage: string, index: number) => void, close: () => void}} Status controls.
 */
export function startPhotoUploadStatus(count) {
  const messages = {
    preparing: t('photoUpload.preparing'),
    uploading: t('photoUpload.uploading'),
    cutout: t('photoUpload.cutout'),
    adjustments: t('photoUpload.adjustments'),
    saving: t('photoEditor.saving'),
    refreshing: t('photoUpload.refreshing'),
  };
  const status = startOperationStatus(t('photoUpload.title', {count}), '', 'preparing');

  /**
   * Displays the current stage and, for batches, the actual file position.
   * @param {string} stage Processing stage identifier.
   * @param {number} index Zero-based file index.
   */
  function report(stage, index) {
    const message = messages[stage];
    status.update(count > 1 ? t('photoUpload.batch', {current: index + 1, count, message}) : message, stage);
  }
  report('preparing', 0);
  return {report, close: status.close};
}
