import {eyeIcon, chevronLeftIcon, chevronRightIcon} from '../ui/action-icons.js';
import {paginate} from '../domain/pagination.js';
import {insuranceInventory, evidenceKeys} from '../domain/insurance.js';
import {t} from '../i18n/index.js';
import {composeMarkup} from '../ui/render-plan.js';
import {actionButton} from '../ui/buttons.js';
import {paginationControls} from '../ui/pagination-controls.js';
import {actionToolbar} from '../ui/content.js';
import {insuranceScope, insuranceExportActions} from './insurance-export-controls.js';
import {loadTemplates} from '../ui/templates.js';
import {metric, metricGrid, panel, detailsTable, bottlingLink, money, number} from './analytics-components.js';

const renderTemplate = await loadTemplates('analytics/insurance.html');

/**
 * Renders the insurance checklist and export controls independently of the analytics filters.
 * @param {!Object} state Current collection, warehouse and insurance view settings.
 * @return {import('../ui/render-plan.js').RenderPlan|string} Insurance analysis panel.
 */
export function insuranceSection(state) {
  const data = insuranceInventory(state.collection, state.warehouse, state.insuranceIncludeSamples, state.insuranceIncludeOpen !== false);
  const count = data.rows.length;
  const missing = state.insuranceMissing || 'all';
  const outstanding = data.rows.filter(row => missing === 'all' ? !row.complete : !row.checks[missing]);
  const missingPage = paginate(outstanding, state.insurancePage);
  const coverage = count ? `${number(data.complete / count * 100)} %` : '–';
  return composeMarkup(
    insuranceScope(Boolean(state.insuranceIncludeSamples), state.insuranceIncludeOpen !== false),
    metricGrid([
      metric(t('insurance.stock'), number(count), `${t('home.status.closed')}: ${number(data.closed)} · ${t('analytics.inventory.openedStatus')}: ${number(data.open)}`),
      metric(t('insurance.value'), data.totals.map(([currency, value]) => money(value, currency)).join(' / ') || '–'),
      metric(t('insurance.complete'), coverage, `${number(data.complete)} / ${number(count)}`),
      metric(t('insurance.outstanding'), number(count - data.complete)),
    ]),
    panel(t('insurance.checklist'), renderTemplate('checks', {
      rows: composeMarkup(data.counts.map(({key, count: present}) => renderTemplate('check', {
        label: present === count ? renderTemplate('checkLabel', {label: t(evidenceKeys[key])}) : renderTemplate('checkAction', {label: t(evidenceKeys[key]), key, description: t('insurance.filterMissing', {label: t(evidenceKeys[key]), count: count - present}), pressed: String(missing === key)}),
        count: `${number(present)} / ${number(count)}`, percent: count ? present / count * 100 : 0,
      }))),
    }), t('insurance.evidenceNote')),
    panel(missing === 'all' ? t('insurance.outstanding') : `${t('insurance.outstanding')} – ${t(evidenceKeys[missing])}`, composeMarkup(
      actionToolbar(actionButton({icon: eyeIcon, label: t('insurance.showAllMissing'), action: 'insurance-missing', data: {key: 'all'}, attributes: {'aria-pressed': String(missing === 'all')}}), {className: 'analytics-insurance-filter-actions'}),
      detailsTable([t('insurance.number'), t('analytics.table.bottle'), t('insurance.outstanding')], missingPage.items.map(row => [row.bottle.inventoryNumber || '–', bottlingLink({id: row.bottlingId, bottleId: row.bottle.id, name: row.name}), Object.keys(evidenceKeys).filter(key => !row.checks[key]).map(key => t(evidenceKeys[key])).join(', ')])),
      missingPage.pageCount > 1 ? renderTemplate('insurancePager', {
        rangeSummary: t('home.pagination.rangeSummary', {from: missingPage.from, to: missingPage.to,
          total: missingPage.total, label: t('insurance.outstanding')}),
        controls: paginationControls({page: missingPage.page, pageCount: missingPage.pageCount,
          action: 'insurance-page', pageAttribute: 'page'}),
      }) : ''
    )),
    panel(t('insurance.export'), insuranceExportActions(count), t('insurance.exportNote'))
  );
}
