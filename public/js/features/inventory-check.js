import {mediaCheck, mediaSelectionBar, bindMediaSelection} from './media-selection.js';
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
  const selected = workspace.selectedImages ??= new Set();
  const sizes = {...report.sizes, free: report.free};
  replaceContent(host, renderTemplate('results', {
    date: t('audit.snapshot', {date: formatDateTime(report.date)}), body: composeMarkup(
    headingTitle({title: t('audit.progress', {count: report.checked})}),
    detailGrid(composeMarkup(Object.entries(sizes).map(([key, bytes]) =>
      detailField({label: t(`audit.${key}`), value: bytes ? formatFileSize(bytes) : '0 KB'}))), {tag: 'dl'}),
    actionToolbar(actionButton({action: 'inventory-check', data: {mode: 'export'}, label: t('audit.download'), icon: downloadIcon})),
    headingTitle({title: rows.total ? t('audit.issues', {count: rows.total}) : t('audit.clean')}),
    rows.items.some(row => row.imageId) || selected.size ? mediaSelectionBar() : '',
    rows.total ? maintenanceList(rows, t('audit.findings'), 'inventory-check', composeMarkup(rows.items.map((row, index) =>
      renderTemplate('issueRow', {select: row.imageId ? mediaCheck(row.imageId, row.path, selected) : '',
        thumbnail: row.imageId ? renderTemplate('thumbnail', {src: displayImageUrl(row.path, 'thumb')}) : '',
        name: [t(`audit.${row.code}`), row.name, row.imageId && formatFileSize(row.size)].filter(Boolean).join(' · '), path: row.path,
        open: issueActions(row, 'issue-' + (rows.from + index))})))) : ''
  )}));
  bindMediaSelection(host, selected, count => actionButton({action: 'inventory-check', variant: 'destructive',
    label: t('audit.deleteSelection', {count}), icon: deleteIcon, data: {mode: 'remove-selected'}, disabled: !count}));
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
  if (mode === 'remove' || mode === 'remove-selected') {
    const report = workspace.report;
    const rows = report?.issues.filter(item => item.imageId && (mode === 'remove' ?
      item.imageId === button.dataset.image : workspace.selectedImages.has(item.imageId)));
    if (!rows?.length || !workspace.jobId) return;
    const url = endpoint + '/' + workspace.jobId + '/images/';
    const question = rows.length === 1 ? t('ui.confirmations.deletePhotoQuestion') + ' ' + rows[0].path :
      t('audit.deleteQuestion', {count: rows.length, size: formatFileSize(rows.reduce((sum, row) => sum + row.size, 0))});
    modal.confirmAction(rows.length === 1 ? t('ui.confirmations.deletePhoto') :
      t('audit.deleteSelection', {count: rows.length}), question, async () => {
      try {
        for (const row of rows) {
          if (!host.isConnected || workspace.report !== report || maintenance(state) !== workspace) return false;
          const totals = await request(url + row.imageId, {method: 'DELETE'});
          workspace.selectedImages.delete(row.imageId);
          report.issues = report.issues.filter(item => item !== row);
          report.sizes.unused = totals.unused;
          report.free = totals.free;
        }
        return true;
      } catch (error) {
        if (host.isConnected && workspace.report === report) modal.closeModal();
        throw error;
      } finally {
        if (host.isConnected && workspace.report === report) showReport(host, workspace, workspace.page);
      }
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
        workspace.selectedImages = new Set();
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
