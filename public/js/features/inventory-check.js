import {request, sessionRevision} from '../api.js';
import {t} from '../i18n/index.js';
import {formatFileSize, formatDateTime, displayImageUrl} from '../ui/format.js';
import {actionButton, actionLink} from '../ui/buttons.js';
import {actionToolbar, detailGrid, detailField} from '../ui/content.js';
import {composeMarkup} from '../ui/render-plan.js';
import {replaceContent} from '../ui/dom-renderer.js';
import {headingTitle} from '../ui/headers.js';
import {closeIcon, downloadIcon, eyeIcon, editIcon, deleteIcon} from '../ui/action-icons.js';
import {paginate} from '../domain/pagination.js';
import {maintenance, maintenanceLink, maintenanceList} from './maintenance.js';
import {loadTemplates} from '../ui/templates.js';

const renderTemplate = await loadTemplates('settings/maintenance.html');

/** Collects observed bad paths from the last completed scan.
 * @param {*} state Application instance.
 * @return {Set<string>} Paths requiring manual review.
 */
export function damagedPaths(state) {
  const report = maintenance(state).report;
  return new Set((report?.issues || []).filter(item => item.photoId && ['missing', 'invalid', 'unreadable'].includes(item.code)).map(item => item.path));
}

const endpoint = '/api/inventory-check';

/** Exposes existing media and editor actions without modifying the report or the files.
 * @param {*} row Observed issue with an optional physical photo identity.
 * @param {string} anchor Stable navigation anchor.
 * @return {*} Row actions for the observed file type.
 */
function issueActions(row, anchor) {
  if (row.code === 'unused' && row.imageId) {
    const href = '/' + row.path;
    return composeMarkup(
      actionLink({href, responsive: true, icon: eyeIcon, label: t('analytics.actions.view'), attributes: {target: '_blank', rel: 'noopener noreferrer'}}),
      actionLink({href, responsive: true, icon: downloadIcon, label: t('detail.documents.download'), attributes: {download: ''}}),
      actionButton({action: 'inventory-check', variant: 'destructive', responsive: true, icon: deleteIcon,
        label: t('common.actions.delete'), data: {mode: 'remove', image: row.imageId}}));
  }
  const link = maintenanceLink(row, anchor);
  if (!row.bottleId || !row.photoId || !['missing', 'invalid', 'unreadable'].includes(row.code)) return link;
  if (row.kind === 'original') return composeMarkup(link, actionButton({action: 'edit-bottle', responsive: true,
    icon: editIcon, label: t('detail.actions.addPhotos'), data: {id: row.bottleId, photos: 'true'}}));
  if (!['cutout', 'adjustment'].includes(row.kind)) return link;
  return composeMarkup(link, actionButton({action: 'photo-work', responsive: true, icon: editIcon, label: t('photoWork.damaged'),
    data: {command: 'finding', value: JSON.stringify([row.bottleId, row.photoId])}}));
}

/** Renders only the requested findings page. The export always contains the entire report.
 * @param {HTMLElement} host Mounted report region.
 * @param {*} workspace Session-scoped scan data.
 * @param {number} page Requested page.
 */
function showReport(host, workspace, page) {
  const report = workspace.report;
  workspace.page = page;
  host.hidden = false;
  const input = host.closest('.inventory-check')?.querySelector('[name="deep-check"]');
  if (input instanceof HTMLInputElement) input.checked = report.deep;
  const rows = paginate(report.issues, page);
  const sizes = {...report.sizes, free: report.free};
  replaceContent(host, renderTemplate('results', {
    date: t('audit.snapshot', {date: formatDateTime(report.date)}), body: composeMarkup(
    headingTitle({title: t('audit.progress', {count: report.checked})}),
    detailGrid(composeMarkup(Object.entries(sizes).map(([key, bytes]) =>
      detailField({label: t(`audit.${key}`), value: bytes ? formatFileSize(bytes) : '0 KB'}))), {tag: 'dl'}),
    actionToolbar(actionButton({action: 'inventory-check', data: {mode: 'export'}, label: t('audit.download'), icon: downloadIcon})),
    headingTitle({title: rows.total ? t('audit.issues', {count: rows.total}) : t('audit.clean')}),
    rows.total ? maintenanceList(rows, t('audit.findings'), 'inventory-check', composeMarkup(rows.items.map((row, index) =>
      renderTemplate('issueRow', {thumbnail: row.imageId ? renderTemplate('thumbnail', {src: displayImageUrl(row.path, 'thumb')}) : '',
        name: [t(`audit.${row.code}`), row.name, row.imageId && formatFileSize(row.size)].filter(Boolean).join(' · '), path: row.path,
        open: issueActions(row, 'issue-' + (rows.from + index))})))) : ''
  )}));
}

