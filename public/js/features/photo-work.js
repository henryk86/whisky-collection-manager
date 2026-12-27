import {request, sessionRevision, invalidateResourceCache} from '../api.js';
import {isReferencePhoto, basePhotoPath, activePhotoAdjustment} from '../../../shared/photo-images.js';
import {t, formatNumber} from '../i18n/index.js';
import {loadTemplates} from '../ui/templates.js';
import {actionButton} from '../ui/buttons.js';
import {eyeIcon, editIcon, closeIcon, resetIcon, successIcon} from '../ui/action-icons.js';
import {actionToolbar, loadingState} from '../ui/content.js';
import {composeMarkup} from '../ui/render-plan.js';
import {replaceContent} from '../ui/dom-renderer.js';
import {displayImageUrl} from '../ui/format.js';
import {paginationControls} from '../ui/pagination-controls.js';
import {paginate} from '../domain/pagination.js';
import {toast, startBackgroundOperation} from '../ui/notifications.js';
import {damagedPaths} from './inventory-check.js';
import {markPhoto} from './photo-work-state.js';
import {automatePhoto} from './photos.js';

const renderTemplate = await loadTemplates('settings/photo-work.html');
const modes = ['failed', 'damaged', 'missing', 'correction', 'ignored'];
/** @typedef {{bottleId:string, id:string, name:string, index:number, photo:import('../../../shared/types.js').Photo, key:string, kind:string, failed:string, skip:boolean, missing:boolean, correction:boolean, damaged:boolean}} Row */

/** Identifies missing derivatives independently of whether automation was enabled on upload.
 * @param {import('../../../shared/types.js').Collection} collection Current inventory.
 * @param {Parameters<typeof markPhoto>[0]} auth Account scope.
 * @param {Set<string>} broken Observations from the latest explicit check.
 * @return {Row[]} Own photos with actionable or excluded work.
 */
function candidates(collection, auth, broken) {
  const rows = [];
  for (const release of collection.bottlings) {
    for (const bottle of release.bottles) {
      for (const [index, photo] of (bottle.photos || []).entries()) {
        if (isReferencePhoto(photo) || broken.has(photo.path)) continue;
        const key = JSON.stringify([bottle.id, photo.id]);
        const skip = Boolean(markPhoto(auth, bottle.id, photo.id, 'skip'));
        const failed = markPhoto(auth, bottle.id, photo.id, 'failed');
        const adjustment = activePhotoAdjustment(photo);
        const invalidCutout = photo.cutout && broken.has(photo.cutout.path);
        const invalidEdit = adjustment && broken.has(adjustment.path);
        const missing = !photo.cutout;
        const correction = !adjustment && !invalidCutout && markPhoto(auth, bottle.id, photo.id, 'neutral') !== basePhotoPath(photo);
        const kind = invalidCutout ? 'cutout' : 'adjustment';
        rows.push({id: release.id, bottleId: bottle.id, photo, key, index, kind, skip, missing, correction,
          damaged: Boolean(invalidCutout || invalidEdit),
          failed: (failed === 'cutout' && missing || failed === 'adjustment' && correction) ? failed : '',
          name: [release.fullName || release.name, bottle.inventoryNumber, t('photoWork.photo', {count: index + 1})].filter(Boolean).join(' · ')});
      }
    }
  }
  return rows;
}

/** Creates an on-demand review panel with a single operation per selection.
 * @param {{state: Object, modal: Object}} options Live account and confirmation dialog.
 * @return {Record<string, (button: HTMLButtonElement) => Promise<void>>} Delegated actions.
 */
