import {readManualBackupRecovery} from '../features/backups/manual-recovery.js';
import {backgroundOperationAttributes} from '../ui/notifications.js';
import {createBackupDashboardViewModel} from './models/backups.js';
import {composeMarkup} from '../ui/render-plan.js';
import {actionButton} from '../ui/buttons.js';
import {t} from '../i18n/index.js';
/**
 * One place for manual, scheduled and restorative backups. All archives are
 * ZIP.
 */
import {addActionLabel, successIcon, warningIcon, moreIcon, archiveIcon, backupIcon, closeIcon, deleteIcon, downloadIcon, editIcon, keyIcon, lockIcon, newBottlingIcon, resetIcon, unlockIcon, uploadIcon, verifyIcon}
  from '../ui/action-icons.js';
import {jobErrorText, jobWarningText} from '../i18n/job-errors.js';
import {formatDateTime, formatMiB} from '../ui/format.js';
import {paginate} from '../domain/pagination.js';
import {paginationControls} from '../ui/pagination-controls.js';
import {loadTemplates} from '../ui/templates.js';
import {passwordVisibilityToggle} from '../ui/password-visibility.js';
import {createProfileViewModel, providerName}
  from '../features/backups/profile-model.js';

const renderTemplate = await loadTemplates('backups/backups.html');


/**
 * Formats time for presentation.
 *
 * @param {*} value Value to process.
 * @return {*} Localized timestamp, or the not-yet-executed label.
 */
const labelTime = value => value ? formatDateTime(value) : t("backups.status.notYet");

/**
 * Formats a backup schedule according to its frequency, time and weekday.
 *
 * @param {*} p Point or data value used in the calculation.
 * @return {*} Localized schedule description for the backup profile.
 */
const scheduleText = p => {
  const s = p.schedule || {};
  const time = `${String(s.hour ?? 0).padStart(2, '0')}:${String(s.minute ?? 0).padStart(2, '0')}`;
  if (s.frequency === 'hourly') return t('backups.schedule.hourlyText', {minute: String(s.minute ?? 0).padStart(2, '0')});
  if (s.frequency === 'weekly') return t(
    'backups.schedule.weeklyText',
    {
      weekday: t([
        'backups.weekdays.shortSun',
        'backups.weekdays.shortMon',
        'backups.weekdays.shortTue',
        'backups.weekdays.shortWed',
        'backups.weekdays.shortThu',
        'backups.weekdays.shortFri',
        'backups.weekdays.shortSat',
      ][s.weekday ?? 0]),
      time,
    }
  );
  return t("backups.schedule.dailyText", {time});
};

/**
 * Prepares manual backup and restore controls.
 *
 * @param {boolean} configured Whether a backup encryption password is configured.
 * @param {string=} phase Current manual backup phase.
 * @return {!import('../ui/render-plan.js').RenderPlan} Manual backup and restore controls.
 */
const manual = (configured, phase = '') => renderTemplate('backupStep', {backupManualDownload: manualBackupButton(configured, phase)});

/**
 * Renders the manual download button independently of other backup forms.
 * @param {boolean} configured Whether a backup password exists.
 * @param {string=} phase Current manual backup phase.
 * @return {import('../ui/render-plan.js').RenderPlan} Manual backup control.
 */
export const manualBackupButton = (configured, phase = '') => actionButton({
  icon: downloadIcon,
  action: 'backup-manual-download', variant: 'primary', loading: Boolean(phase), disabled: !configured,
  label: phase === 'preparing' ? t('backups.export.preparing') : phase === 'downloading' ? t('backups.export.downloading') : t('backups.export.downloadProtected'),
});

/**
 * Creates a password visibility button with labels identifying the specific backup field.
 *
 * @param {string} id Unique input identifier.
 * @param {string} field Localized field label.
 * @return {!import('../ui/render-plan.js').RenderPlan} Password visibility control.
 */
function backupPasswordToggle(id, field) {
  return passwordVisibilityToggle(id, {
    show: t('backups.password.showField', {field}),
    hide: t('backups.password.hideField', {field}),
  });
}

