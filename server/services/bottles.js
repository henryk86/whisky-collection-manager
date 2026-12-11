import {requireEditRevision, requireDeleteRevision} from '../domain/edit-revision.js';
import {PublishedWriteError} from '../../shared/durable-files.js';
import {read, change} from '../storage/collection-store.js';
import {saveImage, deleteImage, validateImageData} from '../storage/photos.js';
import {basePhotoPath, isReferencePhoto} from '../../shared/photo-images.js';
import {validateAdjustmentValues as validatePhotoAdjustments}
  from '../../shared/photo-adjustments.js';
import {saveDocument, readDocument, deleteDocument}
  from '../storage/documents.js';
import {normalizeBottle} from '../domain/normalization.js';
import {markNumber} from '../domain/inventory.js';
import {findBottle, now, uid, creationId} from '../domain/collection.js';
import {fail} from '../domain/errors.js';
// Canvas.toBlob('image/webp') may return a PNG on browsers without WebP
// encoding.
// Image-byte signature and the 10 MB limit are still checked by
// validateImageData.
/**
 * Checks whether correction image applies.
 *
 * @param {*} data Input data to process.
 * @return {boolean} True for a PNG or WebP base64 image data URL used as an edited derivative.
 */
const isCorrectionImage = data => typeof data === 'string' && /^data:image\/(?:webp|png);base64,/.test(data);

/**
 * Resolves an existing physical bottle and its parent bottling or raises a not-found error.
 * @param {import('../../shared/types.js').Collection} collection Collection to search.
 * @param {string} id Physical bottle ID.
 * @return {Object} Matching bottle and parent reference.
 */
function requireBottle(collection, id) {
  const result = findBottle(collection, id);
  if (!result) {
    throw fail('Flasche nicht gefunden', 404, "api.errors.bottleNotFound");
  }
  return result;
}

/**
 * Creates a normalized physical bottle under its existing bottling in a collection transaction.
 *
 * @param {*} input Input to process.
 * @return {!Promise<!Object>} Created physical bottle record.
 */
export function createBottle(input) {
  return change(collection => {
    const bottling = collection.bottlings.find(entry => entry.id === input.bottlingId);
    if (!bottling) {
      throw fail('Abfüllung nicht gefunden', 404, "api.errors.bottlingNotFound");
    }
    const id = creationId(input.creationId);
    const existing = findBottle(collection, id);
    if (existing) {
      if (existing.bottling.id !== bottling.id) throw fail('Creation identifier belongs to another bottling', 409, 'api.errors.duplicateBottleID');
      return existing.bottle;
    }
    const bottle = {
      ...normalizeBottle(input, {}, collection),
      id,
      photos: [],
      files: [],
      createdAt: now(),
      updatedAt: now(),
    };
    if (bottle.volumeType === 'standard' && bottle.volumeMl == null && bottling.volumeMl != null) {
      bottle.volumeMl = bottling.volumeMl;
    }
    markNumber(collection, bottle.inventoryNumber);
    bottling.bottles.push(bottle);
    return bottle;
  });
}

/**
 * Updates bottle for bottles.
 *
 * @param {string} id Identifier used to select the relevant record.
 * @param {*} input Input to process.
 * @param {string=} expected Editing validator supplied by the client.
 * @return {!Promise<*>} Updated physical bottle record.
 */
export function updateBottle(id, input, expected) {
  return change(collection => {
    const {bottle} = requireBottle(collection, id);
    requireEditRevision(bottle, expected);
    const next = normalizeBottle(input, bottle, collection);
    if (next.inventoryNumber !== bottle.inventoryNumber) {
      markNumber(collection, next.inventoryNumber);
    }
    Object.assign(bottle, next, {updatedAt: now(), });
    return bottle;
  });
}

/**
 * Clears bottle for bottles.
 *
 * @param {string} id Identifier used to select the relevant record.
 * @param {string=} expected Validator captured before deletion.
 * @return {!Promise<!Object>} Confirmation of deletion of the physical bottle.
 */
export function deleteBottle(id, expected) {
  return change(collection => {
    const {bottling, bottle} = requireBottle(collection, id);
    requireDeleteRevision(bottle, expected);
    bottling.bottles.splice(bottling.bottles.indexOf(bottle), 1);
    // Keep files on disk, as before; old backups may still reference these
    // photos.
    return {
      ok: true,
      photos: (bottle.photos || []).map(photo => photo.path),
      files: (bottle.files || []).map(file => file.path),
    };
  });
}