/** Starts a scan only on explicit request and stops polling after navigation.
 * @param {HTMLButtonElement} button Active inventory control.
 * @param {*} state Application instance.
 * @param {*} modal Shared destructive confirmation controller.
 * @return {Promise<void>} Completion, cancellation or a localized request error.
 */
export async function inventoryCheck(button, state, modal) {
  const panel = button.closest('.inventory-check');
  const host = panel?.querySelector('[data-check-report]');
  if (!(host instanceof HTMLElement) || !button.isConnected) return;
  const workspace = maintenance(state);
  const mode = button.dataset.mode;
  if (mode === 'remove') {
    const report = workspace.report;
    const row = report?.issues.find(item => item.imageId && item.imageId === button.dataset.image);
    if (!row || !workspace.jobId) return;
    const url = endpoint + '/' + workspace.jobId + '/images/' + row.imageId;
    modal.confirmAction(t('ui.confirmations.deletePhoto'), t('ui.confirmations.deletePhotoQuestion') + ' ' + row.path, async () => {
      if (!host.isConnected || workspace.report !== report || maintenance(state) !== workspace) return false;
      const totals = await request(url, {method: 'DELETE'});
      report.issues = report.issues.filter(item => item !== row);
      report.sizes.unused = totals.unused;
      report.free = totals.free;
      if (host.isConnected) showReport(host, workspace, workspace.page);
      return true;
    });
    return;
  }
  if (mode === 'page') {
    showReport(host, workspace, Number(button.dataset.page));
    host.querySelector('.distillery-list')?.scrollIntoView({block: 'start'});
    return;
  }
  if (mode === 'export') {
    const link = document.createElement('a');
    link.download = 'wcm-inventory.json';
    link.href = URL.createObjectURL(new Blob([JSON.stringify(workspace.report, null, 2)], {type: 'application/json'}));
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    return;
  }
  if (mode === 'cancel') {
    host.dataset.cancel = '1';
    button.disabled = true;
    return;
  }
  const input = panel.querySelector('[name="deep-check"]');
  if (button.disabled || !(input instanceof HTMLInputElement)) return;
  const revision = sessionRevision();
  button.disabled = input.disabled = true;
  delete host.dataset.cancel;
  host.hidden = false;
  button.setAttribute('aria-busy', 'true');
  let url = '', completed = false;
  try {
    host.replaceChildren();
    const {id} = await request(endpoint, {method: 'POST', body: JSON.stringify({deep: input.checked})});
    url = endpoint + '/' + id;
    let count = -1;
    while (host.isConnected && !host.dataset.cancel && revision === sessionRevision()) {
      const status = await request(url);
      if (!host.isConnected || host.dataset.cancel || revision !== sessionRevision()) break;
      if (status.result) {
        workspace.jobId = id;
        workspace.report = status.result;
        workspace.refreshPhotoFindings?.();
        workspace.reportView = target => showReport(target, workspace, workspace.page);
        url = '';
        showReport(host, workspace, 1);
        completed = true;
        return;
      }
      if (count !== status.checked) {
        count = status.checked;
        replaceContent(host, renderTemplate('progress', {message: t('audit.progress', {count}), cancel:
          actionButton({action: 'inventory-check', data: {mode: 'cancel'}, icon: closeIcon, label: t('common.actions.cancel')})}));
      }
      await new Promise(resolve => setTimeout(resolve, 750));
    }
  } finally {
    if (url && revision === sessionRevision()) await request(url, {method: 'DELETE'}).catch(() => {});
    button.removeAttribute('aria-busy');
    if (host.isConnected && !completed) {
      if (workspace.report && revision === sessionRevision()) showReport(host, workspace, workspace.page);
      else {host.replaceChildren();host.hidden = true;}
    }
    button.disabled = input.disabled = false;
  }
}
