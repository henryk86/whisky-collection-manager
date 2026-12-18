import {actionButton} from '../ui/buttons.js';
import {tagList} from '../ui/tags.js';
import {entryTags} from '../../../shared/collection-tags.js';
import {BOTTLING_PROPERTIES, hasBottlingDetail} from '../../../shared/bottling-properties.js';
import {composeMarkup} from '../ui/render-plan.js';
import {t, formatNumber} from '../i18n/index.js';
import {chevronLeftIcon, chevronRightIcon, chevronsLeftIcon, chevronsRightIcon, bottlingCharacteristicIcons} from '../ui/action-icons.js';
import {inventoryCountGroups} from '../domain/inventory-counts.js';
import {visiblePages, PAGE_SIZE_OPTIONS} from '../domain/pagination.js';
import {glencairnRatingSymbol} from '../ui/glencairn-icon.js';
import {loadTemplates} from '../ui/templates.js';
import {displayImageUrl, formatDate, formatMoney} from '../ui/format.js';

const renderTemplate = await loadTemplates('collection/home.html');

export {statusText} from './models/home.js';
import {statusText, createCollectionRatingModel} from './models/home.js';

/**
 * The count labels represent mutually exclusive bottle types. Sample bottles
 * are not displayed again in the Standardflaschen count.
 *
 * @param {*} physicalBottles Inventory bottles.
 * @return {import('../ui/render-plan.js').RenderPlan|string} Inventory badges.
 */
export function inventoryBadges(physicalBottles) {
  return composeMarkup(inventoryCountGroups(physicalBottles).map(group => renderTemplate('badge', {
    type: group.type === 'sample' ? ' sample' : '',
    status: group.status === 'open' ? ' open' : '',
    t: t(group.labelKey, {count: group.count}),
  })));
}

/**
 * Only supplied details are shown on cards and in the overview table.
 *
 * @param {*} value Input.
 * @param {string=} suffix Optional unit.
 * @return {string} Formatted field.
 */
export function overviewField(value, suffix = '') {
  return hasBottlingDetail(value) ? `${String(value ?? '')}${suffix}` : '';
}

/**
 * Collects the available age and alcohol-strength facts for a bottling card.
 *
 * @param {*} bottling Bottling.
 * @return {!Array<*>} Bottling facts.
 */
export function overviewFacts(bottling) {
  return [
    hasBottlingDetail(bottling.ageYears) ? t('home.facts.years', {count: bottling.ageYears}) : '',
    hasBottlingDetail(bottling.abv) ? `${formatNumber(Number(bottling.abv))} % Vol.` : '',
  ].filter(Boolean);
}

/**
 * Shares the native lazy thumbnail and missing-photo illustration between
 * collection cards and table rows. The caller has already selected the
 * effective bottle/cover derivative, so no additional resource lookup is needed.
 * @param {string|null|undefined} photo Cover path.
 * @param {string} name Accessible name.
 * @return {import('../ui/render-plan.js').RenderPlan} Photo preview.
 */
export function collectionPhoto(photo, name) {
  return photo ? renderTemplate('img', {
    imageUrl: displayImageUrl(photo, 'thumb'),
    bottleAlt: t('home.image.bottleAlt', {name}),
  }) : renderTemplate('imagePlaceholder');
}

/**
 * Render a single table cell. The same field definitions power both table
 * modes.
 *
 * @param {string} columnId Column ID.
 * @param {!Object} model Inventory row.
 * @return {!Object} Table cell.
 */
export function collectionTableCell(columnId, model) {
  const {bottling, bottle, displayedBottles, origin, score, price, updated, tasted} = model;
  /** @type {import('../ui/render-plan.js').RenderPlan|string} */
  let value = '';
  switch (columnId) {
    case 'tags': value = tagList(entryTags(bottling, bottle)); break;
    case 'name': value = renderTemplate('strong', {name: bottling.fullName ?? bottling.name, }); break;
    case 'inventory': value = bottle?.inventoryNumber ? `#${String(bottle.inventoryNumber ?? '')}` : t('imports.bottles.noInventoryNumber'); break;
    case 'distillery': value = String(origin ?? ''); break;
    case 'age': value = overviewField(bottling.ageYears); break;
    case 'abv': value = hasBottlingDetail(bottling.abv) ? `${formatNumber(Number(bottling.abv))} %` : ''; break;
    case 'characteristics': {
      const confirmed = new Map(model.characteristics.map(({key, label}) => [key, label]));
      value = renderTemplate('tableCharacteristics', {
        slots: composeMarkup(BOTTLING_PROPERTIES.map(key => renderTemplate('tableCharacteristicSlot', {
          icon: confirmed.has(key) ? renderTemplate('cardCharacteristic', {
            key, label: confirmed.get(key), icon: bottlingCharacteristicIcons[key],
          }) : '',
        }))),
      });
      break;
    }
    case 'year': value = overviewField(bottling.releaseYear); break;
    case 'stock': value = renderTemplate('inventoryBadges', {inventoryBadges: inventoryBadges(displayedBottles), }); break;
    case 'editing': value = bottling.completionStatus === 'complete' ? t('detail.status.complete') : t('detail.status.incomplete'); break;
    case 'rating': {
      value = score == null ? '–' :
        t(
          'home.table.scoreValue',
          {
            score: formatNumber(Number(score), {maximumFractionDigits: 2}),
          }
        );
      break;
    }
    case 'status': value = bottle ?
      renderTemplate('badge2', {
        status: bottle.status || '',
        statusText: statusText(bottle.status),
      }) : ''; break;
    case 'type': value = bottle ? t(bottle.volumeType === 'sample' ? 'imports.bottles.sample' : 'imports.bottles.standard') : ''; break;
    case 'size': value = bottle?.volumeMl != null ? `${formatNumber(bottle.volumeMl)} ml` : ''; break;
    case 'price': {
      value = price ? formatMoney(price.value, price.currency) : '–';
      break;
    }
    case 'caskType': return renderTemplate('caskTableCell', {value: overviewField(bottling.caskType)});
    case 'updated':
    case 'tasted': {
      const date = columnId === 'updated' ? updated : tasted;
      value = date && Number.isFinite(new Date(date).getTime()) ?
        formatDate(date) : '–';
      break;
    }
    case 'purchaseDate':
    case 'openedAt':
    case 'emptiedAt': value = bottle?.[columnId] ? formatDate(bottle[columnId]) : ''; break;
    case 'limitedEditionCount': value = hasBottlingDetail(bottling.limitedEditionCount) ? formatNumber(Number(bottling.limitedEditionCount)) : ''; break;
    default: value = overviewField(model.extraFields?.[columnId]);
  }
  return renderTemplate('td', {value: value, });
}

