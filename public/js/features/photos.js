import {loadPhotoImage, readBlobAsDataUrl} from './media-io.js';
import {t} from '../i18n/index.js';
import {request} from '../api.js';
import {startOperationStatus, startBackgroundOperation} from '../ui/notifications.js';
import {imageUrl} from '../ui/format.js';
const MAX_UPLOAD_BYTES = 10_000_000;

/**
 * Encodes a resized original without turning a JPEG camera photo into PNG.
 * @param {HTMLCanvasElement} canvas Resized source image.
 * @param {string} type Preferred output media type.
 * @param {number} quality Encoder quality.
 * @return {!Promise<Blob>} Encoded image (the browser may fall back to PNG).
 */
function encodeOriginal(canvas, type, quality) {
  return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(Error(t('features.validation.photoUnreadable'))), type, quality));
}

/**
 * Fits an original into the upload budget, retaining its dimensions whenever possible.
 * @param {HTMLImageElement} image Decoded source image.
 * @param {string} sourceType Original file media type.
 * @param {number} maxSide Maximum permitted longest edge.
 * @return {!Promise<Blob>} Encoded image within the byte limit.
 */
async function fitOriginal(image, sourceType, maxSide) {
  const {canvasFromImage} = await import('./photo-editor/image-io.js');
  const type = sourceType === 'image/jpeg' ? 'image/jpeg' : 'image/webp';
  let side = Math.min(maxSide, Math.max(image.naturalWidth, image.naturalHeight));
  while (side >= 1) {
    const canvas = canvasFromImage(image, side);
    try {
      for (const quality of [.94, .9, .82, .7]) {
        const blob = await encodeOriginal(canvas, type, quality);
        if (blob.size > 0 && blob.size <= MAX_UPLOAD_BYTES) return blob;
        // PNG fallback is lossless: repeating it at different qualities does not help.
        if (blob.type === 'image/png') break;
      }
    } finally {
      // Release the backing buffer before attempting another encode on mobile.
      canvas.width = 0;
      canvas.height = 0;
    }
    side = Math.floor(side * .8);
  }
  throw Error(t('features.validation.photoUnreadable'));
}

/**
 * Prepares the original once, retaining a binary Blob for deferred uploads.
 *
 * @param {Blob} file Source image file.
 * @param {number|null=} maxSide Optional longest edge in pixels; null imposes no configured edge limit.
 * @param {boolean=} fitOversized Whether oversized originals should be encoded instead of rejected.
 * @return {!Promise<Blob>} Prepared original within the existing upload limit.
 */
export async function prepareOriginalPhoto(file, maxSide = null, fitOversized = false) {
  if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.type)) {
    throw Error(t('features.validation.photoUnsupported'));
  }
  if (!file.size) throw Error(t('features.validation.photoUnreadable'));
  if (maxSide !== null && (!Number.isSafeInteger(maxSide) || maxSide < 1)) throw Error(t('settings.photoAutomation.invalidMaxSide'));
  if (maxSide !== null || (fitOversized && file.size > MAX_UPLOAD_BYTES)) {
    const url = URL.createObjectURL(file);
    try {
      const image = await loadPhotoImage(url, 'features.validation.photoUnreadable');
      const side = Math.max(image.naturalWidth, image.naturalHeight);
      if ((maxSide !== null && side > maxSide) || file.size > MAX_UPLOAD_BYTES) {
        file = await fitOriginal(image, file.type, maxSide ?? side);
      }
    } finally {URL.revokeObjectURL(url);}
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    throw Error(t('features.validation.photoTooLarge'));
  }
  return file;
}

/**
 * Encodes an already prepared original for the shared JSON upload endpoint.
 * @param {Blob} file Prepared original.
 * @return {Promise<string>} Raster data URL.
 */
export function readPhotoData(file) {
  return readBlobAsDataUrl(file, () => Error(t('features.validation.photoUnreadable')));
}

/**
 * Retains the public image-encoding API for existing upload callers.
 * @param {Blob} file Source image.
 * @param {number|null=} maxSide Configured edge limit.
 * @param {boolean=} fitOversized Whether to resize an oversized original.
 * @return {Promise<string>} Prepared raster data URL.
 */
