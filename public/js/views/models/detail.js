import {propertyValueLabel} from '../../domain/bottling-properties.js';
import {safeWhiskybaseUrl} from '../../../../shared/bottling-references.js';
import {createSelectors} from '../../domain/selectors.js';
import {storagePath} from '../../domain/warehouse-storage-path.js';
import {latestTasting} from '../../../../shared/tasting-records.js';
import {t} from '../../i18n/index.js';
import {bottlingDetails, hasBottlingDetail}
  from '../../domain/bottling-details.js';
import {bottlingOriginLabel} from '../../domain/bottling-origin.js';
import {bottlingDistilleryIds} from '../../domain/bottling-map-focus.js';

/**
 * Prepares detail presentation data without rendering or mutating state.
 * @param {!Object} state Current collection and selected bottling.
 * @param {!Object} selectors Collection selectors.
 * @return {?Object} Prepared presentation data.
 */
export function createDetailViewModel(state, selectors) {
  const resource = state.detailResource?.bottling?.id === state.selected ? state.detailResource : null;
  const collection = resource ? {bottlings: [resource.bottling], distilleries: resource.distilleries} : state.collection;
  const detailSelectors = resource ? createSelectors({collection}) : selectors;
  const {bottles, distilleryNames} = detailSelectors;
  const bottling = collection?.bottlings.find(entry => entry.id === state.selected);
  if (!bottling) return null;
  const latest = latestTasting(bottling);
  const tastingCount = bottling.tastings?.length || 0;
  const tastingNotes = ['nose', 'palate', 'finish'].map(key => ({
    label: t(`forms.bottling.${key}`),
    text: typeof latest?.tastingNotes?.[key] === 'string' ? latest.tastingNotes[key].trim() : '',
  })).filter(note => note.text);
  const physicalBottles = bottles(bottling.id);
  const bottleRows = physicalBottles.map(entry => {
    const entryPhotos = entry.photos || [];
    const firstPhoto = entryPhotos[0];
    const targeted = resource && state.detailStorageStatus !== 'idle';
    const location = state.detailStorage?.[entry.id];
    const storageShelfId = targeted ? (state.detailStorageStatus === 'ready' ? location?.shelfId : null) : state.warehouse?.assignments?.[entry.id];
    const storageName = targeted ? (
      state.detailStorageStatus === 'loading' ? t('warehouse.storage.loading') :
        state.detailStorageStatus === 'error' ? t('detail.fields.storageUnavailable') :
          location?.label || t('detail.fields.unassigned')
    ) : state.warehouse ? storagePath(state.warehouse, storageShelfId)?.label || t('detail.fields.unassigned') : null;
    return {entry, entryPhotos, firstPhoto, storageShelfId, storageName, highlighted: state.highlightBottleId === entry.id};
  });
  const ratingFills = latest?.rating != null ? Array.from({length: 5}, (_, i) => Math.max(0, Math.min(100, (Number(latest.rating) - i * 20) * 5))) : [];
  const radar = latest?.flavorProfile && Object.values(latest.flavorProfile).some(Number.isInteger) ? latest.flavorProfile : null;
  const cover = detailSelectors.coverPhoto?.(bottling.id);
  const facts = bottlingDetails(bottling, distilleryNames, collection.distilleries);
  // Only confirmed characteristics are shown; absence is not evidence.
  const characteristics = [
    {key: 'coloured', value: false},
    {key: 'chillFiltered', value: false},
    {key: 'caskStrength', value: true},
    {key: 'singleCask', value: true},
  ].filter(({key, value}) => bottling[key] === value)
      .map(({key, value}) => ({key, label: propertyValueLabel(key, value)}));
  const originLabel = bottlingOriginLabel(bottling, distilleryNames);
  const relatedDistilleries = bottlingDistilleryIds(bottling);
  const statusText = bottling.completionStatus === 'complete' ? t("detail.status.complete") : t("detail.status.incomplete");
  const description = hasBottlingDetail(bottling.description) ? bottling.description : null;
  const whiskybaseUrl = safeWhiskybaseUrl(bottling);
  return {
    bottling, latest, tastingCount, tastingNotes, physicalBottles, bottleRows, ratingFills, radar, cover, facts, characteristics,
    originLabel, relatedDistilleries, statusText, description, whiskybaseUrl,
  };
}