/**
 * Adds an uploaded photo to the specified physical bottle.
 *
 * @param {string} id Identifier used to select the relevant record.
 * @param {*} input Input to process.
 * @return {!Promise<!Object>} Metadata for the newly stored photo.
 */
export async function addPhoto(id, input) {
  const photoId = creationId(input.creationId);
  let imagePath;
  try {
    // Check and write under the same collection lock. A replay after a lost
    // response must neither overwrite the original bytes nor append a duplicate.
    return await change(collection => {
      const {bottle} = requireBottle(collection, id);
      const existing = bottle.photos?.find(photo => photo.id === photoId);
      if (existing) return existing;
      imagePath = saveImage(input.image, id, `photo-${input.creationId === undefined ? photoId : `${photoId}-${uid()}`}`);
      const photo = {
        id: photoId, path: imagePath, createdAt: now(),
        ...(isReferencePhoto(input) ? {source: input.source} : {}),
      };
      bottle.photos ??= [];
      bottle.photos.push(photo);
      bottle.updatedAt = now();
      return photo;
    });
  } catch (error) {
    if (imagePath && !(error instanceof PublishedWriteError)) deleteImage(imagePath);
    throw error;
  }
}

/**
 * Reorder only existing photos; IDs and file paths cannot be changed here.
 *
 * @param {string} bottleId Identifier of the physical bottle.
 * @param {*} input Input to process.
 * @return {!Promise<*>} Persisted ordered photo metadata for the bottle.
 */
export async function reorderPhotos(bottleId, input) {
  if (!Array.isArray(input.photoIds) || input.photoIds.some(id => typeof id !== 'string')) {
    throw fail('Ungültige Fotoreihenfolge', 400, "api.errors.invalidPhotoOrder");
  }
  return change(collection => {
    const {bottle} = requireBottle(collection, bottleId);
    const photos = bottle.photos || [];
    const expected = new Set(photos.map(photo => photo.id));
    if (input.photoIds.length !== photos.length || new Set(input.photoIds).size !== photos.length ||
      input.photoIds.some(id => !expected.has(id))) {
      throw fail(
        'Die Fotoreihenfolge enthält unbekannte oder doppelte IDs',
        409,
        "api.errors.photoOrderContainsUnknownOrDuplicateIDs"
      );
    }
    const byId = new Map(photos.map(photo => [photo.id, photo]));
    bottle.photos = input.photoIds.map(id => byId.get(id));
    bottle.updatedAt = now();
    return bottle.photos;
  });
}

/**
 * Clears photo for bottles.
 *
 * @param {string} bottleId Identifier of the physical bottle.
 * @param {string} photoId Identifier of the photo.
 * @param {string=} expected Validator captured before deletion.
 * @return {!Promise<!Object>} Success confirmation after removing the photo and its stored image.
 */
export async function removePhoto(bottleId, photoId, expected) {
  const removed = await change(collection => {
    const {bottle} = requireBottle(collection, bottleId);
    const index = (bottle.photos || []).findIndex(photo => photo.id === photoId);
    if (index < 0) {
      throw fail('Foto nicht gefunden', 404, "api.errors.photoNotFound");
    }
    requireDeleteRevision(bottle, expected);
    const [photo] = bottle.photos.splice(index, 1);
    bottle.updatedAt = now();
    return photo;
  });
  deleteImage(removed.path);
  deleteImage(removed.cutout?.path);
  deleteImage(removed.adjustment?.path);
  deleteImage(removed.cutout?.adjustment?.path);
  return {ok: true, };
}

/**
 * The original photo never changes. Each saved cutout has a unique filename so
 * a rejected collection transaction cannot damage the previous result.
 *
 * @param {string} bottleId Identifier of the physical bottle.
 * @param {string} photoId Identifier of the photo.
 * @param {*} input Input to process.
 * @return {!Promise<*>} Updated photo metadata referencing the saved cutout.
 */
