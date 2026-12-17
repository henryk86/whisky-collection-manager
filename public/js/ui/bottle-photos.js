import {fileAction, actionButton} from './buttons.js';
import {composeMarkup} from './render-plan.js';
import {fileAccept} from '../features/files.js';
import {loadTemplates} from './templates.js';
import {cameraIcon, newBottlingIcon, arrowLeftIcon, arrowRightIcon, gripIcon} from './action-icons.js';
import {photoAccept} from '../domain/labels.js';
import {t} from '../i18n/index.js';

const renderTemplate = await loadTemplates('components/bottle-photos.html');

/**
 * Renders the shared gallery ordering controls for persisted or pending photos.
 * @param {string} id Gallery owner.
 * @param {string} photoId Photo to move.
 * @param {{previousDisabled?: boolean, nextDisabled?: boolean, dragDisabled?: boolean}=} options Availability of each sorting operation.
 * @return {import('./render-plan.js').RenderPlan} Arrow buttons and touch drag handle.
 */
export function renderPhotoOrderControls(id, photoId, {previousDisabled, nextDisabled, dragDisabled} = {}) {
  return renderTemplate('photoOrderControls', {
    previousEntryId: id, previousPhotoId: photoId, arrowLeftIcon,
    previousAttributes: {disabled: Boolean(previousDisabled)},
    gripIcon, dragAttributes: {disabled: Boolean(dragDisabled)},
    nextEntryId: id, nextPhotoId: photoId, arrowRightIcon,
    nextAttributes: {disabled: Boolean(nextDisabled)},
  });
}

/**
 * Renders the two shared photo actions, independently configured for immediate or deferred upload.
 * @param {import('./render-plan.js').AttributeMap} uploadAttributes Native gallery input attributes.
 * @param {import('./render-plan.js').AttributeMap} captureAttributes Native camera input attributes.
 * @param {{uploadLabel?: string, extraClass?: string}=} options Existing context label and optional row class.
 * @return {import('./render-plan.js').RenderPlan} Photo action group.
 */
export function renderPhotoActions(uploadAttributes, captureAttributes, {uploadLabel = t('detail.actions.addPhotos'), extraClass = ''} = {}) {
  return renderTemplate('bottlePhotoActions', {
    extraClass: extraClass ? `${extraClass} ` : '',
    upload: fileAction({label: uploadLabel.replace(/^\+\s*/, ''), icon: newBottlingIcon, mobileLabel: t('detail.actions.addPhotosShort'), className: 'photo-add',
      attributes: {accept: photoAccept, multiple: true, ...uploadAttributes}}),
    capture: fileAction({label: t('cutout.takePhoto'), icon: cameraIcon, className: 'photo-add photo-capture',
      attributes: {accept: 'image/*', capture: 'environment', 'aria-label': t('cutout.takePhoto'), ...captureAttributes}}),
  });
}

/**
 * Renders the same document action for a detail page or a pending editor selection.
 * @param {import('./render-plan.js').AttributeMap} attributes Native file input attributes.
 * @return {import('./render-plan.js').RenderPlan} Document action.
 */
export function renderBottleDocumentAction(attributes) {
  return fileAction({label: t('detail.actions.addAttachments').replace(/^\+\s*/, ''), icon: newBottlingIcon, mobileLabel: t('detail.actions.addFilesShort'), className: 'document-add',
    attributes: {accept: fileAccept, multiple: true, ...attributes}});
}

/**
 * Renders shared camera and file controls for a physical bottle.
 * @param {string} id Physical bottle identifier.
 * @param {import('./render-plan.js').RenderPlan|string} photos Photo gallery.
 * @param {boolean=} disabled Whether the shared file controls are temporarily unavailable.
 * @param {import('./render-plan.js').AttributeMap=} operationAttributes Additional attributes for a background upload.
 * @return {import('./render-plan.js').RenderPlan} Gallery and upload controls.
 */
export function renderBottlePhotos(id, photos, disabled = false, operationAttributes = {}) {
  const attributes = {disabled, ...operationAttributes, 'data-bottle-photos': id};
  return renderTemplate('bottlePhotos', {gallery: renderBottlePhotoList(id, photos), actions: renderPhotoActions(attributes, attributes)});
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
      renderPhotoActions({name: first ? 'firstPhotos' : 'photos'}, {name: first ? 'firstPhotoCapture' : 'photoCapture'})),
    draftMediaField(t(first ? 'forms.bottle.initialAttachments' : 'forms.bottle.attachments'),
      renderBottleDocumentAction({name: first ? 'firstFiles' : 'documents'}),
      t(first ? 'forms.bottle.attachmentTypesAndLimit' : 'forms.bottle.attachmentSizeLimit')),
  );
}
