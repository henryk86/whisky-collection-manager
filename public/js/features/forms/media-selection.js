import {newCreationId} from '../../domain/creation-id.js';
export {newCreationId} from '../../domain/creation-id.js';
import {t} from '../../i18n/index.js';
import {request, sessionRevision} from '../../api.js';
import {replaceContent} from '../../ui/dom-renderer.js';
import {renderBottlePhotoList} from '../../ui/bottle-photos.js';
import {renderPhotoTiles, renderBottleDocuments} from '../../ui/bottle-attachments.js';
import {prepareOriginalPhoto, preparePhotoAutomation, uploadPreparedPhoto} from '../photos.js';
import {uploadFile, validateFile} from '../files.js';
import {attachPhotoSorting, reorderedPhotoIds} from '../photo-order.js';

// A suspended modal retains its own form and its draft. No global selection,
// input FileList or persisted temporary server file owns these attachments.
const drafts = new WeakMap();

/**
 * Returns the form-local attachment and persistence state, allocating it once.
 * @param {HTMLFormElement} form Mounted physical-bottle or initial-bottle editor.
 * @return {!Object} Isolated draft with a serial processing queue and stable identities.
 */
export function draftMedia(form) {
  if (!drafts.has(form)) {
    const draft = {form, id: newCreationId(), bottleId: newCreationId(), referenceId: newCreationId(),
      photos: [], files: [], queue: Promise.resolve(), controller: new AbortController(), session: sessionRevision(),
      metadata: null, creationPayload: null, lockedMetadata: false, disposed: false, referenceSaved: false};
    drafts.set(form, draft);
    form.addEventListener('wcm:dispose-form', () => disposeDraftMedia(form), {once: true});
  }
  return drafts.get(form);
}

/**
 * Revokes original preview URLs and drops references to a single attachment.
 * @param {!Object} entry Local attachment.
 */
function release(entry) {
  entry.removed = true;
  if (entry.path?.startsWith('blob:')) URL.revokeObjectURL(entry.path);
  entry.path = '';
  entry.file = null;
  entry.prepared = null;
  delete entry.adjustment;
  delete entry.cutout;
}

/**
 * Disposes only the form being destroyed, not a temporarily suspended parent.
 * @param {HTMLFormElement} form Owning editor.
 */
export function disposeDraftMedia(form) {
  const draft = drafts.get(form);
  if (!draft) return;
  draft.disposed = true;
  draft.controller.abort();
  for (const entry of [...draft.photos, ...draft.files]) release(entry);
  draft.photos.length = draft.files.length = 0;
  draft.creationPayload = null;
  draft.metadata = null;
  drafts.delete(form);
}

/**
 * Stops a stale or authentication-superseded draft before its next mutation.
 * @param {!Object} draft Owning draft.
 */
export function assertDraftActive(draft) {
  draft.controller.signal.throwIfAborted();
  if (draft.session !== sessionRevision()) throw new DOMException('Editor session superseded', 'AbortError');
}

/**
 * Identifies the photo field without depending on its localized label.
 * @param {Element} field Media field.
 * @return {boolean} Whether this field owns photographs.
 */
function isPhotoField(field) {
  return Boolean(field.querySelector('input[name="photos"], input[name="firstPhotos"]'));
}

/**
 * Gets the photo and document field wrappers of this draft.
 * @param {!Object} draft Local state.
 * @return {Element[]} Mounted or suspended wrappers.
 */
function fields(draft) {return [...draft.form.querySelectorAll('[data-draft-media]')];}

/**
 * Preserves all selected names in the existing live selection summary, and
 * uses the same gallery and document renderers as the persisted detail page.
 * @param {!Object} draft Owning draft.
 * @param {Element} field Target field.
 */
