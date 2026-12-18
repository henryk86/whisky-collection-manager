import {displayErrorParams} from '../../shared/api-error-field-labels.js';
import {t} from './i18n/index.js';
import {revisionTicket, resetServerRevisions, observeRevision, observeSnapshot, inheritRevisions} from './resources/server-revisions.js';
import {applyResourceDelta} from '../../shared/resource-delta.js';

// The observer exists only when the explicitly local development bootstrap ran.
const diagnostics = Reflect.get(globalThis, '__wcmDevelopmentDiagnostics');

/**
 * All frontend HTTP requests use this helper for consistent localized
 * response/error handling.
 *
 * @param {string} url URL of the requested resource.
 * @param {!RequestInit=} options Fetch options; JSON mutations request a delta.
 * @return {!Promise<*>} Parsed JSON payload, text, or a mutation result.
 * @throws {Error} Localized network or HTTP error; aborts are propagated.
 */
export async function request(url, options = {}) {
  const generation = sessionGeneration;
  const ticket = revisionTicket();
  let res;
  try {
    res = await fetch(url, {
      ...options, headers: {
        ...(['POST', 'PUT', 'PATCH', 'DELETE'].includes((options.method || 'GET').toUpperCase()) ? {'X-WCM-State-Delta': '1'} : {}),
        ...(options.body ? {'Content-Type': 'application/json'} : {}),
        ...options.headers,
      },
    });
  } catch (error) {
    // Network errors supplied by browsers are implementation- and
    // locale-dependent.
    // A deliberate abort should keep its original semantics.
    if (generation !== sessionGeneration) throw superseded();
    if (error?.name === 'AbortError') throw error;
    throw new Error(t('errors.api.network'), {cause: error});
  }
  const type = res.headers.get('content-type') || '';
  let data;
  try {
    data = type.includes('json') ? await res.json() : await res.text();
  } catch {
    data = null;
  }
  if (generation !== sessionGeneration) throw superseded();
  if (!res.ok) {
    if ((res.status === 412 || res.status === 404) && new Headers(options.headers).has('if-match')) invalidateResourceCache();
    if (res.status === 401 && !url.startsWith('/api/auth/')) window.dispatchEvent(new Event('wcm:auth-required'));
    throw httpResponseError(res.status, data);
  }
  if (options.signal?.aborted) throw superseded();
  observeSnapshot(data, res.headers, ticket);
  if (data?.__wcmStateDelta === 1 && Array.isArray(data.updates)) {
    cancelCachedReads();
    const kinds = new Set(data.updates.map(update => update?.delta?.kind));
    if (!kinds.size || [...kinds].some(kind => kind !== 'collection' && kind !== 'warehouse')) {domainRevisions.clear(); domainBaseline = revision;}
    else {
      if (kinds.has('collection')) for (const kind of ['collection', 'mapResource', 'settingsResource', 'caskResource', 'detailResource', 'detailStorage', 'warehouse']) domainRevisions.set(kind, revision);
      if (kinds.has('warehouse')) for (const kind of ['warehouse', 'warehouseLayout', 'detailStorage']) domainRevisions.set(kind, revision);
    }
    for (const update of data.updates) {
      if (update?.delta?.kind === 'collection' || update?.delta?.kind === 'warehouse') update.observedRevision = observeRevision(update.delta.kind, update.revision, ticket);
    }
    pendingUpdates.push(...data.updates);
    return data.result;
  }
  return data;
}

/**
 * Also used by backup uploads/downloads that cannot use the JSON request
 * helper.
 *
 * @param {number} status HTTP or entity status used for validation.
 * @param {!Object} data Input data for the operation.
 * @return {Error & {status: number, code?: string}} Localized HTTP error with status and optional translation key.
 */
