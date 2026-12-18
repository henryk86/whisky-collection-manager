import {read, change} from '../storage/collection-store.js';
import {contractFields, positionFields, receivedCount} from '../domain/cask-participations.js';
import {creationId, uid, now} from '../domain/collection.js';
import {editRevision, deleteRevision, requireEditRevision, requireDeleteRevision} from '../domain/edit-revision.js';
import {fail} from '../domain/errors.js';
import {normalizeBottling} from '../domain/normalization.js';
import {appendPhysicalBottle} from '../domain/create-physical-bottle.js';
import {suggestNumber} from '../domain/inventory.js';
import {saveDocument, readDocument, deleteDocument} from '../storage/documents.js';
import {PublishedWriteError} from '../../shared/durable-files.js';

/** @typedef {import('../../shared/types.js').CaskParticipation} Contract */
/** @typedef {import('../../shared/types.js').Collection} Collection */

/** Resolves a contract from a serialized collection snapshot.
 * @param {Collection} collection Transaction working copy.
 * @param {string} id Contract ID.
 * @return {Contract} Owning contract.
 */
function find(collection, id) {
  const contract = collection.caskParticipations?.find(item => item.id === id);
  if (!contract) throw fail('Cask participation not found', 404, 'api.errors.caskParticipationNotFound');
  return contract;
}

/** Looks up a position within the requested contract.
 * @param {Contract} contract Owning contract.
 * @param {string} id Position ID.
 * @return {import('../../shared/types.js').CaskPosition} Position.
 */
function position(contract, id) {
  const result = contract.positions.find(item => item.id === id);
  if (!result) throw fail('Cask position not found', 404, 'api.errors.caskParticipationNotFound');
  return result;
}

/** Applies the existing optional metadata validator without including child edits.
 * @param {Contract} contract Owning participation.
 * @param {string|undefined} expected Optional If-Match header.
 */
function condition(contract, expected) {
  requireEditRevision({...contractFields(contract), id: contract.id}, expected);
}

/** Checks a position's metadata independently from other positions and receipts.
 * @param {import('../../shared/types.js').CaskPosition} item Position being edited.
 * @param {string|undefined} expected Optional If-Match header.
 */
function positionCondition(item, expected) {
  requireEditRevision({...positionFields(item), id: item.id}, expected);
}

/** Projects contracts with a whole-record edit validator and catalog choices.
 * @return {!Object} Independent resource for the cask page.
 */
export function getCaskParticipations() {
  const collection = read();
  return {bottlingCount: collection.bottlings.length,
    bottleCount: collection.bottlings.reduce((sum, item) => sum + item.bottles.length, 0),
    contracts: (collection.caskParticipations || []).map(item => ({...item, editRevision: editRevision({...contractFields(item), id: item.id}),
    deleteRevision: deleteRevision(item),
    positions: item.positions.map(position => ({...position,
      editRevision: editRevision({...positionFields(position), id: position.id}),
      deleteRevision: deleteRevision(position)})),
    files: item.files.map(file => ({...file, deleteRevision: deleteRevision(file)}))})),
    distilleries: collection.distilleries.map(({id, name}) => ({id, name})),
    bottlings: collection.bottlings.map(({id, name}) => ({id, name}))};
}

/** Creates an empty contract with a retry-safe client identifier.
 * @param {!Object} input Contract form values.
 * @return {Promise<Contract>} Committed contract.
 */
export function createContract(input) {
  return change(collection => {
    const id = creationId(input.creationId);
    collection.caskParticipations ??= [];
    const existing = collection.caskParticipations.find(item => item.id === id);
    if (existing) return existing;
    const contract = {...contractFields(input), id, positions: [], files: []};
    collection.caskParticipations.push(contract);
    return contract;
  });
}

/** Updates contract metadata independently of the server-owned child lists.
 * @param {string} id Contract ID.
 * @param {!Object} input Contract form values.
 * @param {string|undefined} expected Saved revision.
 * @return {Promise<Contract>} Updated contract.
 */
export function editContract(id, input, expected) {
  return change(collection => {
    const contract = find(collection, id);
    condition(contract, expected);
    Object.assign(contract, contractFields({...contract, ...input}));
    return contract;
  });
}

/** Deletes a contract; historical inventory deliveries are never deleted.
 * @param {string} id Contract ID.
 * @param {string|undefined} expected Saved revision.
 * @return {Promise<{ok:boolean}>} Confirmation after metadata removal.
 */
export async function removeContract(id, expected) {
  const paths = await change(collection => {
    const contract = find(collection, id);
    requireDeleteRevision(contract, expected);
    if (contract.positions.some(item => item.deliveries.length)) {
      throw fail('Participation contains historical delivery records', 409, 'api.errors.caskHasDeliveries');
    }
    collection.caskParticipations = collection.caskParticipations.filter(item => item.id !== id);
    return contract.files.map(file => file.path);
  });
  for (const path of paths) {
    try {deleteDocument(path);} catch (error) {console.error('Cask document cleanup failed', error);}
  }
  return {ok: true};
}

