import {isBottleStatus} from '../../../shared/bottle-status.js';
import {t} from '../i18n/index.js';
import {toast, startOperationStatus, reportLoadFailure} from '../ui/notifications.js';
import {replaceContent} from '../ui/dom-renderer.js';
import {routeUrl} from '../navigation/routes.js';
import {CASK_PHASES} from '../domain/cask-classification.js';

/**
 * Builds the analytics actions for delegated application events.
 * @param {!Object} options Dependencies of the event group.
 * @return {!Object} Action handlers keyed by action name.
 */
export function createAnalyticsActions({navigate, state, render}) {
  let exporting = false;
  return {
    /**
     * Navigates to the analytics subsection specified by the action.
     * @param {!HTMLElement} button Action element carrying data-section.
     * @return {void} Navigation is synchronous; no result is consumed.
     */
    'analytics-section': button => navigate('analytics', button.dataset.section),

    /**
     * Toggles report scope without replacing unrelated settings forms.
     * @param {!HTMLElement} button Scope switch in analytics or settings.
     * @return {!Promise<void>} Completion of the scope update.
     */
    'insurance-samples': async button => {
      const controls = button?.closest?.('[data-insurance-export-controls]');
      // Settings already loads the shared renderer. Do not fetch it on unrelated routes.
      const renderer = controls ? await import('../views/insurance-export-controls.js') : null;
      if (controls && !button.isConnected) return;
      state.insuranceIncludeSamples = !state.insuranceIncludeSamples;
      state.insuranceMissing = 'all';
      if (controls) {
        replaceContent(controls, renderer.settingsInsuranceControls(state));
        const scopeButton = controls.querySelector('[data-act="insurance-samples"]');
        if (scopeButton instanceof HTMLElement) scopeButton.focus();
      } else render();
    },
    /** Filters the actionable list by one missing type of evidence. @param {!HTMLElement} button Checklist control. */
    'insurance-missing': button => {
      state.insuranceMissing = button.dataset.key;
      render();
    },
    /**
     * Creates a PDF or initiates a server-streamed ZIP from a fresh inventory snapshot.
     * @param {!HTMLButtonElement} button Export control.
     * @return {Promise<void>} Download initiation or localized error notification.
     */
    'insurance-export': async button => {
      if (exporting) return;
      exporting = true;
      button.disabled = true;
      button.setAttribute('aria-busy', 'true');
      let status;
      try {
        status = startOperationStatus(t('insurance.export'), t('insurance.exportWorking'), 'preparing');
        const {buildInsuranceExport, insuranceSnapshot, prepareInsuranceZip} = await import('../features/insurance/export.js');
        const snapshot = await insuranceSnapshot(Boolean(state.insuranceIncludeSamples));
        const format = button.dataset.format;
        const report = await buildInsuranceExport(snapshot, format, (current, total) =>
          status.update(t('insurance.exportProgress', {current, total}), 'preparing'));
        let url, name;
        if (format === 'zip') {
          status.update(t('insurance.exportPreparingZip'), 'saving');
          ({url, name} = await prepareInsuranceZip(snapshot, report));
        } else {
          url = URL.createObjectURL(report.file);
          name = report.name;
          setTimeout(() => URL.revokeObjectURL(url), 60000);
        }
        status.close();
        status = null;
        const link = document.createElement('a');
        link.href = url;
        link.download = name;
        document.body.append(link);
        link.click();
        link.remove();
      } catch (error) {
        console.error('Insurance export failed', error);
        if (error instanceof TypeError || error?.code === 'WCM_BUILD_EXPIRED') await reportLoadFailure(error);
        else toast(error?.message || t('insurance.exportFailed'), true);
      } finally {
        status?.close();
        exporting = false;
        button.disabled = false;
        button.removeAttribute('aria-busy');
      }
    },
    /**
     * Selects the phase for the cask chart without changing collection filters.
     * @param {!HTMLElement} button Segment carrying the requested phase.
     */
    'analytics-cask-phase': button => {
      const phase = button.dataset.phase;
      if (!CASK_PHASES.includes(phase)) return;
      state.analyticsCaskPhase = phase;
      render();
    },
    /**
     * Handles the analytics reset interaction.
     */
    'analytics-reset': () => {
      state.analyticsFilters = {distillery: 'all', country: 'all', volumeType: 'all', status: 'all'};
      state.analyticsCaskPhase = 'any';
      state.analyticsPeriod = 'month'; state.analyticsStartDate = ''; state.analyticsEndDate = '';
      history.replaceState({...history.state, whiskyRoute: true}, '', routeUrl('analytics', state.selected));
      render();
    },

    /**
     * Handles the analytics distillery interaction.
     *
     * @param {*} button Button control involved in the interaction.
     */
    'analytics-distillery': button => {
      state.distillery = button.dataset.id; delete state.overviewFilters?.distilleries; state.pageNumber = 1; navigate('home');
    },

    /**
     * Handles the analytics drill filter interaction.
     *
     * @param {*} button Button control involved in the interaction.
     */
    'analytics-drill-filter': button => {
      if (button.dataset.kind === 'country') {
        state.analyticsFilters.country = button.dataset.value;
        history.replaceState({...history.state, whiskyRoute: true}, '', routeUrl('analytics', state.selected, state.analyticsFilters));
        render(); return;
      }
      if (button.dataset.kind === 'status' && isBottleStatus(button.dataset.value)) state.status = button.dataset.value;
      else if (button.dataset.kind === 'volumeType' && ['standard', 'sample'].includes(button.dataset.value)) state.volumeType = button.dataset.value;
      state.pageNumber = 1; navigate('home');
    },
  };
}