export function httpResponseError(status, data) {
  const key = typeof data?.errorCode === 'string' && /^api\.errors\.[a-zA-Z0-9]+$/.test(data.errorCode) ? data.errorCode : null;
  const params = data?.errorParams && typeof data.errorParams === 'object' && !Array.isArray(data.errorParams)
    ? Object.fromEntries(Object.entries(data.errorParams).filter(([name, value]) =>
      /^[a-zA-Z]\w*$/.test(name) && typeof value === 'string' && value.length <= 100)) : {};
  const translated = key && t(key, displayErrorParams(params, key => t(key)));
  // Do not show untrusted or untranslated backend error strings.
  const message = translated && translated !== key ? translated : t('errors.api.generic', {status});
  /** @type {Error & {status: number, code?: string}} */
  const error = Object.assign(new Error(message), {status});
  if (translated && translated !== key) error.code = key;
  return error;
}

/**
 * Builds a conditional edit header for a captured server validator.
 * @param {string|undefined} revision Validator from the original editing snapshot.
 * @return {Record<string, string>} Request headers.
 */
export function editCondition(revision) {
  if (!revision || !/^"[a-f0-9]{64}"$/.test(revision)) throw new Error(t('errors.api.resourceChanged'));
  return {'If-Match': revision};
}

/** Local validator cache. A 304 reuses parsed JSON instead of transmitting MBs.
 * API mutation results are never cached and an HTTP error never returns
 * stale data.
 */
const validatedResponses = new Map();
let sessionGeneration = 0;
let revision = 0;
let domainBaseline = 0;
const domainRevisions = new Map();
/** @type {Map<string, {controller: AbortController, promise: Promise<*>}>} */
const inFlight = new Map();

/**
 * Identifies the current cache epoch for state publication guards.
 * @return {number} Monotonic revision, including session changes and committed mutations.
 */
export function resourceRevision() {return revision;}

/**
 * Reports the last invalidation of a specific resource, including dependent projections.
 * @param {string} kind Resource or warehouse-layout key.
 * @return {number} Monotonic invalidation generation for the given resource.
 */
export function resourceDomainRevision(kind) {return domainRevisions.get(kind) ?? domainBaseline;}

/**
 * Identifies the authenticated client lifecycle, independent of mutations.
 * @return {number} Monotonic session generation.
 */
export function sessionRevision() {return sessionGeneration;}

/**
 * Creates a cancellation error for an obsolete request.
 * @return {DOMException} Standard abort error.
 */
function superseded() {return new DOMException('Resource request superseded', 'AbortError');}

/** Cancels reads without dropping the validated baseline needed to apply deltas. */
function cancelCachedReads() {
  revision++;
  for (const entry of inFlight.values()) entry.controller.abort();
  inFlight.clear();
}

/**
 * Clears resource cache for api.
 */
export function clearResourceCache() {
  sessionGeneration++;
  resetServerRevisions();
  invalidateResourceCache();
}

/** Invalidates all data validators without changing the authentication epoch. */
export function invalidateResourceCache() {
  cancelCachedReads();
  domainBaseline = revision;
  domainRevisions.clear();
  validatedResponses.clear();
  diagnostics?.cache('invalidated', validatedResponses.size);
  pendingUpdates.length = 0;
}
const pendingUpdates = [];
/**
 * Apply only deltas whose starting revision matches the last validated GET. If
 * another tab or restore intervenes, discard the local cache and GET again.
 * Never apply an unverified patch to the application state.
 *
 * @param {Set<string>=} affected Receives every changed domain, even if its delta cannot be applied.
 * @return {!Set<string>} Domains whose cached resource was updated safely.
 */
export function takeMutationUpdates(affected = new Set()) {
  const updates = pendingUpdates.splice(0);
  const applied = new Set();
  for (const update of updates) {
    const kind = update?.delta?.kind;
    const url = kind === 'collection' ? '/api/collection' : kind === 'warehouse' ? '/api/warehouse' : null;
    if (!url) continue;
    affected.add(kind);
    const cache = validatedResponses.get(url);
    const baseline = kind === 'warehouse' ? cache?.storeEtag : cache?.etag;
    if (!cache || baseline !== update.before) {
      validatedResponses.delete(url);
      applied.delete(kind);
      continue;
    }
    try {
      const data = inheritRevisions(applyResourceDelta(cache.data, update.delta), cache.data, {[kind]: update.observedRevision});
      // Warehouse's HTTP validator includes the collection revision too.
      // A later conditional GET will establish the new combined validator.
      validatedResponses.set(url, {
        data, etag: kind === 'collection' ? update.after : null,
        storeEtag: update.after,
      });
      applied.add(kind);
    } catch {
      validatedResponses.delete(url);
      applied.delete(kind);
    }
  }
  if (diagnostics) {
    for (const _kind of applied) diagnostics.cache('delta');
    diagnostics.cache('entries', validatedResponses.size);
  }
  return applied;
}