function renderField(draft, field) {
  if (draft.disposed) return;
  const photos = isPhotoField(field);
  const entries = photos ? draft.photos : draft.files;
  const selection = field.querySelector('[data-draft-media-selection]');
  const clear = /** @type {HTMLButtonElement} */ (field.querySelector('[data-act="clear-draft-media"]'));
  const gallery = field.querySelector('[data-draft-media-gallery]');
  const status = /** @type {HTMLElement} */ (field.querySelector('[data-draft-media-status]'));
  const focused = field.contains(document.activeElement) ? document.activeElement : null;
  const focusAction = focused?.getAttribute('data-act');
  const focusId = focused?.getAttribute('data-photo-id') || focused?.getAttribute('data-file-id');
  if (selection) selection.textContent = entries.length ? entries.map(entry => entry.name).join(', ') : t('forms.bottle.noFilesSelected');
  if (clear) {
    clear.hidden = !entries.some(entry => !entry.locked);
    clear.disabled = draft.form.dataset.saving === '1';
  }
  // Native input values are deliberately empty after each selection. Include
  // the actual draft order, receipt flags and manual edits in the edit guard.
  field.setAttribute('data-draft-media-snapshot', entries.length ? JSON.stringify(entries.map(entry => [entry.id, entry.purchaseEvidence, entry.editVersion || 0])) : '');
  const messages = entries.flatMap(entry => entry.error ? [`${entry.name}: ${entry.error}`] : entry.processing ? [`${entry.name}: ${t('forms.media.processing')}`] : entry.done ? [`${entry.name}: ${t('forms.media.saved')}`] : []);
  status.textContent = messages.join(' · ');
  status.hidden = !messages.length;
  if (entries.length) replaceContent(gallery, photos ? renderBottlePhotoList(draft.id, renderPhotoTiles(draft.id, entries, {draft: true}), true) : renderBottleDocuments(draft.id, entries, true));
  else replaceContent(gallery, '');
  if (photos) {
    const list = /** @type {HTMLElement|null} */ (gallery.querySelector('[data-draft-photo-list]'));
    if (list) attachPhotoSorting(null, list, order => reorderDraftPhotos(draft, order));
  }
  if (draft.form.dataset.saving === '1') {
    for (const button of gallery.querySelectorAll('button, input[type="checkbox"]')) /** @type {HTMLButtonElement|HTMLInputElement} */ (button).disabled = true;
  }
  if (focusAction && focusId && !focused?.isConnected) {
    const target = [...gallery.querySelectorAll('[data-act]')].find(button => button.getAttribute('data-act') === focusAction && (button.getAttribute('data-photo-id') || button.getAttribute('data-file-id')) === focusId && !button.matches(':disabled'));
    /** @type {HTMLElement|null} */ (target || field.querySelector('input[type="file"]'))?.focus();
  }
}

/**
 * Refreshes the two local attachment groups without replacing the editor form.
 * @param {!Object} draft Form-local attachment state.
 */
export function refreshDraftMedia(draft) {
  for (const field of fields(draft)) renderField(draft, field);
}

/**
 * Gets the attachment selected by one of the shared tile or document actions.
 * @param {HTMLElement} button Shared attachment control.
 * @return {{draft: Object, entry: Object}|null} Exact local attachment, if any.
 */
export function draftAttachment(button) {
  const form = /** @type {HTMLFormElement|null} */ (button?.closest?.('#bottle-form, #bottling-form, #quick-capture-entry-form'));
  const draft = form && drafts.get(form);
  if (!draft || draft.disposed || !button.closest('[data-draft-media]')) return null;
  const entry = draft.photos.find(item => item.id === button.dataset.photoId) || draft.files.find(item => item.id === button.dataset.fileId);
  return entry ? {draft, entry} : null;
}

/**
 * Applies the same photo-editor payload semantics to an unsaved local original.
 * No API call occurs until the physical bottle is saved.
 * @param {!Object} entry Local photo model.
 * @param {string} target Adjustment or cutout endpoint suffix.
 * @param {string} method Editor mutation verb.
 * @param {!Object=} body Existing editor payload.
 */