export async function savePhotoCutout(bottleId, photoId, input) {
  const photo = requireBottle(read(), bottleId).bottle.photos?.find(item => item.id === photoId);
  if (!photo) throw fail('Foto nicht gefunden', 404, "api.errors.photoNotFound");
  // The unedited transparent cutout remains the editable base image. The
  // optional
  // processed derivative uses the SAME adjustments as the original, never baked
  // twice.
  if (typeof input?.image !== 'string' || !input.image.startsWith('data:image/png;base64,'))
    throw fail('Freistellung muss ein PNG-Bild sein', 400, "api.errors.backgroundRemovalMustBeAPNGImage");
  validateImageData(input.image);
  let settings;
  if (input.adjustment !== undefined) {
    try {settings = validatePhotoAdjustments(input.adjustment?.settings);}
    catch {
      throw fail('Ungültige Bildkorrekturen', 400, "api.errors.invalidImageAdjustments");
    }
    if (Object.values(settings).every(value => value === 0) || !isCorrectionImage(input.adjustment?.image))
      throw fail('Ungültige korrigierte Freistellung', 400, "api.errors.invalidAdjustedBackgroundRemoval");
    validateImageData(input.adjustment.image);
  }
  const stored = saveImage(input.image, bottleId, `photo-${photoId}-cutout-${uid()}`);
  let edited;
  try {
    if (settings) edited = saveImage(input.adjustment.image, bottleId, `photo-${photoId}-edit-${uid()}`);
  } catch (error) {deleteImage(stored); throw error;}
  let previous, previousAdjusted, legacyAdjusted, updated;
  try {
    updated = await change(collection => {
      const {bottle} = requireBottle(collection, bottleId);
      const item = (bottle.photos || []).find(p => p.id === photoId);
      if (!item) throw fail('Foto nicht gefunden', 404, "api.errors.photoNotFound");
      previous = item.cutout?.path;
      previousAdjusted = item.cutout?.adjustment?.path;
      // Older projects kept both edit variants in one slot. Discard only
      // an obsolete cutout derivative, NEVER the original's adjustments.
      if (previous && item.adjustment?.sourcePath === previous) {
        legacyAdjusted = item.adjustment.path;
        delete item.adjustment;
      }
      item.cutout = {
        path: stored, model: 'u2netp-v1', selected: true,
        ...(edited ? {
          adjustment: {
            path: edited, sourcePath: stored,
            settings,
          },
        } : {}),
      };
      bottle.updatedAt = now();
      return item;
    });
  } catch (error) {
    if (!(error instanceof PublishedWriteError)) {
      deleteImage(stored);
      deleteImage(edited);
    }
    throw error;
  }
  for (const file of [previous, previousAdjusted, legacyAdjusted]) if (
    file && file !== stored && file !== edited) deleteImage(file);
  return updated;
}

/**
 * Selecting the original does not delete the computed cutout.
 *
 * @param {string} bottleId Identifier of the physical bottle.
 * @param {string} photoId Identifier of the photo.
 * @param {*} input Input to process.
 * @return {!Promise<*>} Photo metadata reflecting the selected original or cutout source.
 */
export function selectPhotoCutout(bottleId, photoId, input) {
  if (typeof input?.selected !== 'boolean') throw fail('Ungültige Bildauswahl', 400, "api.errors.invalidImageSelection");
  return change(collection => {
    const {bottle} = requireBottle(collection, bottleId);
    const photo = (bottle.photos || []).find(item => item.id === photoId);
    if (!photo) throw fail('Foto nicht gefunden', 404, "api.errors.photoNotFound");
    if (!photo.cutout) throw fail('Keine Freistellung vorhanden', 409, "api.errors.noBackgroundRemovedImageAvailable");
    photo.cutout.selected = input.selected;
    bottle.updatedAt = now();
    return photo;
  });
}

/**
 * Clears photo cutout for bottles.
 *
 * @param {string} bottleId Identifier of the physical bottle.
 * @param {string} photoId Identifier of the photo.
 * @return {!Promise<!Object>} Success confirmation after removing the cutout and its derivatives.
 */
export async function removePhotoCutout(bottleId, photoId) {
  const old = await change(collection => {
    const {bottle} = requireBottle(collection, bottleId);
    const photo = (bottle.photos || []).find(item => item.id === photoId);
    if (!photo) throw fail('Foto nicht gefunden', 404, "api.errors.photoNotFound");
    if (!photo.cutout) throw fail('Keine Freistellung vorhanden', 404, "api.errors.noBackgroundRemovedImageAvailable");
    const path = photo.cutout.path;
    const adjustmentPath = photo.cutout.adjustment?.path;
    const legacyAdjustmentPath = photo.adjustment?.sourcePath === path ? photo.adjustment.path : null;
    if (legacyAdjustmentPath) delete photo.adjustment;
    delete photo.cutout;
    bottle.updatedAt = now();
    return {path, adjustmentPath, legacyAdjustmentPath};
  });
  deleteImage(old.path);
  deleteImage(old.adjustmentPath);
  deleteImage(old.legacyAdjustmentPath);
  return {ok: true};
}

