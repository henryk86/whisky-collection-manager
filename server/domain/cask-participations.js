import {assert} from './errors.js';
import {isDocumentPath, MAX_DOCUMENT_BYTES} from '../storage/documents.js';

/** Rejects malformed participation data without disclosing raw values.
 * @param {unknown} condition Required condition.
 */
function valid(condition) {
  assert(condition, 'Invalid cask participation', 400, 'api.errors.invalidCaskParticipation');
}

/** Converts an optional bounded textual field to its canonical form.
 * @param {unknown} value Untrusted value.
 * @param {number=} limit Maximum length.
 * @return {string} Trimmed value.
 */
function text(value, limit = 180) {
  if (value == null) return '';
  valid(typeof value === 'string' && value.length <= limit);
  return String(value).trim();
}

/** Accepts a nonnegative finite number or an unspecified value.
 * @param {unknown} value Untrusted value.
 * @param {number} max Upper bound.
 * @param {boolean=} integer Require an integer.
 * @return {number|null} Validated number.
 */
function number(value, max, integer = false) {
  if (value == null || value === '') return null;
  valid(typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= max && (!integer || Number.isInteger(value)));
  return /** @type {number} */ (value);
}

/** Validates exact or deliberately approximate calendar dates.
 * @param {unknown} value Untrusted value.
 * @param {boolean=} approximate Allow year and month precision.
 * @return {string} Canonical date or empty.
 */
function date(value, approximate = false) {
  const result = text(value, 10);
  if (!result) return '';
  valid(/^(?:1[6-9]\d{2}|2[0-2]\d{2}|2300)(?:-(?:0[1-9]|1[0-2])(?:-\d{2})?)?$/.test(result));
  if (result.length === 10) {
    const parsed = new Date(result + 'T00:00:00Z');
    valid(Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === result);
  } else valid(approximate);
  return result;
}

/** Normalizes user-editable contract fields, excluding server-owned children.
 * @param {!Object} input Untrusted contract fields.
 * @return {import('../../shared/types.js').CaskContractFields} Canonical fields.
 */
export function contractFields(input) {
  const name = text(input.name);
  const price = number(input.price, 1e9);
  const currency = text(input.currency, 3).toUpperCase();
  valid(name && (!currency || /^[A-Z]{3}$/.test(currency)) && (price === null || currency));
  return {name, provider: text(input.provider), reference: text(input.reference), acquiredOn: date(input.acquiredOn), price, currency, notes: text(input.notes, 4000)};
}

/** Normalizes an individual cask and its entitlement; unknown yield is allowed.
 * @param {!Object} input Untrusted position fields.
 * @return {import('../../shared/types.js').CaskPositionFields} Canonical fields.
 */
export function positionFields(input) {
  const kind = input.kind;
  valid(['bottles', 'fraction', 'full'].includes(kind));
  const percent = kind === 'full' ? 100 : kind === 'fraction' ? number(input.percent, 100) : null;
  valid(kind !== 'fraction' || (percent > 0 && percent < 100));
  const expected = number(input.expected, 100000, true);
  valid((expected === null || expected > 0) && (kind !== 'bottles' || expected !== null));
  const phase = input.phase;
  valid(['maturing', 'bottled', 'completed', 'cancelled'].includes(phase));
  const name = text(input.name);
  valid(name);
  return {name, kind, percent, expected, phase, distilleryId: text(input.distilleryId), caskNumber: text(input.caskNumber), caskType: text(input.caskType),
    distilledOn: date(input.distilledOn, true), expectedOn: date(input.expectedOn, true), bottledOn: date(input.bottledOn),
    price: number(input.price, 1e9), volume: number(input.volume, 100000), fill: number(input.fill, 100000), fillAbv: number(input.fillAbv, 100),
    storage: text(input.storage), notes: text(input.notes, 4000)};
}

/** Checks identifiers of persisted participation records and delivery receipts.
 * @param {unknown} value Stored identity.
 * @return {boolean} Whether the identity has the application UUID form.
 */
function uuid(value) {return typeof value === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value);}

/** Returns the historical quantity received, including subsequently removed bottles.
 * @param {import('../../shared/types.js').CaskPosition} position Position with immutable delivery records.
 * @return {number} Received bottle units.
 */
export function receivedCount(position) {
  return position.deliveries.reduce((sum, item) => sum + item.bottleIds.length, 0);
}

/** Validates the optional additive collection extension on live load and restore.
 * @param {!Object} collection Complete stored collection.
 * @param {Set<string>} documentPaths Paths already owned by physical bottles.
 */
export function validateCaskParticipations(collection, documentPaths) {
  if (collection.caskParticipations === undefined) return;
  valid(Array.isArray(collection.caskParticipations) && collection.caskParticipations.length <= 10000);
  const contractIds = new Set();
  const positionIds = new Set();
  const receipts = new Set();
  const linked = new Set();
  for (const contract of collection.caskParticipations) {
    valid(contract && uuid(contract.id) && !contractIds.has(contract.id));
    contractIds.add(contract.id);
    valid(Object.entries(contractFields(contract)).every(([key, value]) => contract[key] === value));
    valid(Array.isArray(contract.positions) && contract.positions.length <= 1000 && Array.isArray(contract.files) && contract.files.length <= 1000);
    for (const position of contract.positions) {
      valid(position && uuid(position.id) && !positionIds.has(position.id));
      positionIds.add(position.id);
      valid(Object.entries(positionFields(position)).every(([key, value]) => position[key] === value));
      valid(position.price === null || Boolean(contract.currency));
      valid(Array.isArray(position.deliveries));
      for (const receipt of position.deliveries) {
        valid(receipt && uuid(receipt.id) && !receipts.has(receipt.id) && typeof receipt.bottlingId === 'string' && receipt.bottlingId.length > 0 && Array.isArray(receipt.bottleIds) && receipt.bottleIds.length > 0 && receipt.bottleIds.length <= 1000 && date(receipt.date));
        receipts.add(receipt.id);
        for (const id of receipt.bottleIds) {
          valid(uuid(id) && !linked.has(id));
          linked.add(id);
        }
      }
      const received = receivedCount(position);
      valid(position.expected === null || received <= position.expected);
      valid(position.phase !== 'completed' || position.expected === null || received === position.expected);
    }
    const files = new Set();
    let primaryImages = 0;
    for (const file of contract.files) {
      valid(file && uuid(file.id) && !files.has(file.id) && (isDocumentPath(file.path, `cask-${contract.id}`) || isDocumentPath(file.path, contract.id)) && !documentPaths.has(file.path));
      valid(typeof file.name === 'string' && file.name.length > 0 && file.name.length <= 180 && !/[\\/\x00-\x1f\x7f]/.test(file.name));
      valid(Number.isSafeInteger(file.size) && file.size > 0 && file.size <= MAX_DOCUMENT_BYTES && typeof file.mimeType === 'string' && file.mimeType.length < 150 && /^[a-f0-9]{64}$/i.test(file.sha256) && Number.isFinite(Date.parse(file.uploadedAt)));
      valid(file.role === undefined || (file.role === 'primaryImage' && /^image\/(?:jpeg|png|webp|gif)$/.test(file.mimeType)));
      if (file.role === 'primaryImage') primaryImages++;
      files.add(file.id);
      documentPaths.add(file.path);
    }
    valid(primaryImages <= 1);
  }
}
