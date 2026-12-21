/** Shared collection-style page controls for collection and secondary lists. */
import {actionButton} from './buttons.js';
import {chevronLeftIcon, chevronRightIcon, chevronsLeftIcon, chevronsRightIcon} from './action-icons.js';
import {composeMarkup} from './render-plan.js';
import {loadTemplates} from './templates.js';
import {visiblePages} from '../domain/pagination.js';
import {t, formatNumber} from '../i18n/index.js';

const renderTemplate = await loadTemplates('components/pagination-controls.html');

/**
 * Renders the same numbered, first/previous/next/last controls on all lists.
 * Actions are scoped using their existing event contracts, without page links.
 *
 * @param {{page: number, pageCount: number, action?: string, data?: Object, pageAttribute?: string}} options Pagination state and action target.
 * @return {!import('./render-plan.js').RenderPlan} The shared button sequence.
 */
export function paginationControls({page, pageCount, action, data = {}, pageAttribute = 'page-to'}) {
  /**
   * Creates a shared navigation control with its destination in data attributes.
   * @param {number} target One-based destination page, clamped by the caller.
   * @param {import('./render-plan.js').RenderContent} icon Direction icon used by the control.
   * @param {string} title Accessible localized control label.
   * @param {boolean=} disabled Whether the requested destination is unavailable.
   * @return {!import('./render-plan.js').RenderPlan} Shared icon-only action button.
   */
  const button = (target, icon, title, disabled = false) => actionButton({
    size: 'small', className: 'pagination-button', ariaLabel: title,
    icon, iconOnly: true, action, data: {...data, [pageAttribute]: target}, disabled,
  });
  const pages = composeMarkup(visiblePages(page, pageCount).map(number => number === '…'
    ? renderTemplate('paginationEllipsis')
    : actionButton({
      size: 'small', className: 'pagination-button' + (number === page ? ' current' : ''),
      ariaLabel: t('home.pagination.pageLabel', {page: number}),
      trustedContent: formatNumber(Number(number)), action,
      data: {...data, [pageAttribute]: number},
      attributes: number === page ? {'aria-current': 'page'} : {},
    })));
  return renderTemplate('paginationButtons', {
    first: button(1, chevronsLeftIcon, t('home.pagination.first'), page === 1),
    previous: button(Math.max(1, page - 1), chevronLeftIcon, t('home.pagination.previous'), page === 1),
    pages,
    next: button(Math.min(pageCount, page + 1), chevronRightIcon, t('home.pagination.next'), page === pageCount),
    last: button(pageCount, chevronsRightIcon, t('home.pagination.last'), page === pageCount),
  });
}