export function applyDraftPhotoEdit(entry, target, method, body = {}) {
  if (target === 'cutout') {
    if (method === 'DELETE') delete entry.cutout;
    else if (method === 'PATCH') entry.cutout.selected = body.selected;
    else if (method === 'PUT') {
      entry.cutout = {path: body.image, selected: true, ...(body.adjustment ? {adjustment: {path: body.adjustment.image, sourcePath: body.image, settings: body.adjustment.settings}} : {})};
    }
  } else if (target === 'adjustments') {
    const source = entry.cutout?.selected ? entry.cutout : entry;
    if (method === 'DELETE') delete source.adjustment;
    else if (method === 'PUT') source.adjustment = {path: body.image, sourcePath: source.path, settings: body.settings};
  }
}

/**
 * Performs image optimization and optional automation sequentially, avoiding
 * simultaneous high-resolution canvas processing and retaining the original on error.
 * @param {!Object} draft Owning editor.
 * @param {!Object} entry Photo to prepare.
 * @return {Promise<void>} Completed or recoverably failed preparation.
 */
async function prepare(draft, entry) {
  if (draft.disposed || entry.removed || entry.automationDone) return;
  entry.processing = true;
  entry.error = null;
  refreshDraftMedia(draft);
  try {
    assertDraftActive(draft);
    if (!entry.prepared) {
      const prepared = await prepareOriginalPhoto(entry.file, entry.preferences.maxSide ?? null, true);
      if (draft.disposed || entry.removed) return;
      assertDraftActive(draft);
      if (prepared !== entry.file) {
        const next = URL.createObjectURL(prepared);
        if (entry.path) URL.revokeObjectURL(entry.path);
        entry.path = next;
      }
      entry.prepared = prepared;
      entry.file = null;
    }
    if (entry.preferences.cutout || entry.preferences.adjustments) {
      const result = await preparePhotoAutomation(entry.path, entry.preferences, () => {}, draft.controller.signal);
      if (draft.disposed || entry.removed) return;
      assertDraftActive(draft);
      if (entry.preferences.cutout) applyDraftPhotoEdit(entry, 'cutout', 'PUT', {image: result.cutoutDataUrl, ...(result.hasEdits ? {adjustment: {image: result.imageDataUrl, settings: result.settings}} : {})});
      else if (result.hasEdits) applyDraftPhotoEdit(entry, 'adjustments', 'PUT', {image: result.imageDataUrl, settings: result.settings});
    }
    entry.automationDone = true;
  } catch (error) {
    if (!draft.disposed && !entry.removed) entry.error = error.message;
  } finally {
    if (!draft.disposed && !entry.removed) {
      entry.processing = false;
      entry.ready = Boolean(entry.prepared);
      refreshDraftMedia(draft);
    }
  }
}

/**
 * Appends every selection synchronously before any asynchronous image work.
 * Re-selecting the same file or taking another camera photo is a new selection.
 * @param {HTMLInputElement} input Changed native upload control.
 * @param {!Object=} preferences Existing collection-wide photo preferences.
 */
export function updateDraftMediaSelection(input, preferences = {}) {
  const field = input.closest('[data-draft-media]');
  if (!field || !input.form) return;
  const files = [...(input.files || [])];
  input.value = '';
  if (!files.length || input.form.dataset.saving === '1') return;
  const draft = draftMedia(input.form);
  const photos = isPhotoField(field);
  for (const file of files) {
    const entry = {id: newCreationId(), name: file.name, size: file.size, file, path: URL.createObjectURL(file),
      preferences: {...preferences}, processing: photos, ready: false, error: null, purchaseEvidence: false, locked: false, done: false};
    if (photos) {
      draft.photos.push(entry);
      draft.queue = draft.queue.then(() => prepare(draft, entry));
    } else {
      try {validateFile(file); entry.ready = true;}
      catch (error) {entry.error = error.message;}
      draft.files.push(entry);
    }
  }
  renderField(draft, field);
}

