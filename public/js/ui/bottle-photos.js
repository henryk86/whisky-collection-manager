import {fileAction, actionButton} from './buttons.js';
import {composeMarkup} from './render-plan.js';
import {fileAccept} from '../features/files.js';
import {loadTemplates} from './templates.js';
import {addActionLabel, photoCaptureLabel} from './action-icons.js';
import {photoAccept} from '../domain/labels.js';
import {t} from '../i18n/index.js';

const renderTemplate = await loadTemplates('components/bottle-photos.html');

/**
 * Renders the two shared photo actions, independently configured for immediate or deferred upload.
 * @param {import('./render-plan.js').AttributeMap} uploadAttributes Native gallery input attributes.
 * @param {import('./render-plan.js').AttributeMap} captureAttributes Native camera input attributes.
 * @return {import('./render-plan.js').RenderPlan} Photo action group.
 */
export function renderBottlePhotoActions(uploadAttributes, captureAttributes) {
  return renderTemplate('bottlePhotoActions', {
    upload: fileAction({label: addActionLabel(t('detail.actions.addPhotos')), className: 'photo-add',
      attributes: {accept: photoAccept, multiple: true, ...uploadAttributes}}),
    capture: fileAction({label: photoCaptureLabel, className: 'photo-add photo-capture',
      attributes: {accept: 'image/*', capture: 'environment', ...captureAttributes}}),
  });
}

/**
 * Renders the same document action for a detail page or a pending editor selection.
 * @param {import('./render-plan.js').AttributeMap} attributes Native file input attributes.
 * @return {import('./render-plan.js').RenderPlan} Document action.
 */
export function renderBottleDocumentAction(attributes) {
  return fileAction({label: addActionLabel(t('detail.actions.addAttachments')), className: 'document-add',
    attributes: {accept: fileAccept, multiple: true, ...attributes}});
}

/**
 * Renders shared camera and file controls for a physical bottle.
 * @param {string} id Physical bottle identifier.
 * @param {import('./render-plan.js').RenderPlan|string} photos Photo gallery.
 * @param {boolean=} disabled Whether the shared file controls are temporarily unavailable.
 * @return {import('./render-plan.js').RenderPlan} Gallery and upload controls.
 */
export function renderBottlePhotos(id, photos, disabled = false) {
  const attributes = {disabled, 'data-bottle-photos': id};
  return renderTemplate('bottlePhotos', {id, photos, actions: renderBottlePhotoActions(attributes, attributes)});
}

/**
 * Shows a pending native file selection without uploading before the editor is saved.
 * @param {string} label Field heading.
 * @param {import('./render-plan.js').RenderPlan} actions Shared native file actions.
 * @param {string=} hint Optional explanatory text.
 * @return {import('./render-plan.js').RenderPlan} Draft media field.
 */
function draftMediaField(label, actions, hint = '') {
  return renderTemplate('draftMediaField', {
    label, actions, hint: hint ? renderTemplate('draftMediaHint', {hint}) : '',
    clear: actionButton({label: t('forms.bottle.clearFileSelection'), variant: 'text', size: 'small',
      action: 'clear-draft-media', attributes: {hidden: true}}),
  });
}

/**
 * Renders media controls for either the first physical bottle or an existing bottle editor.
 * @param {boolean=} first Whether the editor is creating the first bottle of a bottling.
 * @return {import('./render-plan.js').RenderPlan|string} Photo and document fields.
 */
export function renderBottleMediaFields(first = false) {
  return composeMarkup(
    draftMediaField(t(first ? 'forms.bottle.initialPhotos' : 'forms.bottle.additionalPhotos'),
      renderBottlePhotoActions({name: first ? 'firstPhotos' : 'photos'}, {name: first ? 'firstPhotoCapture' : 'photoCapture'})),
    draftMediaField(t(first ? 'forms.bottle.initialAttachments' : 'forms.bottle.attachments'),
      renderBottleDocumentAction({name: first ? 'firstFiles' : 'documents'}),
      t(first ? 'forms.bottle.attachmentTypesAndLimit' : 'forms.bottle.attachmentSizeLimit')),
  );
}
