import {hasBottlingDetail} from '../domain/bottling-details.js';
import {createDetailViewModel} from './models/detail.js';
import {composeMarkup} from '../ui/render-plan.js';
import {actionButton, splitActionButton, actionLink} from '../ui/buttons.js';
import {directTagList} from '../ui/tags.js';
import {headingTitle, headerActions, sectionHeader, pageHeader, backNavigation}
  from '../ui/headers.js';
import {
  panel, detailField, detailGrid, emptyState, divider, actionToolbar,
  documentList, documentItem
} from '../ui/content.js';
import {displayPhotoPath, isReferencePhoto} from '../../../shared/photo-images.js';
import {t} from '../i18n/index.js';
import {renderBottlePhotos, renderBottleDocumentAction} from '../ui/bottle-photos.js';
import {loadTemplates} from '../ui/templates.js';

const renderTemplate = await loadTemplates('detail/detail.html');

/**
 * Returns the localized label of a physical bottle's current inventory status.
 *
 * @param {*} status Status value determining the next action.
 * @return {*} Localized label for the physical bottle's inventory status.
 */
const bottleStatusText = status => t(({
  closed: 'home.status.closed',
  open: 'analytics.inventory.openedStatus',
  empty: 'home.status.empty',
})[status] || 'features.distilleries.unknownStatus');
const FACT_KEYS = Object.freeze({
  'Whisky-Kategorie': 'forms.bottling.whiskyCategory',
  'Marke': 'forms.bottling.brandOrProductLine',
  'Beteiligte Destillerien': 'forms.bottling.participatingDistilleries',
  'Zusammensetzung vollständig': 'detail.facts.labelCompositionComplete',
  'Alter': 'forms.bottling.ageYears',
  'Alkoholgehalt': 'forms.bottling.abv',
  'Erscheinungsjahr': 'forms.bottling.releaseYear',
  'Nennfüllmenge laut Abfüllung': 'forms.bottling.nominalVolume',
  'Label': 'forms.bottling.label',
  'Abgefüllt für': 'forms.bottling.bottledFor',
  'Zielmarkt': 'forms.bottling.market',
  'Abfüller': 'forms.bottling.bottler',
  'Region': 'detail.facts.labelRegion',
  'Land': 'detail.facts.labelCountry',
  'Fasstyp': 'forms.bottling.caskType',
  'Destilliert am': 'forms.bottling.distillationDates',
  'Abgefüllt am': 'forms.bottling.bottlingDate',
  'Fassnummer': 'forms.bottling.caskNumber',
  'Limitierte Auflage': 'detail.facts.labelLimitedEdition',
  'Whiskybase-ID': 'forms.bottling.whiskybaseId',
});
/**
 * Resolves the localized label of a bottling detail field.
 *
 * @param {*} label Label shown to the user.
 * @return {*} Localized field label, falling back to the supplied label.
 */
const factLabel = label => FACT_KEYS[label] ? t(FACT_KEYS[label]) : label;
import {
  editIcon, deleteIcon, locationIcon, newBottlingIcon,
  closeIcon, arrowLeftIcon, arrowRightIcon, gripIcon,
  sparkleIcon, successIcon, minusIcon, tagIcon, externalLinkIcon, bottlingCharacteristicIcons,
  downloadIcon, notesIcon, receiptIcon, smartphoneIcon, warehouseIcon
} from '../ui/action-icons.js';
import {glencairnRatingSymbol} from '../ui/glencairn-icon.js';
import {flavorChart} from '../ui/flavor-profile.js';
import {displayImageUrl, formatValue, formatDate} from '../ui/format.js';
import {bottleStatusLabels} from '../domain/labels.js';

import {startPhotoUploadStatus, uploadPhotos} from '../features/photos.js';
import {uploadFiles, formatFileSize} from '../features/files.js';
import {toast} from '../ui/notifications.js';
import {attachPhotoSorting} from '../features/photo-order.js';
import {captureConnection} from '../features/quick-capture-client.js';
/**
 * Distinguishes declared Whiskybase images from other external references.
 * @param {import('../../../shared/types.js').Photo} photo Stored photo.
 * @return {{label: string, title: string, kind: string}|null} Reference badge and accessible description.
 */
