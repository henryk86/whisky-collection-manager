import {composeMarkup} from './render-plan.js';
import {actionButton, actionLink} from './buttons.js';
import {documentList, documentItem, emptyState} from './content.js';
import {displayPhotoPath, isReferencePhoto} from '../../../shared/photo-images.js';
import {displayImageUrl} from './format.js';
import {editIcon, closeIcon, deleteIcon, arrowLeftIcon, arrowRightIcon, gripIcon, sparkleIcon, downloadIcon, receiptIcon} from './action-icons.js';
import {formatFileSize} from '../features/files.js';
import {loadTemplates} from './templates.js';
import {t} from '../i18n/index.js';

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
 * @param {{draft?: boolean, inventoryNumber?: string}=} options Rendering context.
 * @return {import('./render-plan.js').RenderPlan|string} Shared tiles.
 */
export function renderPhotoTiles(id, photos, {draft = false, inventoryNumber = ''} = {}) {
  return composeMarkup(photos.map(photo => renderTemplate('photoTile', {
    id: photo.id,
    imageUrl: draft ? displayPhotoPath(photo) : displayImageUrl(displayPhotoPath(photo), 'thumb'),
    bottleWithNumber: draft ? photo.name : t('detail.photos.bottleWithNumber', {kind: referencePhotoLabels(photo)?.kind || t('detail.photos.personalPhoto'), number: inventoryNumber}),
    editorEntryId: id,
    photoId: photo.id,
    editIcon,
    editAttributes: draft ? {disabled: photo.locked || !photo.ready} : {},
    photoCutoutBadge: photo.cutout ? renderTemplate('photoCutoutBadge', {sparkleIcon}) : '',
    deleteEntryId: id,
    deletePhotoId: photo.id,
    deleteAttributes: draft ? {disabled: Boolean(photo.locked)} : {},
    closeIcon,
    photoSource: referencePhotoBadge(photo, 'photoSource'),
    previousEntryId: id,
    previousPhotoId: photo.id,
    arrowLeftIcon,
    gripIcon,
    nextEntryId: id,
    nextPhotoId: photo.id,
    arrowRightIcon,
    previousAttributes: draft ? {disabled: Boolean(photo.locked || photos.indexOf(photo) === 0 || photos[photos.indexOf(photo) - 1]?.locked)} : {},
    nextAttributes: draft ? {disabled: Boolean(photo.locked || photos.indexOf(photo) === photos.length - 1 || photos[photos.indexOf(photo) + 1]?.locked)} : {},
    dragAttributes: draft ? {disabled: Boolean(photo.locked)} : {},
  })));
}

/**
 * Renders the existing document rows with immediate or deferred actions.
 * @param {string} id Physical bottle or draft identity.
 * @param {!Array<Object>} files Documents.
 * @param {boolean=} draft Whether the documents are still form-local.
 * @return {import('./render-plan.js').RenderPlan|string} Shared document rows.
 */
export function renderBottleDocuments(id, files, draft = false) {
  if (!files.length) return emptyState({description: t('detail.empty.noAttachments')});
  return documentList(files.map(file => documentItem(renderTemplate('previewFile', {
    id, fileId: file.id, name: file.name,
    openPreview: t('detail.documents.openPreview'), fileLabel: file.name,
    formatFileSize: formatFileSize(file.size),
    evidenceButton: actionButton({
      icon: receiptIcon, responsive: !draft,
      label: file.purchaseEvidence ? t('insurance.unmarkReceipt') : t('insurance.markReceipt'),
      action: 'mark-purchase-evidence', data: {id, 'file-id': file.id, evidence: !file.purchaseEvidence},
      attributes: {'aria-pressed': String(Boolean(file.purchaseEvidence))},
      disabled: draft && Boolean(file.locked), wrapLabel: draft,
    }),
    deleteFileButton: actionButton({
      responsive: !draft, label: t('common.actions.delete'), action: 'delete-file', variant: 'destructive',
      data: {id, 'file-id': file.id}, ariaLabel: t('detail.documents.deleteNamed', {name: file.name}),
      icon: deleteIcon, wrapLabel: true, disabled: draft && Boolean(file.locked),
    }),
    linkButton: actionLink({responsive: !draft, href: draft ? file.path : `/api/bottles/${encodeURIComponent(id)}/files/${encodeURIComponent(file.id)}`,
      className: 'document-download', ariaLabel: t('detail.documents.downloadNamed', {name: file.name}), icon: downloadIcon,
      label: t('detail.documents.download'), wrapLabel: true, attributes: {download: file.name}}),
  }))));
}
