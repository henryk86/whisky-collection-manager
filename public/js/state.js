import {getPageSizePreference} from './domain/page-size-preference.js';
import {getCollectionViewPreference, getCollectionModePreference}
  from './domain/collection-view-preference.js';

/**
 * UI state only. Persistent data is replaced by GET /api/collection after
 * mutations.
 *
 * @param {*} route Parsed initial navigation route, including selected records and filter state.
 * @return {!Object} Initial application UI state for the supplied route.
 */
export function createState(route) {
  const personalCollectionView = getCollectionViewPreference();
  const personalCollectionMode = getCollectionModePreference();
  return {
    collection: null,
    mapResource: null,
    settingsResource: null,
    detailResource: null,
    detailStorage: null,
    detailStorageStatus: 'idle',
    warehouse: null,
    collectionStorageRequired: false,
    warehouseRoomId: route.roomId || null,
    warehouseFurnitureId: route.furnitureId || null,
    warehouseSearch: '',
    warehouseFinderPage: 1,
    warehouseFinderPlacement: 'all',
    warehouseFindReturn: false,
    warehouseFindFocusBottleId: null,
    warehouseFindReturnBottlingId: null,
    warehouseFindReturnFlightId: null,
    warehouseSelectedFurnitureIds: [],
    warehouseHiddenFurnitureIds: [],
    warehouseUnassigned: false,
    warehousePlanMode: '3d',
    warehousePlanCorner: 'nw',
    warehousePlanZoom: 100,
    version: '',
    auth: {required: false, user: null, canManageUsers: false},
    authUsers: null,
    page: route.page,
    selected: route.selected,
    tastingId: route.tastingId || null,
    flightId: route.flightId || null,
    search: '',
    status: 'all',
    distillery: 'all',
    volumeType: 'all',
    rating: 'all',
    properties: {},
    overviewFilters: {},
    flavorCriteria: [],
    tags: [],
    tagMatch: 'all',
    tagScope: 'both',
    tagsMissing: false,
    profileMissing: false,
    profilePresent: false,
    activeSavedViewId: null,
    flightCandidateIds: null,
    completion: 'all',
    view: personalCollectionView,
    overviewMode: personalCollectionMode,
    personalCollectionView,
    personalCollectionMode,
    sort: 'name',
    pageNumber: 1,
    pageSize: getPageSizePreference(),
    analyticsFilters: route.filters || {distillery: 'all', country: 'all', status: 'all', volumeType: 'all'},
    insuranceIncludeSamples: false,
    insuranceMissing: 'all',
    analyticsPeriod: 'month',
    analyticsCaskPhase: 'any',
    analyticsStartDate: '',
    analyticsEndDate: '',
    distillerySearch: '',
    modal: null,
    backupUnlocked: false,
    backupManualPhase: '',
    backupDashboard: null,
    backupError: '',
    scanner: null,
    scanReturn: null,
    highlightBottleId: null,
  };
}
