import {t} from '../../i18n/index.js';
import {toast} from '../../ui/notifications.js';
import {request} from '../../api.js';
import {validatePhotoAdjustments} from './adjustments.js';
import {encodePhotoExport} from './export-image.js';

/**
 * Persists the current photo draft, preserving source-specific adjustment settings.
 * @param {!Object} options Session, API action and modal callbacks.
 * @return {() => Promise<boolean>} Confirmed save operation.
 */
export function createPhotoSave({session, root, findPhoto, endpoint, syncSliders, action, closeModal, displayMaxSide, persistRequest = request}) {
  /**
   * Validates and persists the current photo draft.
   * @return {Promise<boolean>} Confirmed save outcome.
   */
  async function save() {
    if (session.busy || !session.sourceData || !session.image || !session.selection || !root()) return false;
    session.busy = true;
    const thisGeneration = session.generation;
    syncSliders();
    const host = root();
    const message = host.querySelector('[data-photo-editor-message]');
    message.textContent = t('photoEditor.saving');
    try {
      const storedSettings = validatePhotoAdjustments(session.values);
      const photo = findPhoto(session.selection.bottleId, session.selection.photoId);
      const sourceKey = session.previewCutout ? 'cutout' : 'original';
      const savedSettings = session.savedSourceValues[sourceKey];
      const settingsChanged = Object.keys(storedSettings).some(key => storedSettings[key] !== savedSettings[key]);
      const selectedChanged = Boolean(photo?.cutout) && session.previewCutout !== photo.cutout.selected;
      const cutoutEndpoint = endpoint().replace(/\/adjustments$/, '/cutout');
      /**
       * Selects for save matching the input.
       * @return {!Promise<*>} API response after selecting the intended original or cutout source.
       */
      const selectForSave = () => persistRequest(cutoutEndpoint, {
        method: 'PATCH', body: JSON.stringify({selected: session.previewCutout}),
      });

      /**
       * Commits source selection before running the optional image-save callback.
       *
       * @param {(() => *)=} callback Optional operation performed after saving the edited photo.
       * @return {*} Result of the guarded source-selection and save operation.
       */
      const commit = (callback = undefined) => action(async () => {
        // The API selects the image separately from its adjustments;
        // synchronize
        // the source before saving an edited derivative of that source.
        if (selectedChanged) await selectForSave();
        return callback ? await callback() : {ok: true};
      });

      /**
       * Handles save completion only for the still-active editor, displaying an error or closing it on success.
       *
       * @param {*} result Result from the preceding operation.
       * @return {boolean} Confirmed persistence outcome.
       */
      const finishSave = result => {
        if (session.generation !== thisGeneration || !root()) return Boolean(result.ok);
        if (!result.ok) {
          message.textContent = result.error.message;
          return false;
        }
        session.generation++;
        closeModal(true);
        toast(t('photoEditor.saved'));
        return true;
      };
      const savingCutout = Boolean(session.pendingCutout || (session.previewCutout && session.maskStrokes.length));
      // Merely showing a different variant is a preview-only operation.
      // Save commits that selection; unchanged settings must never trigger a
      // regeneration or deletion of an existing edited derivative.
      if (!savingCutout && !settingsChanged) {
        const result = selectedChanged ? await commit() : {ok: true};
        return finishSave(result);
      }
      if (!savingCutout && Object.values(storedSettings).every(value => value === 0)) {
        const result = await commit(() => persistRequest(endpoint(), {method: 'DELETE'}));
        return finishSave(result);
      }
      const {hasEdits, cutoutDataUrl, imageDataUrl} = await encodePhotoExport(session, storedSettings, displayMaxSide());
      if (session.generation !== thisGeneration || !root()) return false;
      const payload = savingCutout
        ? {
          image: cutoutDataUrl,
          ...(hasEdits ? {adjustment: {image: imageDataUrl, settings: storedSettings}} : {}),
        }
        : {image: imageDataUrl, settings: storedSettings};
      const target = savingCutout ? endpoint().replace(/\/adjustments$/, '/cutout') : endpoint();
      const result = await commit(() => persistRequest(target, {
        method: 'PUT', body: JSON.stringify(payload),
      }));
      return finishSave(result);
    } catch (error) {
      if (session.generation === thisGeneration && root()) {
        toast(error.message, true);
        message.textContent = error.message;
      }
      return false;
    } finally {
      if (session.generation === thisGeneration) {
        session.busy = false;
        if (root()) syncSliders();
      }
    }
  }
  return save;
}
