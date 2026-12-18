import {composeMarkup} from './render-plan.js';
import {actionButton, actionLink} from './buttons.js';
import {documentList, documentItem, emptyState} from './content.js';
import {displayPhotoPath, isReferencePhoto} from '../../../shared/photo-images.js';
import {displayImageUrl, formatFileSize} from './format.js';
import {editIcon, closeIcon, deleteIcon, sparkleIcon, starOutlineIcon, starFilledIcon, downloadIcon} from './action-icons.js';
import {loadTemplates} from './templates.js';
import {t} from '../i18n/index.js';
import {renderPhotoOrderControls} from './bottle-photos.js';

const renderTemplate = await loadTemplates('detail/detail.html');

/**
 * Distinguishes declared Whiskybase images from other external references.
 * @param {import('../../../shared/types.js').Photo} photo Stored photo.
 * @return {{label: string, title: string, kind: string}|null} Reference badge and accessible description.
 */
export function referencePhotoLabels(photo) {
  if (!isReferencePhoto(photo)) return null;
  return photo.source === 'whiskybase' ? {
    label: 'WB', title: t('detail.photos.whiskybaseReferenceNotice'), kind: t('whiskybase.images.reference'),
  } : {
    label: 'REF', title: t('detail.photos.externalReferenceNotice'), kind: t('imports.images.reference'),
  };
}

/**
 * Renders the reference badge without unrelated template bindings.
 * @param {import('../../../shared/types.js').Photo} photo Stored photo.
 * @param {string} template Badge template name.
 * @return {*} Rendered badge or empty content.
 */
export function referencePhotoBadge(photo, template) {
  const labels = referencePhotoLabels(photo);
  if (!labels) return '';

  return template === 'photoSource' ? renderTemplate('photoSource', {label: labels.label, title: labels.title}) : renderTemplate('bottleMainSource', {label: labels.label, title: labels.title});
}

/**
 * Renders the existing photo tiles for stored or form-local photographs.
 * @param {string} id Gallery owner (bottle or draft identity).
 * @param {!Array<Object>} photos Photo records in display order.
 * @param {{draft?: boolean, inventoryNumber?: string, capture?: {sortingDisabled: boolean, actionsDisabled: boolean, pending: ReadonlySet<string>}}=} options Rendering context; capture retains the existing touch sorting behavior.
 * @return {import('./render-plan.js').RenderPlan|string} Shared tiles.
 */
export function renderPhotoTiles(id, photos, {draft = false, inventoryNumber = '', capture} = {}) {
  return composeMarkup(photos.map((photo, index) => renderTemplate('photoTile', {
    id: photo.id,
    openAttributes: capture ? {'data-photo-touch-drag': photos.length > 1 && !capture.sortingDisabled} : {},
    imageUrl: draft ? displayPhotoPath(photo) : displayImageUrl(displayPhotoPath(photo), 'thumb'),
    bottleWithNumber: draft ? photo.name : t('detail.photos.bottleWithNumber', {kind: referencePhotoLabels(photo)?.kind || t('detail.photos.personalPhoto'), number: inventoryNumber}),
    editorEntryId: id,
    photoId: photo.id,
    editIcon,
    editAttributes: draft ? {disabled: photo.locked || !photo.ready} : capture ? {disabled: capture.actionsDisabled || capture.pending.has(photo.id)} : {},
    photoCutoutBadge: photo.cutout ? renderTemplate('photoCutoutBadge', {sparkleIcon}) : '',
    deleteEntryId: id,
    deletePhotoId: photo.id,
    deleteAttributes: draft ? {disabled: Boolean(photo.locked)} : capture ? {disabled: capture.actionsDisabled || capture.pending.has(photo.id)} : {},
    closeIcon,
    photoSource: referencePhotoBadge(photo, 'photoSource'),
    orderControls: capture && photos.length < 2 ? '' : renderPhotoOrderControls(id, photo.id, {
      previousDisabled: capture ? capture.sortingDisabled || index === 0 : draft && Boolean(photo.locked || index === 0 || photos[index - 1]?.locked),
      nextDisabled: capture ? capture.sortingDisabled || index === photos.length - 1 : draft && Boolean(photo.locked || index === photos.length - 1 || photos[index + 1]?.locked),
      dragDisabled: capture ? capture.sortingDisabled : draft && Boolean(photo.locked),
    }),
  })));
}