function referencePhotoLabels(photo) {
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
function referencePhotoBadge(photo, template) {
  const labels = referencePhotoLabels(photo);
  if (!labels) return '';

  return template === 'photoSource' ? renderTemplate('photoSource', {label: labels.label, title: labels.title}) : renderTemplate('bottleMainSource', {label: labels.label, title: labels.title});
}

/**
 * Creates the detail-view controller bound to collection selection and navigation.
 *
 * @param {!Object} options Optional configuration for the operation.
 * @return {!Object} Detail rendering, bottle navigation and photo operations.
 */
export function createDetailView({state, selectors, shell, navigate, action}) {
  /**
   * Selects and transforms the detail records.
   */
  function detail() {
    const model = createDetailViewModel(state, selectors);
    if (!model) {
      navigate('home', null, {replace: true});
      return;
    }
    const {bottling, latest, tastingCount, tastingNotes, physicalBottles, bottleRows, ratingFills, radar, cover,
      facts, characteristics, originLabel, relatedDistilleries, statusText, description, whiskybaseUrl} = model;
    const complete = bottling.completionStatus === 'complete';
    const tastingRadar = radar ? flavorChart(radar, {compact: true}) : '';
    const list = composeMarkup(bottleRows.map(({entry, entryPhotos, firstPhoto, storageShelfId, storageName, highlighted}) => {
      const photoGallery =
        renderBottlePhotos(entry.id, composeMarkup((entry.photos || []).map(photo =>
            renderTemplate('photoTile', {
              id: photo.id,
              imageUrl: displayImageUrl(displayPhotoPath(photo), 'thumb'),
              bottleWithNumber: t(
                "detail.photos.bottleWithNumber",
                {
                  kind: referencePhotoLabels(photo)?.kind || t("detail.photos.personalPhoto"),
                  number: entry.inventoryNumber || '',
                }
              ),
              editorEntryId: entry.id,
              photoId: photo.id,
              editIcon: editIcon,
              photoCutoutBadge: photo.cutout ? renderTemplate('photoCutoutBadge', {sparkleIcon: sparkleIcon, }) : '',
              deleteEntryId: entry.id,
              deletePhotoId: photo.id,
              closeIcon: closeIcon,
              photoSource: referencePhotoBadge(photo, 'photoSource'),
              previousEntryId: entry.id,
              previousPhotoId: photo.id,
              arrowLeftIcon: arrowLeftIcon,
              gripIcon: gripIcon,
              nextEntryId: entry.id,
              nextPhotoId: photo.id,
              arrowRightIcon: arrowRightIcon,
            }))), false, true);
      return renderTemplate('bottle', {
        firstPhoto: firstPhoto ? ' has-photos' : ' without-photos',
        highlightBottleId: highlighted ? ' scanned-bottle' : '',
        id: entry.id,
        openPhoto: firstPhoto ? renderTemplate('openPhoto', {
          id: entry.id,
          imageUrl: displayImageUrl(displayPhotoPath(firstPhoto)),
          bottleWithNumber: t(
            'detail.photos.bottleWithNumber',
            {
              kind: referencePhotoLabels(firstPhoto)?.kind || t('detail.photos.personalPhoto'),
              number: entry.inventoryNumber || '',
            }
          ),
          bottleMainSource: referencePhotoBadge(firstPhoto, 'bottleMainSource'),
          bottleMainCutout: firstPhoto.cutout ? renderTemplate('bottleMainCutout', {sparkleIcon: sparkleIcon, }) : '',
        }) : '',
        inventoryNumber: entry.inventoryNumber ? `#${String(entry.inventoryNumber ?? '')}` : t('imports.bottles.noInventoryNumber'),
        status: entry.status,
        bottleStatusText: bottleStatusText(entry.status),
        badge: entry.volumeType === 'sample' ? renderTemplate('badge') : '',
        bottleSize: entry.volumeMl != null ? renderTemplate('bottleSize', {volumeMl: entry.volumeMl, }) : '',
        tags: directTagList(entry.tags || [], true),
        actionToolbar: actionToolbar(
          composeMarkup(
            "\n                            ",
            actionButton({
              icon: warehouseIcon, responsive: true,
              label: t('warehouse.bottles.relocate'),
              action: 'warehouse-assign',
              data: {id: entry.id},
            }),
            captureConnection(state.auth)?.role === 'producer' ? actionButton({
              icon: smartphoneIcon,
              label: t('quickCapture.enqueue'), action: 'quick-capture-enqueue', data: {id: entry.id, 'bottling-id': bottling.id},
            }) : '',
            "\n                            ",
            splitActionButton({
              id: `bottle-edit-actions-${entry.id}`,
              label: t('detail.actions.moreEditActions'),
              primary: {responsive: true, label: t('common.actions.edit'), action: 'edit-bottle', data: {id: entry.id}, icon: editIcon, wrapLabel: true},
              menu: actionButton({label: t('tags.edit'), action: 'edit-tags', icon: tagIcon, data: {id: entry.id, kind: 'bottle'}, className: 'ds-split-menu-item'}),
            }),
            "\n                            ",
            actionButton({
              responsive: true,
              label: t('common.actions.delete'),
              action: 'delete-bottle',
              variant: 'destructive',
              data: {id: entry.id},
              icon: deleteIcon,
              wrapLabel: true,
            }),
            "\n                        "
          ),
          {className: 'bottle-entry-actions'}
        ),
        headingTitle: headingTitle({
          title: t('detail.sections.bottleData'),
          className: 'bottle-entry-data-title',
        }),
        detailGrid: detailGrid(composeMarkup([
          detailField({
            label: t('forms.bottle.type'),
            value: t(entry.volumeType === 'sample' ? 'forms.bottle.sampleBottle' : 'forms.bottle.normalBottle'),
          }),
          entry.bottleNumber ? detailField({
            label: t('forms.bottle.bottleNumber'), value: entry.bottleNumber,
          }) : '',
          entry.purchaseDate ? detailField({
            label: t('detail.meta.purchaseLabel'),
            value: formatDate(entry.purchaseDate),
          }) : '',
          entry.openedAt ? detailField({
            label: t('forms.bottle.openingDate'),
            value: formatDate(entry.openedAt),
          }) : '',
          entry.emptiedAt ? detailField({
            label: t('forms.bottle.emptyDate'),
            value: formatDate(entry.emptiedAt),
          }) : '',
          entry.purchasePrice != null && entry.purchasePrice !== '' ?
            detailField({
              label: t('detail.meta.priceLabel'),
              value: `${entry.purchasePrice} ${entry.currency || 'EUR'}`,
            }) : '',
          storageName != null ? detailField({
            label: t('detail.fields.storageLocation'),
            value: storageShelfId ?
              renderTemplate('warehouseFocus', {
                storageShelfId: storageShelfId,
                id: entry.id,
                storageName: storageName,
              }) : state.detailResource?.bottling?.id === state.selected && state.detailStorageStatus === 'error' ? composeMarkup(storageName, ' ', actionButton({label: t('ui.errors.retry'), action: 'retry-detail-storage'})) : storageName,
            valueHtml: Boolean(storageShelfId) || (state.detailResource?.bottling?.id === state.selected && state.detailStorageStatus === 'error'),
          }) : '',
          entry.volumeMl != null ?
            detailField({
              label: t('detail.meta.volumeLabel'),
              value: `${entry.volumeMl} ml`,
            }) : '',
          entry.merchant ?
            detailField({
              label: t('detail.meta.merchantLabel'),
              value: entry.merchant,
            }) : '',
          hasBottlingDetail(entry.comment) ? detailField({
            label: t('forms.bottle.personalComment'),
            value: entry.comment,
            className: 'bottle-entry-comment',
          }) : '',
        ]), {columns: 3, tag: 'dl', className: 'bottle-entry-facts'}),
        bottlePhotos: t('detail.sections.bottlePhotos', {count: entryPhotos.length}),
        galleryHeading: t('detail.sections.bottlePhotos', {count: entryPhotos.length}),
        photoGallery: photoGallery,
        replace: t("detail.statistics.attachmentCount", {count: (entry.files || []).length}),
        length: (entry.files || []).length ? documentList(entry.files.map(file =>
          documentItem(renderTemplate('previewFile', {
            id: entry.id,
            fileId: file.id,
            name: file.name,
            openPreview: t('detail.documents.openPreview'),
            fileLabel: file.name,
            formatFileSize: formatFileSize(file.size),
            evidenceButton: actionButton({
              icon: receiptIcon, responsive: true,
              label: file.purchaseEvidence ? t('insurance.unmarkReceipt') : t('insurance.markReceipt'),
              action: 'mark-purchase-evidence', data: {id: entry.id, 'file-id': file.id, evidence: !file.purchaseEvidence},
              attributes: {'aria-pressed': String(Boolean(file.purchaseEvidence))},
            }),
            deleteFileButton: actionButton({
              responsive: true,
              label: t('common.actions.delete'),
              action: 'delete-file',
              variant: 'destructive',
              data: {id: entry.id, 'file-id': file.id},
              ariaLabel: t('detail.documents.deleteNamed', {name: file.name, }),
              icon: deleteIcon,
              wrapLabel: true,
            }),
            linkButton: actionLink({responsive: true, href: '/api/bottles/' + String(encodeURIComponent(entry.id)) + '/files/' + String(encodeURIComponent(file.id)), className: 'document-download', ariaLabel: t('detail.documents.downloadNamed', {name: file.name}), icon: downloadIcon, label: t('detail.documents.download'), wrapLabel: true, attributes: {'download': file.name}}),
          })))) : emptyState({description: t("detail.empty.noAttachments")}),
        uploadDocument: renderBottleDocumentAction({'data-bottle-files': entry.id}, true),
      });
    }));
    shell(renderTemplate('detail', {
      backNavigation: backNavigation("back", t("detail.navigation.backToCollection"), "detail-back"),
      pageHeader: pageHeader({
        title: bottling.name,
        subtitle: bottling.subtitle || '',
        period: false,
        className: 'detail-page-head',
        preTitle: originLabel || statusText ? renderTemplate('detailHeadingMeta', {
          cardKicker: originLabel ? renderTemplate('cardKicker', {originLabel: originLabel}) : '',
          separator: originLabel && statusText ? renderTemplate('detailHeadingSeparator') : '',
          status: statusText ? renderTemplate('detailHeadingStatus', {statusText}) : '',
        }) : '',
        copyClass: '',
        actions: headerActions(
          composeMarkup(relatedDistilleries.length ?
            actionButton({
              responsive: true,
              label: relatedDistilleries.length > 1 ? t('detail.sections.mapLocations') : t('detail.actions.showOnMap'),
              action: 'bottling-map',
              title: t('detail.map.showRelatedDistilleries'),
              icon: locationIcon,
              wrapLabel: true,
            }) : '', "\n    ", splitActionButton({
              id: 'bottling-edit-actions',
              label: t('detail.actions.moreEditActions'),
              primary: {
                responsive: true,
                label: t('common.actions.edit'), action: 'edit-bottling', icon: editIcon, wrapLabel: true,
              },
              menu: composeMarkup(actionButton({
                label: complete ? t('detail.actions.markIncomplete') : t('detail.actions.markComplete'),
                action: 'set-bottling-completion', icon: complete ? minusIcon : successIcon,
                wrapLabel: true, className: 'ds-split-menu-item',
                data: {id: bottling.id, status: complete ? 'incomplete' : 'complete'},
              }), actionButton({label: t('tags.edit'), action: 'edit-tags', icon: tagIcon, data: {id: bottling.id, kind: 'bottling'}, className: 'ds-split-menu-item'})),
            }), "\n    ", actionButton({
              responsive: true,
              label: t('common.actions.delete'),
              action: 'delete-bottling',
              variant: 'destructive',
              icon: deleteIcon,
              wrapLabel: true,
            }), "\n    "),
          {className: 'detail-head-actions'}
        ),
      }),
      openPhoto: cover ?
        renderTemplate('openPhoto2', {imageUrl: displayImageUrl(cover), }) : renderTemplate('heroPhoto'),
      panel: panel({
        className: 'detail-bottling-facts',
        content: composeMarkup(
          "\n    ",
          sectionHeader({
            title: t('detail.sections.bottlingData'),
            className: 'detail-facts-heading',
            actionsBare: true,
            actions: whiskybaseUrl ? renderTemplate('whiskybaseLink', {whiskybaseUrl, externalLinkIcon}) : '',
          }),
          "\n    ",
          facts.length ? detailGrid(
            composeMarkup(facts.map(([label, value, suffix = '']) =>
              detailField({
                label: factLabel(label),
                value: `${formatValue(value === "Ja" ? t("common.choices.yes") : value === "Nein" ? t("common.choices.no") : value)}${suffix ? ` ${String((suffix === "Jahre" ? t("detail.facts.yearSuffix") : suffix) ?? '')}` : ''}`,
                valueHtml: true, variant: 'fact',
              }))),
            {columns: 2, className: 'forms'}
          ) : (!description && !whiskybaseUrl ? emptyState({description: t("detail.empty.noAdditionalInformation")}) : ''),
          description ? renderTemplate('content', {
            divider: divider(),
            headingTitle: headingTitle({title: t('detail.fields.comment')}),
            description: description,
          }) : '',
          directTagList(bottling.tags || [], false, {
            outlined: true,
            systemTags: characteristics.map(({key, label}) => ({key, name: label, icon: bottlingCharacteristicIcons[key]})),
          })
        ),
      }),
      latest: latest ? '' : ' is-empty',
      title: t('tastings.title'),
      sectionHeader: sectionHeader({
        title: t('tastings.title'),
        className: 'tasting-summary-heading',
        description: latest ? '' : t('tastings.none'),
        descriptionClass: 'hint tasting-summary-empty',
        copyClass: 'tasting-summary-section-heading',
        actionsClass: 'tasting-summary-heading-actions',
        actions: composeMarkup(latest ? '' :
          actionButton({
            icon: notesIcon, responsive: true,
            label: t('tastings.openAll'),
            action: 'tastings-open',
          }), "\n                ", actionButton({
            mobileLabel: t('detail.actions.addTastingShort'),
            label: t(tastingCount ? 'tastings.add' : 'tastings.first'),
            action: 'tastings-new',
            variant: 'primary',
            icon: newBottlingIcon,
            wrapLabel: true,
          })),
      }),
      latestTastingPanel: latest ? panel({
        className: 'tasting-summary-card',
        content: renderTemplate(
          'tastingSummaryContent',
          {
            latest: t('tastings.latest'),
            tastingSummaryGlasses: latest.rating != null ?
              renderTemplate('tastingSummaryGlasses', {
                from: composeMarkup(ratingFills.map(
                  (fill, i) => glencairnRatingSymbol({
                    fill,
                    id: `detail-tasting-${i}`,
                  })
                )),
              }) : '',
            rating: latest.rating == null ? t('tasting.unrated') : `${String(latest.rating ?? '')} / 100`,
            formatDate: formatDate(latest.tastedOn),
            count: t('tastings.count', {count: tastingCount}),
            tastingsOpenButton: actionButton({
              icon: notesIcon, responsive: true,
              label: t('tastings.openOne'),
              action: 'tastings-open',
              data: {'tasting-id': latest.id},
            }),
            tastingSummaryRadar: tastingRadar ? renderTemplate('tastingSummaryRadar', {tastingRadar: tastingRadar, }) : '',
            length: tastingNotes.length ? '' : ' is-empty',
            ariaHiddenAttributes: tastingNotes.length ? {} : {"aria-hidden": "true"},
            tastingNotes: composeMarkup(tastingNotes.map(note => detailField({
              label: note.label,
              value: note.text,
              variant: 'preview',
              className: 'tasting-summary-note',
              labelClass: 'tasting-summary-field-label',
              valueClass: 'tasting-summary-note-value',
            }))),
          }
        ),
      }) : '',
      physicalBottlesHeading: sectionHeader({
        title: t('detail.statistics.bottleAndSampleCount', {count: physicalBottles.length}),
        actionsBare: true,
        actions: actionButton({
          mobileLabel: t('detail.actions.addBottleShort'),
          label: t('detail.actions.addAnotherBottle').replace(/^\+\s*/, ''),
          action: 'add-bottle',
          variant: 'primary',
          icon: newBottlingIcon,
          wrapLabel: true,
        }),
      }),
      list: list || renderTemplate('panel'),
    }));
    attachPhotoSorting(action);
  }
  /**
   * Handles a file or photo upload from the delegated change event.
   *
   * Upload inputs can survive a partial rerender, so the handler must not
   * attach per-render listeners that would upload the same files twice.
   *
   * @param {!Event} event Change event from the upload input.
   * @return {!Promise<boolean>} Whether the event was handled successfully.
   */
  detail.handleUploadChange = async function handleUploadChange(event) {
    const input = /** @type {HTMLInputElement} */ (event.target);
    if (input.matches?.('input[data-bottle-files]')) {
      const selected = [...input.files];
      input.value = '';
      if (!selected.length) return true;
      const result = await action(() => uploadFiles(input.dataset.bottleFiles, selected), {scope: 'collection'});
      if (result.ok) toast(t("detail.notifications.filesSaved", {count: result.value}));
      return result.ok;
    }
    if (input.matches?.('input[data-bottle-photos]')) {
      const files = [...input.files];
      input.value = '';
      if (!files.length) return true;
      input.disabled = true;
      const progress = startPhotoUploadStatus(files.length);
      try {
        const settings = state.detailResource?.bottling?.id === state.selected ? state.detailResource.settings : state.collection?.settings;
        const result = await action(() => uploadPhotos(input.dataset.bottlePhotos, files, {...settings?.photoAutomation, maxSide: settings?.photoMaxSide, displayMaxSide: settings?.photoDisplayMaxSide}, progress.report), {scope: 'collection'});
        if (result.ok) toast(result.value ? t('settings.photoAutomation.failed', {count: result.value}) :
          t("detail.notifications.photosSaved", {count: files.length}), Boolean(result.value));
        return result.ok;
      } finally {
        progress.close();
        input.disabled = false;
      }
    }
    return false;
  };
  return detail;
}
