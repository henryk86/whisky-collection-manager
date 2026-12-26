import {CAPTURE_FIELDS} from './capture-profiles.js';

const specs = new Map(CAPTURE_FIELDS.map(field => [field.key, field]));

/**
 * Converts a validated capture profile and the current scalar values into the
 * existing bottle/bottling API payloads. Storage assignment is a separate
 * aggregate and never becomes a bottling property. Pure for Node and browser.
 * @param {Object} profile Configured profile for one new physical bottle.
 * @param {(key: string) => string} valueOf Reads already validated strings, including fixed fields.
 * @return {{bottleData: Object, releaseData: Object, savedValues: Object, shelfId: string}} Immutable submission draft.
 */
export function captureEntryPayload(profile, valueOf) {
  const bottleData = {volumeType: profile.target, status: valueOf('status') || 'closed', currency: valueOf('currency') || 'EUR'};
  const releaseData = {name: valueOf('name')};
  for (const field of profile.fields) {
    const spec = specs.get(field.key);
    if (!spec || spec.type === 'photo' || ['name', 'status', 'currency'].includes(field.key)) continue;
    const raw = valueOf(field.key);
    if (!raw) continue;
    const value = spec.type === 'number' ? Number(raw) :
      ['property', 'composition'].includes(spec.type) ? raw === 'true' : raw;
    if (field.key === 'shelfId') continue;
    if (field.key === 'distilleryId') releaseData.distilleryIds = [raw];
    else if (field.key === 'nominalVolumeMl') releaseData.volumeMl = value;
    else if (spec.section === 'bottling') releaseData[field.key] = value;
    else if (spec.section === 'bottle') bottleData[field.key] = value;
  }
  const savedValues = Object.fromEntries(profile.fields.filter(field => field.remember).map(field => [field.key, valueOf(field.key)]));
  return {bottleData, releaseData, savedValues, shelfId: valueOf('shelfId')};
}