/**
 * Rendered WebP (or browser PNG fallback) is a disposable derivative; the
 * unedited source + slider settings stay available.
 *
 * @param {string} bottleId Identifier of the physical bottle.
 * @param {string} photoId Identifier of the photo.
 * @param {*} input Input to process.
 * @return {!Promise<*>} Updated photo metadata including adjustment settings and rendered derivative.
 */
export async function savePhotoAdjustments(bottleId, photoId, input) {
  const photo = requireBottle(read(), bottleId).bottle.photos?.find(item => item.id === photoId);
  if (!photo) throw fail('Foto nicht gefunden', 404, "api.errors.photoNotFound");
  let settings;
  try {settings = validatePhotoAdjustments(input?.settings);}
  catch {
    throw fail('Ungültige Bildkorrekturen', 400, "api.errors.invalidImageAdjustments");
  }
  if (Object.values(settings).every(value => value === 0))
    throw fail('Keine Bildkorrekturen gewählt', 400, "api.errors.noPhotoAdjustmentsSelected");
  if (!isCorrectionImage(input?.image))
    throw fail('Bearbeitetes Bild muss WebP oder PNG sein', 400, "api.errors.editedImageMustUseWebPOrPNGFormat");
  validateImageData(input.image);
  const stored = saveImage(input.image, bottleId, `photo-${photoId}-edit-${uid()}`);
  const sourcePath = basePhotoPath(photo);
  let previous, result;
  try {
    result = await change(collection => {
      const {bottle} = requireBottle(collection, bottleId);
      const item = (bottle.photos || []).find(entry => entry.id === photoId);
      if (!item || basePhotoPath(item) !== sourcePath) throw fail('Bildquelle hat sich geändert', 409, "api.errors.imageSourceHasChanged");
      const cutoutActive = item.cutout?.selected && item.cutout.path === sourcePath;
      if (cutoutActive) {
        previous = item.cutout.adjustment?.path || (item.adjustment?.sourcePath === sourcePath ? item.adjustment.path : null);
        if (item.adjustment?.sourcePath === sourcePath) delete item.adjustment;
        item.cutout.adjustment = {path: stored, sourcePath, settings};
      } else {
        if (item.cutout && item.adjustment?.sourcePath === item.cutout.path) {
          // Preserve previously saved cutout edits when migrating an old
          // v0.17.x collection from its single adjustment slot.
          if (!item.cutout.adjustment) item.cutout.adjustment = item.adjustment;
          else previous = item.adjustment.path;
        } else previous = item.adjustment?.path;
        item.adjustment = {path: stored, sourcePath, settings};
      }
      bottle.updatedAt = now();
      return item;
    });
  } catch (error) {
    if (!(error instanceof PublishedWriteError)) deleteImage(stored);
    throw error;
  }
  if (previous) deleteImage(previous);
  return result;
}

/**
 * Reset edits without touching the source photo or existing cutout.
 *
 * @param {string} bottleId Identifier of the physical bottle.
 * @param {string} photoId Identifier of the photo.
 * @return {!Promise<!Object>} Success confirmation after resetting and removing the adjustment derivative.
 */
export async function removePhotoAdjustments(bottleId, photoId) {
  const old = await change(collection => {
    const {bottle} = requireBottle(collection, bottleId);
    const photo = (bottle.photos || []).find(item => item.id === photoId);
    if (!photo) throw fail('Foto nicht gefunden', 404, "api.errors.photoNotFound");
    let path;
    if (photo.cutout?.selected) {
      path = photo.cutout.adjustment?.path ||
        (photo.adjustment?.sourcePath === photo.cutout.path ? photo.adjustment.path : null);
      delete photo.cutout.adjustment;
      if (photo.adjustment?.sourcePath === photo.cutout.path) delete photo.adjustment;
    } else {
      path = photo.adjustment?.sourcePath === photo.path ? photo.adjustment.path : null;
      if (path) delete photo.adjustment;
    }
    bottle.updatedAt = now();
    return path;
  });
  deleteImage(old);
  return {ok: true};
}

/**
 * Attach a receipt, photo, or document to one concrete physical bottle.
 *
 * @param {string} bottleId Identifier of the physical bottle.
 * @param {*} input Input to process.
 * @return {!Promise<!Object>} Metadata for the newly stored attachment.
 */
