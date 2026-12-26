import {arrowRightIcon, closeIcon, deleteIcon, downloadIcon, uploadIcon, verifyIcon} from '../../ui/action-icons.js';
import {composeMarkup} from '../../ui/render-plan.js';
import {actionButton} from '../../ui/buttons.js';
import {t} from '../../i18n/index.js';
import {formatMiB, formatDateTime} from '../../ui/format.js';
/**
 * Backup admin key is intentionally held in memory only, never in localStorage.
 */
import {request, httpResponseError} from '../../api.js';
import {jobErrorText, jobWarningText} from '../../i18n/job-errors.js';
import {toast, startOperationStatus, startBackgroundOperation} from '../../ui/notifications.js';
import {replaceContent} from '../../ui/dom-renderer.js';
import {profileForm, manualBackupButton} from '../../views/backups.js';
import {loadTemplates} from '../../ui/templates.js';
import {readManualBackupRecovery, newManualBackupRecovery, rememberManualBackup, forgetManualBackup} from './manual-recovery.js';

const renderTemplate = await loadTemplates('backups/controller.html');

/**
 * Creates the backup-management controller with an in-memory administrator token and restore state.
 *
 * @param {!Object} options Optional configuration for the operation.
 * @return {!Object} Backup settings, job, password and restore operations.
 */
