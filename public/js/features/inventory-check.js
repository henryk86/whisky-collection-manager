import {request, sessionRevision} from '../api.js';
import {t} from '../i18n/index.js';
import {formatFileSize, formatDateTime} from '../ui/format.js';
import {actionButton} from '../ui/buttons.js';
import {actionToolbar, detailGrid, detailField} from '../ui/content.js';
import {composeMarkup} from '../ui/render-plan.js';
import {replaceContent} from '../ui/dom-renderer.js';
import {headingTitle} from '../ui/headers.js';
import {closeIcon, downloadIcon} from '../ui/action-icons.js';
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
      renderTemplate('issueRow', {name: [t(`audit.${row.code}`), row.name].filter(Boolean).join(' · '), path: row.path,
        open: maintenanceLink(row, 'issue-' + (rows.from + index))})))) : ''
  )}));
}

/** Starts a scan only on explicit request and stops polling after navigation.
 * @param {HTMLButtonElement} button Active inventory control.
 * @param {*} state Application instance.
 * @return {Promise<void>} Completion, cancellation or a localized request error.
 */
export async function inventoryCheck(button, state) {
  const panel = button.closest('.inventory-check');
  const host = panel?.querySelector('[data-check-report]');
  if (!(host instanceof HTMLElement) || !button.isConnected) return;
  const workspace = maintenance(state);
  const mode = button.dataset.mode;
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
        workspace.report = status.result;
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
