import {downloadIcon, minusIcon, plusIcon} from '../ui/action-icons.js';
import {t} from '../i18n/index.js';
import {actionButton, exportActionGroup} from '../ui/buttons.js';
import {composeMarkup} from '../ui/render-plan.js';
import {actionToolbar} from '../ui/content.js';
import {backgroundOperationAttributes} from '../ui/notifications.js';
import {loadTemplates} from '../ui/templates.js';
import {countInsuranceStock} from '../../../shared/insurance-inventory.js';

const renderTemplate = await loadTemplates('analytics/insurance.html');

/**
 * Renders the shared sample-scope switch for both insurance entry points.
 * @param {boolean} includeSamples Whether nonempty samples belong to the report.
 * @return {!import('../ui/render-plan.js').RenderPlan} Scope description and action.
 */
export function insuranceScope(includeSamples) {
  return renderTemplate('scope', {button: actionButton({icon: includeSamples ? minusIcon : plusIcon, label: t(includeSamples ? 'insurance.excludeSamples' : 'insurance.includeSamples'), action: 'insurance-samples', attributes: {'aria-pressed': String(includeSamples)}})});
}

/**
 * Renders identical report download actions in analytics and settings.
 * @param {number} count Eligible physical bottles for the selected scope.
 * @param {string=} id Unique disclosure identity for the current entry point.
 * @return {!import('../ui/render-plan.js').RenderPlan} Shared export toolbar.
 */
export function insuranceExportActions(count, id = 'insurance-export-formats') {
  return actionToolbar(exportActionGroup({id, label: t('common.actions.export'), accessibleLabel: t('common.actions.exportNamed', {name: t('insurance.export')}), disabled: !count, actions: composeMarkup([
    actionButton({icon: downloadIcon, label: t('insurance.summaryPdf'), action: 'insurance-export', data: {format: 'summary'}, variant: 'primary', attributes: backgroundOperationAttributes('insurance-export', !count)}),
    actionButton({icon: downloadIcon, label: t('insurance.detailPdf'), action: 'insurance-export', data: {format: 'detail'}, attributes: backgroundOperationAttributes('insurance-export', !count)}),
    actionButton({icon: downloadIcon, label: t('insurance.packageZip'), action: 'insurance-export', data: {format: 'zip'}, attributes: backgroundOperationAttributes('insurance-export', !count)}),
  ])}), {className: 'analytics-insurance-export-actions'});
}

/**
 * Builds settings controls from aggregate counts, without loading inventory or warehouse details.
 * @param {!Object} state Current settings projection and insurance scope.
 * @return {import('../ui/render-plan.js').RenderPlan|string} Scope switch and report actions.
 */
export function settingsInsuranceControls(state) {
  const counts = state.settingsResource?.insuranceCounts || countInsuranceStock(state.collection);
  return composeMarkup(insuranceScope(Boolean(state.insuranceIncludeSamples)), insuranceExportActions(state.insuranceIncludeSamples ? counts.all : counts.standard, 'settings-insurance-export-formats'));
}
