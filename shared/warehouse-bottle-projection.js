/** One collection -> warehouse-bottle projection on client and server.
 * Pure function: changing tasting notes never alters room or shelf assignments.
 */
import {displayPhotoPath} from './photo-images.js';
import {displayedTastingRating} from './tasting-records.js';
/**
 * Lists stored cutouts first, including retained inactive derivatives, then
 * local images which may already have a transparent background. No photo is edited.
 * @param {import('./types.js').Photo[]|undefined} photos Photos of this physical bottle.
 * @return {{path: string, requireAlpha: boolean}[]} Ordered, deduplicated texture candidates.
 */
function warehousePhotoCandidates(photos) {
  const candidates = new Map();
  for (const selected of [true, false]) for (const photo of photos || []) {
    if (!photo.cutout?.path || photo.cutout.selected !== selected) continue;
    const path = displayPhotoPath({...photo, cutout: {...photo.cutout, selected: true}});
    for (const source of [path, photo.cutout.path]) {
      if (source.startsWith('images/')) candidates.set(source, {path: source, requireAlpha: false});
    }
  }
  for (const photo of photos || []) {
    const original = {...photo, cutout: photo.cutout && {...photo.cutout, selected: false}};
    for (const path of [displayPhotoPath(original), photo.path]) {
      if (path?.startsWith('images/') && /\.(png|webp)$/i.test(path) && !candidates.has(path)) {
        candidates.set(path, {path, requireAlpha: true});
      }
    }
  }
  return [...candidates.values()];
}

/**
 * Computes warehouse bottle entries from the current collection state.
 * projection.
 *
 * @param {!Object} collection Collection data being processed.
 * @return {*} Physical-bottle descriptors projected from collection bottlings for warehouse display.
 */
export function projectedWarehouseBottles(collection) {
  return (collection?.bottlings || []).flatMap(bottling => {
    const rating = displayedTastingRating(bottling);
    return (bottling.bottles || []).map(bottle => ({
      id: bottle.id,
      bottlingId: bottling.id,
      name: bottling.fullName ?? bottling.name,
      number: bottle.inventoryNumber || '',
      volumeType: bottle.volumeType || 'standard',
      status: bottle.status,
      ageYears: bottling.ageYears ?? null,
      releaseYear: bottling.releaseYear ?? null,
      caskType: bottling.caskType || null,
      abv: bottling.abv ?? null,
      rating,
      purchaseDate: bottle.purchaseDate ?? null,
      openedAt: bottle.openedAt ?? null,
      emptiedAt: bottle.emptiedAt ?? null,
      purchasePrice: bottle.purchasePrice ?? null,
      currency: bottle.currency ?? null,
      merchant: bottle.merchant ?? null,
      comment: bottle.comment ?? null,
      volumeMl: bottle.volumeMl ?? bottling.volumeMl ?? null,
      photoPath: displayPhotoPath(bottle.photos?.find(entry => typeof entry?.path === 'string' && entry.path)) || null,
      cutoutPhotoCandidates: warehousePhotoCandidates(bottle.photos),
    }));
  });
}

/**
 * Rebuilds the warehouse's bottle projection and removes assignments to missing physical bottles.
 * @param {Object|null|undefined} warehouse Current warehouse data, if available.
 * @param {import('./types.js').Collection} collection Current collection with physical inventory.
 * @return {Object|null|undefined} Warehouse projection, or the original nullish input when no warehouse is supplied.
 */
export function synchronizeWarehouseProjection(warehouse, collection) {
  if (!warehouse) return warehouse;
  const bottles = projectedWarehouseBottles(collection);
  const known = new Set(bottles.map(b => b.id));
  return {
    ...warehouse, bottles,
    assignments: Object.fromEntries(Object.entries(warehouse.assignments || {}).filter(([id]) => known.has(id))),
    staleAssignments: Object.keys(warehouse.assignments || {}).filter(id => !known.has(id)).length,
  };
}
