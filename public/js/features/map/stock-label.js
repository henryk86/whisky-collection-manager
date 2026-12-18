import {t} from '../../i18n/index.js';

/**
 * Describes physical bottles and undelivered cask claims separately.
 * The combined marker number is never used as a physical bottle count.
 *
 * @param {number} total Combined map-marker count.
 * @param {number=} open Unfulfilled cask claims in that total.
 * @return {string} Localized stock description.
 */
export function mapStockLabel(total, open = 0) {
  const physical = Math.max(0, total - open);
  return [
    physical ? t('map.stock.bottles', {count: physical}) : '',
    open ? t('map.stock.claims', {count: open}) : '',
  ].filter(Boolean).join(' · ') || t('map.filters.withoutBottlesLowercase');
}