/** Creates or updates a cask without accepting client-supplied receipt history.
 * @param {string} id Contract ID.
 * @param {string|null} positionId Existing position or null when adding.
 * @param {!Object} input Position form values.
 * @param {string|undefined} expected Saved revision.
 * @return {Promise<Contract>} Updated contract.
 */
export function savePosition(id, positionId, input, expected) {
  return change(collection => {
    const contract = find(collection, id);
    const newId = positionId || creationId(input.creationId);
    if (!positionId && contract.positions.some(item => item.id === newId)) return contract;
    if (positionId) positionCondition(position(contract, positionId), expected);
    else condition(contract, expected);
    const fields = positionFields(positionId ? {...position(contract, positionId), ...input} : input);
    if (fields.distilleryId && !collection.distilleries.some(item => item.id === fields.distilleryId)) throw fail('Invalid distillery', 400, 'api.errors.invalidCaskParticipation');
    if (positionId) Object.assign(position(contract, positionId), fields);
    else contract.positions.push({...fields, id: newId, deliveries: []});
    return contract;
  });
}

/** Removes a position, leaving already collected inventory unchanged.
 * @param {string} id Contract ID.
 * @param {string} positionId Cask ID.
 * @param {string|undefined} expected Saved revision.
 * @return {Promise<Contract>} Updated contract.
 */
export function removePosition(id, positionId, expected) {
  return change(collection => {
    const contract = find(collection, id);
    const target = position(contract, positionId);
    requireDeleteRevision(target, expected);
    if (target.deliveries.length) {
      throw fail('Position contains historical delivery records', 409, 'api.errors.caskHasDeliveries');
    }
    contract.positions = contract.positions.filter(item => item.id !== positionId);
    return contract;
  });
}

/** Atomically records a delivery and creates inventory with centrally allocated numbers.
 * @param {string} id Contract ID.
 * @param {string} positionId Position ID.
 * @param {!Object} input Count, target release or new release details and optional per-bottle price.
 * @param {string|undefined} expected Saved revision.
 * @return {Promise<import('../../shared/types.js').CaskDelivery>} Receipt linked to the created bottles.
 */
export function receiveBottles(id, positionId, input, expected) {
  return change(collection => {
    const contract = find(collection, id);
    const cask = position(contract, positionId);
    const deliveryId = creationId(input.creationId);
    const existing = cask.deliveries.find(item => item.id === deliveryId);
    if (existing) return existing;
    positionCondition(cask, expected);
    const count = input.count;
    if (!Number.isSafeInteger(count) || count < 1 || count > 1000 || ['cancelled', 'completed'].includes(cask.phase) ||
        (cask.expected !== null && receivedCount(cask) + count > cask.expected)) throw fail('Invalid delivery quantity or state', 400, 'api.errors.invalidCaskParticipation');
    const price = input.price ?? null;
    if (price !== null && (typeof price !== 'number' || !Number.isFinite(price) || price < 0 || !contract.currency)) throw fail('Invalid delivery price', 400, 'api.errors.invalidCaskParticipation');
    const deliveryDate = input.date ?? now().slice(0, 10);
    if (typeof deliveryDate !== 'string' || !/^(?:1[6-9]\d{2}|2[0-2]\d{2}|2300)-(?:0[1-9]|1[0-2])-\d{2}$/.test(deliveryDate) ||
        !Number.isFinite(Date.parse(deliveryDate + 'T00:00:00Z')) ||
        new Date(deliveryDate + 'T00:00:00Z').toISOString().slice(0, 10) !== deliveryDate) {
      throw fail('Invalid delivery date', 400, 'api.errors.invalidCaskDeliveryDate');
    }
    const volumeMl = input.volumeMl ?? null;
    if (volumeMl !== null && (typeof volumeMl !== 'number' || !Number.isFinite(volumeMl) || volumeMl <= 0 || volumeMl > 100000)) throw fail('Invalid bottle size', 400, 'api.errors.invalidCaskParticipation');
    let bottling = collection.bottlings.find(item => item.id === input.bottlingId);
    if (input.bottlingId && !bottling) throw fail('Bottling not found', 404, 'api.errors.bottlingNotFound');
    if (!bottling) {
      const distilled = cask.distilledOn;
      const fields = normalizeBottling({name: input.name, distilleryIds: collection.distilleries.some(item => item.id === cask.distilleryId) ? [cask.distilleryId] : [], caskNumber: cask.caskNumber, caskType: cask.caskType,
        ...(distilled.length === 10 ? {distillationDate: distilled} : distilled ? {distillationYear: Number(distilled.slice(0, 4))} : {}),
        ...(cask.bottledOn ? {bottlingDate: cask.bottledOn} : {}), volumeMl, bottler: contract.provider}, {}, collection);
      bottling = {...fields, id: uid(), bottles: [], tastings: [], createdAt: now(), updatedAt: now()};
      collection.bottlings.push(bottling);
    }
    const bottleIds = [];
    for (let i = 0; i < count; i++) {
      const bottle = appendPhysicalBottle(collection, bottling, {inventoryNumber: suggestNumber(collection), status: 'closed', volumeMl,
        purchasePrice: price, currency: contract.currency || null, purchaseDate: contract.acquiredOn || null}, uid());
      bottleIds.push(bottle.id);
    }
    const receipt = {id: deliveryId, bottlingId: bottling.id, bottleIds, date: deliveryDate};
    cask.deliveries.push(receipt);
    if (cask.phase === 'maturing') cask.phase = 'bottled';
    return receipt;
  });
}

