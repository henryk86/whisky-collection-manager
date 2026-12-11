import {arrowRightIcon, locationIcon, warehouseIcon} from '../ui/action-icons.js';
import {actionLink, actionButton} from '../ui/buttons.js';
import {composeMarkup} from '../ui/render-plan.js';
/** Compact results for locating an actual physical bottle, not bulk editing. */
import {t} from '../i18n/index.js';
import {displayImageUrl} from '../ui/format.js';
import {routeUrl} from '../navigation/routes.js';
import {loadTemplates} from '../ui/templates.js';

const renderTemplate = await loadTemplates('warehouse/warehouse-finder.html');


const statusKeys = {
  closed: 'home.status.closed',
  open: 'analytics.inventory.openedStatus',
  empty: 'home.status.empty',
};

/**
 * Prepares warehouse search results and matching-count summary.
 *
 * @param {!Object} options Optional configuration for the operation.
 * @return {!import('../ui/render-plan.js').RenderPlan} Warehouse search results and matching-count summary.
 */
export function renderWarehouseFinderResults({items, total, page, pages}) {
  const count =
    renderTemplate('warehouseFinderSummary', {
      resultSummary: String((total ? t('warehouse.find.matches', {count: total}) : t('warehouse.find.noMatches')) ?? ''),
    });
  const cards = composeMarkup(items.map(({bottle, place}) => {
    const photo = bottle.photoPath ? renderTemplate('img', {src: String(displayImageUrl(bottle.photoPath, 'thumb') ?? ''), }) : renderTemplate('img2');
    const inventory = bottle.number ? `#${String(bottle.number ?? '')} · ` : '';
    const status = statusKeys[bottle.status] ? t(statusKeys[bottle.status]) : '';
    const volume = bottle.volumeMl != null ? `${String(bottle.volumeMl ?? '')} ml` : '';
    const type = bottle.volumeType === 'sample' ? t('forms.bottle.sampleBottle') : '';
    const meta = [volume, type, status].filter(Boolean).join(' · ');
    const details = bottle.bottlingId
      ? actionLink({icon: arrowRightIcon, href: String(routeUrl('detail', bottle.bottlingId) ?? ''), action: 'open', label: t('warehouse.bottles.detailsTitle'), data: {'id': String(bottle.bottlingId ?? ''), 'bottle-id': String(bottle.id ?? '')}}) : '';
    return renderTemplate('warehouseFinderCard', {
      bottleId: String(bottle.id ?? ''),
      photo: photo,
      inventory: inventory,
      name: String(bottle.name ?? ''),
      warehouseFinderMeta: meta ? renderTemplate('warehouseFinderMeta', {meta: meta, }) : '',
      span: place ? renderTemplate('cardsSpan', {label: String(place.label ?? ''), }) : t('detail.fields.unassigned'),
      warehouseFindLocation: place ? actionButton({icon: locationIcon, action: 'warehouse-find-location', variant: 'primary', label: t('warehouse.find.showLocation'), data: {'id': String(bottle.id ?? '')}}) : '',
      details: details,
      warehouseAssignButton: actionButton({icon: warehouseIcon, action: 'warehouse-assign', label: t(place ? 'warehouse.bottles.relocate' : 'warehouse.find.assignLocation'), data: {'id': String(bottle.id ?? '')}}),
    });
  })) || renderTemplate('hint');
  const pagination = pages > 1 ?
    renderTemplate('warehouseFinderPages', {
      ariaLabel: t('warehouse.find.pagination'),
      page: t('warehouse.find.page', {page, pages}),
      warehouseFindPrevButton: actionButton({size: 'small', action: 'warehouse-find-prev', label: t('warehouse.find.previous'), disabled: page <= 1}),
      warehouseFindNextButton: actionButton({size: 'small', action: 'warehouse-find-next', label: t('warehouse.find.next'), disabled: page >= pages}),
    }) : '';
  return renderTemplate('renderWarehouseFinderResults', {
    count: count,
    cards: cards,
    pagination: pagination,
  });
}

/**
 * Prepares warehouse bottle search with assignment-status filters.
 *
 * @param {!Object} options Optional configuration for the operation.
 * @return {!import('../ui/render-plan.js').RenderPlan} Warehouse bottle search with assignment-status filters.
 */
export function renderWarehouseFinder({query, placement, results}) {
  const filters = [
    ['all', 'warehouse.find.all'],
    ['assigned', 'warehouse.find.assigned'],
    ['unassigned', 'warehouse.find.unassigned'],
  ];
  return renderTemplate('warehouseFinder', {
    value: String(query ?? ''),
    filters: composeMarkup(filters.map(([id, key]) =>
      renderTemplate('warehouseFinderFilterOption', {
        id: id,
        checkedAttributes: id === placement ? {"checked": true} : {},
        t: t(key),
      }))),
    warehouseFinderResults: renderWarehouseFinderResults(results),
  });
}
