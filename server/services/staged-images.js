/**
 * A temporary, in-memory bridge between the browser extension and the local
 * app.
 * Nothing is written to disk until a user selects a physical bottle and saves.
 * Staged images expire after 15 minutes and do not appear in collection.json.
 */
import crypto from 'node:crypto';
import {assert, fail} from '../domain/errors.js';
import {validateImageData} from '../storage/photos.js';
import {addPhoto} from './bottles.js';
import {read} from '../storage/collection-store.js';
import {creationId, findBottle} from '../domain/collection.js';
import {isReferencePhoto} from '../../shared/photo-images.js';
const pending = new Map();
const MAX_PENDING = 8;
const TTL = 15 * 60 * 1000;
/**
 * Removes expired staged-image tokens from the in-memory map.
 */
function cleanup() {
  for (const [token, entry] of pending) if (Date.now() > entry.expires) pending.delete(token);
}

/**
 * Stages an uploaded image for validation and later confirmation.
 *
 * @param {*} input Input to process.
 * @return {!Object} Staged-image token and remaining lifetime in seconds.
 */
export function stageImage(input) {
  cleanup();
  assert(
    pending.size < MAX_PENDING,
    'Zu viele ausstehende Bilder; bitte später erneut versuchen',
    400,
    "api.errors.tooManyPendingImagesPleaseTryAgainLater"
  );
  const {bytes, mediaType} = validateImageData(input.image);
  // The declared image provenance is descriptive metadata, never a proof
  // of ownership. Missing or unknown providers remain generic references.
  const source = input.source === 'whiskybase' ? 'whiskybase' : 'external';
  const token = crypto.randomUUID();
  pending.set(token, {image: input.image, bytes, mediaType, source, expires: Date.now() + TTL});
  setTimeout(() => pending.delete(token), TTL).unref();
  return {token, expiresInSeconds: TTL / 1000};
}

/**
 * Returns a preview of an image awaiting confirmation.
 *
 * @param {string} token Temporary image-preview token issued by the staging service.
 * @return {!Object} Staged image bytes and media type.
 */
export function previewImage(token) {
  cleanup();
  const entry = pending.get(token);
  if (!entry) throw fail('Vorschau abgelaufen oder Bild nicht vorhanden', 404, "api.errors.previewExpiredOrImageIsMissing");
  return {bytes: entry.bytes, type: entry.mediaType};
}

/**
 * Registers image to bottle for staged images.
 *
 * @param {string} bottleId Identifier of the physical bottle.
 * @param {*} input Input to process.
 * @return {!Promise<!Object>} Metadata for the imported image attached to the selected physical bottle.
 */
export async function attachImageToBottle(bottleId, input) {
  cleanup();
  if (typeof input.token !== 'string' || !/^[0-9a-f-]{36}$/i.test(input.token)) throw fail('Ungültiger Bild-Token', 400, "api.errors.invalidImageToken");
  const id = input.creationId === undefined ? undefined : creationId(input.creationId);
  if (id) {
    const existing = findBottle(read(), bottleId)?.bottle.photos?.find(photo => photo.id === id && isReferencePhoto(photo));
    if (existing) return existing;
  }
  const entry = pending.get(input.token);
  if (!entry) throw fail(
    'Importiertes Bild nicht mehr verfügbar. Bitte erneut importieren.',
    404,
    "api.errors.importImageIsNoLongerAvailablePleaseImportItAgain"
  );
  const photo = await addPhoto(bottleId, {image: entry.image, source: entry.source, creationId: id});
  pending.delete(input.token);
  return photo;
}
