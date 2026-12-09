import {t} from '../../i18n/index.js';

/**
 * Collects both gallery and camera selections from their original native inputs.
 * @param {HTMLFormElement} form Mounted bottle or bottling editor.
 * @return {File[]} Pending photographs in gallery/camera order.
 */
export function draftBottlePhotos(form) {
  const first = form.id === 'bottling-form';
  const upload = /** @type {HTMLInputElement|null} */ (form.elements.namedItem(first ? 'firstPhotos' : 'photos'));
  const capture = /** @type {HTMLInputElement|null} */ (form.elements.namedItem(first ? 'firstPhotoCapture' : 'photoCapture'));
  return [...(upload?.files || []), ...(capture?.files || [])];
}

/**
 * Updates a draft media field's visible filenames and its clear action.
 * @param {Element} field Draft media field wrapper.
 */
export function updateDraftMediaSelection(field) {
  const files = [...field.querySelectorAll('input[type="file"]')].flatMap(input =>
    [...(/** @type {HTMLInputElement} */ (input).files || [])]);
  const selection = field.querySelector('[data-draft-media-selection]');
  const clear = /** @type {HTMLButtonElement|null} */ (field.querySelector('[data-act="clear-draft-media"]'));
  if (selection) selection.textContent = files.length ? files.map(file => file.name).join(', ') : t('forms.bottle.noFilesSelected');
  if (clear) clear.hidden = !files.length;
}

/**
 * Clears only the selected draft media group, leaving all other form fields intact.
 * @param {Element} button Clear action inside the draft media field.
 */
export function clearDraftMediaSelection(button) {
  const field = button.closest('[data-draft-media]');
  if (!field) return;
  for (const input of field.querySelectorAll('input[type="file"]')) {
    /** @type {HTMLInputElement} */ (input).value = '';
  }
  updateDraftMediaSelection(field);
  /** @type {HTMLInputElement|null} */ (field.querySelector('input[type="file"]'))?.focus();
}