/**
 * A validated cached resource can be reused immediately following its
 * mutation. Normal refreshes still revalidate with HTTP on the next request.
 *
 * @param {string} kind Resource kind selecting the relevant schema.
 * @param {*} applied Set of resource kinds whose mutation updates have already been applied.
 * @return {*} Independent copy of the validated cached collection or warehouse data, or null when no matching mutation was applied.
 */
export function takeUpdatedResource(kind, applied) {
  const url = kind === 'collection' ? '/api/collection' : '/api/warehouse';
  return applied.has(kind) && validatedResponses.has(url) ? inheritRevisions(structuredClone(validatedResponses.get(url).data), validatedResponses.get(url).data) : null;
}

/**
 * Loads cached json for api.
 *
 * @param {string} url URL of the requested resource.
 * @return {!Promise<*>} Decoded resource data, reusing the validated cache for an unchanged response.
 */
export async function requestCachedJson(url) {
  const epoch = revision;
  const existing = inFlight.get(url);
  if (existing) {
    diagnostics?.cache('shared', validatedResponses.size);
    const value = await existing.promise;
    if (epoch !== revision) throw superseded();
    return inheritRevisions(structuredClone(value), value);
  }
  const controller = new AbortController();
  const previous = validatedResponses.get(url);
  const task = fetchValidatedJson(url, previous, controller.signal, epoch).finally(() => {
    if (inFlight.get(url)?.promise === task) inFlight.delete(url);
  });
  inFlight.set(url, {controller, promise: task});
  const value = await task;
  if (epoch !== revision) throw superseded();
  return inheritRevisions(structuredClone(value), value);
}

/**
 * Reads and publishes a validator only while its cache epoch remains current.
 * @param {string} url Resource URL.
 * @param {?Object} previous Validated cache entry, if any.
 * @param {AbortSignal} signal Cancellation for the in-flight GET.
 * @param {number} epoch Cache revision at request start.
 * @return {Promise<*>} Validated resource payload.
 */
async function fetchValidatedJson(url, previous, signal, epoch) {
  const ticket = revisionTicket();
  const headers = previous?.etag ? {'If-None-Match': previous.etag} : {};
  let res;
  try {
    res = await fetch(url, {headers, cache: 'no-store', signal});
    if (res.status === 304 && !previous) res = await fetch(url, {cache: 'reload', signal});
  } catch (error) {
    if (epoch !== revision) throw superseded();
    if (error?.name === 'AbortError') throw error;
    throw new Error(t('errors.api.network'), {cause: error});
  }
  if (epoch !== revision) throw superseded();
  if (res.status === 304 && previous) {
    diagnostics?.cache('reused', validatedResponses.size);
    observeSnapshot(previous.data, res.headers, ticket);
    return previous.data;
  }
  let data;
  try {data = await res.json();} catch {data = null;}
  if (epoch !== revision) throw superseded();
  if (!res.ok || res.status === 304) {
    if (res.status === 401) window.dispatchEvent(new Event('wcm:auth-required'));
    throw httpResponseError(res.status, data);
  }
  observeSnapshot(data, res.headers, ticket);
  const etag = res.headers.get('etag');
  if (etag) validatedResponses.set(url, {etag, storeEtag: res.headers.get('x-wcm-store-etag') || etag, data: inheritRevisions(structuredClone(data), data)});
  else validatedResponses.delete(url);
  diagnostics?.cache('entries', validatedResponses.size);
  return data;
}