/** Publishes a validated document before referencing it in the contract.
 * @param {string} id Contract ID.
 * @param {!Object} input Document transfer.
 * @param {string|undefined} expected Saved revision.
 * @return {Promise<!Object>} Attachment metadata.
 */
export async function uploadContractFile(id, input, expected) {
  let storedPath;
  try {
    return await change(collection => {
      const contract = find(collection, id);
      const fileId = creationId(input.creationId);
      const existing = contract.files.find(file => file.id === fileId);
      if (existing) return existing;
      // Attachments are independently editable and do not depend on parent metadata.
      const file = saveDocument(`cask-${id}`, input);
      storedPath = file.path;
      file.id = fileId;
      contract.files.push(file);
      return file;
    });
  } catch (error) {
    if (storedPath && !(error instanceof PublishedWriteError)) deleteDocument(storedPath);
    throw error;
  }
}

/** Sets or clears the unique participation image without duplicating document bytes.
 * @param {string} id Participation identifier.
 * @param {string} fileId Document identifier.
 * @param {string|null} role Primary-image role or null to clear it.
 * @param {string|undefined} expected Optional parent metadata validator.
 * @return {Promise<Contract>} Updated participation.
 */
export function setContractImage(id, fileId, role, expected) {
  return change(collection => {
    const contract = find(collection, id);
    requireEditRevision({...contractFields(contract), id: contract.id}, expected);
    const file = contract.files.find(item => item.id === fileId);
    if (!file) throw fail('File not found', 404, 'api.errors.fileNotFound');
    if (role !== null && role !== 'primaryImage') throw fail('Invalid image role', 400, 'api.errors.invalidCaskParticipation');
    if (role === 'primaryImage' && !/^image\/(?:jpeg|png|webp|gif)$/.test(file.mimeType)) {
      throw fail('Not a supported image', 400, 'api.errors.invalidCaskParticipation');
    }
    for (const item of contract.files) delete item.role;
    if (role === 'primaryImage') file.role = role;
    return contract;
  });
}

/** Serves the selected certificate through the existing authenticated inline-image contract.
 * @param {string} id Participation identifier.
 * @param {string} fileId Selected image identifier.
 * @return {{bytes:Buffer,type:string}} Validated image bytes and MIME type.
 */
export function previewContractImage(id, fileId) {
  const file = find(read(), id).files.find(item => item.id === fileId && item.role === 'primaryImage');
  if (!file || !/^image\/(?:jpeg|png|webp|gif)$/.test(file.mimeType)) {
    throw fail('Image not found', 404, 'api.errors.fileNotFound');
  }
  return {bytes: readDocument(file.path), type: file.mimeType};
}

/** Downloads only a document owned by the requested contract.
 * @param {string} id Contract ID.
 * @param {string} fileId Attachment ID.
 * @return {!Object} Attachment download descriptor.
 */
export function downloadContractFile(id, fileId) {
  const file = find(read(), id).files.find(item => item.id === fileId);
  if (!file) throw fail('File not found', 404, 'api.errors.fileNotFound');
  return {filename: file.name, type: 'application/octet-stream', bytes: readDocument(file.path)};
}

/** Returns a cask PDF through the same safe inline preview contract as bottle documents.
 * @param {string} id Owning cask participation.
 * @param {string} fileId Document identifier.
 * @return {!Object} Validated PDF download descriptor.
 */
export function previewContractPdf(id, fileId) {
  const file = downloadContractFile(id, fileId);
  if (!/\.pdf$/i.test(file.filename) || !file.bytes.subarray(0, 5).equals(Buffer.from('%PDF-'))) {
    throw fail('PDF preview unavailable', 415, 'api.errors.fileNotFound');
  }
  return {...file, type: 'application/pdf'};
}

/** Removes metadata before deleting the private file.
 * @param {string} id Contract ID.
 * @param {string} fileId Attachment ID.
 * @param {string|undefined} expected Saved revision.
 * @return {Promise<{ok:boolean}>} Deletion confirmation.
 */
export async function removeContractFile(id, fileId, expected) {
  const path = await change(collection => {
    const contract = find(collection, id);
    const file = contract.files.find(item => item.id === fileId);
    if (!file) throw fail('File not found', 404, 'api.errors.fileNotFound');
    requireDeleteRevision(contract, expected);
    contract.files = contract.files.filter(item => item.id !== fileId);
    return file.path;
  });
  try {deleteDocument(path);} catch (error) {console.error('Cask document cleanup failed', error);}
  return {ok: true};
}
