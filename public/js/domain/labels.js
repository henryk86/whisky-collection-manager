import {BOTTLE_STATUSES, BOTTLE_STATUS_DEFINITIONS, isBottleStatus, WHISKY_TYPE_LABELS as whiskyTypeLabels} from '../../../shared/bottle-status.js';
import {t} from '../i18n/index.js';
import {categoryLabels} from '../../../shared/custom-categories.js';

/**
 * Resolves an inventory status in the active UI language.
 * @param {unknown} status Physical bottle status.
 * @param {string=} fallback Text used for unknown status; empty for optional facts.
 * @return {string} Localized status or the supplied fallback.
 */
export function bottleStatusText(status, fallback = t('features.distilleries.unknownStatus')) {
  return isBottleStatus(status) ? t(BOTTLE_STATUS_DEFINITIONS[status].key) : fallback;
}

/**
 * Provides the ordered native select options for a physical bottle status.
 * @return {Array<[string, string]>} Status IDs and localized labels.
 */
export function bottleStatusOptions() {
  return BOTTLE_STATUSES.map(status => [status, bottleStatusText(status)]);
}

export {whiskyTypeLabels};
/**
 * Resolves the stored whisky category to its display label.
 *
 * @param {*} b Release with a whisky category.
 * @param {string=} fallback Localized missing-value text (empty for optional facts).
 * @param {?Object=} settings Optional custom category definitions.
 * @return {string} Category label or the missing-value label.
 */
export const whiskyTypeName = (b, fallback = t('analytics.category.notSpecified'), settings = null) => categoryLabels(settings)[b.whiskyType] || fallback;
export {categoryLabels};
export const photoAccept = 'image/jpeg,image/png,image/webp,image/gif';
