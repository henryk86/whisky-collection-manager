import {request, requestCachedJson, takeMutationUpdates, takeUpdatedResource, clearResourceCache, invalidateResourceCache, resourceRevision, resourceDomainRevision} from '../api.js';
import {t} from '../i18n/index.js';
import {serverSnapshotCurrent} from './server-revisions.js';
import {loadResources} from '../ui/refresh-resources.js';
import {flightNeedsWarehouse, routeResources, routeKey, projectionEndpoints, resetResourceState} from './definitions.js';

/**
 * Owns resource loading, invalidation and publication for the active session.
 * Complete resources and route projections never substitute for one another.
 * @param {!Object} options Application state and route/render lifecycle callbacks.
 * @return {!Object} Resource lifecycle operations.
 */
export function createResourceManager({state, loadRoute, renderPage, navigate, isPageVisible}) {
  let authorized = false;
  let viewSuspended = false;
  let sequence = 0;
  const published = new Map();
  const pendingFull = new Map();
  let routeRead;

  /**
   * Reports whether this session may load or render private resources.
   * @return {boolean} Access is currently enabled.
   */
  function isAuthorized() {return authorized && !viewSuspended;}

  /** Gives the authentication view exclusive ownership until explicitly resumed. */
  function suspendView() {
    viewSuspended = true;
    supersedeRoute();
    pendingFull.clear();
  }

  /** Allows the application to render following an accepted or cancelled authentication flow. */
  function resumeView() {viewSuspended = false;}

  /** Cancels publication from an earlier route even if that route is revisited. */
  function supersedeRoute() {
    sequence++;
    routeRead?.abort();
    if (state.detailStorageStatus === 'loading') {
      published.delete('detailResource');
      state.detailStorageStatus = 'idle';
    }
  }

  /**
   * Drops all resource snapshots and cancels pending publication.
   * @param {boolean=} sessionChanged Whether to invalidate the authentication epoch as well.
   */
  function reset(sessionChanged = true) {
    sequence++;
    routeRead?.abort();
    pendingFull.clear();
    published.clear();
    if (sessionChanged) {
      authorized = false;
      clearResourceCache();
      state.authUsers = null;
      state.backupUnlocked = false;
      state.backupDashboard = null;
      state.backupError = '';
      state.scanReturn = null;
    }
    else invalidateResourceCache();
    resetResourceState(state);
  }

  /**
   * Checks the data requirements before mounting the active view.
   * @return {boolean} Whether the current page has its required resource, not merely a partial collection.
   */
  function hasRouteData() {
    if (state.page === 'detail') return isCurrent('detailResource') && published.get('detailStorage') === resourceDomainRevision('detailStorage') && serverSnapshotCurrent(state.detailStorage) && state.detailResource?.bottling?.id === state.selected;
    return routeResources(state).every(isCurrent);
  }

  /**
   * Verifies the independently published revision of a resource.
   * @param {string} kind Resource state key.
   * @return {boolean} Whether a complete, current snapshot exists.
   */
  function isCurrent(kind) {return Boolean(state[kind]) && published.get(kind) === resourceDomainRevision(kind) && serverSnapshotCurrent(state[kind]);}

  /**
   * Loads only the complete resources a particular action requires, sharing
   * concurrent requests and preventing publication into superseded sessions.
   * @param {string[]=} kinds Complete resource keys required by the action.
   * @return {Promise<void>} Completion of action preparation.
   */
  async function ensureFullResources(kinds = ['collection']) {
    if (!isAuthorized()) throw new DOMException('Session no longer active', 'AbortError');
    const session = state.auth;
    const epoch = resourceRevision();
    const generation = sequence;
    await Promise.all(kinds.map(kind => {
      if (isCurrent(kind)) return;
      const existing = pendingFull.get(kind);
      if (existing?.session === session && existing.epoch === epoch && existing.generation === generation) return existing.promise;
      const task = requestCachedJson(`/api/${kind}`).then(async value => {
        if (!isAuthorized() || state.auth !== session || resourceRevision() !== epoch || sequence !== generation) throw new DOMException('Resource request superseded', 'AbortError');
        if (!serverSnapshotCurrent(value)) value = await requestCachedJson(`/api/${kind}`);
        if (!isAuthorized() || state.auth !== session || resourceRevision() !== epoch || sequence !== generation) throw new DOMException('Resource request superseded', 'AbortError');
        if (!serverSnapshotCurrent(value)) throw new Error(t('errors.api.resourceChanged'));
        state[kind] = value;
        published.set(kind, resourceDomainRevision(kind));
        if (kind === 'warehouse') published.set('warehouseLayout', resourceDomainRevision('warehouseLayout'));
      }).finally(() => {if (pendingFull.get(kind)?.promise === task) pendingFull.delete(kind);});
      pendingFull.set(kind, {session, epoch, generation, promise: task});
      return task;
    }));
    if (!kinds.every(isCurrent)) throw new Error(t('errors.api.resourceChanged'));
  }

  /**
   * Loads the direct-detail projection separately from storage. A failed or slow
   * warehouse request never delays the first render of the bottling itself.
   * @param {string} id Selected bottling ID.
   * @param {() => boolean} active Guard against stale route/session responses.
   * @param {Promise<*>} ready Page module and version initialization.
   * @param {AbortSignal} signal Cancels projections for a superseded route.
   * @return {Promise<void>} Completion of the primary detail render.
   */
  async function refreshDetail(id, active, ready, signal) {
    const affected = new Set();
    const changed = takeMutationUpdates(affected);
    // Keep an independently current snapshot or a validated delta. Never mark
    // a warehouse delta current if its collection-derived projection is stale.
    if (state.collection && !isCurrent('collection')) state.collection = takeUpdatedResource('collection', changed);
    if (state.warehouse && !isCurrent('warehouse')) state.warehouse = affected.has('collection') || (published.get('warehouse') ?? -1) < resourceDomainRevision('collection') ? null : takeUpdatedResource('warehouse', changed);
    for (const kind of ['collection', 'warehouse']) {
      if (state[kind]) published.set(kind, resourceDomainRevision(kind));
      else published.delete(kind);
    }
    if (state.warehouse) published.set('warehouseLayout', resourceDomainRevision('warehouseLayout'));
    else published.delete('warehouseLayout');
    const endpoint = `/api/bottlings/${encodeURIComponent(id)}`;
    const storage = request(`${endpoint}/storage`, {signal}).then(value => ({value, error: false}), () => ({value: null, error: true}));
    let resource;
    try {
      [resource] = await Promise.all([request(endpoint, {signal}), ready]);
    } catch (error) {
      if (active() && error.status === 404) {await navigate('home', null, {replace: true}); return;}
      throw error;
    }
    if (!active()) return;
    if (!serverSnapshotCurrent(resource)) resource = await request(endpoint, {signal});
    if (!active()) return;
    if (!serverSnapshotCurrent(resource)) throw new Error(t('errors.api.resourceChanged'));
    state.detailResource = resource;
    published.set('detailResource', resourceDomainRevision('detailResource'));
    published.set('detailStorage', resourceDomainRevision('detailStorage'));
    state.detailStorage = null;
    state.detailStorageStatus = 'loading';
    renderPage();
    void storage.then(result => {
      if (!active()) return;
      // A newer collection or warehouse observation makes the delayed location
      // result unsafe. Keep the primary detail visible, and offer its existing retry.
      const valid = !result.error && serverSnapshotCurrent(result.value) && serverSnapshotCurrent(state.detailResource);
      state.detailStorage = valid ? result.value : null;
      state.detailStorageStatus = valid ? 'ready' : 'error';
      if (!valid) published.delete('detailStorage');
      if (isPageVisible()) renderPage();
    });
  }

  /**
   * Refreshes the current resource scope after authorization or a mutation.
   * @param {string=} scope Mutation domain: all, collection or warehouse.
   * @return {Promise<void>} Completion of the primary page refresh.
   */
  async function refresh(scope = 'all') {
    authorized = !state.auth?.user?.mustChangePassword && (!state.auth.required || Boolean(state.auth.user));
    if (!isAuthorized()) return;
    const session = state.auth;
    const key = routeKey(state);
    const generation = ++sequence;
    routeRead?.abort();
    routeRead = new AbortController();
    const {signal} = routeRead;
    const epoch = resourceRevision();
    /**
     * Prevents a superseded refresh from rendering another route.
     * @return {boolean} True only for the current route, session and refresh generation.
     */
    const active = () => isAuthorized() && state.auth === session && sequence === generation && resourceRevision() === epoch && routeKey(state) === key;
    const ready = Promise.all([
      loadRoute(),
      state.version ? Promise.resolve({version: state.version}) : request('/api/version').catch(() => ({version: ''})),
    ]).then(([_, meta]) => {if (active()) state.version = meta.version;});
    // Partial projections are never installed as the complete collection.
    if (scope !== 'warehouse') {
      if (state.page !== 'map') state.mapResource = null;
      if (state.page !== 'settings') state.settingsResource = null;
      if (state.page !== 'casks') state.caskResource = null;
      if (state.page !== 'detail') state.detailResource = null;
    }
    if (state.page === 'detail') {
      try {await refreshDetail(state.selected, active, ready, signal);}
      catch (error) {if (active()) throw error;}
      return;
    }
    const required = new Set(routeResources(state));
    // Preserve the resources used by already open forms and nested dialogs.
    if (state.modal) {
      if (state.collection) required.add('collection');
      if (state.warehouse) required.add('warehouse');
    }
    const resources = {collection: state.collection, warehouse: state.warehouse};
    const reusable = new Set();
    if (isCurrent('collection')) reusable.add('collection');
    if (state.warehouse && published.get('warehouseLayout') === resourceDomainRevision('warehouseLayout') && serverSnapshotCurrent(state.warehouse, true)) reusable.add('warehouse');
    const projections = [...required].filter(kind => Object.hasOwn(projectionEndpoints, kind));
    const loaded = await Promise.allSettled([
      loadResources(resources, requestCachedJson, scope, [...required], reusable),
      ready,
      ...projections.map(kind => request(projectionEndpoints[kind], {signal})),
    ]);
    if (!active()) return;
    // Keep successfully loaded resources on partial HTTP failure, as before.
    // Retry contradictory versions before publishing a successful route, never
    // publish intermediate results while a superseding route can take over.
    const failed = loaded.find(result => result.status === 'rejected');
    if (!failed && state.page === 'tasting-flight' && flightNeedsWarehouse(state, resources.collection)) {
      required.add('warehouse');
      if (!resources.warehouse) resources.warehouse = await requestCachedJson('/api/warehouse');
      if (!active()) return;
    }
    for (const [index, kind] of projections.entries()) {
      const result = loaded[index + 2];
      resources[kind] = result.status === 'fulfilled' ? result.value : null;
    }
    if (!failed) {
      for (const kind of required) {
        if (!resources[kind] || serverSnapshotCurrent(resources[kind])) continue;
        resources[kind] = projectionEndpoints[kind] ? await request(projectionEndpoints[kind], {signal}) : await requestCachedJson(`/api/${kind}`);
        if (!active()) return;
      }
      if (![...required].every(kind => resources[kind] && serverSnapshotCurrent(resources[kind]))) throw new Error(t('errors.api.resourceChanged'));
    }
    state.collection = resources.collection;
    state.warehouse = resources.warehouse;
    state.detailResource = null;
    state.detailStorage = null;
    state.detailStorageStatus = 'idle';
    for (const kind of projections) state[kind] = resources[kind];
    for (const kind of ['collection', 'warehouse']) {
      if (loaded[0].status === 'fulfilled' && state[kind]) published.set(kind, resourceDomainRevision(kind));
      else published.delete(kind);
    }
    if (loaded[0].status === 'fulfilled' && state.warehouse) published.set('warehouseLayout', resourceDomainRevision('warehouseLayout'));
    else published.delete('warehouseLayout');
    for (const kind of projections) {
      if (state[kind]) published.set(kind, resourceDomainRevision(kind));
      else published.delete(kind);
    }
    published.delete('detailResource');
    published.delete('detailStorage');
    for (const result of loaded) if (result.status === 'rejected') throw result.reason;
    if (active()) renderPage(true);
  }

  return {isAuthorized, suspendView, resumeView, supersedeRoute, reset, hasRouteData, ensureFullResources, refresh};
}
