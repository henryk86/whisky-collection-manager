import {requireEditRevision, requireDeleteRevision} from '../domain/edit-revision.js';
import {bottlingMetadata} from '../domain/bottling-metadata.js';
import {change} from '../storage/collection-store.js';
import {normalizeBottle, normalizeBottling} from '../domain/normalization.js';
import {markNumber} from '../domain/inventory.js';
import {now, creationId, findBottle} from '../domain/collection.js';
import {fail} from '../domain/errors.js';
import {detachTastings} from '../../shared/tasting-flights.js';
/**
 * Validates distilleries against its constraints.
 *
 * @param {*} collection Collection data to process.
 * @param {*} bottling Bottling record being inspected or updated.
 */
function checkDistilleries(collection, bottling) {
  const knownIds = new Set(collection.distilleries.map(distillery => distillery.id));
  if (bottling.distilleryIds.some(id => !knownIds.has(id))) {
    throw fail('Unbekannte Destillerie', 400, "api.errors.unknownDistillery");
  }
}

/**
 * Create a bottling and its first physical bottle in one transaction.
 *
 * @param {*} input Input to process.
 * @return {!Promise<!Object>} Created bottling and its first physical bottle.
 */
export function createBottling(input) {
  return change(collection => {
    const id = creationId(input.creationId);
    const bottleId = creationId(input.firstBottle?.creationId);
    const existing = collection.bottlings.find(entry => entry.id === id);
    if (existing) {
      const bottle = existing.bottles.find(entry => entry.id === bottleId);
      if (!bottle) throw fail('Creation identifier does not match the first bottle', 409, 'api.errors.duplicateBottlingID');
      return {bottling: bottlingMetadata(existing), bottle};
    }
    if (findBottle(collection, bottleId)) throw fail('Duplicate bottle identity', 409, 'api.errors.duplicateBottleID');
    const timestamp = now();
    const bottling = {
      ...normalizeBottling(input, {}, collection),
      id,
      bottles: [],
      tastings: [],
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    checkDistilleries(collection, bottling);
    collection.bottlings.push(bottling);
    const bottle = {
      ...normalizeBottle(input.firstBottle || {}, {}, collection),
      id: bottleId,
      photos: [],
      files: [],
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    if (bottle.volumeType === 'standard' && bottle.volumeMl == null && bottling.volumeMl != null) {
      bottle.volumeMl = bottling.volumeMl;
    }
    markNumber(collection, bottle.inventoryNumber);
    bottling.bottles.push(bottle);
    return {
      bottling: bottlingMetadata(bottling), bottle,
    };
  });
}

/**
 * Updates bottling metadata while rejecting edits to tasting-only fields.
 *
 * @param {string} id Identifier used to select the relevant record.
 * @param {*} input Input to process.
 * @param {string=} expected Editing validator supplied by the client.
 * @return {Promise<import('../../shared/types.js').Bottling>} Updated bottling after the collection change is persisted.
 */
export function updateBottling(id, input, expected) {
  return change(collection => {
    const bottling = collection.bottlings.find(entry => entry.id === id);
    if (!bottling) {
      throw fail('Abfüllung nicht gefunden', 404, "api.errors.bottlingNotFound");
    }
    requireEditRevision(bottling, expected);
    if ([
      'rating',
      'tastingNotes',
      'flavorProfile',
      'whiskyColor',
      'legacyTastings',
    ].some(key => Object.hasOwn(input, key)))
      throw fail(
        'Verkostungsdaten dürfen nur innerhalb einer Verkostung geändert werden',
        400,
        "api.errors.tastingDataRequiresTasting"
      );
    const updated = normalizeBottling(input, bottling, collection);
    checkDistilleries(collection, updated);
    Object.assign(bottling, updated, {updatedAt: now(), });
    return bottlingMetadata(bottling);
  });
}

/**
 * Clears bottling for bottlings.
 *
 * @param {string} id Identifier used to select the relevant record.
 * @param {string=} expected Validator captured before deletion.
 * @return {!Promise<!Object>} Success confirmation after deleting the bottling.
 */
export function deleteBottling(id, expected) {
  return change(collection => {
    const index = collection.bottlings.findIndex(entry => entry.id === id);
    if (index < 0) {
      throw fail('Abfüllung nicht gefunden', 404, "api.errors.bottlingNotFound");
    }
    requireDeleteRevision(collection.bottlings[index], expected);
    if (collection.bottlings[index].bottles.length) {
      throw fail('Zuerst alle zugeordneten Flaschen löschen', 409, "api.errors.deleteAllAssignedBottlesFirst");
    }
    detachTastings(collection, (collection.bottlings[index].tastings || []).map(t => t.id));
    collection.bottlings.splice(index, 1);
    return {ok: true, };
  });
}
