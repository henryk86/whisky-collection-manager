/** @typedef {{incarnation: string, sequence: number, tag: string, ticket: number}} Stamp */
/** @typedef {Partial<Record<'collection'|'warehouse', Stamp>>} Stamps */
/** @type {Stamps} */
let latest = {};
let incarnation = '';
let incarnationTicket = 0;
let ticket = 0;
const retired = new Set();
/** @type {WeakMap<object, Stamps>} */
let snapshots = new WeakMap();

/**
 * Gives each HTTP operation a local ticket for server restart ordering.
 * @return {number} Request dispatch ticket.
 */
export function revisionTicket() {return ++ticket;}

/** Clears private observations when the client session or all resources reset. */
export function resetServerRevisions() {
  latest = {};
  incarnation = '';
  incarnationTicket = 0;
  retired.clear();
  snapshots = new WeakMap();
}

/**
 * Records a server stamp without allowing delayed responses to roll it back.
 * @param {'collection'|'warehouse'} domain Store represented by the stamp.
 * @param {string|null|undefined} raw Header or committed mutation stamp.
 * @param {number} requestTicket Client dispatch ordering across server restarts.
 * @return {Stamp|undefined} Valid stamp, including an obsolete one for snapshot checks.
 */
export function observeRevision(domain, raw, requestTicket) {
  const match = raw?.match(/^([a-f0-9-]+):(\d+):(W\/"[^"\r\n]+")$/);
  if (!match) return undefined;
  const stamp = {incarnation: match[1], sequence: Number(match[2]), tag: match[3], ticket: requestTicket};
  if (!Number.isSafeInteger(stamp.sequence)) return undefined;
  if (stamp.incarnation !== incarnation) {
    if (retired.has(stamp.incarnation) || requestTicket < incarnationTicket) return stamp;
    if (incarnation) retired.add(incarnation);
    incarnation = stamp.incarnation;
    incarnationTicket = requestTicket;
    latest = {};
  }
  incarnationTicket = Math.max(incarnationTicket, requestTicket);
  if (!latest[domain] || stamp.sequence >= latest[domain].sequence) latest[domain] = stamp;
  return stamp;
}

/**
 * Associates a decoded resource with the exact server versions it represents.
 * @param {*} value Decoded response object.
 * @param {Headers} headers Response headers for the same snapshot.
 * @param {number} requestTicket Request dispatch ticket.
 * @return {Stamps} Observed snapshot versions.
 */
export function observeSnapshot(value, headers, requestTicket) {
  const stamps = {
    collection: observeRevision('collection', headers.get('x-wcm-collection-revision'), requestTicket),
    warehouse: observeRevision('warehouse', headers.get('x-wcm-warehouse-revision'), requestTicket),
  };
  if (value && typeof value === 'object') snapshots.set(value, stamps);
  return stamps;
}

/**
 * Copies a snapshot's provenance to a clone or to a safely derived resource.
 * @param {*} target New object.
 * @param {*} source Existing resource object.
 * @param {Stamps=} overrides Validated new versions for reconstructed domains.
 * @return {*} Target object.
 */
export function inheritRevisions(target, source, overrides = {}) {
  if (target && typeof target === 'object') snapshots.set(target, {...snapshots.get(source), ...overrides});
  return target;
}

/**
 * Reads a snapshot's validated versions without altering them.
 * @param {*} value Resource snapshot.
 * @return {Stamps} Current snapshot provenance, if supplied by the server.
 */
export function snapshotRevisions(value) {return snapshots.get(value) || {};}

/**
 * Checks whether a resource contradicts any newer observed server revision.
 * @param {*} value Resource snapshot.
 * @param {boolean=} warehouseLayoutOnly Ignore collection-derived bottle facts when rebuilding from a fresh collection.
 * @return {boolean} True if every represented domain still matches.
 */
export function serverSnapshotCurrent(value, warehouseLayoutOnly = false) {
  const stamps = snapshots.get(value);
  if (!stamps) return true;
  return Object.entries(stamps).every(([domain, stamp]) => !stamp || (warehouseLayoutOnly && domain === 'collection') ||
    (stamp.incarnation === incarnation && latest[domain]?.tag === stamp.tag));
}
