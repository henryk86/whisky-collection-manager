import {request, sessionRevision, invalidateResourceCache, resourceDomainRevision} from '../api.js';
import {isReferencePhoto, basePhotoPath, activePhotoAdjustment, displayPhotoPath} from '../../../shared/photo-images.js';
import {t, formatNumber} from '../i18n/index.js';
import {maintenance, maintenanceLink, maintenanceList} from './maintenance.js';
import {actionButton} from '../ui/buttons.js';
import {eyeIcon, editIcon, closeIcon, resetIcon, successIcon} from '../ui/action-icons.js';
import {actionToolbar} from '../ui/content.js';
import {composeMarkup} from '../ui/render-plan.js';
import {replaceContent} from '../ui/dom-renderer.js';
import {displayImageUrl, formatDateTime} from '../ui/format.js';
import {paginate, SETTINGS_LIST_PAGE_SIZE} from '../domain/pagination.js';
import {toast, startBackgroundOperation} from '../ui/notifications.js';
import {damagedPaths} from './inventory-check.js';
import {markPhoto} from './photo-work-state.js';
import {automatePhoto} from './photos.js';
import {loadTemplates} from '../ui/templates.js';

const renderTemplate = await loadTemplates('settings/maintenance.html');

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
  let checked, revision;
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
    const rowAction = command === 'select' || command === 'skip';
    return actionButton({action: 'photo-work', label, ariaLabel: command === 'select' && pressed ? t('warehouse.selection.clear') : undefined, responsive: rowAction, wrapLabel: !rowAction, disabled, data: {command, value},
      icon: command === 'skip' ? (mode === 'ignored' ? resetIcon : closeIcon) : pressed || command === 'select' ? successIcon : command === 'filter' ? eyeIcon : editIcon,
      variant: pressed || command === 'run' ? 'primary' : 'secondary',
      attributes: pressed === undefined ? {} : {'aria-pressed': String(pressed)}});
  }

  /** Updates only this settings panel. Other settings drafts are retained.
   * @param {HTMLElement} host Mounted work area.
   */
  function draw(host) {
    const visible = rows.filter(row => mode === 'ignored' ? row.skip : !row.skip && row[mode]);
    const data = paginate(visible, page);
    page = data.page;
    host.hidden = false;
    replaceContent(host, renderTemplate('results', {
      date: t('photoWork.checked', {date: formatDateTime(checked)}), body: composeMarkup(
      mode === 'damaged' ? t('photoWork.scope') : '',
      actionToolbar(composeMarkup(modes.map(key => control('filter', t(`photoWork.${key}`) + ' (' +
        formatNumber(rows.filter(row => key === 'ignored' ? row.skip : !row.skip && row[key]).length) + ')', key, key === mode)))),
      !data.total ? t('photoWork.empty') : '',
      data.total && mode !== 'ignored' ? actionToolbar(control('run', t('photoWork.process', {count: selected.size}), '', undefined, !selected.size)) : '',
      data.total ? maintenanceList(data, t('detail.actions.addPhotosShort'), 'photo-work', composeMarkup(data.items.map(row => renderTemplate('photoRow', {
        thumbnail: renderTemplate('thumbnail', {src: displayImageUrl(row.damaged ? row.photo.path : displayPhotoPath(row.photo), 'thumb')}), name: row.name,
        edit: row.damaged ? '' : actionButton({action: 'photo-editor-open', label: t('common.actions.edit'), icon: editIcon,
          responsive: true, ariaLabel: t('common.actions.editNamed', {name: row.name}), data: {id: row.bottleId, 'photo-id': row.photo.id}}),
        open: maintenanceLink(row, 'photo-' + row.key),
        select: row.skip ? '' : control('select', t('common.actions.select'), row.key, selected.has(row.key)),
        skip: control('skip', row.skip ? t('common.actions.undo') : t('photoWork.skip'), row.key),
      })))) : ''
    )}));
  }

  /** Reloads authoritative records after the batch, including any concurrent edits.
   * @param {HTMLElement} host Mounted work area.
   * @param {boolean} initial Select a nonempty filter when opening.
   * @return {Promise<void>} Inventory projection has been refreshed.
   */
  async function load(host, initial) {
    const epoch = sessionRevision();
    const trigger = host.closest('.photo-work')?.querySelector('button');
    trigger?.setAttribute('aria-busy', 'true');
    let collection;
    try {collection = await request('/api/collection');}
    finally {trigger?.removeAttribute('aria-busy');}
    if (!host.isConnected || epoch !== sessionRevision()) return;
    owner = maintenance(state);
    revision = resourceDomainRevision('collection');
    checked = new Date().toISOString();
    owner.photosView = target => {
      if (!(target instanceof HTMLElement)) return;
      draw(target);
      if (revision !== resourceDomainRevision('collection') && !busy) {
        busy = true;
        load(target, false).catch(error => toast(error.message, true)).finally(() => {busy = false;});
      }
    };
    displayMaxSide = collection.settings?.photoDisplayMaxSide;
    adjustCutouts = collection.settings?.photoAutomation?.adjustments === true;
    owner.refreshPhotoFindings = (refresh = true) => {
      rows = candidates(collection, state.auth, damagedPaths(state));
      const current = new Set(rows.filter(row => !row.skip && row[mode]).map(row => row.key));
      for (const key of selected) if (!current.has(key)) selected.delete(key);
      if (refresh) {
        const target = document.querySelector('[data-photo-work]');
        if (target instanceof HTMLElement) draw(target);
      }
    };
    owner.refreshPhotoFindings(false);
    if (initial) {
      selected.clear();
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
    selected.clear();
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
      const finding = button.dataset.command === 'finding';
      const host = finding ? button.closest('[data-settings-panel]')?.querySelector('[data-photo-work]') :
        button.closest('.photo-work')?.querySelector('[data-photo-work]');
      if (!(host instanceof HTMLElement) || busy) return;
      const {command, value} = button.dataset;
      const previousFocus = [...host.querySelectorAll('button')].indexOf(button);
      busy = true;
      try {
        if (finding) {
          await load(host, false);
          if (!host.isConnected || maintenance(state) !== owner) return;
          const row = rows.find(item => item.key === value && item.damaged);
          if (!row) return toast(t('photoWork.unavailable'), true);
          mode = row.skip ? 'ignored' : 'damaged';
          selected.clear();
          const matches = rows.filter(item => row.skip ? item.skip : !item.skip && item.damaged);
          page = Math.floor(matches.indexOf(row) / SETTINGS_LIST_PAGE_SIZE) + 1;
          draw(host);
          const target = Array.from(host.querySelectorAll('button[data-value]')).find(el => el.getAttribute('data-value') === value);
          if (target instanceof HTMLElement) {
            target.focus({preventScroll: true});
            target.scrollIntoView({block: 'center'});
          }
          return;
        }
        if (!command || maintenance(state) !== owner) return await load(host, true);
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
        if (command === 'page') host.querySelector('.distillery-list')?.scrollIntoView({block: 'start'});
      } finally {busy = false;}
    },
  };
}
