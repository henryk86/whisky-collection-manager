import {CASK_PHASES} from '../domain/cask-classification.js';
import {t} from '../i18n/index.js';
import {composeMarkup} from '../ui/render-plan.js';
import {chevronDownIcon} from '../ui/action-icons.js';
import {loadTemplates} from '../ui/templates.js';
import {createRankBarViewModel} from './models/analytics.js';
import {empty, number} from './analytics-components.js';

const renderTemplate = await loadTemplates('analytics/analytics.html');
const PREFIX = 'flightPlan.caskAge.';

/**
 * Renders one standard analytics bar with a localized category and exact count.
 * @param {string} label Localized label.
 * @param {number} count Unique release count.
 * @param {number} width Bar width as a percentage of the chart reference.
 * @return {!import('../ui/render-plan.js').RenderPlan} Ranked bar.
 */
function caskBar(label, count, width) {
  return renderTemplate('analyticsBarRow', {
    opener: renderTemplate('analyticsBarLabel', {label}),
    toFixed: width.toFixed(2),
    title: number(count),
  });
}

/**
 * Renders a phase-aware chart of groups and their independent feature dimensions.
 * @param {!Array<import('../domain/analytics-casks.js').CaskGroupCount>} rows Classified group counts.
 * @param {number} bottlingCount Number of filtered bottlings before phase selection.
 * @param {string=} phase Current phase selection.
 * @return {!import('../ui/render-plan.js').RenderPlan} Accessible disclosure chart.
 */
export function caskChart(rows, bottlingCount, phase = 'any') {
  const selected = CASK_PHASES.includes(phase) ? phase : 'any';
  const segments = composeMarkup(CASK_PHASES.map(value => renderTemplate('analyticsCaskPhase', {
    phase: value,
    pressed: String(value === selected),
    label: t(`analytics.casks.phase.${value}`),
  })));
  const {data} = createRankBarViewModel(rows, 'count', rows.length);
  const groups = composeMarkup(data.map(({row, width}) => {
    const label = t(`${PREFIX}group.${row.name}`);
    const dimensions = Object.entries(row.dimensions);
    if (!dimensions.length) return caskBar(label, row.count, width);
    const details = composeMarkup(dimensions.map(([dimension, counts]) => {
      const bars = composeMarkup(counts.map(({name, count}) => caskBar(
        name === 'unspecified' ? t('analytics.casks.unspecified') : t(`${PREFIX}subtype.${name}`),
        count, count / row.count * 100)));
      return renderTemplate('analyticsCaskDimension', {
        label: t(`${PREFIX}dimension.${dimension}`),
        bars,
      });
    }));
    return renderTemplate('analyticsCaskGroup', {
      group: row.name,
      label,
      chevron: chevronDownIcon('analytics-cask-chevron'),
      width: width.toFixed(2),
      count: number(row.count),
      details,
    });
  }));
  return renderTemplate('analyticsCaskChart', {
    segments,
    sample: t('analytics.casks.sample', {count: number(bottlingCount)}),
    chart: rows.length ? renderTemplate('analyticsBars', {data: groups, analyticsNote: ''}) : empty(),
    phaseNote: selected === 'maturation' ? t('analytics.casks.maturationNote') : '',
  });
}
