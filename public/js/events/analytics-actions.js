import {getBrowserStorage} from '../browser-storage.js';
import {sessionRevision} from '../api.js';
import {isBottleStatus} from '../../../shared/bottle-status.js';
import {t} from '../i18n/index.js';
import {startBackgroundOperation, reportLoadFailure, toast} from '../ui/notifications.js';
import {replaceContent} from '../ui/dom-renderer.js';
import {replaceAnalyticsFilters} from '../navigation/routes.js';
import {CASK_PHASES} from '../domain/cask-classification.js';

/**
 * Builds the analytics actions for delegated application events.
 * @param {!Object} options Dependencies of the event group.
 * @return {!Object} Action handlers keyed by action name.
 */
export function createAnalyticsActions({navigate, state, render, modal}) {
  return {
    /** Selects a filtered task queue or updates a local exception.
     * @param {!HTMLElement} button Queue operation and record key.
     * @return {Promise<*>|void} Deferred editor opening or synchronous work list update.
     */
    'quality-work': button => {
      const {field, mark, mode, page} = button.dataset;
      if (mode === 'rating' || mode === 'sites') {
        return import('./quality-actions.js').then(({openQualityEditor}) => {
          if (button.isConnected) return openQualityEditor(state, button, navigate, modal);
        });
      }
      if (field) {
        state.qualityField = field;
        state.qualityIgnored = false;
      }
      if (mode === 'toggle') state.qualityIgnored = !state.qualityIgnored;
      if (mark) {
        const storage = getBrowserStorage();
        try {
          if (!storage) throw Error();
          if (state.qualityIgnored) storage.removeItem(mark);
          else storage.setItem(mark, '1');
          state.qualityStorageError = false;
        } catch {state.qualityStorageError = true;}
      } else state.qualityPage = Number(page) || 1;
      render();
      if (typeof document !== 'undefined') (/** @type {HTMLElement|null} */ (document.querySelector('.quality-work-list button')))?.focus();
    },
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
      state.insurancePage = 1;
      if (controls) {
        replaceContent(controls, renderer.settingsInsuranceControls(state));
        const scopeButton = controls.querySelector('[data-act="insurance-samples"]');
        if (scopeButton instanceof HTMLElement) scopeButton.focus();
      } else render();
    },
    /** Toggles whether opened bottles belong to the insurance report and export. @param {!HTMLElement} button Scope control. @return {Promise<void>} Render completion. */
    'insurance-open': async button => {
      const controls = button?.closest?.('[data-insurance-export-controls]');
      const renderer = controls ? await import('../views/insurance-export-controls.js') : null;
      if (controls && !button.isConnected) return;
      state.insuranceIncludeOpen = state.insuranceIncludeOpen === false;
      state.insuranceMissing = 'all';
      state.insurancePage = 1;
      if (controls) {
        replaceContent(controls, renderer.settingsInsuranceControls(state));
        const scopeButton = controls.querySelector('[data-act="insurance-open"]');
        if (scopeButton instanceof HTMLElement) scopeButton.focus();
      } else render();
    },
    /** Toggles opened stock in financial analysis without altering other analytical sections. @param {!HTMLElement} button Finance scope control. */
    'finance-open': button => {
      state.financeIncludeOpen = state.financeIncludeOpen === false;
      render();
    },
    /** Filters the actionable list by one missing type of evidence. @param {!HTMLElement} button Checklist control. */
    'insurance-missing': button => {
      state.insuranceMissing = button.dataset.key;
      state.insurancePage = 1;
      render();
    },
    /** Displays the adjacent page of missing insurance evidence. @param {!HTMLElement} button Pager action. */
    'insurance-page': button => {
      state.insurancePage = Math.max(1, Number(button.dataset.page) || 1);
      render();
    },
    /**
     * Creates a PDF or initiates a server-streamed ZIP from a fresh inventory snapshot.
     * @param {!HTMLButtonElement} button Export control.
     * @return {Promise<void>} Download initiation or localized error notification.
     */
    'insurance-export': async button => {
      const controller = new AbortController();
      const {signal} = controller;
      /** Stops the underlying report generation. */
      const cancel = () => {controller.abort();};
      const status = startBackgroundOperation('insurance-export', t('insurance.export'), t('insurance.exportWorking'), 'preparing', false, {protectReload: true, cancel});
      if (!status) return;
      status.signal.addEventListener('abort', () => controller.abort(), {once: true});
      const epoch = sessionRevision();
      const includeSamples = Boolean(state.insuranceIncludeSamples);
      const includeOpen = state.insuranceIncludeOpen !== false;
      const format = button.dataset.format;
      try {
        const {buildInsuranceExport, insuranceSnapshot, prepareInsuranceZip, cancelInsuranceZip} = await import('../features/insurance/export.js');
        const snapshot = await insuranceSnapshot(includeSamples, signal, includeOpen);
        const report = await buildInsuranceExport(snapshot, format, (current, total) =>
          status.update(t('insurance.exportProgress', {current, total}), 'preparing', total ? 100 * current / total : undefined), signal);
        signal.throwIfAborted();
        let url, name;
        if (format === 'zip') {
          status.update(t('insurance.exportPreparingZip'), 'saving');
          ({url, name} = await prepareInsuranceZip(snapshot, report));
          // Finish the upload so its server identifier is available for cleanup.
          if (signal.aborted) {
            await cancelInsuranceZip(url);
            if (sessionRevision() === epoch) toast(t('ui.operationCancelled'));
            return;
          }
        } else {
          url = URL.createObjectURL(report.file);
          name = report.name;
          setTimeout(() => URL.revokeObjectURL(url), 60000);
        }
        if (sessionRevision() !== epoch) return;
        status.close();
        const link = document.createElement('a');
        link.href = url;
        link.download = name;
        document.body.append(link);
        link.click();
        link.remove();
      } catch (error) {
        if (sessionRevision() !== epoch) return;
        if (signal.aborted && (error.name === 'AbortError' || error.cause?.name === 'AbortError')) {
          toast(t('ui.operationCancelled'));
          return;
        }
        console.error('Insurance export failed', error);
        if (error instanceof TypeError || error?.code === 'WCM_BUILD_EXPIRED') await reportLoadFailure(error);
        else status.fail(error?.message || t('insurance.exportFailed'));
      } finally {
        status.close();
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
      state.analyticsCaskPhase = 'any';
      state.analyticsPeriod = 'month'; state.analyticsStartDate = ''; state.analyticsEndDate = '';
      replaceAnalyticsFilters(state, {distillery: 'all', country: 'all', volumeType: 'all', status: 'all'}, render);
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
        replaceAnalyticsFilters(state, {...state.analyticsFilters, country: button.dataset.value}, render);
        return;
      }
      if (button.dataset.kind === 'status' && isBottleStatus(button.dataset.value)) state.status = button.dataset.value;
      else if (button.dataset.kind === 'volumeType' && ['standard', 'sample'].includes(button.dataset.value)) state.volumeType = button.dataset.value;
      state.pageNumber = 1; navigate('home');
    },
  };
}
