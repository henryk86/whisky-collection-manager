/**
 * Pure collection helpers. Bottles are always nested inside their owning
 * bottling.
 */
import crypto from 'node:crypto';
import {WHISKY_TYPE_LABELS} from '../../shared/bottle-status.js';
import {fail} from './errors.js';
/**
 * Returns a timestamp suitable for collection audit fields.
 *
 * @return {string} Current UTC instant formatted as an ISO timestamp.
 */
export const now = () => new Date().toISOString();

/**
 * Generates a UUID for a new collection record.
 * @return {string} Random UUID.
 */
export const uid = () => crypto.randomUUID();

/**
 * Validates an optional client creation identifier. Retries reuse that identity;
 * callers without one retain the existing server-generated UUID contract.
 * @param {*} value Optional client-generated UUID v4.
 * @return {string} Valid identifier for the new record.
 */
export function creationId(value) {
  if (value === undefined) return uid();
  if (typeof value !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(value)) {
    throw fail('Invalid creation identifier', 400, 'api.errors.invalidCreationID');
  }
  return value;
}
export const WHISKY_TYPES = Object.keys(WHISKY_TYPE_LABELS);
export {allBottles, findBottle} from '../../shared/collection-selectors.js';
