/** Independent data requirements for each route. */
export const projectionEndpoints = Object.freeze({mapResource: '/api/collection/map', settingsResource: '/api/collection/settings', caskResource: '/api/cask-participations'});

/**
 * Flights with a plan display physical storage locations, including a retained
 * plan after the flight starts. Flights without a plan need no warehouse.
 * @param {!Object} state Active route state.
 * @param {?Object} collection Current or freshly validated collection.
 * @return {boolean} Whether the selected flight requires storage data.
 */
export function flightNeedsWarehouse(state, collection) {
  return (collection?.tastingFlights || []).some(flight => flight.id === state.selected && (flight.phase === 'planned' || Boolean(flight.planItems?.length)));
}

/**
 * Selects independent resources needed by the active view, not its optional actions.
 * @param {!Object} state Active route state.
 * @return {string[]} Required state resource keys.
 */
export function routeResources(state) {
  switch (state.page) {
    case 'help': case 'quick-capture': return [];
    case 'casks': return ['caskResource'];
    case 'map': return ['mapResource'];
    case 'settings': return ['settingsResource'];
    case 'warehouse': return ['warehouse'];
    case 'home': return state.collectionStorageRequired ? ['collection', 'warehouse'] : ['collection'];
    case 'tasting-flight': return flightNeedsWarehouse(state, state.collection) ? ['collection', 'warehouse'] : ['collection'];
    case 'analytics': return ['insurance', 'quality'].includes(state.selected) ? ['collection', 'warehouse'] : ['collection'];
    default: return ['collection'];
  }
}

/**
 * Identifies the selected record/route for async publication guards.
 * @param {!Object} state Active route state.
 * @return {string} Route key.
 */
export function routeKey(state) {return JSON.stringify([state.page, state.selected, state.tastingId, state.flightId]);}

/**
 * Clears all private resource snapshots, including the independent storage state.
 * @param {!Object} state Application state.
 */
export function resetResourceState(state) {
  for (const kind of ['collection', 'warehouse', 'mapResource', 'settingsResource', 'caskResource', 'detailResource', 'detailStorage']) state[kind] = null;
  state.detailStorageStatus = 'idle';
}
