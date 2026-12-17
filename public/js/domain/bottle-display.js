import {formatDate as displayDate, formatMoney} from '../ui/format.js';
import {t} from '../i18n/index.js';
/**
 * Presentation of bottle metadata. Separators exist only between present
 * values.
 *
 * @param {!Object} bottle Physical bottle record being processed.
 * @param {Function=} formatDate Formats the purchase date for the metadata line; defaults to the active locale.
 * @return {string} Available purchase date, purchase price and other physical-bottle metadata joined for display.
 */
export function bottleMeta(bottle, formatDate = displayDate) {
  return [
    bottle.purchaseDate ? `${t('detail.meta.purchaseLabel')}: ${formatDate(bottle.purchaseDate)}` : null,
    bottle.purchasePrice != null && bottle.purchasePrice !== '' ?
      formatMoney(Number(bottle.purchasePrice), bottle.currency || 'EUR') : null,
  ].filter(Boolean).join(' · ');
}
