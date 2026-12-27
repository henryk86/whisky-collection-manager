import {sessionRevision} from '../api.js';
import {loadTemplates} from '../ui/templates.js';
import {actionButton} from '../ui/buttons.js';
import {eyeIcon} from '../ui/action-icons.js';
import {paginationControls} from '../ui/pagination-controls.js';
import {composeMarkup} from '../ui/render-plan.js';
import {t} from '../i18n/index.js';

const renderTemplate = await loadTemplates('settings/settings.html');

/** Keeps explicit results within one app session, independently of replaced settings nodes.
 * @param {*} state Application instance.
 * @return {*} Current session workspace, never persisted to browser storage.
 */
export function maintenance(state) {
  const epoch = sessionRevision();
  const account = state.auth?.user?.id;
  if (state.maintenance?.epoch === epoch && state.maintenance.account === account) return state.maintenance;
  /** @type {*} */
  const workspace = {epoch, account,
    /** Rebuilds the visible pages from snapshots without starting a scan. */
    restore() {
      if (epoch !== sessionRevision() || state.auth?.user?.id !== account) {
        delete state.maintenance;
        return;
      }
      const panel = document.querySelector('[data-settings-panel="maintenance"]');
      if (!(panel instanceof HTMLElement)) return;
      const report = panel.querySelector('[data-check-report]');
      if (report) workspace.reportView?.(report);
      workspace.photosView?.(panel.querySelector('[data-photo-work]'));
      if (workspace.anchor && !panel.hidden) {
        const target = Array.from(panel.querySelectorAll('button[data-maintenance]'))
          .find(button => button.getAttribute('data-maintenance') === workspace.anchor);
        delete workspace.anchor;
        if (target instanceof HTMLElement) {
          target.focus({preventScroll: true});
          target.scrollIntoView({block: 'center'});
        }
      }
    },
  };
  state.maintenance = workspace;
  return workspace;
}

/** Opens the exact detail record and identifies the triggering list row on return.
 * @param {*} row Finding or photo with an optional bottling link.
 * @param {string} anchor Stable identifier within the displayed list.
 * @return {*} Responsive view action, omitted for unrelated files.
 */
export function maintenanceLink(row, anchor) {
  return row.id ? actionButton({action: 'open', responsive: true, label: t('analytics.actions.view'), icon: eyeIcon,
    data: {id: row.id, 'bottle-id': row.bottleId || '', maintenance: anchor}}) : '';
}

/** Combines settings list rows and their standard range and page navigation.
 * @param {*} data Visible page and total count.
 * @param {string} label Localized list unit.
 * @param {string} action Feature action.
 * @param {*} rows Rendered list items.
 * @return {*} List and optional pagination.
 */
export function maintenanceList(data, label, action, rows) {
  const {from, to, total, page, pageCount} = data;
  return composeMarkup(renderTemplate('rows', {label, rows}),
    pageCount > 1 ? renderTemplate('settingsListPager', {
      list: action, ariaLabel: t('settings.pagination.label'), hiddenAttributes: {},
      rangeSummary: t('home.pagination.rangeSummary', {from, to, total, label}),
      controls: paginationControls({page, pageCount, action, data: action === 'photo-work' ? {command: 'page'} : {mode: 'page'}, pageAttribute: 'page'}),
    }) : '');
}