/**
 * Adds webcam files to the same draft-photo pipeline used by native editor uploads.
 * @param {HTMLFormElement} form Active bottle or quick-entry form.
 * @param {File[]} files Camera stills to process.
 * @param {Object=} preferences Collection-wide automation and image size preferences.
 */
export function appendDraftPhotoFiles(form, files, preferences = {}) {
  const field = form.querySelector('[data-draft-media]');
  if (!field || form.dataset.saving === '1') return;
  const draft = draftMedia(form);
  for (const file of files) {
    const entry = {id: newCreationId(), name: file.name, size: file.size, file, path: URL.createObjectURL(file),
      preferences: {...preferences}, processing: true, ready: false, error: null, purchaseEvidence: false, locked: false, done: false};
    draft.photos.push(entry);
    draft.queue = draft.queue.then(() => prepare(draft, entry));
  }
  refreshDraftMedia(draft);
}

/**
 * Moves only uncommitted photos, preserving the already uploaded prefix.
 * @param {!Object} draft Local attachment state.
 * @param {string[]} order Requested full local order.
 */
function reorderDraftPhotos(draft, order) {
  if (draft.form.dataset.saving === '1') return;
  const next = order.map(id => draft.photos.find(photo => photo.id === id));
  if (next.length !== draft.photos.length || new Set(next).size !== next.length || next.some((entry, index) => !entry || (draft.photos[index].locked && draft.photos[index] !== entry))) return;
  draft.photos = next;
  refreshDraftMedia(draft);
}

/**
 * Routes the existing photo/document actions to the local draft when applicable.
 * @param {HTMLElement} button Shared action control.
 * @return {boolean} Whether this was a local rather than persisted action.
 */
export function handleDraftAttachmentAction(button) {
  const local = draftAttachment(button);
  if (!local) return false;
  const {draft, entry} = local;
  if (entry.locked || draft.form.dataset.saving === '1') return true;
  if (button.dataset.act === 'move-photo') {
    const ids = draft.photos.map(photo => photo.id);
    const order = reorderedPhotoIds(ids, entry.id, ids[ids.indexOf(entry.id) + Number(button.dataset.dir)]);
    if (order) reorderDraftPhotos(draft, order);
  } else if (button.dataset.act === 'mark-purchase-evidence') {
    entry.purchaseEvidence = !entry.purchaseEvidence;
    refreshDraftMedia(draft);
  } else if (['delete-photo', 'delete-file'].includes(button.dataset.act)) {
    const list = button.dataset.act === 'delete-photo' ? draft.photos : draft.files;
    list.splice(list.indexOf(entry), 1);
    release(entry);
    refreshDraftMedia(draft);
  }
  return true;
}

/**
 * Clears only uncommitted attachments in the selected group.
 * @param {HTMLElement} button Existing clear-selection control.
 */
export function clearDraftMediaSelection(button) {
  const field = button.closest('[data-draft-media]');
  const form = /** @type {HTMLFormElement|null} */ (button.closest('form'));
  const draft = form && drafts.get(form);
  if (!field || !draft || form.dataset.saving === '1') return;
  const list = isPhotoField(field) ? draft.photos : draft.files;
  for (const entry of list.filter(item => !item.locked)) release(entry);
  list.splice(0, list.length, ...list.filter(item => item.locked));
  for (const input of field.querySelectorAll('input[type="file"]')) /** @type {HTMLInputElement} */ (input).value = '';
  renderField(draft, field);
  /** @type {HTMLInputElement|null} */ (field.querySelector('input[type="file"]'))?.focus();
}

/**
 * Waits for queued preparations and retries only failed image preparations.
 * All local validation must succeed before creating inventory.
 * @param {!Object} draft Form-local attachments.
 * @return {Promise<void>} Completion of draft preparation.
 */