export function createBackupController({state, render, showModal, closeModal, registerForm}) {
  let token = '';
  let restorePassword = '';
  let restoreRequestActive = false;
  /** @type {ReturnType<typeof startOperationStatus>|null} */
  let restoreFinishOperation = null;
  let pollTimer = null;
  /** @type {ReturnType<typeof startOperationStatus>|null} */
  let watchedOperation = null;
  /** @type {AbortController|null} */
  let manualController = null;
  /** @type {Map<string, NonNullable<ReturnType<typeof startBackgroundOperation>>>} */
  const backgroundJobs = new Map();
  /** @type {ReturnType<typeof setInterval>|null} */
  let backgroundTimer = null;
  let backgroundPolling = false;
  let tokenRevision = 0;

  /**
   * Sends a backup API request with the current administrator token.
   *
   * @param {*} url URL of the resource being processed.
   * @param {!Object=} options Options controlling the operation.
   * @return {!Promise<*>} Decoded API response for the administrator-authorized backup request.
   */
  const get = (url, options = {}) => request(url, {
    ...options, headers: {...options.headers, 'X-Backup-Admin-Token': token},
  });

  /**
   * Rerenders settings only when no form or restore progress modal needs its current inputs.
   */
  function redraw() {if (state.page === 'settings' && !state.modal && !restoreRequestActive && !restoreFinishOperation) render();}

  /** Updates the manual backup action without replacing any other settings inputs. */
  function redrawManual() {
    const target = document.querySelector('#backup-manual-controls .actions');
    if (target) replaceContent(target, manualBackupButton(Boolean(state.backupDashboard?.passwordConfigured), state.backupManualPhase));
  }

  /**
   * Reloads the backup dashboard and locks management if the server rejects the token.
   *
   * @param {boolean=} quiet Suppress the success notification during automatic refreshes.
   * @param {boolean=} background Avoid replacing a user-edited settings form while polling.
   * @return {!Promise<*>} Completion of the dashboard refresh attempt.
   */
  async function refresh(quiet = false, background = false) {
    if (!token) return;
    const revision = tokenRevision;
    try {
      const dashboard = await get('/api/backups');
      if (revision !== tokenRevision) return;
      state.backupDashboard = dashboard;
      state.backupError = '';
      state.backupUnlocked = true;
      if (!background || (state.settingsSection === 'backups' && !document.querySelector('#backup-management input:not([type=hidden]):is(:focus)') && !Array.from(document.querySelectorAll('#backup-management input[type=password], #backup-management input[type=file]')).some(input => input instanceof HTMLInputElement && input.value))) redraw();
      if (!quiet) toast(t("backups.status.refreshed"));
    } catch (err) {
      if (revision !== tokenRevision) return;
      if (err.code === 'api.errors.backupManagementIsLockedAdministratorKeyRequired' || err.status === 401 || err.code === 'api.errors.adminRequired') lock();
      else {
        state.backupError = err.message; if (!quiet) toast(err.message, true);
      }
    }
  }

  /**
   * Verifies an entered administrator token and opens the backup dashboard on success.
   *
   * @param {!Event} event Event that triggered this operation.
   * @return {!Promise<*>} Completion of the unlock attempt.
   */
  async function unlock(event) {
    event.preventDefault();
    const entered = /** @type {HTMLFormElement & {elements: {token: HTMLInputElement}}} */ (event.target).elements.token.value;
    if (!entered) return;
    token = entered;
    const revision = ++tokenRevision;
    try {
      const dashboard = await get('/api/backups');
      if (revision !== tokenRevision) return;
      state.backupDashboard = dashboard;
      state.backupUnlocked = true;
      state.backupError = '';
      for (const job of state.backupDashboard.jobs || []) {
        if (['queued', 'running', 'cancelling'].includes(job.state) && ['run', 'check', 'test', 'snapshots'].includes(job.type)) trackExistingJob(job);
      }
      if (readManualBackupRecovery(state.auth?.user?.id ?? null)) void downloadManual();
      redraw();
    } catch (err) {
      if (revision !== tokenRevision) return;
      token = '';
      state.backupError = err.message;
      state.backupUnlocked = false;
      redraw();
    }
  }

  /**
   * Clears backup credentials and dashboard data and stops job polling.
   * @param {boolean=} redrawView Whether to update the visible settings page.
   */
  function lock(redrawView = true) {
    tokenRevision++;
    token = '';
    for (const operation of backgroundJobs.values()) operation.close();
    backgroundJobs.clear();
    if (backgroundTimer) clearInterval(backgroundTimer);
    backgroundTimer = null;
    restorePassword = '';
    restoreFinishOperation?.close();
    restoreFinishOperation = null;
    manualController?.abort();
    manualController = null;
    state.backupManualPhase = '';
    state.backupUnlocked = false;
    state.backupDashboard = null;
    stopWatchingJob();
    if (redrawView) redraw();
  }

  /**
   * Opens the profile editor for an existing or new backup destination.
   *
   * @param {*} id Identifier of the affected record.
   * @return {*} Notification if the requested profile no longer exists; otherwise opens the editor.
   */
  function edit(id) {
    const profile = state.backupDashboard?.profiles.find(p => p.id === id);
    if (id && !profile) return toast(t("backups.profiles.notFound"), true);
    showModal(
      profile ? t("backups.profiles.edit") : t("backups.profiles.add"),
      profileForm(profile, state.backupDashboard?.remotes || [], state.backupDashboard?.targets || []),
      true
    );
    const form = /** @type {HTMLFormElement|null} */ (document.querySelector('#backup-profile-form'));
    toggleFields(form);
    // Provider-specific controls are part of initialization, not a user edit.
    // Capture the baseline only after their disabled states are correct.
    if (form) registerForm?.(form);
  }

  /**
   * Shows and enables only the storage fields relevant to the selected backup provider.
   *
   * @param {*} form Backup profile form containing provider-specific fields.
   */
  function toggleFields(form) {
    if (!form) return;
    const local = form.elements.provider.value === 'local';
    for (const row of form.querySelectorAll('[data-backup-local], [data-backup-cloud]')) {
      const display = row.hasAttribute('data-backup-local') ? local : !local;
      row.hidden = !display;
      for (const control of row.querySelectorAll('input, select')) control.disabled = !display;
    }
  }

  /**
   * Validates and persists the current backup profile.
   * @param {!Event} event Submitted profile form.
   * @return {Promise<boolean|void>} Confirmed save or failed validation.
   */
  async function save(event) {
    event.preventDefault();
    const form = /** @type {HTMLFormElement} */ (event.target);
    /**
     * Looks up a named input in the backup profile form.
     *
     * @param {*} name Environment variable or setting name.
     * @return {*} Named form control used to collect backup settings.
     */
    const el = name => form.elements[name];
    const id = form.dataset.id;
    const input = {
      name: el('name').value.trim(), provider: el('provider').value,
      remote: el('provider').value === 'local' ? '' : el('remote').value.trim(),
      targetPath: el('provider').value === 'local' ? el('localTargetPath').value : el('cloudTargetPath').value.trim(),
      enabled: el('enabled').checked,
      schedule: {
        frequency: el('frequency').value,
        hour: Number(el('hour').value),
        minute: Number(el('minute').value),
        weekday: Number(el('weekday').value),
      },
      retention: {
        daily: Number(el('daily').value),
        weekly: Number(el('weekly').value),
        monthly: Number(el('monthly').value),
      },
    };
    const button = /** @type {HTMLButtonElement} */ (form.querySelector('[type="submit"]'));
    if (button.disabled) return;
    button.disabled = true;
    try {
      await get(
        id ? `/api/backups/${encodeURIComponent(id)}` : '/api/backups',
        {
          method: id ? 'PUT' : 'POST', body: JSON.stringify(input),
        }
      );
      closeModal();
      try {await refresh(true);}
      catch {toast(t('ui.errors.savedButRefreshFailed'), true); return true;}
      toast(id ? t("backups.profiles.updated") : t("backups.profiles.created"));
      return true;
    } catch (err) {toast(err.message, true); button.disabled = false;}
  }

  /**
   * Validates password confirmation and submits the backup encryption password.
   *
   * @param {!Event} event Event that triggered this operation.
   * @return {!Promise<*>} Completion of the password update attempt.
   */
  async function setPassword(event) {
    event.preventDefault();
    const form = /** @type {HTMLFormElement & {elements: {password: HTMLInputElement, confirm: HTMLInputElement, previous?: HTMLInputElement}}} */ (event.target);
    const password = form.elements.password.value;
    const confirm = form.elements.confirm.value;
    if (password !== confirm) return toast(t("backups.password.mismatch"), true);
    const button = /** @type {HTMLButtonElement} */ (form.querySelector('[type="submit"]'));
    button.disabled = true;
    try {
      await get('/api/backups/password', {
        method: 'POST', body: JSON.stringify({
          password, confirm, previous: form.elements.previous?.value || '',
        }),
      });
      form.reset(); await refresh(true);
      toast(t("backups.password.savedAdvice"));
    } catch (error) {toast(error.message, true); button.disabled = false;}
  }

  /**
   * Prepares and downloads a verified manual archive without a long-running preparation request.
   *
   * @return {!Promise<void>} Completion of requesting the manual backup archive and initiating its download.
   */
  async function downloadManual() {
    if (!token) return toast(t("backups.security.openManagementFirst"), true);
    if (manualController) return;
    const owner = state.auth?.user?.id ?? null;
    const previous = readManualBackupRecovery(owner);
    const recovery = previous || newManualBackupRecovery(owner);
    const persisted = rememberManualBackup(recovery);
    const controller = new AbortController();
    const {signal} = controller;
    /** @type {Promise<*>} */
    let started;
    /** @type {Promise<void>|null} */
    let cancellation = null;
    /**
     * Requests actual server termination, never just closes the notification.
     * @return {Promise<void>} Server-confirmed termination.
     */
    function cancel() {
      cancellation = (async () => {
        const job = await started;
        await get(`/api/export/zip/jobs/${encodeURIComponent(job.id)}`, {method: 'DELETE'});
        forgetManualBackup(recovery);
        controller.abort();
        toast(t('ui.operationCancelled'));
      })();
      return cancellation.catch(error => {cancellation = null; throw error;});
    }
    let operation = startBackgroundOperation('backup-manual-download', t('backups.sections.downloadDirectly'), t('backups.export.preparing'), 'preparing', Boolean(previous), {protectReload: !persisted, cancel: recovery.handedOff ? undefined : cancel});
    if (!operation) {
      if (!previous) forgetManualBackup(recovery);
      return;
    }
    signal.addEventListener('abort', () => operation?.close(), {once: true});
    manualController = controller;
    state.backupManualPhase = recovery.handedOff ? 'downloading' : 'preparing';
    redrawManual();
    try {
      // The correlation is saved before POST. Even when its HTTP response was
      // lost during a reload, only the matching server job is recovered.
      started = previous ?
        get(`/api/export/zip/jobs/${recovery.requestId}`, {signal, cache: 'no-store'}) :
        get('/api/export/zip/jobs', {method: 'POST', signal, headers: {'X-WCM-Backup-Request-Id': recovery.requestId}});
      let status = await started;
      const endpoint = `/api/export/zip/jobs/${encodeURIComponent(status.id)}`;
      while (status.state === 'preparing') {
        if (signal.aborted) return;
        const progress = status.progress;
        if (progress && progress.total > 0) {
          const percent = Math.floor(100 * progress.processed / progress.total);
          operation.update(t(progress.phase === 'verifying' ? 'backups.export.verifyingProgress' : 'backups.export.encryptingProgress', {
            percent, processed: formatMiB(progress.processed), total: formatMiB(progress.total),
          }), 'preparing', percent);
        }
        await new Promise(resolve => setTimeout(resolve, 1000));
        if (signal.aborted) return;
        status = await get(endpoint, {signal, cache: 'no-store'});
      }
      if (signal.aborted) return;
      if (cancellation) await cancellation.catch(() => {});
      if (signal.aborted) return;
      if (status.state === 'cancelled' || status.state === 'complete') {
        forgetManualBackup(recovery);
        return;
      }
      if (!['ready', 'downloading'].includes(status.state)) throw new Error(t('api.errors.manualBackupFailed'));
      state.backupManualPhase = 'downloading';
      operation.update(t('backups.export.downloading'), 'saving');
      // When the native download was already initiated, only observe it.
      // Issuing another ticket could invalidate an in-flight browser request.
      if (status.state === 'ready' && !recovery.handedOff) {
        const {ticket, name} = await get(`${endpoint}/ticket`, {method: 'POST', signal});
        if (signal.aborted) return;
        if (cancellation) await cancellation.catch(() => {});
        if (signal.aborted) return;
        if (typeof ticket !== 'string' || !/^[a-f0-9]{64}$/.test(ticket) || typeof name !== 'string') throw Error(t('backups.export.transferInterrupted'));
        const link = document.createElement('a');
        link.href = `${endpoint}/download/${ticket}`;
        link.download = name;
        link.referrerPolicy = 'no-referrer';
        recovery.handedOff = true;
        // Transfer initiation and updating its correlation are synchronous.
        // Never store the ticket itself, even in sessionStorage.
        if (!rememberManualBackup(recovery)) forgetManualBackup(recovery);
        operation.close();
        operation = null;
        redrawManual();
        document.body.append(link); link.click(); link.remove();
      } else {
        operation.close();
        operation = null;
        redrawManual();
      }
      // The browser streams directly to disk. Poll only the small status response.
      const startDeadline = Date.now() + 60000;
      do {
        await new Promise(resolve => setTimeout(resolve, 1000));
        if (signal.aborted) return;
        status = await get(endpoint, {signal, cache: 'no-store'});
        if (status.interrupted || (status.state === 'ready' && Date.now() >= startDeadline)) throw Error(t('backups.export.transferInterrupted'));
      } while (status.state === 'ready' || status.state === 'downloading');
      if (status.state !== 'complete') throw Error(t('backups.export.transferInterrupted'));
      forgetManualBackup(recovery);
    } catch (error) {
      if (cancellation) await cancellation.catch(() => {});
      if (!signal.aborted) {
        // Keep the correlation after a transport or authorization failure:
        // the server may still be preparing the same verified archive.
        if (!error.cause && ![401, 403, 502, 503, 504].includes(error.status)) forgetManualBackup(recovery);
        if (operation) operation.fail(error.message); else toast(error.message, true);
      }
    } finally {
      operation?.close();
      if (manualController === controller) {
        manualController = null;
        state.backupManualPhase = '';
        redrawManual();
      }
    }
  }

  /**
   * Serializes job data to JSON.
   *
   * @param {*} id Identifier of the affected record.
   * @param {*} type Type or category used to select behavior.
   * @param {!Object=} body Body content to validate or process.
   * @return {!Promise<*>} Completion of queueing the backup job and starting its status polling.
   */
  async function job(id, type, body = {}) {
    if (['run', 'check', 'test', 'snapshots'].includes(type)) return queueBackgroundJob(id, type, body);
    let operation = null;
    try {
      if (type === 'prepare') operation = startOperationStatus(t('backups.actions.restoreBackup'), t('backups.restore.preparingArchive'), 'preparing');
      const queued = await get(
        `/api/backups/${encodeURIComponent(id)}/${type}`,
        {
          method: 'POST', body: JSON.stringify(body),
        }
      );
      if (!operation) toast(t("backups.jobs.started"));
      await refresh(true);
      if (!token) return;
      watchJob(queued.id, operation);
      operation = null;
    } catch (err) {
      operation?.close();
      operation = null;
      toast(err.message, true);
    } finally {operation?.close();}
  }

  /**
   * Creates the shared background notification for a profile operation.
   * @param {string} id Profile identifier.
   * @param {string} type Backup operation.
   * @param {boolean=} initiallyMinimized Whether this job was already running on unlock.
   * @param {(() => Promise<void>)=} cancel Request cancellation of the real queued job.
   * @return {ReturnType<typeof startBackgroundOperation>} Progress controls or an existing-task rejection.
   */
  function backgroundJobStatus(id, type, initiallyMinimized = false, cancel) {
    const labels = {run: 'backups.jobs.run', check: 'backups.jobs.check', test: 'backups.jobs.test', snapshots: 'backups.jobs.snapshots'};
    const profile = state.backupDashboard?.profiles?.find(item => item.id === id);
    return startBackgroundOperation(`backup-job:${type}:${id}`, [t(labels[type]), profile?.name].filter(Boolean).join(' · '), t('backups.jobs.started'), 'preparing', initiallyMinimized, {cancel});
  }

  /**
   * Queues a safe background job with a single-flight guard across navigation.
   * @param {string} id Profile identifier.
   * @param {string} type Backup operation.
   * @param {!Object} body Job parameters.
   * @return {Promise<void>} Completion of queueing.
   */
  async function queueBackgroundJob(id, type, body) {
    if (!token) return;
    /** @type {Promise<*>} */
    let queuedJob;
    const operation = backgroundJobStatus(id, type, false, async () => {
      const queued = await queuedJob;
      await get(`/api/backups/jobs/${encodeURIComponent(queued.id)}`, {method: 'DELETE'});
    });
    if (!operation) return;
    const revision = tokenRevision;
    try {
      queuedJob = get(`/api/backups/${encodeURIComponent(id)}/${type}`, {method: 'POST', body: JSON.stringify(body)});
      const queued = await queuedJob;
      if (revision !== tokenRevision) {operation.close(); return;}
      backgroundJobs.set(queued.id, operation);
      ensureBackgroundPolling();
    } catch (error) {
      if (revision === tokenRevision) operation.fail(error.message);
      else operation.close();
    }
  }

  /**
   * Reconnects to server jobs that are still active after unlocking management.
   * @param {{id: string, profileId: string, type: string, state?: string}} job Dashboard record.
   */
  function trackExistingJob(job) {
    if (backgroundJobs.has(job.id)) return;
    const operation = backgroundJobStatus(job.profileId, job.type, true, async () => {
      await get(`/api/backups/jobs/${encodeURIComponent(job.id)}`, {method: 'DELETE'});
    });
    if (!operation) return;
    if (job.state === 'cancelling') operation.setCancelling();
    backgroundJobs.set(job.id, operation);
    ensureBackgroundPolling();
  }

  /** Polls all independent backup jobs without replacing another task's watcher. */
  function ensureBackgroundPolling() {
    if (backgroundTimer) return;
    backgroundTimer = setInterval(async () => {
      if (backgroundPolling || !token) return;
      backgroundPolling = true;
      const revision = tokenRevision;
      try {
        await refresh(true, true);
        if (revision !== tokenRevision) return;
        for (const [id, operation] of backgroundJobs) {
          const found = state.backupDashboard?.jobs?.find(job => job.id === id);
          if (found?.state === 'cancelling') operation.setCancelling();
          if (!found || !['success', 'failed', 'cancelled'].includes(found.state)) continue;
          backgroundJobs.delete(id);
          if (found.state === 'failed') operation.fail(jobErrorText(found));
          else if (found.state === 'cancelled') {
            operation.close();
            toast(t('ui.operationCancelled'));
          } else {
            operation.close();
            toast([found.message || t('backups.jobs.succeeded'), jobWarningText(found)].filter(Boolean).join(' '));
          }
        }
        if (!backgroundJobs.size) {
          clearInterval(backgroundTimer);
          backgroundTimer = null;
        }
      } finally {backgroundPolling = false;}
    }, 2000);
  }

  /** Stops job polling and releases the progress overlay owned by the watched job. */
  function stopWatchingJob() {
    if (pollTimer) clearInterval(pollTimer);
    pollTimer = null;
    watchedOperation?.close();
    watchedOperation = null;
  }

  /**
   * Polls a backup job until completion and opens prepared-archive handling when required.
   *
   * @param {*} id Identifier of the affected record.
   * @param {ReturnType<typeof startOperationStatus>|null} operation Progress overlay for restore preparation, if any.
   */
  function watchJob(id, operation) {
    stopWatchingJob();
    watchedOperation = operation;
    let attempts = 0, pending = false;
    const timer = setInterval(async () => {
      if (pending || !token) return;
      pending = true;
      attempts++;
      try {
        await refresh(true);
        if (pollTimer !== timer || !token) return;
        const found = state.backupDashboard?.jobs?.find(j => j.id === id);
        if (found && ['success', 'failed'].includes(found.state)) {
          stopWatchingJob();
          if (found.state === 'success' && found.importId) {
            try {promptPreparedZip(found.importId, found.filename);}
            catch (error) {toast(error.message, true);}
          } else {
            toast(
              found.state === 'success' ? [found.message || t("backups.jobs.succeeded"), jobWarningText(found)].filter(Boolean).join(' ') : jobErrorText(found),
              found.state === 'failed'
            );
          }
        } else if (attempts >= 180) {
          stopWatchingJob();
          toast(t("backups.jobs.runningLonger"));
        }
      } finally {pending = false;}
    }, 2000);
    pollTimer = timer;
  }

  /**
   * Loads the controller state.
   *
   * @param {string} id Identifier used to select the relevant record.
   * @param {string} filename File name used to locate the resource.
   * @return {!Promise<void>} Completion of requesting the backup file and initiating its download.
   */
  async function download(id, filename) {
    if (!token) return toast(t("backups.security.unlockFirst"), true);
    const response = await fetch(
      `/api/backups/${encodeURIComponent(id)}/files/${encodeURIComponent(filename)}`,
      {
        headers: {'X-Backup-Admin-Token': token}, cache: 'no-store',
      }
    );
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      return toast(httpResponseError(response.status, body).message, true);
    }
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    try {
      const anchor = document.createElement('a');
      anchor.href = url; anchor.download = filename;
      document.body.append(anchor); anchor.click(); anchor.remove();
    } finally {setTimeout(() => URL.revokeObjectURL(url), 60000);}
  }

  /**
   * Renders zip preview for controller.
   *
   * @param {*} result Result to process.
   * @param {string} filename File name used to locate the resource.
   */
  function showZipPreview(result, filename) {
    showModal(
      t("backups.actions.validateAndRestoreZip"),
      renderTemplate('backupApplyZipForm', {
        id: result.id,
        filename: filename || t("backups.page.backupTitle"),
        bottlings: result.bottlings,
        profileNotice: result.captureProfilesDamaged ? renderTemplate('backupProfileNotice') : '',
        bottles: result.bottles,
        distilleries: result.distilleries,
        restoredAssets: t("features.backups.restoredAssets", {count: result.files, size: formatMiB(result.bytes)}),
        closeModalButton: actionButton({
          icon: closeIcon,
          label: t("common.actions.cancel"),
          action: 'close-modal',
        }),
        backupDownloadPreparedButton: actionButton({icon: downloadIcon, action: 'backup-download-prepared', label: t('backups.actions.downloadZip'), data: {'id': result.id}}),
        actionButton: actionButton({icon: uploadIcon, variant: 'destructive', type: 'submit', label: t('backups.actions.importBackup')}),
      }),
      true
    );
  }

  /**
   * Prompts for the encryption password of a prepared restore archive.
   *
   * @param {*} id Identifier of the affected record.
   * @param {*} filename File path or name to process.
   */
  function promptPreparedZip(id, filename) {
    showModal(
      t("backups.password.zipEnter"),
      renderTemplate('backupUnlockZipForm', {
        id: id,
        filename: filename || 'Sicherung.zip',
        displayFilename: filename || '',
        closeModalButton: actionButton({
          icon: closeIcon,
          label: t("common.actions.cancel"),
          action: 'close-modal',
        }),
        actionButton: actionButton({icon: verifyIcon, variant: 'primary', type: 'submit', label: t('backups.actions.validateZip')}),
      }),
      true
    );
  }

  /**
   * Runs a restore request inside the shared operation modal without replacing its form.
   * Close the overlay before showing a preview, a confirmation or an error.
   * @template T
   * @param {string} message Localized description of the current restore operation.
   * @param {string} stage Existing operation icon stage.
   * @param {() => Promise<T>} run Request to execute while background controls are inert.
   * @param {HTMLButtonElement=} cancelButton Optional shared cancellation control.
   * @return {Promise<T>} Result of the request.
   */
  async function withRestoreStatus(message, stage, run, cancelButton) {
    const operation = startOperationStatus(t('backups.actions.restoreBackup'), message, stage, undefined, cancelButton);
    restoreRequestActive = true;
    try {return await run();}
    finally {
      restoreRequestActive = false;
      operation.close();
    }
  }

  /**
   * Submits the archive password and displays the verified import preview.
   *
   * @param {!Event} event Event that triggered this operation.
   * @return {!Promise<*>} Completion of the archive-unlock attempt.
   */
  async function unlockPrepared(event) {
    event.preventDefault();
    const form = /** @type {HTMLFormElement & {elements: {password: HTMLInputElement}}} */ (event.target);
    const password = form.elements.password.value;
    const button = /** @type {HTMLButtonElement} */ (form.querySelector('[type="submit"]'));
    if (button.disabled) return;
    button.disabled = true;
    try {
      const result = await withRestoreStatus(t('backups.restore.verifyingArchive'), 'preparing', () => get(
        `/api/backups/import-zip/${encodeURIComponent(form.dataset.id)}/unlock`,
        {
          method: 'POST', body: JSON.stringify({password}),
        }
      ));
      restorePassword = password;
      showZipPreview(result, form.dataset.filename);
    } catch (error) {toast(error.message, true);}
    finally {button.disabled = false;}
  }

  /**
   * Loads prepared for controller.
   *
   * @param {string} id Identifier used to select the relevant record.
   */
  async function downloadPrepared(id) {
    if (!token) return;
    const response = await fetch(
      `/api/backups/import-zip/${encodeURIComponent(id)}/download`,
      {
        headers: {'X-Backup-Admin-Token': token}, cache: 'no-store',
      }
    );
    if (!response.ok) throw httpResponseError(response.status, await response.json().catch(() => ({})));
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    try {
      const a = document.createElement('a'); a.href = url; a.download = 'whisky-backup-wiederherstellung.zip';
      document.body.append(a); a.click(); a.remove();
    } finally {setTimeout(() => URL.revokeObjectURL(url), 60000);}
  }

  /**
   * Uploads a selected ZIP archive for validation using the administrator token.
   *
   * @param {!Event} event Event that triggered this operation.
   * @return {!Promise<*>} Completion of the upload and preview attempt.
   */
  async function uploadZip(event) {
    event.preventDefault();
    if (!token) return toast(t("backups.security.unlockFirst"), true);
    const form = /** @type {HTMLFormElement & {elements: {archive: HTMLInputElement, password: HTMLInputElement}}} */ (event.target);
    const file = form.elements.archive.files?.[0];
    if (!file) return;
    const button = /** @type {HTMLButtonElement} */ (form.querySelector('[type="submit"]'));
    if (button.disabled) return;
    button.disabled = true;
    const password = form.elements.password.value;
    const abort = new AbortController();
    const cancelHolder = document.createElement('div');
    replaceContent(cancelHolder, actionButton({icon: closeIcon, label: t('backups.safety.cancelRestore')}));
    const cancelButton = /** @type {HTMLButtonElement} */ (cancelHolder.querySelector('button'));
    cancelButton.addEventListener('click', () => {abort.abort(); cancelButton.disabled = true;});
    try {
      const result = await withRestoreStatus(t('backups.restore.uploadingAndVerifying'), 'uploading', async () => {
        const response = await fetch('/api/backups/import-zip', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/zip',
            'X-Backup-Admin-Token': token,
            'X-Backup-Zip-Password': encodeURIComponent(password),
          },
          body: file,
          signal: abort.signal,
        });
        const result = await response.json();
        if (!response.ok) throw httpResponseError(response.status, result);
        return result;
      }, cancelButton);
      restorePassword = password;
      showZipPreview(result, file.name);
    } catch (error) {
      if (error.name === 'AbortError') toast(t('backups.safety.cancelled'));
      else toast(error.message, true);
    }
    finally {button.disabled = false;}
  }

  /**
   * Applies the verified archive, then reloads or reports a committed restore that needs cleanup.
   *
   * @param {!Event} event Event that triggered this operation.
   * @return {!Promise<*>} Completion of the restore request.
   */
  async function applyZip(event) {
    event.preventDefault();
    const form = /** @type {HTMLFormElement & {elements: {acknowledge: HTMLInputElement}}} */ (event.target);
    if (!form.elements.acknowledge.checked) return;
    const button = /** @type {HTMLButtonElement} */ (form.querySelector('[type="submit"]'));
    if (button.disabled) return;
    button.disabled = true;
    const id = form.dataset.id;
    let polling = null;
    let cancellable = true;
    const cancelHolder = document.createElement('div');
    replaceContent(cancelHolder, actionButton({icon: closeIcon, label: t('backups.safety.cancelRestore')}));
    const cancelButton = /** @type {HTMLButtonElement} */ (cancelHolder.querySelector('button'));
    cancelButton.addEventListener('click', async () => {
      if (!cancellable || cancelButton.disabled) return;
      cancelButton.disabled = true;
      try {await get(`/api/backups/import-zip/${encodeURIComponent(id)}`, {method: 'DELETE'});}
      catch (error) {toast(error.message, true); cancelButton.disabled = false;}
    });
    const operation = startOperationStatus(t('backups.actions.restoreBackup'), t('backups.restore.applyingArchive'), 'preparing', undefined, cancelButton);
    restoreRequestActive = true;
    try {
      polling = setInterval(async () => {
        try {
          const progress = await get(`/api/backups/import-zip/${encodeURIComponent(id)}/status`);
          if (progress.phase === 'committing' || progress.phase === 'complete') {
            cancellable = false;
            cancelButton.disabled = true;
          }
          if (progress.phase === 'safety-backup') operation.update(t('backups.safety.preparingSafety'), 'saving');
          if (progress.phase === 'committing') operation.update(t('backups.safety.committing'), 'saving');
        } catch { /* The owning apply request reports any final failure. */ }
      }, 900);
      const result = await get(`/api/backups/import-zip/${encodeURIComponent(id)}/apply`, {
        method: 'POST', body: JSON.stringify({acknowledge: true, password: restorePassword}),
      });
      restorePassword = '';
      closeModal(true);
      operation.close();
      lock(false);
      showRestoreCompletion(['pending', 'syncUnconfirmed'].includes(result.cleanupStatus));
    } catch (error) {
      if (error.code === 'api.errors.restoreCancelled') toast(t('backups.safety.cancelled'));
      else toast(error.message, true);
      button.disabled = false;
    } finally {
      if (polling) clearInterval(polling);
      operation.close();
      restoreRequestActive = Boolean(restoreFinishOperation);
    }
  }

  /**
   * Changes the safety-archive page without affecting scheduled backup profiles.
   * @param {number} page Requested page number.
   */
  function safetyPage(page) {
    state.backupSafetyPage = Number.isSafeInteger(page) && page > 0 ? page : 1;
    redraw();
  }

  /**
   * Opens the shared confirmation dialog for one automatically created safety copy.
   * @param {string} id Server-provided archive UUID.
   */
  function askDeleteSafety(id) {
    const entry = state.backupDashboard?.safetyBackups?.find(item => item.id === id);
    if (!entry) return;
    showModal(t('backups.safety.deleteTitle'), renderTemplate('backupSafetyDeleteConfirm', {
      description: `${formatDateTime(entry.createdAt)} · ${formatMiB(entry.bytes)} MiB`,
      cancelButton: actionButton({icon: closeIcon, action: 'close-modal', label: t('common.actions.cancel')}),
      deleteButton: actionButton({icon: deleteIcon, action: 'backup-safety-confirm-delete', variant: 'destructive', label: t('backups.safety.delete'), data: {id}}),
    }));
  }

  /**
   * Permanently removes one pre-restore copy and refreshes the current list.
   * @param {string} id Confirmed server-issued archive UUID.
   * @return {Promise<void>} Completed deletion or error reporting.
   */
  async function confirmDeleteSafety(id) {
    try {
      await get(`/api/backups/safety-copies/${encodeURIComponent(id)}`, {method: 'DELETE'});
      closeModal();
      await refresh(true);
      toast(t('backups.safety.deleted'));
    } catch (error) {toast(error.message, true);}
  }

  /**
   * Leaves the restored account in a fresh browser session only after user acknowledgment.
   */
  function finishRestore() {
    restoreFinishOperation?.close();
    restoreFinishOperation = null;
    window.location.reload();
  }

  /**
   * Presents a persistent, non-dismissible restore success state until acknowledged.
   * @param {boolean} cleanupPending Whether durable post-commit cleanup requires attention.
   */
  function showRestoreCompletion(cleanupPending) {
    restoreRequestActive = true;
    const title = t(cleanupPending ? 'backups.restore.committedTitle' : 'backups.safety.restoreSuccess');
    restoreFinishOperation = startOperationStatus(title, t(cleanupPending ? 'backups.restore.committedCleanupPending' : 'backups.safety.loginAgain'), 'complete');
    const dialog = document.querySelector('dialog.operation-statuses');
    if (dialog) {
      dialog.setAttribute('data-restore-confirmation', '');
      if (cleanupPending) dialog.querySelector('.operation-status-message')?.classList.add('warning');
      const footer = document.createElement('div');
      footer.className = 'operation-minimize-footer';
      replaceContent(footer, actionButton({icon: arrowRightIcon, variant: 'primary', action: 'backup-finish-restore', label: t('backups.safety.finishRestore')}));
      dialog.append(footer);
      /** @type {HTMLButtonElement|null} */ (footer.querySelector('button'))?.focus();
    }
  }

  /**
   * Opens confirmation for deleting a backup profile without deleting its archives.
   *
   * @param {*} id Identifier of the affected record.
   */
  function remove(id) {
    const profile = state.backupDashboard?.profiles.find(p => p.id === id);
    if (!profile) return;
    showModal(
      t("backups.profiles.delete"),
      renderTemplate('removeP', {
        name: profile.name,
        closeModalButton: actionButton({
          icon: closeIcon,
          label: t("common.actions.cancel"),
          action: 'close-modal',
        }),
        backupConfirmDeleteButton: actionButton({icon: deleteIcon, action: 'backup-confirm-delete', variant: 'destructive', label: t('backups.profiles.deleteAction'), data: {'id': id}}),
      })
    );
  }

  /**
   * Deletes the selected profile, refreshes the dashboard and reports the result.
   *
   * @param {*} id Identifier of the affected record.
   * @return {!Promise<*>} Completion of the profile-deletion attempt.
   */
  async function confirmDelete(id) {
    try {
      await get(`/api/backups/${encodeURIComponent(id)}`, {method: 'DELETE'});
      closeModal(); await refresh(true);
      toast(t("backups.profiles.deletedArchivesKept"));
    } catch (err) {toast(err.message, true);}
  }

  /**
   * Opens the restore dialog with available snapshots and format-specific warnings.
   *
   * @param {*} id Identifier of the affected record.
   */
  function restore(id) {
    const profile = state.backupDashboard?.profiles.find(p => p.id === id);
    if (!profile) return;
    const snapshots = state.backupDashboard?.snapshots?.[id] || [];
    const zip = profile.format === 'zip';
    showModal(
      t("backups.actions.restoreBackup"),
      renderTemplate('backupRestoreForm', {
        id: id,
        name: profile.name,
        zip: zip ? t("backups.restore.validationBeforeOverwrite") : t("backups.legacy.resticConvertExplanation"),
        length: snapshots.length ?
          composeMarkup(snapshots.map(s =>
            renderTemplate('restoreOption', {
              id: s.id,
              shortId: s.shortId,
              toLocaleString: formatDateTime(s.time),
            }))) :
          renderTemplate('restoreOption2'),
        closeModalButton: actionButton({
          icon: closeIcon,
          label: t("common.actions.cancel"),
          action: 'close-modal',
        }),
        actionButton: actionButton({icon: arrowRightIcon, variant: 'primary', type: 'submit', label: t('backups.restore.preparePreview')}),
      }),
      true
    );
  }

  /**
   * Queues preparation of the selected snapshot after overwrite acknowledgment.
   *
   * @param {!Event} event Event that triggered this operation.
   * @return {!Promise<*>} Completion of the prepare-job request.
   */
  async function submitRestore(event) {
    event.preventDefault();
    const form = /** @type {HTMLFormElement & {elements: {acknowledge: HTMLInputElement, snapshotId: HTMLInputElement}}} */ (event.target);
    if (!form.elements.acknowledge.checked) return;
    const id = form.dataset.id;
    const snapshotId = form.elements.snapshotId.value;
    closeModal();
    await job(id, 'prepare', {snapshotId});
  }
  return {
    unlock,
    lock,
    refresh,
    edit,
    save,
    setPassword,
    downloadManual,
    unlockPrepared,
    job,
    download,
    downloadPrepared,
    toggleFields,
    uploadZip,
    applyZip,
    safetyPage,
    askDeleteSafety,
    confirmDeleteSafety,
    finishRestore,
    remove,
    confirmDelete,
    restore,
    submitRestore,
  };
}
