import {t} from '../i18n/index.js';
import {catalogueId, catalogueUrlId, normalizeBottlingReferences as normalizeReferences} from '../../../shared/bottling-references.js';

/**
 * Validates imported optional references and reports failures in the active language.
 * @param {!Object} fields Untrusted bottling metadata.
 * @return {!Object} Copy with normalized optional references.
 */
export function normalizeBottlingReferences(fields) {
  try {return normalizeReferences(fields);}
  catch {throw Error(t('imports.errors.invalidReference'));}
}

/**
 * Obtains a trusted identity from an optional bottling reference, including
 * previously saved records with only a URL. Conflicting metadata is ambiguous.
 * @param {!Object} fields Bottling attributes.
 * @return {string|null} Namespaced reference identity, never an empty key.
 */
function referenceKey(fields) {
  const id = catalogueId(fields.whiskybaseId);
  const urlId = catalogueUrlId(fields.whiskybaseUrl);
  if (id && urlId && id !== urlId) return null;
  return id || urlId ? `whiskybase:${id || urlId}` : null;
}

/**
 * Matches an optional reference against existing bottlings. Missing references,
 * ambiguous matches and matching names alone never select a saved record.
 * @param {!Array<!Object>} bottlings Current full collection bottlings.
 * @param {!Object} fields Normalized incoming bottling fields.
 * @return {!Object|undefined} Unique referenced bottling, if known.
 */
export function findReferencedBottling(bottlings, fields) {
  const key = referenceKey(fields);
  if (!key) return undefined;
  const matches = bottlings.filter(bottling => referenceKey(bottling) === key);
  return matches.length === 1 ? matches[0] : undefined;
}