export async function imageData(file, maxSide = null, fitOversized = false) {
  return readPhotoData(await prepareOriginalPhoto(file, maxSide, fitOversized));
}

/**
 * Computes the existing reversible editor derivatives for either a local or stored original.
 * @param {string} sourceUrl Local object URL or authenticated image URL.
 * @param {{cutout?: boolean, adjustments?: boolean, maxSide?: number|null, displayMaxSide?: number}} preferences Enabled automation options.
 * @param {(stage: string) => void} report Reports the current processing stage identifier.
 * @param {AbortSignal=} signal Optional cancellation at the authentication boundary.
 * @return {!Promise<{cutoutDataUrl?: string, imageDataUrl?: string, settings: Object, hasEdits: boolean}>} Prepared derivatives.
 */
export async function preparePhotoAutomation(sourceUrl, preferences, report, signal) {
  signal?.throwIfAborted();
  const [{cutoutImage}, {autoPhotoAdjustments, EMPTY_PHOTO_ADJUSTMENTS, validatePhotoAdjustments}, {encodePhotoExport}, {canvasFromImage, imageDataFromCanvas, MAX_PREVIEW_SIDE}] = await Promise.all([
    import('./cutout/image.js'), import('./photo-editor/adjustments.js'),
    import('./photo-editor/export-image.js'), import('./photo-editor/image-io.js'),
  ]);
  let pendingCutout;
  if (preferences.cutout === true) {
    report('cutout');
    await new Promise(resolve => setTimeout(resolve, 0));
    pendingCutout = await cutoutImage(sourceUrl, undefined, {maxSide: preferences.displayMaxSide});
  }
  let image;
  if (preferences.adjustments === true) {
    report('adjustments');
    await new Promise(resolve => setTimeout(resolve, 0));
    image = await loadPhotoImage(pendingCutout || sourceUrl, 'photoEditor.error');
  }
  const settings = preferences.adjustments === true
    ? validatePhotoAdjustments(autoPhotoAdjustments(imageDataFromCanvas(canvasFromImage(image, MAX_PREVIEW_SIDE))))
    : EMPTY_PHOTO_ADJUSTMENTS;
  report('saving');
  await new Promise(resolve => setTimeout(resolve, 0));
  const {hasEdits, cutoutDataUrl, imageDataUrl} = await encodePhotoExport({image, pendingCutout, maskStrokes: []}, settings, preferences.displayMaxSide);
  signal?.throwIfAborted();
  return {hasEdits, cutoutDataUrl, imageDataUrl, settings};
}

/**
 * Applies the shared reversible pipeline to a newly stored original.
 * @param {string} bottleId Owner of the photo.
 * @param {{id: string, path: string}} photo Uploaded original.
 * @param {{cutout?: boolean, adjustments?: boolean, maxSide?: number|null, displayMaxSide?: number}} preferences Enabled automation.
 * @param {(stage: string) => void} report Stage feedback.
 * @param {AbortSignal=} signal Authentication-bound cancellation.
 * @param {import('../../../shared/types.js').Photo=} expected Optional complete photo snapshot for a guarded retry.
 * @return {Promise<boolean>} True when a derivative was persisted.
 */
export async function automatePhoto(bottleId, photo, preferences, report, signal, expected) {
  const {hasEdits, cutoutDataUrl, imageDataUrl, settings} = await preparePhotoAutomation(imageUrl(photo.path), preferences, report, signal);
  const endpoint = `/api/bottles/${encodeURIComponent(bottleId)}/photos/${encodeURIComponent(photo.id)}`;
  if (preferences.cutout === true) {
    await request(`${endpoint}/cutout`, {
      method: 'PUT', signal, body: JSON.stringify({expectedPhoto: expected, image: cutoutDataUrl, ...(hasEdits ? {adjustment: {image: imageDataUrl, settings}} : {})}),
    });
  } else if (hasEdits) {
    await request(`${endpoint}/adjustments`, {
      method: 'PUT', signal, body: JSON.stringify({expectedPhoto: expected, image: imageDataUrl, settings}),
    });
  } else return false;
  return true;
}