export function photoActions({state, modal}) {
  let mode = 'missing', page = 1, busy = false;
  const selected = new Set();
  /** @type {Row[]} */
  let rows = [];
  let displayMaxSide;
  let adjustCutouts = false;
  let owner;

  /** Produces one shared control scoped to this work list.
   * @param {string} command Local command.
   * @param {string} label Localized label.
   * @param {string=} value Row or filter key.
   * @param {boolean=} pressed Current toggle state.
   * @param {boolean=} disabled Whether the command is unavailable.
   * @return {import('../ui/render-plan.js').RenderPlan} Action button.
   */
  function control(command, label, value = '', pressed, disabled = false) {
    return actionButton({action: 'photo-work', label, wrapLabel: true, disabled, data: {command, value},
      icon: command === 'skip' ? (mode === 'ignored' ? resetIcon : closeIcon) : pressed ? successIcon : editIcon,
      variant: pressed || command === 'run' ? 'primary' : 'secondary',
      attributes: pressed === undefined ? {} : {'aria-pressed': String(pressed)}});
  }

  /** Updates only this settings panel. Other settings drafts are retained.
   * @param {HTMLElement} host Mounted work area.
   */
  function draw(host) {
    const visible = rows.filter(row => mode === 'ignored' ? row.skip : !row.skip && row[mode]);
    const data = paginate(visible, page, 12);
    page = data.page;
    replaceContent(host, composeMarkup(
      t('photoWork.scope'),
      actionToolbar(composeMarkup(modes.map(key => control('filter', t(`photoWork.${key}`) + ' (' +
        formatNumber(rows.filter(row => key === 'ignored' ? row.skip : !row.skip && row[key]).length) + ')', key, key === mode)))),
      !data.total ? t('photoWork.empty') : '',
      data.total && mode !== 'ignored' ? actionToolbar(control('run', t('photoWork.process', {count: selected.size}), '', undefined, !selected.size)) : '',
      composeMarkup(data.items.map(row => renderTemplate('photoRow', {
        src: displayImageUrl(row.photo.path, 'thumb'), label: row.name, name: row.name,
        open: actionButton({action: 'open', label: t('analytics.actions.view'), icon: eyeIcon, data: {id: row.id, 'bottle-id': row.bottleId}}),
        controls: actionToolbar(composeMarkup(
          row.skip ? '' : control('select', selected.has(row.key) ? t('warehouse.selection.clear') : t('common.actions.select'), row.key, selected.has(row.key)),
          control('skip', row.skip ? t('common.actions.undo') : t('photoWork.skip'), row.key)
        )),
      }))),
      data.pageCount > 1 ? paginationControls({...data, action: 'photo-work', data: {command: 'page'}, pageAttribute: 'page'}) : ''
    ));
  }

  /** Reloads authoritative records after the batch, including any concurrent edits.
   * @param {HTMLElement} host Mounted work area.
   * @param {boolean} initial Select a nonempty filter when opening.
   * @return {Promise<void>} Inventory projection has been refreshed.
   */
  async function load(host, initial) {
    const epoch = sessionRevision();
    replaceContent(host, loadingState(t('photoWork.inspect')));
    const collection = await request('/api/collection');
    if (!host.isConnected || epoch !== sessionRevision()) return;
    owner = host;
    displayMaxSide = collection.settings?.photoDisplayMaxSide;
    adjustCutouts = collection.settings?.photoAutomation?.adjustments === true;
    rows = candidates(collection, state.auth, damagedPaths(host.closest('.settings-section')));
    selected.clear();
    if (initial) {
      page = 1;
      mode = modes.find(key => rows.some(row => key === 'ignored' ? row.skip : !row.skip && row[key])) || 'missing';
    }
    draw(host);
  }

  /** Serializes local processing and guards each persistence request against stale source data.
   * @param {HTMLElement} host Mounted work area.
   * @return {Promise<void>} Batch completion.
   */
  async function processSelected(host) {
    const jobs = rows.filter(row => selected.has(row.key));
    const epoch = sessionRevision();
    const label = t('photoWork.process', {count: jobs.length});
    if (!jobs.length || !await modal.confirm(t('photoWork.title'), t('photoWork.confirm'), label) || !host.isConnected || epoch !== sessionRevision()) return;
    const controller = new AbortController();
    /** Stops the batch before another derivative can be submitted. */
    const cancel = () => {controller.abort();};
    const status = startBackgroundOperation('photo-work', t('photoWork.title'), label, 'preparing', false,
      {protectReload: true, minimizable: false, cancel});
    if (!status) return;
    status.signal.addEventListener('abort', () => controller.abort(), {once: true});
    let count = 0, failed = 0, unchanged = 0;
    try {
      for (const [index, row] of jobs.entries()) {
        if (epoch !== sessionRevision() || controller.signal.aborted || !host.isConnected) break;
        const kind = mode === 'failed' ? row.failed : mode === 'damaged' ? row.kind : mode === 'missing' ? 'cutout' : 'adjustment';
        const cutout = kind === 'cutout';
        const path = cutout ? row.photo.path : basePhotoPath(row.photo);
        try {
          const saved = await automatePhoto(row.bottleId, {id: row.photo.id, path},
            {cutout, adjustments: !cutout || adjustCutouts, displayMaxSide},
            stage => status.update(t('photoUpload.batch', {current: index + 1, count: jobs.length, message: row.name}), stage),
            controller.signal, row.photo);
          if (epoch !== sessionRevision()) break;
          if (!saved) {
            unchanged++;
            markPhoto(state.auth, row.bottleId, row.photo.id, 'neutral', path);
          } else count++;
          markPhoto(state.auth, row.bottleId, row.photo.id, 'failed', '');
        } catch (error) {
          if (controller.signal.aborted || epoch !== sessionRevision()) break;
          failed++;
          markPhoto(state.auth, row.bottleId, row.photo.id, 'failed', kind);
          if (error.status === 401 || error.status === 412) break;
        }
      }
    } finally {status.close();}
    if (epoch !== sessionRevision()) return;
    invalidateResourceCache();
    toast(t('photoWork.finished', {count, failed, unchanged}), failed > 0);
    if (host.isConnected) await load(host, false);
  }

  return {
    /** Handles explicit review, paging, selection and batch commands.
     * @param {HTMLButtonElement} button Mounted action.
     * @return {Promise<void>} Command completion.
     */
    'photo-work': async button => {
      const host = button.closest('.photo-work')?.querySelector('[data-photo-work]');
      if (!(host instanceof HTMLElement) || busy) return;
      const {command, value} = button.dataset;
      const previousFocus = [...host.querySelectorAll('button')].indexOf(button);
      busy = true;
      try {
        if (!command || host !== owner) return await load(host, true);
        if (command === 'run') return await processSelected(host);
        if (command === 'filter') {mode = value; page = 1; selected.clear();}
        if (command === 'page') page = Number(button.dataset.page);
        if (command === 'select') {
          if (selected.has(value)) selected.delete(value);
          else selected.add(value);
        }
        if (command === 'skip') {
          const row = rows.find(item => item.key === value);
          row.skip = Boolean(markPhoto(state.auth, row.bottleId, row.photo.id, 'skip', row.skip ? '' : '1'));
          selected.delete(value);
        }
        draw(host);
        if (command === 'select' || command === 'filter') host.querySelectorAll('button')[previousFocus]?.focus({preventScroll: true});
        if (command === 'page') host.scrollIntoView({block: 'start'});
      } finally {busy = false;}
    },
  };
}
