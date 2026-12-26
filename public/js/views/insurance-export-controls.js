import {downloadIcon, minusIcon, plusIcon} from '../ui/action-icons.js';
import {t} from '../i18n/index.js';
import {actionButton, exportActionGroup} from '../ui/buttons.js';
import {composeMarkup} from '../ui/render-plan.js';
import {actionToolbar} from '../ui/content.js';
import {backgroundOperationAttributes} from '../ui/notifications.js';
import {loadTemplates} from '../ui/templates.js';
import {countInsuranceStock} from '../../../shared/bottle-status.js';

const renderTemplate = await loadTemplates('analytics/insurance.html');

/**
 * Renders a shared opened-bottle scope control in insurance and finance with
 * the same action label, icon, size and pressed-state meaning. As for samples,
 * label and icon name the next action; `aria-pressed` reports the current scope.
 * @param {boolean} includeOpen Whether opened bottles are included.
 * @param {string=} action Delegated action of the owning section.
 * @return {!import('../ui/render-plan.js').RenderPlan} Scope toggle button.
 */
export function openedBottleScope(includeOpen, action = 'insurance-open') {
  return actionButton({
    icon: includeOpen ? minusIcon : plusIcon,
    label: t(includeOpen ? 'insurance.excludeOpen' : 'insurance.includeOpen'),
    action,
    attributes: {'aria-pressed': String(includeOpen)},
  });
}

/**
 * Renders the shared sample-scope switch for both insurance entry points.
 * @param {boolean} includeSamples Whether nonempty samples belong to the report.
 * @param {boolean=} includeOpen Include opened physical bottles.
 * @return {!import('../ui/render-plan.js').RenderPlan} Scope description and action.
 */
export function insuranceScope(includeSamples, includeOpen = true) {
  return renderTemplate('scope', {button: composeMarkup([
    actionButton({icon: includeSamples ? minusIcon : plusIcon, label: t(includeSamples ? 'insurance.excludeSamples' : 'insurance.includeSamples'), action: 'insurance-samples', attributes: {'aria-pressed': String(includeSamples)}}),
    openedBottleScope(includeOpen),
  ])});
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
  const count = state.insuranceIncludeSamples ? counts.all : counts.standard;
  const closedCount = state.insuranceIncludeSamples ? counts.allClosed : counts.standardClosed;
  return composeMarkup(insuranceScope(Boolean(state.insuranceIncludeSamples), state.insuranceIncludeOpen !== false),
    insuranceExportActions(state.insuranceIncludeOpen === false ? closedCount ?? count : count, 'settings-insurance-export-formats'));
}