/**
 * Compact, non-interactive rating shown inside the photo frame.
 *
 * @param {!Object} bottling Bottling.
 * @param {null=} photoId Identifier.
 * @return {import('../ui/render-plan.js').RenderPlan|string} Rating.
 */
export function collectionCardRating(bottling, photoId = null) {
  const model = createCollectionRatingModel(bottling);
  if (!model) return '';
  const {score: safe, fills} = model;
  const unique = String(photoId || bottling.id || 'bottling').replace(/[^a-zA-Z0-9_-]/g, '-');
  const glasses = composeMarkup(fills.map((fill, i) => glencairnRatingSymbol({fill, id: `overview-rating-${unique}-${i}`})));
  return renderTemplate('collectionCardRating', {
    ratingScore: t('home.filters.ratingScore', {score: formatNumber(safe), }),
    title: t('home.filters.ratingScore', {score: formatNumber(safe), }),
    glasses: glasses,
  });
}

/**
 * Render only the necessary page controls; page content is loaded from local
 * JSON.
 *
 * @param {!Object} options Page state.
 * @param {*} selectedSize Page size.
 * @param {string=} mode Collection mode.
 * @return {!import('../ui/render-plan.js').RenderPlan} Pagination.
 */
export function pagerHtml({page, pageCount, total, from, to}, selectedSize,
  mode = 'bottlings') {
  const label = mode === 'bottles' ? t("forms.bottle.plural") : t("analytics.inventory.bottlings");
  const pageSizeLabel = mode === 'bottles' ? t("home.pagination.bottlesPerPage") : t("home.pagination.bottlingsPerPage");
  /**
   * Prepares pagination button with target page and disabled state.
   *
   * @param {*} target Target.
   * @param {*} label Label.
   * @param {*} title Title.
   * @param {boolean=} disabled Disable at boundary.
   * @return {!import('../ui/render-plan.js').RenderPlan} Page button.
   */
  const button = (target, label, title, disabled = false) =>
    actionButton({size: 'small', className: 'pagination-button', ariaLabel: title, icon: label, iconOnly: true, data: {'page-to': target}, disabled: disabled});
  const pages = composeMarkup(visiblePages(page, pageCount).map(number =>
    number === '…'
      ? renderTemplate('paginationEllipsis')
      : actionButton({size: 'small', className: 'pagination-button' + String(number === page ? ' current' : ''), ariaLabel: t("home.pagination.pageLabel", {page: number}), trustedContent: formatNumber(Number(number)), data: {'page-to': number}, attributes: {...(number === page ? {"aria-current": "page"} : {})}})));
  return renderTemplate('collectionPagination', {
    rangeSummary: t("home.pagination.rangeSummary", {from: formatNumber(from), to: formatNumber(to), total, label}),
    button: button(1, chevronsLeftIcon, t('home.pagination.first'), page === 1),
    previousPageButton: button(Math.max(1, page - 1), chevronLeftIcon, t('home.pagination.previous'), page === 1),
    pages: pages,
    nextPageButton: button(Math.min(pageCount, page + 1), chevronRightIcon, t('home.pagination.next'), page === pageCount),
    lastPageButton: button(pageCount, chevronsRightIcon, t('home.pagination.last'), page === pageCount),
    pageSizeLabel: pageSizeLabel,
    ariaLabel: pageSizeLabel,
    pageSizeChoices: composeMarkup(PAGE_SIZE_OPTIONS.map(option =>
      renderTemplate(
        'pagerHtmlOption',
        {
          option: option,
          selectedAttributes: option === selectedSize ? {"selected": true} : {},
          pageSizeLabel: option,
        }
      ))),
  });
}