/**
 * Renders the existing document rows with immediate or deferred actions.
 * @param {string} id Physical bottle or draft identity.
 * @param {!Array<Object>} files Documents.
 * @param {{owner?: 'bottle'|'cask'|'cask-draft', draft?: boolean}=} options Owner and draft mode.
 * @return {import('./render-plan.js').RenderPlan|string} Shared document rows.
 */
export function renderDocumentAttachments(id, files, {owner = 'bottle', draft = false} = {}) {
  const cask = owner !== 'bottle';
  const caskDraft = owner === 'cask-draft';
  if (!files.length) return emptyState({description: t('detail.empty.noAttachments')});
  return documentList(files.map(file => documentItem(renderTemplate('previewFile', {
    id, fileId: file.id, name: file.name,
    ownerAttributes: cask ? {'data-document-owner': owner, ...(caskDraft ? {'data-document-preview-url': file.path} : {})} : {},
    status: caskDraft && file.uploaded ? renderTemplate('draftDocumentSaved', {text: t('forms.media.saved')}) : '',
    evidence: cask ? '' : renderTemplate('documentEvidence', {id, fileId: file.id,
      evidenceAttributes: {checked: Boolean(file.purchaseEvidence), disabled: draft && Boolean(file.locked),
        'data-evidence': String(!file.purchaseEvidence), 'aria-label': t('detail.documents.evidenceNamed', {name: file.name})}}),
    openPreview: t('detail.documents.openPreview'), fileLabel: file.name,
    formatFileSize: formatFileSize(file.size),
    primaryImageAction: owner === 'cask' && /^image\/(?:jpeg|png|webp|gif)$/.test(file.mimeType) ? actionButton({
      variant: 'icon', size: 'default', iconOnly: true, icon: file.role === 'primaryImage' ? starFilledIcon : starOutlineIcon,
      label: t(file.role === 'primaryImage' ? 'cask.removePrimaryImage' : 'cask.setPrimaryImage'),
      action: 'cask-action', data: {mode: file.role === 'primaryImage' ? 'clear-primary-image' : 'set-primary-image', id, child: file.id},
      attributes: {'aria-pressed': file.role === 'primaryImage'},
    }) : '',
    deleteFileButton: actionButton({
      responsive: true, label: t('common.actions.delete'), action: cask ? 'cask-action' : 'delete-file', variant: 'destructive',
      data: caskDraft ? {mode: 'remove-draft-file', id: file.id} : cask ? {mode: 'remove-file', id, child: file.id} : {id, 'file-id': file.id}, ariaLabel: t('detail.documents.deleteNamed', {name: file.name}),
      icon: deleteIcon, wrapLabel: true, disabled: caskDraft ? Boolean(file.uploaded) : draft && Boolean(file.locked),
    }),
    linkButton: actionLink({responsive: true, href: draft || caskDraft ? file.path : `/api/${cask ? 'cask-participations' : 'bottles'}/${encodeURIComponent(id)}/files/${encodeURIComponent(file.id)}`,
      className: 'document-download', ariaLabel: t('detail.documents.downloadNamed', {name: file.name}), icon: downloadIcon,
      label: t('detail.documents.download'), wrapLabel: true, attributes: {download: file.name}}),
  }))), {evidence: !cask});
}

/**
 * Renders physical bottle documents.
 * @param {string} id Bottle identifier.
 * @param {!Array<Object>} files Documents.
 * @param {boolean=} draft Draft mode.
 * @return {import('./render-plan.js').RenderPlan|string} Shared document rows.
 */
export function renderBottleDocuments(id, files, draft = false) {
  return renderDocumentAttachments(id, files, {draft});
}
