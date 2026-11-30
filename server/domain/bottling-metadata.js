/** Derived response metadata; never part of persisted collection records. */
import {editRevision, editableRecord, deleteRevision} from './edit-revision.js';

/**
 * Adds the complete release label without altering the canonical input fields.
 * @template {{name: string, subtitle?: string|null}} T
 * @param {T} bottling Validated owned or external release metadata.
 * @return {T & {fullName: string}} Independent response record with derived name.
 */
export function bottlingMetadata(bottling) {
  return {...bottling, fullName: [bottling.name, bottling.subtitle?.trim()].filter(Boolean).join(' · ')};
}

/**
 * Projects an owned release and its physical bottles with editing validators.
 * @param {import('../../shared/types.js').Bottling} bottling Canonical owned release.
 * @return {import('../../shared/types.js').Bottling} Response metadata only.
 */
export function editableBottlingMetadata(bottling) {
  return {...bottlingMetadata(bottling), editRevision: editRevision(bottling), deleteRevision: deleteRevision(bottling),
    bottles: bottling.bottles.map(bottle => ({...editableRecord(bottle), deleteRevision: deleteRevision(bottle)})), tastings: (bottling.tastings || []).map(editableRecord)};
}

/**
 * Adds release metadata to an external tasting response.
 * @param {import('../../shared/types.js').StandaloneTasting} record Stored external tasting.
 * @return {import('../../shared/types.js').StandaloneTasting} Response with derived release name.
 */
export function externalTastingMetadata(record) {
  return {...editableRecord(record), bottling: bottlingMetadata(record.bottling)};
}

/**
 * Projects the complete collection response and state-delta baseline from canonical storage.
 * @param {import('../../shared/types.js').Collection} collection Validated logical collection.
 * @return {import('../../shared/types.js').Collection} Response snapshot with derived release labels.
 */
export function collectionMetadata(collection) {
  return {
    ...collection,
    bottlings: collection.bottlings.map(editableBottlingMetadata),
    externalTastings: collection.externalTastings.map(externalTastingMetadata),
    tastingFlights: collection.tastingFlights.map(editableRecord),
    settings: collection.settings && editableRecord(collection.settings),
  };
}

/**
 * Removes read-only metadata from a submitted collection snapshot before migration and validation.
 * @param {*} source Untrusted JSON import; malformed shapes remain subject to validation.
 * @return {*} Independent canonical import candidate.
 */
export function canonicalCollectionInput(source) {
  const collection = structuredClone(source);
  if (Array.isArray(collection?.bottlings)) {
    for (const bottling of collection.bottlings) {
      if (bottling && typeof bottling === 'object') {
        delete bottling.fullName;
        delete bottling.editRevision;
        delete bottling.deleteRevision;
        if (Array.isArray(bottling.tastings)) for (const tasting of bottling.tastings) {
          if (tasting && typeof tasting === 'object') delete tasting.editRevision;
        }
        if (Array.isArray(bottling.bottles)) for (const bottle of bottling.bottles) {
          if (bottle && typeof bottle === 'object') {delete bottle.editRevision; delete bottle.deleteRevision;}
        }
      }
    }
  }
  if (Array.isArray(collection?.externalTastings)) {
    for (const record of collection.externalTastings) {
      if (record && typeof record === 'object') delete record.editRevision;
      if (record?.bottling && typeof record.bottling === 'object') delete record.bottling.fullName;
    }
  }
  for (const key of ['tastingFlights', 'distilleries']) {
    if (Array.isArray(collection?.[key])) for (const record of collection[key]) {
      if (record && typeof record === 'object') delete record.editRevision;
    }
  }
  if (collection?.settings && typeof collection.settings === 'object') delete collection.settings.editRevision;
  return collection;
}