/**
 * Prepares backup dashboard section with profiles, jobs and storage information.
 *
 * @param {!Object} state Current application state.
 * @return {!import('../ui/render-plan.js').RenderPlan} Backup dashboard section with profiles, jobs and storage information.
 */
export function renderBackupSection(state) {
  const dash = state.backupDashboard;
  if (!state.backupUnlocked || !dash) {
    return renderTemplate('backupManagement', {
      warning: state.backupError ? renderTemplate('warning', {backupError: state.backupError, }) : '',
      recovery: readManualBackupRecovery(state.auth?.user?.id ?? null) ? renderTemplate('backupRecoveryHint') : '',
      actionButton: actionButton({icon: unlockIcon, variant: 'primary', type: 'submit', label: t('backups.security.openManagement')}),
    });
  }
  const {profiles, targets, jobRows, profileRows} = createBackupDashboardViewModel(dash);
  const safetyArchives = Array.isArray(dash.safetyBackups) ? dash.safetyBackups : [];
  const safety = paginate(safetyArchives, state.backupSafetyPage);
  const safetyBytes = safetyArchives.reduce((total, entry) => total + entry.bytes, 0);
  const worker = dash.worker?.online ? renderTemplate('backupStatus') : renderTemplate('backupStatus2');
  const passwordFieldLabel = t(dash.passwordConfigured ? 'backups.password.new' : 'backups.password.label');
  return renderTemplate('backupManagement2', {
    worker: worker,
    manual: manual(Boolean(dash.passwordConfigured), state.backupManualPhase),
    safetySummary: t('backups.safety.summary', {count: safetyArchives.length, size: formatMiB(safetyBytes)}),
    safetyList: safety.items.length ? composeMarkup(safety.items.map(item => renderTemplate('backupSafetyRow', {
      archiveIcon,
      createdAt: formatDateTime(item.createdAt),
      size: `${formatMiB(item.bytes)} MiB`,
      deleteButton: actionButton({icon: deleteIcon, action: 'backup-safety-delete', variant: 'destructive', label: t('common.actions.delete'), data: {id: item.id}}),
    }))) : renderTemplate('backupSafetyEmpty'),
    safetyPagination: safety.pageCount > 1 ? renderTemplate('backupSafetyPager', {
      buttons: paginationControls({page: safety.page, pageCount: safety.pageCount, action: 'backup-safety-page'}),
    }) : '',
    passwordConfigured: dash.passwordConfigured ? 'muted' : 'warning',
    passwordDisclosureAttributes: dash.passwordConfigured ? {} : {open: true},
    passwordDisclosureLabel: dash.passwordConfigured ? t('backups.password.change') : t('backups.password.configure'),
    restorePasswordHint: dash.passwordConfigured ? '' : renderTemplate('restorePasswordHint'),
    scheduleTimezone: t('backups.page.scheduleTimezone', {zone: String(dash.timeZone || 'Europe/Berlin')}),
    encryptionStatus: dash.passwordConfigured ? t("backups.password.encryptionEnabled") : t("backups.password.requiredBeforeBackup"),
    formField: dash.passwordConfigured ? renderTemplate('formField', {
      passwordToggle: backupPasswordToggle('backup-password-previous', t('backups.password.previous')),
    }) : '',
    passwordFieldLabel,
    passwordToggle: backupPasswordToggle('backup-password-new', passwordFieldLabel),
    confirmToggle: backupPasswordToggle('backup-password-confirm', t('backups.password.repeat')),
    warning: dash.passwordConfigured ? renderTemplate('warning2') : '',
    length: targets.length ? t("backups.targets.preparedLocalTargets", {targets: targets.map(item => item.label).join(', ')}) : renderTemplate('renderBackupSection'),
    workerWarning: !dash.worker?.online ? renderTemplate('warning3') : '',
    profileList: profiles.length ?
      composeMarkup(profileRows.map(({profile: p, legacy, snapshots, last}) => {
        return renderTemplate('backupProfile', {
          name: p.name,
          legacy: legacy ? '' : p.enabled ? 'online' : '',
          scheduleStatus: legacy ?
            t("backups.legacy.resticProfile") : p.enabled ? t("backups.schedule.enabled") : t("backups.schedule.manual"),
          content: providerName(p.provider),
          provider: p.provider === 'local' ? p.targetPath : `${p.remote}:${p.targetPath}`,
          warning: legacy ?
            renderTemplate('warning4') : renderTemplate('muted', {
              enabled: p.enabled ? scheduleText(p) : t("backups.schedule.notConfigured"),
              retentionSummary: t(
                "backups.schedule.retentionSummary",
                {
                  daily: p.retention.daily,
                  weekly: p.retention.weekly,
                  monthly: p.retention.monthly,
                }
              ),
            }),
          lastJob: t(
            "backups.jobs.lastJob",
            {
              summary: last ? `${labelTime(last.startedAt)} (${last.state})` : t("backups.jobs.none"),
            }
          ),
          runAction: legacy ? '' : actionButton({icon: backupIcon, action: 'backup-run', variant: 'primary', label: t('backups.actions.runNow'), data: {'id': p.id}, attributes: backgroundOperationAttributes(`backup-job:run:${p.id}`, !dash.passwordConfigured)}),
          backupRestore: legacy ? actionButton({icon: uploadIcon, action: 'backup-restore', label: t('backups.legacy.restoreBackup'), data: {'id': p.id}}) : actionButton({icon: uploadIcon, action: 'backup-restore', label: t('backups.actions.restoreZip'), data: {'id': p.id}}),
          backupSnapshotList: snapshots.length ?
            renderTemplate('backupSnapshotList', {
              snapshots: composeMarkup(snapshots.map(s =>
                renderTemplate('backupSnapshot', {
                  labelTime: labelTime(s.time),
                  size: s.size ? ` · ${formatMiB(s.size)} MiB` : '',
                  backupDownload: !legacy && p.provider === 'local' ?
                    actionButton({icon: downloadIcon, action: 'backup-download', label: t('backups.actions.download'), data: {'id': p.id, 'file': s.filename}}) : '',
                  backupPrepareButton: actionButton({icon: uploadIcon, action: 'backup-prepare', label: t('backups.actions.applyBackup'), data: {'id': p.id, 'file': s.id}}),
                }))),
            }) : !Object.hasOwn(dash.snapshots || {}, p.id) && last?.warnings?.includes('backup.warnings.inventoryUnavailable') ?
              renderTemplate('muted4', {message: t('backup.warnings.inventoryUnavailable')}) : renderTemplate('muted2'),
          backupSnapshotsButton: actionButton({icon: archiveIcon, action: 'backup-snapshots', attributes: backgroundOperationAttributes(`backup-job:snapshots:${p.id}`), label: t('backups.archives.show'), data: {'id': p.id}}),
          backupTestButton: actionButton({icon: successIcon, action: 'backup-test', attributes: backgroundOperationAttributes(`backup-job:test:${p.id}`), label: t('backups.targets.test'), data: {'id': p.id}}),
          backupCheckButton: actionButton({icon: verifyIcon, action: 'backup-check', attributes: backgroundOperationAttributes(`backup-job:check:${p.id}`), label: t('backups.actions.verifyIntegrity'), data: {'id': p.id}}),
          backupEditButton: actionButton({icon: editIcon, action: 'backup-edit', label: t('common.actions.edit'), data: {'id': p.id}}),
          backupDeleteButton: actionButton({icon: deleteIcon, action: 'backup-delete', variant: 'destructive', label: t('common.actions.delete'), data: {'id': p.id}}),
        });
      })) : renderTemplate('muted3'),
    jobList: jobRows.length ? composeMarkup(jobRows.map(({job: j, profileName}) =>
      renderTemplate('backupJob', {
        state: j.state === 'success' && jobWarningText(j) ? 'warning' : j.state,
        statusIcon: j.state === 'success' && !jobWarningText(j) ? successIcon : ['success', 'failed'].includes(j.state) ? warningIcon : moreIcon,
        content: ({
          run: t('backups.jobs.run'),
          test: t('backups.jobs.test'),
          check: t('backups.jobs.check'),
          snapshots: t('backups.jobs.snapshots'),
          restore: t('backups.jobs.restore'),
          prepare: t('backups.jobs.prepare'),
        })[j.type] || j.type,
        name: profileName || t("backups.profiles.remoteProfileLabel"),
        labelTime: labelTime(j.startedAt),
        backupJobError: j.state === 'failed' ? renderTemplate('backupJobError', {jobErrorText: jobErrorText(j), }) : '',
        muted: j.state === 'cancelled' || j.state === 'cancelling' ? renderTemplate('muted4', {message: t(j.state === 'cancelled' ? 'ui.operationCancelled' : 'ui.operationCancelling')}) : j.message || jobWarningText(j) ? renderTemplate('muted4', {message: [j.message, jobWarningText(j)].filter(Boolean).join(' '), }) : '',
      }))) :
      renderTemplate('muted5'),
    backupLockButton: actionButton({icon: lockIcon, action: 'backup-lock', label: t('backups.security.lock')}),
    actionButton: actionButton({icon: keyIcon, variant: 'primary', type: 'submit', label: dash.passwordConfigured ? t("backups.password.change") : t("backups.password.configure")}),
    backupNewButton: actionButton({icon: newBottlingIcon, action: 'backup-new', variant: 'primary', label: t("backups.targets.configure").replace(/^\+\s*/, ''), disabled: !dash.passwordConfigured}),
    backupRefreshButton: actionButton({icon: resetIcon, iconOnly: true, size: 'default', action: 'backup-refresh', label: t('backups.actions.refresh'), title: t('backups.actions.refresh')}),
    previewBackupButton: actionButton({icon: verifyIcon, variant: 'primary', type: 'submit', label: t('backups.actions.validateZipAndPreview')}),
  });
}

