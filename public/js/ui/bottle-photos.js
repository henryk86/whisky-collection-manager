import {fileAction, actionButton} from './buttons.js';
import {composeMarkup} from './render-plan.js';
import {fileAccept} from '../features/files.js';
import {loadTemplates} from './templates.js';
import {cameraIcon, newBottlingIcon} from './action-icons.js';
import {photoAccept} from '../domain/labels.js';
import {t} from '../i18n/index.js';

const renderTemplate = await loadTemplates('components/bottle-photos.html');

/**
 * Renders the two shared photo actions, independently configured for immediate or deferred upload.
 * @param {import('./render-plan.js').AttributeMap} uploadAttributes Native gallery input attributes.
 * @param {import('./render-plan.js').AttributeMap} captureAttributes Native camera input attributes.
 * @param {boolean=} compact Whether detail-page actions have shorter mobile labels.
 * @return {import('./render-plan.js').RenderPlan} Photo action group.
 */
export function renderBottlePhotoActions(uploadAttributes, captureAttributes, compact = false) {
  return renderTemplate('bottlePhotoActions', {
    upload: fileAction({label: t('detail.actions.addPhotos').replace(/^\+\s*/, ''), icon: newBottlingIcon, mobileLabel: compact ? t('detail.actions.addPhotosShort') : undefined, className: 'photo-add',
      attributes: {accept: photoAccept, multiple: true, ...uploadAttributes}}),
    capture: fileAction({label: t('cutout.takePhoto'), icon: cameraIcon, responsive: compact, className: 'photo-add photo-capture',
      attributes: {accept: 'image/*', capture: 'environment', ...captureAttributes}}),
  });
}

/**
 * Renders the same document action for a detail page or a pending editor selection.
 * @param {import('./render-plan.js').AttributeMap} attributes Native file input attributes.
 * @param {boolean=} compact Whether to shorten the mobile label on the detail page.
 * @return {import('./render-plan.js').RenderPlan} Document action.
 */
export function renderBottleDocumentAction(attributes, compact = false) {
  return fileAction({label: t('detail.actions.addAttachments').replace(/^\+\s*/, ''), icon: newBottlingIcon, mobileLabel: compact ? t('detail.actions.addFilesShort') : undefined, className: 'document-add',
    attributes: {accept: fileAccept, multiple: true, ...attributes}});
}

/**
 * Renders shared camera and file controls for a physical bottle.
 * @param {string} id Physical bottle identifier.
 * @param {import('./render-plan.js').RenderPlan|string} photos Photo gallery.
 * @param {boolean=} disabled Whether the shared file controls are temporarily unavailable.
 * @param {boolean=} compact Whether to adapt labels for a standalone detail page.
 * @return {import('./render-plan.js').RenderPlan} Gallery and upload controls.
 */
export function renderBottlePhotos(id, photos, disabled = false, compact = false) {
  const attributes = {disabled, 'data-bottle-photos': id};
  return renderTemplate('bottlePhotos', {gallery: renderBottlePhotoList(id, photos), actions: renderBottlePhotoActions(attributes, attributes, compact)});
}

/**
 * Shared gallery container; draft sorting is bound to the local form only.
 * @param {string} id Gallery identity.
 * @param {import('./render-plan.js').RenderPlan|string} photos Prepared tiles.
 * @param {boolean=} draft Whether this gallery belongs to an unsaved form.
 * @return {import('./render-plan.js').RenderPlan} Gallery container.
 */
export function renderBottlePhotoList(id, photos, draft = false) {
  return renderTemplate('photoList', {id, photos, attributes: draft ? {'data-draft-photo-list': ''} : {}});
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