export async function addFile(bottleId, input) {
  const fileId = creationId(input.creationId);
  if (input.purchaseEvidence !== undefined && typeof input.purchaseEvidence !== 'boolean') {
    throw fail('Invalid purchase evidence', 400, 'api.errors.invalidFileAttachment');
  }
  let storedPath;
  try {
    return await change(collection => {
      const {bottle} = requireBottle(collection, bottleId);
      const existing = bottle.files?.find(entry => entry.id === fileId);
      if (existing) return existing;
      const file = saveDocument(bottleId, input);
      storedPath = file.path;
      if (input.creationId !== undefined) file.id = fileId;
      if (input.purchaseEvidence !== undefined) file.purchaseEvidence = input.purchaseEvidence;
      bottle.files ??= [];
      bottle.files.push(file);
      bottle.updatedAt = now();
      return file;
    });
  } catch (error) {
    if (storedPath && !(error instanceof PublishedWriteError)) deleteDocument(storedPath);
    throw error;
  }
}

/**
 * Records the user's designation of an existing attachment as purchase evidence.
 * @param {string} bottleId Physical bottle identifier.
 * @param {string} fileId Attachment identifier.
 * @param {*} input Untrusted JSON with an explicit boolean purchaseEvidence.
 * @return {Promise<import('../../shared/types.js').BottleFile>} Updated attachment metadata.
 */
export async function markPurchaseEvidence(bottleId, fileId, input) {
  if (typeof input?.purchaseEvidence !== 'boolean') throw fail('Ungueltiger Dateianhang', 400, 'api.errors.invalidFileAttachment');
  return change(collection => {
    const {bottle} = requireBottle(collection, bottleId);
    const file = (bottle.files || []).find(entry => entry.id === fileId);
    if (!file) throw fail('Datei nicht gefunden', 404, 'api.errors.fileNotFound');
    file.purchaseEvidence = input.purchaseEvidence;
    bottle.updatedAt = now();
    return file;
  });
}

/**
 * Only an attachment referenced by the requested bottle can be downloaded.
 *
 * @param {string} bottleId Identifier of the physical bottle.
 * @param {string} fileId Identifier of the attachment belonging to the bottle.
 * @return {!Object} Authorized attachment download descriptor.
 */
export function downloadFile(bottleId, fileId) {
  const {bottle} = requireBottle(read(), bottleId);
  const entry = (bottle.files || []).find(file => file.id === fileId);
  if (!entry) throw fail('Datei nicht gefunden', 404, "api.errors.fileNotFound");
  return {
    filename: entry.name,
    type: 'application/octet-stream',
    bytes: readDocument(entry.path),
  };
}

/**
 * Render PDFs from the authenticated attachment store via a same-origin URL.
 * This avoids framing blob: URLs, which may be denied by a stricter CSP.
 *
 * @param {string} bottleId Identifier of the physical bottle.
 * @param {string} fileId Identifier of the attachment to validate as a PDF.
 * @return {!Object} Authorized PDF file descriptor with application/pdf media type.
 */
export function previewPdf(bottleId, fileId) {
  const file = downloadFile(bottleId, fileId);
  if (!/\.pdf$/i.test(file.filename) || !file.bytes.subarray(0, 5).equals(Buffer.from('%PDF-'))) {
    throw fail('PDF-Vorschau nicht verfügbar', 415, 'api.errors.fileNotFound');
  }
  return {...file, type: 'application/pdf'};
}

/**
 * Clears file for bottles.
 *
 * @param {string} bottleId Identifier of the physical bottle.
 * @param {string} fileId Identifier of the attachment to remove from the bottle and storage.
 * @param {string=} expected Validator captured before deletion.
 * @return {!Promise<!Object>} Success confirmation after deleting the attachment reference and stored file.
 */
export async function removeFile(bottleId, fileId, expected) {
  const removed = await change(collection => {
    const {bottle} = requireBottle(collection, bottleId);
    const index = (bottle.files || []).findIndex(file => file.id === fileId);
    if (index < 0) throw fail('Datei nicht gefunden', 404, "api.errors.fileNotFound");
    requireDeleteRevision(bottle, expected);
    const [file] = bottle.files.splice(index, 1);
    bottle.updatedAt = now();
    return file;
  });
  deleteDocument(removed.path);
  return {ok: true};
}