/**
 * Renders a list of options with a single selected value.
 *
 * @param {!Array<!Object>} options Value and label pairs.
 * @param {*} current The selected value.
 * @return {import('../ui/render-plan.js').RenderPlan|string} Select options with the current value selected (or scalar/empty text when no plan is needed).
 */
function renderOptions(options, current) {
  return composeMarkup(options.map(({value, label}) => renderTemplate(
    'profileOption',
    {
      value,
      label,
      selectedAttributes: value === current ? {"selected": true} : {},
    }
  )));
}

/**
 * Renders the prepared backup profile form.
 *
 * @param {import('../../../shared/backup-profile-types.js').BackupProfileDraft=} profile Existing backup profile or new-profile defaults.
 * @param {!Array<string>=} remotes Available Rclone connection names.
 * @param {import('../../../shared/backup-profile-types.js').BackupTarget[]=} targets Configured local storage targets.
 * @return {!import('../ui/render-plan.js').RenderPlan} Backup profile editor with storage, schedule and retention controls.
 */
export function profileForm(profile = {}, remotes = [], targets = []) {
  const model = createProfileViewModel(profile, remotes, targets);
  const {schedule, retention} = model;
  return renderTemplate('backupProfileForm', {
    id: model.id,
    warning: model.legacy ? renderTemplate('legacyProfileWarning') : '',
    name: model.name,
    providerOptions: renderOptions(model.providers, model.provider),
    targetOptions: renderOptions(model.targets, model.targetPath),
    remote: model.remote,
    remoteOptions: composeMarkup(model.remotes.map(value => renderTemplate('remoteOption', {value}))),
    cloudTargetPath: model.cloudTargetPath,
    frequencyOptions: renderOptions(model.frequencies, schedule.frequency),
    hour: schedule.hour,
    minute: schedule.minute,
    weekdayOptions: renderOptions(model.weekdays, schedule.weekday),
    dailyRetention: retention.daily,
    weeklyRetention: retention.weekly,
    monthlyRetention: retention.monthly,
    checkedAttributes: model.enabled ? {"checked": true} : {},
    closeModalButton: actionButton({icon: closeIcon, action: 'close-modal', label: t('common.actions.cancel')}),
    actionButton: actionButton({icon: successIcon, variant: 'primary', type: 'submit', label: t('common.actions.save')}),
  });
}