export async function prepareDraftMedia(draft) {
  await draft.queue;
  assertDraftActive(draft);
  for (const entry of draft.photos) if (!entry.automationDone && !entry.locked) await prepare(draft, entry);
  const invalid = [...draft.photos, ...draft.files].find(entry => !entry.locked && (!entry.ready || !entry.automationDone && draft.photos.includes(entry)));
  if (invalid) throw Error(`${invalid.name}: ${invalid.error || t('forms.media.processing')}`);
}

/**
 * Persists original and edited derivatives separately, recording each confirmed
 * step. A retry of an ambiguous POST uses the same stable creation identity.
 * @param {!Object} draft Form-local attachments.
 * @param {string} bottleId Confirmed physical bottle identity.
 * @param {(stage: string, index: number) => void} [report] Existing progress indicator.
 * @return {Promise<void>} All pending attachments committed.
 */
export async function persistDraftMedia(draft, bottleId, report = () => {}) {
  const signal = draft.controller.signal;
  for (const [index, entry] of draft.photos.entries()) {
    if (entry.done) continue;
    assertDraftActive(draft);
    entry.locked = true;
    entry.error = null;
    try {
      if (!entry.uploaded) {
        const uploaded = await uploadPreparedPhoto(bottleId, entry.prepared, stage => report(stage, index), signal, entry.id);
        if (uploaded?.id !== entry.id) throw Error(t('forms.media.unconfirmedCreation'));
        entry.uploaded = uploaded;
      }
      assertDraftActive(draft);
      const endpoint = `/api/bottles/${encodeURIComponent(bottleId)}/photos/${encodeURIComponent(entry.id)}`;
      report('saving', index);
      if (entry.adjustment && !entry.adjustmentSaved) {
        await request(`${endpoint}/adjustments`, {method: 'PUT', signal, body: JSON.stringify({image: entry.adjustment.path, settings: entry.adjustment.settings})});
        assertDraftActive(draft);
        entry.adjustmentSaved = true;
      }
      if (entry.cutout && !entry.cutoutSaved) {
        await request(`${endpoint}/cutout`, {method: 'PUT', signal, body: JSON.stringify({image: entry.cutout.path,
          ...(entry.cutout.adjustment ? {adjustment: {image: entry.cutout.adjustment.path, settings: entry.cutout.adjustment.settings}} : {})})});
        assertDraftActive(draft);
        entry.cutoutSaved = true;
      }
      if (entry.cutout && !entry.cutout.selected && !entry.selectionSaved) {
        await request(`${endpoint}/cutout`, {method: 'PATCH', signal, body: JSON.stringify({selected: false})});
        assertDraftActive(draft);
        entry.selectionSaved = true;
      }
      entry.done = true;
    } catch (error) {
      // A definitive validation rejection before the original was stored
      // permits removing that entry; uncertain writes must be retried by ID.
      if (!entry.uncertain && !entry.uploaded && [400, 413, 415, 422].includes(error.status)) entry.locked = false;
      else entry.uncertain = true;
      entry.error = error.message;
      throw Error(`${entry.name}: ${error.message}`);
    }
  }
  for (const entry of draft.files) {
    if (entry.done) continue;
    assertDraftActive(draft);
    entry.locked = true;
    entry.error = null;
    try {
      const uploaded = await uploadFile(bottleId, entry.file, {creationId: entry.id, purchaseEvidence: entry.purchaseEvidence, signal});
      if (uploaded?.id !== entry.id) throw Error(t('forms.media.unconfirmedCreation'));
      assertDraftActive(draft);
      entry.done = true;
    } catch (error) {
      if (!entry.uncertain && [400, 413, 415, 422].includes(error.status)) entry.locked = false;
      else entry.uncertain = true;
      entry.error = error.message;
      throw Error(`${entry.name}: ${error.message}`);
    }
  }
  if (draft.photos.length) report('refreshing', draft.photos.length - 1);
}
