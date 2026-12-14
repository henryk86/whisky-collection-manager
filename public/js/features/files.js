import {t} from '../i18n/index.js';
import {request} from '../api.js';

export const fileAccept = '.pdf,.jpg,.jpeg,.png,.webp,.gif,.heic,.heif,.txt,.csv,.eml,.docx,.xlsx,.odt,.ods';
const extensions = new Set(fileAccept.split(',').map(value => value.slice(1)));
const MAX_BYTES = 15 * 1024 * 1024;

/**
 * Validates file against its constraints.
 *
 * @param {*} file File resource to read, write or inspect.
 */
export function validateFile(file) {
  const extension = file.name.split('.').pop()?.toLowerCase();
  if (!extensions.has(extension)) {
    throw Error(t('errors.files.unsupportedType', {name: file.name}));
  }
  if (!file.size || file.size > MAX_BYTES) {
    throw Error(t('errors.files.invalidSize', {name: file.name}));
  }
}

/**
 * Upload one validated document through the shared endpoint. The optional
 * identity and receipt flag are used by deferred, retryable form saves.
 * @param {string} bottleId Owner of the document.
 * @param {File} file Native file selection.
 * @param {{creationId?: string, purchaseEvidence?: boolean, signal?: AbortSignal}=} options Deferred upload settings.
 * @return {Promise<import('../../../shared/types.js').BottleFile>} Confirmed attachment.
 */
export async function uploadFile(bottleId, file, {creationId, purchaseEvidence, signal} = {}) {
  validateFile(file);
  signal?.throwIfAborted();
  const {readBlobAsDataUrl} = await import('./media-io.js');
  signal?.throwIfAborted();
  const data = await readBlobAsDataUrl(file, () => Error(t('errors.files.readFailed', {name: file.name})));
  signal?.throwIfAborted();
  return request(`/api/bottles/${encodeURIComponent(bottleId)}/files`, {
    method: 'POST', signal, body: JSON.stringify({filename: file.name, data, creationId, purchaseEvidence}),
  });
}

/**
 * Upload individually; the server stores binaries outside collection.json.
 *
 * @param {string} bottleId Identifier of the physical bottle.
 * @param {!Array<*>} files Files selected for the operation.
 * @return {!Promise<number>} Number of files uploaded successfully.
 */
export async function uploadFiles(bottleId, files) {
  for (const file of files) validateFile(file);
  let saved = 0;
  for (const file of files) {
    try {
      await uploadFile(bottleId, file);
      saved++;
    }
    catch (error) {
      throw Error(t('errors.files.partiallySaved', {saved, total: files.length, error: error.message}));
    }
  }
  return saved;
}
