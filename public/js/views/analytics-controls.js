import {bottleStatusOptions} from '../domain/labels.js';
import {resetIcon} from '../ui/action-icons.js';
import {composeMarkup} from '../ui/render-plan.js';
import {actionButton} from '../ui/buttons.js';
import {t} from '../i18n/index.js';
import {readAnalyticsDate} from '../domain/analytics-period.js';
import {loadTemplates} from '../ui/templates.js';
import {countryName} from './analytics-components.js';
import {analyticsCountryId} from '../domain/countries.js';

const renderTemplate = await loadTemplates('analytics/analytics.html');

/**
 * Prepares reporting date boundary input.
 *
 * @param {string} boundary Date-range endpoint, either start or end.
 * @param {*} value Value to process.
 * @return {!import('../ui/render-plan.js').RenderPlan} Reporting date boundary input.
 */
function dateBoundary(boundary, value) {
  const caption = boundary === 'start' ? t("analytics.filters.from") : t("analytics.filters.until");
  return renderTemplate('analyticsDateBoundary', {
    caption: caption,
    boundary: boundary,
    analyticsBoundary: boundary,
    dateAccessibleName: t("analytics.filters.dateAccessibleName", {label: caption}),
    readAnalyticsDate: readAnalyticsDate(value),
  });
}

/**
 * Prepares reporting period and date-range controls.
 *
 * @param {*} state Current application state.
 * @return {!import('../ui/render-plan.js').RenderPlan} Reporting period and date-range controls.
 */
export function periodControls(state) {
  const selected = state.analyticsPeriod || 'month';
  return renderTemplate('analyticsPeriod', {
    monthAttributes: selected === 'month' ? {"selected": true} : {},
    yearAttributes: selected === 'year' ? {"selected": true} : {},
    dateBoundary: dateBoundary('start', state.analyticsStartDate || ''),
    endDateControl: dateBoundary('end', state.analyticsEndDate || ''),
  });
}

/**
 * Organizes controls for analytics.
 *
 * @param {!Object} state Current application state.
 * @param {!Object} options Optional configuration for the operation.
 * @return {!import('../ui/render-plan.js').RenderPlan} Collection analysis filters and reset controls.
 */
export function filterControls(state, options) {
  const filters = state.analyticsFilters || {};
  /**
   * Prepares labeled analytics filter select.
   *
   * @param {*} name Environment variable or setting name.
   * @param {*} caption Localized caption used as the accessible name of the filter control.
   * @param {*} options Options controlling the operation.
   * @param {*} selected Currently selected item or identifier.
   * @return {!import('../ui/render-plan.js').RenderPlan} Labeled analytics filter select.
   */
  const select = (name, caption, options, selected) =>
    renderTemplate('select', {
      name: name,
      ariaLabel: String(caption ?? ''),
      options: composeMarkup(options.map(([value, label]) => renderTemplate(
        'selectOption',
        {
          value: String(value ?? ''),
          selectedAttributes: value === selected ? {"selected": true} : {},
          label: String(label ?? ''),
        }
      ))),
    });
  return renderTemplate('analyticsFilters', {
    select: select(
      'distillery',
      t('analytics.filters.distillery'),
      [
        ['all', t('home.filters.allDistilleries')],
        ...options.distilleries.map(d => [d.id, d.name]),
      ],
      filters.distillery || 'all'
    ),
    countryFilter: select(
      'country',
      t('analytics.filters.country'),
      [
        ['all', t('analytics.filters.allCountries')],
        ...options.countries.map(c => [c, countryName(c)]).sort((a, b) => a[1].localeCompare(b[1])),
      ],
      analyticsCountryId(filters.country)
    ),
    volumeFilter: select(
      'volumeType',
      t('analytics.filters.bottleType'),
      [
        ['all', t('home.filters.allBottleTypes')],
        ['standard', t('home.inventory.standardBottles')],
        ['sample', t('analytics.inventory.samples')],
      ],
      filters.volumeType || 'all'
    ),
    statusFilter: select(
      'status',
      t('forms.bottle.status'),
      [
        ['all', t('home.filters.allStatuses')],
        ...bottleStatusOptions(),
      ],
      filters.status || 'all'
    ),
    analyticsResetButton: actionButton({
      icon: resetIcon,
      label: t("analytics.filters.reset"),
      action: 'analytics-reset',
    }),
  });
}
