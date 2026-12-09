import {fileAction} from './buttons.js';
import {loadTemplates} from './templates.js';
import {addActionLabel, photoCaptureLabel} from './action-icons.js';
import {photoAccept} from '../domain/labels.js';
import {t} from '../i18n/index.js';

const renderTemplate = await loadTemplates('components/bottle-photos.html');

/**
 * Renders shared camera and file controls for a physical bottle.
 * @param {string} id Physical bottle identifier.
 * @param {import('./render-plan.js').RenderPlan|string} photos Photo gallery.
 * @param {boolean=} disabled Whether the shared file controls are temporarily unavailable.
 * @return {import('./render-plan.js').RenderPlan} Gallery and upload controls.
 */
export function renderBottlePhotos(id, photos, disabled = false) {
  return renderTemplate('bottlePhotos', {
    id, photos,
    upload: fileAction({label: addActionLabel(t('detail.actions.addPhotos')), className: 'photo-add',
      attributes: {accept: photoAccept, multiple: true, disabled, 'data-bottle-photos': id}}),
    capture: fileAction({label: photoCaptureLabel, className: 'photo-add photo-capture',
      attributes: {accept: 'image/*', capture: 'environment', disabled, 'data-bottle-photos': id}}),
  });
}
