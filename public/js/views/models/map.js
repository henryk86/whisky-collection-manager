import {bottlingDistilleryIds} from '../../../../shared/collection-selectors.js';
import {distillationYearsOf, hasBottlingDetail} from '../../../../shared/bottling-properties.js';
import {buildDistilleryMap} from '../../domain/distillery-map.js';
import {matchingBottlingSites} from '../../domain/bottling-map-focus.js';
import {mapBottlingFacts} from '../../domain/map-bottling-meta.js';
import {displayPhotoPath} from '../../../../shared/photo-images.js';
import {displayedTastingRating} from '../../../../shared/tasting-records.js';
import {t, formatNumber} from '../../i18n/index.js';

/**
 * Prepares the selected map site and its paginated bottlings.
 * @param {!Array<!Object>} sites Available distillery sites.
 * @param {string} selectedId Selected site identifier.
 * @param {string} search Bottling search text.
 * @param {number} page Requested page.
 * @param {number} pageLimit Maximum visible entries.
 * @return {!Object} Selected site and filtered entries.
 */
export function createMapSidebarViewModel(sites, selectedId, search, page,
  pageLimit) {
  const selected = sites.find(site => site.id === selectedId) || null;
  const query = search.toLocaleLowerCase('de');
  const filtered = selected ? [...selected.bottlings.map(entry => ({...entry, type: 'bottling'})), ...(selected.caskPositions || []).map(entry => ({...entry, type: 'cask'}))].filter(entry => entry.name.toLocaleLowerCase('de').includes(query))
    .sort((a, b) => (a.baseName ?? a.name).localeCompare(b.baseName ?? b.name, 'de') ||
      (a.subtitle ?? '').localeCompare(b.subtitle ?? '', 'de') ||
      String(a.id ?? '').localeCompare(String(b.id ?? ''), 'de')) : [];
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageLimit));
  const currentPage = Math.max(1, Math.min(page, totalPages));
  const subset = filtered.slice((currentPage - 1) * pageLimit, currentPage * pageLimit);
  return {selected, filtered, totalPages, currentPage, subset, entries: subset.map(entry => ({entry, facts: entry.type === 'cask' ? '' : mapBottlingFacts(entry)}))};
}

/**
 * Prepares missing-location results without modifying or reordering the input.
 * @param {!Array<!Object>} missing Sites without coordinates.
 * @param {string} search Current filter.
 * @return {!Object} Limited result rows and remaining count.
 */
export function createMapMissingModel(missing, search) {
  const matches = missing.filter(site => site.name.toLocaleLowerCase('de').includes(search.toLocaleLowerCase('de')));
  return {items: matches.slice(0, 18), more: Math.max(0, matches.length - 18)};
}

/**
 * Resolves current map sites and the selected site after collection updates.
 * @param {!Object} state Collection and current navigation route.
 * @param {boolean} showAllDistilleries Whether sites without stock are included.
 * @param {?string} selectedId Current selected site.
 * @param {?string} priorFocusId Previously focused bottling.
 * @return {!Object} Updated map dataset, selection and focus.
 */
export function createMapDataModel(state, showAllDistilleries, selectedId, priorFocusId) {
  const resource = state.mapResource || state.collection;
  const {located: sites, missing} = buildDistilleryMap(resource, {includeAllDistilleries: showAllDistilleries});
  const relatedKind = state.mapFocusType === 'cask' ? 'cask' : 'bottling';
  const relatedBottling = relatedKind === 'bottling' && state.selected ? resource.bottlings.find(entry => entry.id === state.selected) || null : null;
  const relatedCask = relatedKind === 'cask' && state.selected ? (resource.caskParticipations || []).find(entry => entry.id === state.selected) || null : null;
  const relatedSites = relatedBottling ? matchingBottlingSites(relatedBottling, sites, missing) : relatedCask ?
    [...sites, ...missing].filter(site => relatedCask.positions.some(position => position.distilleryId === site.id)) : [];
  const firstRelated = relatedSites.find(site => site.location)?.id || null;
  if (priorFocusId !== (state.selected ? relatedKind + ':' + state.selected : null)) selectedId = firstRelated;
  if (!sites.some(site => site.id === selectedId)) selectedId = relatedBottling || relatedCask ? firstRelated : (sites.find(site => site.bottleCount > 0)?.id || sites[0]?.id || null);
  // The summary describes stock assigned to mapped distilleries, not the
  // entire collection. Count each bottling and cask position only once even
  // when a blend appears at several mapped sites. Marker counts still show
  // every associated contributor independently. Unknown-yield cask
  // positions still use one visual marker unit, but that placeholder is
  // not a known outstanding bottle and must not inflate the summary.
  const mappedBottlings = new Map();
  const mappedCaskPositions = new Map();
  for (const site of sites) {
    for (const bottling of site.bottlings) {
      if (!mappedBottlings.has(bottling.id)) mappedBottlings.set(bottling.id, bottling.bottleCount);
    }
    for (const position of site.caskPositions) {
      const key = `${position.contractId}:${position.id}`;
      if (!mappedCaskPositions.has(key)) mappedCaskPositions.set(key, position.expected == null ? 0 : position.bottleCount);
    }
  }
  const bottleTotal = [...mappedBottlings.values(), ...mappedCaskPositions.values()]
    .reduce((sum, count) => sum + count, 0);
  return {sites, missing, relatedBottling: relatedBottling || relatedCask, relatedKind, relatedSites, selectedId, priorFocusId: state.selected ? relatedKind + ':' + state.selected : null, bottleTotal};
}

/**
 * Prepares a release-level preview. Only the representative image is taken from
 * physical inventory; no individual bottle's status or location is inferred.
 * @param {!Object} resource Isolated bottling detail resource from the API.
 * @return {{name: string, photoPath: string, fields: Array<Array<string>>}} Localized preview facts and effective cover path.
 */
export function createMapBottlingPreviewModel(resource) {
  const {bottling, distilleries} = resource;
  const bottles = bottling.bottles || [];
  const count = bottles.length;
  const names = bottlingDistilleryIds(bottling).map(id => distilleries.find(entry => entry.id === id)?.name).filter(Boolean).join(', ');
  const rating = displayedTastingRating(bottling);
  const fields = [
    ['home.inventory.stock', `${formatNumber(count)} ${t(count === 1 ? 'forms.bottle.title' : 'forms.bottle.plural')}`],
    ['forms.bottling.participatingDistilleries', names],
    ['forms.bottling.ageYears', bottling.ageYears == null ? null : t('home.facts.years', {count: bottling.ageYears})],
    ['forms.bottling.abv', bottling.abv == null ? null : `${formatNumber(bottling.abv)} % Vol.`],
    ['forms.bottling.distillationYears', distillationYearsOf(bottling).join(', ')],
    ['forms.bottling.bottlingYear', bottling.bottlingYear],
    ['forms.bottling.releaseYear', bottling.releaseYear],
    ['forms.bottling.caskType', bottling.caskType],
    ['forms.bottling.bottler', bottling.bottler],
    ['forms.bottling.nominalVolume', bottling.volumeMl == null ? null : `${formatNumber(bottling.volumeMl)} ml`],
    ['forms.bottle.rating', rating == null ? null : formatNumber(rating)],
  ];
  return {
    name: bottling.fullName ?? [bottling.name, bottling.subtitle?.trim()].filter(Boolean).join(' · '),
    photoPath: displayPhotoPath(bottles.flatMap(bottle => bottle.photos || [])[0]),
    fields: fields.filter(([, value]) => hasBottlingDetail(value)).map(([key, value]) => [t(key), String(value)]),
  };
}
