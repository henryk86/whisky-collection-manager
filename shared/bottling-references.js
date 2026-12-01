/**
 * Reads a numeric catalogue identifier from an optional bottling attribute.
 * @param {unknown} value Untrusted metadata, not an import-source identifier.
 * @return {string|null} Valid reference identifier or null.
 */
export function catalogueId(value) {
  const text = typeof value === 'string' || (typeof value === 'number' && Number.isSafeInteger(value)) ? String(value).trim() : '';
  return /^[0-9]{1,12}$/.test(text) ? text : null;
}

/**
 * Recognizes the supported Whiskybase bottling URL as an optional domain
 * reference; it is never fetched by the importer.
 * @param {unknown} value Untrusted URL attribute.
 * @return {string|null} Identifier embedded in the validated HTTPS URL.
 */
export function catalogueUrlId(value) {
  if (typeof value !== 'string' || value.length > 2000) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || !['whiskybase.com', 'www.whiskybase.com'].includes(url.hostname) || url.username || url.password || url.port) return null;
    return url.pathname.match(/^\/(?:[a-z]{2}\/)?whiskies\/whisky\/([0-9]{1,12})(?:\/|$)/i)?.[1] || null;
  } catch {return null;}
}

/**
 * Validates only optional bottling metadata. An absent identifier or URL does
 * not invalidate a bottling or any external import.
 * @param {!Object} fields Allowlisted, untrusted bottling attributes.
 * @return {!Object} Copy with normalized optional references.
 */
export function normalizeBottlingReferences(fields) {
  const result = {...fields};
  const hasId = fields.whiskybaseId != null && fields.whiskybaseId !== '';
  const hasUrl = fields.whiskybaseUrl != null && fields.whiskybaseUrl !== '';
  const id = catalogueId(fields.whiskybaseId);
  const urlId = catalogueUrlId(fields.whiskybaseUrl);
  if ((hasId && !id) || (hasUrl && !urlId) || (id && urlId && id !== urlId)) {
    throw new Error('Invalid or inconsistent Whiskybase reference');
  }
  if (id) result.whiskybaseId = id;
  else delete result.whiskybaseId;
  if (urlId) result.whiskybaseUrl = fields.whiskybaseUrl.trim();
  else delete result.whiskybaseUrl;
  return result;
}

/**
 * Returns a safe, unambiguous link without changing legacy stored records.
 * Non-numeric historical identifiers do not invalidate an otherwise valid URL.
 * @param {!Object} fields Stored bottling attributes.
 * @return {string|null} Validated external link or null.
 */
export function safeWhiskybaseUrl(fields) {
  const urlId = catalogueUrlId(fields.whiskybaseUrl);
  const id = catalogueId(fields.whiskybaseId);
  return urlId && (!id || id === urlId) ? fields.whiskybaseUrl.trim() : null;
}
