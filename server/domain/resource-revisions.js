import crypto from 'node:crypto';

const incarnation = crypto.randomUUID();
const revisions = new Map();
let sequence = 0;

/**
 * Orders observations of a store validator within this server incarnation.
 * The same committed validator always receives the same current stamp; a
 * restarted server has a distinct incarnation, even with unchanged data.
 * @param {string} domain Store identity.
 * @param {string} etag Store validator captured with the snapshot.
 * @return {string} Opaque incarnation, sequence and validator header value.
 */
export function resourceStamp(domain, etag) {
  const existing = revisions.get(domain);
  if (existing?.etag === etag) return existing.stamp;
  const stamp = `${incarnation}:${++sequence}:${etag}`;
  revisions.set(domain, {etag, stamp});
  return stamp;
}
