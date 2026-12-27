import {request, sessionRevision} from '../api.js';
import {t} from '../i18n/index.js';
import {formatFileSize, formatDateTime} from '../ui/format.js';
import {actionButton} from '../ui/buttons.js';
import {actionToolbar, detailGrid, detailField, loadingState} from '../ui/content.js';
import {composeMarkup} from '../ui/render-plan.js';
import {replaceContent} from '../ui/dom-renderer.js';
import {headingTitle} from '../ui/headers.js';
import {closeIcon, downloadIcon, eyeIcon} from '../ui/action-icons.js';
import {paginate} from '../domain/pagination.js';
import {paginationControls} from '../ui/pagination-controls.js';

const reports = new WeakMap();
/**
 * Returns only observed faulty paths from the current settings report.
 * @param {Element} panel Mounted settings workspace.
 * @return {Set<string>} Paths requiring manual review.
 */
export function damagedPaths(panel) {
  const report = reports.get(panel.querySelector('[data-check-report]'));
  return new Set((report?.issues || []).filter(item => item.photoId && ['missing', 'invalid', 'unreadable'].includes(item.code)).map(item => item.path));
}

const endpoint = '/api/inventory-check';

/** Renders only the requested findings page. The export always contains the entire report.
 * @param {HTMLElement} host Mounted report region.
 * @param {number} page Requested page.
 */
function showReport(host, page) {
  const report = reports.get(host);
  const rows = paginate(report.issues, page);
  const sizes = {...report.sizes, free: report.free};
  replaceContent(host, composeMarkup(
    headingTitle({title: t('audit.progress', {count: report.checked})}),
    formatDateTime(report.date),
    detailGrid(composeMarkup(Object.entries(sizes).map(([key, bytes]) =>
      detailField({label: t(`audit.${key}`), value: bytes ? formatFileSize(bytes) : '0 KB'}))), {tag: 'dl'}),
    actionToolbar(actionButton({action: 'inventory-check', data: {mode: 'export'}, label: t('audit.download'), icon: downloadIcon})),
    headingTitle({title: rows.total ? t('audit.issues', {count: rows.total}) : t('audit.clean')}),
    composeMarkup(rows.items.map(row => actionToolbar(composeMarkup(
      detailField({label: t(`audit.${row.code}`), value: [row.name, row.path].filter(Boolean).join(' · '), variant: 'note'}),
      row.id ? actionButton({action: 'open', label: t('analytics.actions.view'), icon: eyeIcon, data: {id: row.id, 'bottle-id': row.bottleId || ''}}) : ''
    )))),
    rows.pageCount > 1 ? paginationControls({...rows, action: 'inventory-check', data: {mode: 'page'}, pageAttribute: 'page'}) : ''
  ));
}

/** Starts a scan only on explicit request and stops polling after navigation.
 * @param {HTMLButtonElement} button Active inventory control.
 * @return {Promise<void>} Completion, cancellation or a localized request error.
 */
export async function inventoryCheck(button) {
  const panel = button.closest('.inventory-check');
  const host = panel?.querySelector('[data-check-report]');
  if (!(host instanceof HTMLElement) || !button.isConnected) return;
  const mode = button.dataset.mode;
  if (mode === 'page') return showReport(host, Number(button.dataset.page));
  if (mode === 'export') {
    const link = document.createElement('a');
    link.download = 'wcm-inventory.json';
    link.href = URL.createObjectURL(new Blob([JSON.stringify(reports.get(host), null, 2)], {type: 'application/json'}));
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
  reports.delete(host);
  let url = '';
  try {
    replaceContent(host, loadingState(t('audit.start')));
    const {id} = await request(endpoint, {method: 'POST', body: JSON.stringify({deep: input.checked})});
    url = endpoint + '/' + id;
    let count = -1;
    while (host.isConnected && !host.dataset.cancel && revision === sessionRevision()) {
      const status = await request(url);
      if (!host.isConnected || host.dataset.cancel || revision !== sessionRevision()) break;
      if (status.result) {
        reports.set(host, status.result);
        url = '';
        showReport(host, 1);
        return;
      }
      if (count !== status.checked) {
        count = status.checked;
        replaceContent(host, actionToolbar(composeMarkup(loadingState(t('audit.progress', {count})),
          actionButton({action: 'inventory-check', data: {mode: 'cancel'}, icon: closeIcon, label: t('common.actions.cancel')}))));
      }
      await new Promise(resolve => setTimeout(resolve, 750));
    }
  } finally {
    if (url && revision === sessionRevision()) await request(url, {method: 'DELETE'}).catch(() => {});
    if (!reports.has(host)) host.replaceChildren();
    button.disabled = input.disabled = false;
  }
}