/**
 * Persists one original before any optional processing. Both photo workflows share the same upload path.
 * @param {string} bottleId Exact physical bottle identifier.
 * @param {File} file Selected image.
 * @param {{maxSide?: number|null}=} preferences Original image size settings.
 * @param {(stage: string) => void=} report Stage feedback.
 * @param {AbortSignal=} signal Optional authentication-bound cancellation.
 * @param {string=} creationId Stable identity for this selection across uncertain responses.
 * @return {Promise<import('../../../shared/types.js').Photo>} Confirmed photo metadata.
 */
export async function uploadOriginalPhoto(bottleId, file, preferences = {}, report = () => {}, signal, creationId) {
  signal?.throwIfAborted();
  report('preparing');
  const original = await prepareOriginalPhoto(file, preferences.maxSide ?? null, true);
  return uploadPreparedPhoto(bottleId, original, report, signal, creationId);
}

/**
 * Uploads the same prepared binary for immediate and deferred workflows.
 * @param {string} bottleId Physical bottle owner.
 * @param {Blob} original Prepared original.
 * @param {(stage: string) => void=} report Stage feedback.
 * @param {AbortSignal=} signal Cancellation signal.
 * @param {string=} creationId Optional retry-safe photo identity.
 * @return {Promise<import('../../../shared/types.js').Photo>} Confirmed original metadata.
 */
export async function uploadPreparedPhoto(bottleId, original, report = () => {}, signal, creationId) {
  signal?.throwIfAborted();
  const image = await readPhotoData(original);
  signal?.throwIfAborted();
  report('uploading');
  return request(`/api/bottles/${encodeURIComponent(bottleId)}/photos`, {
    method: 'POST', signal, body: JSON.stringify({image, creationId}),
  });
}

/**
 * Uploads selected images and updates the relevant bottle state.
 *
 * @param {string} bottleId Identifier of the physical bottle.
 * @param {!Array<*>} files Files selected for the operation.
 * @param {{cutout?: boolean, adjustments?: boolean, maxSide?: number|null, displayMaxSide?: number}=} preferences Collection-wide automation and resize options.
 * @param {(stage: string, index: number) => void=} report Visual stage identifier and zero-based file index.
 * @param {AbortSignal=} signal Authentication-bound cancellation.
 * @param {{user?: {id?: string}}=} auth Account for local retry markers.
 * @return {!Promise<number>} Number of photos saved but not fully processed.
 */
export async function uploadPhotos(bottleId, files, preferences = {}, report = () => {}, signal, auth) {
  let failed = 0;
  for (const [index, file] of files.entries()) {
    const photo = await uploadOriginalPhoto(bottleId, file, preferences, stage => report(stage, index), signal);
    if (preferences.cutout === true || preferences.adjustments === true) {
      try {await automatePhoto(bottleId, photo, preferences, stage => report(stage, index), signal);}
      catch {
        signal?.throwIfAborted();
        failed++; // The original has already been committed. Never retry its POST.
        const markers = await import('./photo-work-state.js').catch(() => null);
        markers?.markPhoto(auth, bottleId, photo.id, 'failed', preferences.cutout ? 'cutout' : 'adjustment');
      }
    }
  }
  if (files.length) report('refreshing', files.length - 1);
  return failed;
}

/**
 * Creates a photo upload indicator shared by camera, file selection and editor forms.
 * The caller closes it after the action and its subsequent view refresh finish.
 * @param {number} count Number of selected images.
 * @param {string=} key Guarded upload identity for an already persisted bottle; omit for an editor save.
 * @return {{report: (stage: string, index: number) => void, close: () => void, signal?: AbortSignal, fail?: (message: string) => void}|null} Status controls, or null for a duplicate guarded upload.
 */
export function startPhotoUploadStatus(count, key) {
  const messages = {
    preparing: t('photoUpload.preparing'),
    uploading: t('photoUpload.uploading'),
    cutout: t('photoUpload.cutout'),
    adjustments: t('photoUpload.adjustments'),
    saving: t('photoEditor.saving'),
    refreshing: t('photoUpload.refreshing'),
  };
  const title = t('photoUpload.title', {count});
  const background = key ? startBackgroundOperation(key, title, '', 'preparing', false, {minimizable: false, protectReload: true}) : null;
  if (key && !background) return null;
  const status = background || startOperationStatus(title, '', 'preparing');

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
  return {report, close: status.close, ...(background ? {signal: background.signal, fail: background.fail} : {})};
}
