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
 * Selects public collection fields before deriving per-record validators.
 * @param {import('../../shared/types.js').Collection} collection Canonical snapshot.
 * @return {import('../../shared/types.js').CollectionResponse} Shallow inventory with private contracts replaced by their count.
 */
export function collectionInventory(collection) {
  const {caskParticipations, ...inventory} = collection;
  return {...inventory, caskParticipationCount: caskParticipations?.length || 0};
}

/**
 * Projects the complete collection response and state-delta baseline from canonical storage.
 * @param {import('../../shared/types.js').Collection} collection Validated logical collection.
 * @return {import('../../shared/types.js').CollectionResponse} Response snapshot with derived release labels and cask count.
 */
export function collectionMetadata(collection) {
  return {
    ...collectionInventory(collection),
    bottlings: collection.bottlings.map(editableBottlingMetadata),
    externalTastings: collection.externalTastings.map(externalTastingMetadata),
    tastingFlights: collection.tastingFlights.map(editableRecord),
    settings: collection.settings && editableRecord(collection.settings),
  };
}
