import {newCreationId} from '../domain/creation-id.js';
import {fileAccept, validateFile} from '../features/files.js';
import {request} from '../api.js';
import {t, formatNumber, currentLanguage} from '../i18n/index.js';
import {loadTemplates} from '../ui/templates.js';
import {composeMarkup} from '../ui/render-plan.js';
import {pageHeader, sectionHeader, backNavigation} from '../ui/headers.js';
import {actionButton, actionLink} from '../ui/buttons.js';
import {plusIcon, editIcon, deleteIcon, downloadIcon, successIcon, chevronRightIcon} from '../ui/action-icons.js';
import {panel, detailField, detailGrid, emptyState} from '../ui/content.js';
import {areaInput, textInput, selectInput} from '../ui/fields.js';
import {modalFooter} from '../ui/modal-layout.js';
import {formatDate, formatMoney, formatFileSize} from '../ui/format.js';
import {readBlobAsDataUrl} from '../features/media-io.js';

const renderTemplate = await loadTemplates('casks/casks.html');
const endpoint = '/api/cask-participations';
const kinds = ['bottles', 'fraction', 'full'];
const phases = ['maturing', 'bottled', 'completed', 'cancelled'];

/** Returns the localized field and editor labels for the current language.
 * @param {string} key Internal label identifier.
 * @return {string} Translated label.
 */
function label(key) {
  return t(({name: 'cask.name', provider: 'cask.provider', reference: 'cask.reference', acquiredOn: 'cask.acquiredOn', price: 'cask.price', currency: 'cask.currency', notes: 'cask.notes', distillery: 'cask.distillery', caskNumber: 'cask.caskNumber', caskType: 'cask.caskType', distilledOn: 'cask.distilledOn', expectedOn: 'cask.expectedOn', bottledOn: 'cask.bottledOn', volume: 'cask.volume', fill: 'cask.fill', fillAbv: 'cask.fillAbv', storage: 'cask.storage', received: 'cask.received', percent: 'cask.percent', expected: 'cask.expected', addContract: 'cask.addContract', edit: 'cask.edit', addPosition: 'cask.addPosition', addFile: 'cask.addFile', receive: 'cask.receive'})[key]);
}

/** Maps lifecycle IDs to fixed translation keys.
 * @param {string} value Lifecycle ID.
 * @return {string} Localized lifecycle.
 */
function phaseLabel(value) {
  return t(({maturing: 'cask.phase.maturing', bottled: 'cask.phase.bottled', completed: 'cask.phase.completed', cancelled: 'cask.phase.cancelled', partial: 'cask.phase.partial', due: 'cask.phase.due'})[value]);
}

/** Maps entitlement IDs to fixed translation keys.
 * @param {string} value Entitlement ID.
 * @return {string} Localized entitlement.
 */
function kindLabel(value) {
  return t(({bottles: 'cask.kind.bottles', fraction: 'cask.kind.fraction', full: 'cask.kind.full'})[value]);
}

/** Formats an exact or intentionally approximate calendar date.
 * @param {string} value Stored ISO date or prefix.
 * @return {string} Display date with its original precision.
 */
function date(value) {
  if (!value) return '–';
  if (value.length === 4) return value;
  if (value.length === 7) return new Intl.DateTimeFormat(currentLanguage(), {month: 'long', year: 'numeric', timeZone: 'UTC'}).format(new Date(value + '-01T00:00:00Z'));
  return formatDate(value);
}

/** Counts delivered physical bottles, including historical inventory.
 * @param {!Object} position Cask position.
 * @return {number} Delivered units.
 */
function count(position) {return position.deliveries.reduce((sum, item) => sum + item.bottleIds.length, 0);}

/** Formats the entitlement and the recorded delivery quantity.
 * @param {!Object} position Cask position.
 * @return {string} Display quantity.
 */
function quantity(position) {return formatNumber(count(position)) + ' / ' + (position.expected == null ? '–' : formatNumber(position.expected));}

/** Sums contractual entitlement, retaining uncertainty for an unknown yield.
 * @param {!Object[]} positions Contract positions.
 * @return {number|null} Known expected quantity, or null.
 */
function expectedCount(positions) {return positions.some(item => item.expected === null) ? null : positions.reduce((sum, item) => sum + item.expected, 0);}

/** Determines display state without modifying contractual lifecycle data.
 * @param {!Object} position Cask position.
 * @return {string} Translation suffix.
 */
function phase(position) {
  if (position.phase === 'cancelled') return 'cancelled';
  if (position.phase === 'completed' || position.expected !== null && count(position) >= position.expected) return 'completed';
  if (count(position)) return 'partial';
  if (position.phase === 'bottled') return 'bottled';
  if (position.expectedOn && position.expectedOn <= new Date().toISOString().slice(0, 10)) return 'due';
  return 'maturing';
}

/** Renders a lifecycle badge.
 * @param {!Object} position Cask position.
 * @return {!import('../ui/render-plan.js').RenderPlan} Status badge.
 */
function status(position) {
  const value = phase(position);
  return renderTemplate('status', {className: 'cask-status-' + value, label: phaseLabel(value)});
}

/** Formats ownership without assuming a bottle count for full or fractional casks.
 * @param {!Object} position Cask position.
 * @return {string} Entitlement label.
 */
function share(position) {
  return position.kind === 'bottles' ? t('cask.kind.bottles') : kindLabel(position.kind) + ' · ' + formatNumber(position.percent) + ' %';
}

/** Creates an independently loaded view and its editor actions.
 * @param {!Object} options Application view dependencies.
 * @return {!Object} View interface.
 */
export function createCaskView({state, shell, navigate, showModal, closeModal, confirmAction, action}) {
  /** Returns the active cask projection or a safe empty state.
   * @return {!Object} Current independent projection.
   */
  function data() {return state.caskResource || {contracts: [], distilleries: [], bottlings: []};}

  /** Renders a delegated action scoped to the current contract and position.
   * @param {string} mode Action identifier.
   * @param {string} label Label.
   * @param {!Object=} contract Contract record.
   * @param {string=} child Position or document identifier.
   * @param {!Object=} props Button appearance.
   * @return {!import('../ui/render-plan.js').RenderPlan} Action button.
   */
  function button(mode, label, contract = {}, child = '', props = {}) {
    return actionButton({action: 'cask-action', label, data: {mode, id: contract.id || '', child}, ...props});
  }

  /** Renders labeled information without exposing raw markup.
   * @param {Array<Array<*>>} values Label suffix and formatted value pairs.
   * @return {!import('../ui/render-plan.js').RenderPlan} Detail grid.
   */
  function facts(values) {
    return detailGrid(composeMarkup(values.map(([key, value]) => detailField({label: label(key), value: value || '–'}))), {columns: 2, tag: 'dl'});
  }

  /** Renders the overview contract card.
   * @param {!Object} contract Contract with cask positions.
   * @return {!import('../ui/render-plan.js').RenderPlan} Contract panel.
   */
  function card(contract) {
    return panel({className: 'cask-card', content: renderTemplate('card', {
      header: sectionHeader({title: contract.name, description: [contract.provider, contract.reference].filter(Boolean).join(' · '), className: 'cask-card-head', actions: button('open', t('cask.details'), contract, '', {icon: chevronRightIcon, responsive: true})}),
      meta: t('cask.positionCount', {count: contract.positions.length}) + ' · ' + (expectedCount(contract.positions) === null ? t('cask.unknownYield') : t('cask.expectedCount', {count: expectedCount(contract.positions)})),
      price: contract.price == null ? '–' : formatMoney(contract.price, contract.currency),
      rows: composeMarkup(contract.positions.length ? contract.positions.map(position => renderTemplate('row', {name: position.name, share: [position.caskNumber, position.caskType, share(position)].filter(Boolean).join(' · '), date: date(position.expectedOn), received: quantity(position), status: status(position)})) : [emptyState({description: t('cask.emptyPositions')})]),
    })});
  }

  /** Renders a cask with receipt history and inventory actions.
   * @param {!Object} contract Owning contract.
   * @param {!Object} position Cask record.
   * @return {!import('../ui/render-plan.js').RenderPlan} Position surface.
   */
  function positionCard(contract, position) {
    const distillery = data().distilleries.find(item => item.id === position.distilleryId);
    const deliveries = position.deliveries.map(item => {
      const bottling = data().bottlings.find(b => b.id === item.bottlingId);
      return renderTemplate('document', {name: (bottling?.name || t('cask.removedBottling')) + ' · ' + formatNumber(item.bottleIds.length), size: formatDate(item.date), actions: bottling ? actionLink({href: '/?bottling=' + encodeURIComponent(bottling.id), label: t('cask.viewBottling'), size: 'small'}) : ''});
    });
    return panel({className: 'cask-position', content: renderTemplate('position', {
      header: sectionHeader({title: position.name, description: share(position), className: 'cask-card-head', actions: button('edit-position', t('cask.edit'), contract, position.id, {icon: editIcon, responsive: true})}),
      status: status(position), received: quantity(position) + ' ' + t('cask.bottlesReceived'),
      facts: facts([['distillery', distillery?.name], ['caskNumber', position.caskNumber], ['caskType', position.caskType], ['distilledOn', date(position.distilledOn)], ['expectedOn', date(position.expectedOn)], ['bottledOn', date(position.bottledOn)], ['price', position.price == null ? '' : formatMoney(position.price, contract.currency)], ['volume', position.volume == null ? '' : formatNumber(position.volume) + ' l'], ['fill', position.fill == null ? '' : formatNumber(position.fill) + ' l'], ['fillAbv', position.fillAbv == null ? '' : formatNumber(position.fillAbv) + ' %'], ['storage', position.storage], ['notes', position.notes]].filter(([key, value]) => ['caskType', 'distilledOn', 'expectedOn', 'price'].includes(key) || Boolean(value && value !== '–'))),
      deliveries: composeMarkup(deliveries),
      actions: composeMarkup(button('remove-position', t('cask.delete'), contract, position.id, {icon: deleteIcon, variant: 'text'}), button('receive', t('cask.receive'), contract, position.id, {icon: plusIcon, variant: 'secondary', disabled: ['completed', 'cancelled'].includes(phase(position))})),
    })});
  }

  /** Renders the contract detail in the established responsive panel layout.
   * @param {!Object} contract Current contract.
   * @return {!import('../ui/render-plan.js').RenderPlan} Detail content.
   */
  function detail(contract) {
    return renderTemplate('detail', {
      contract: panel({content: composeMarkup(sectionHeader({title: t('cask.contract'), actions: button('edit-contract', t('cask.edit'), contract, '', {icon: editIcon, responsive: true})}), facts([['provider', contract.provider], ['reference', contract.reference], ['acquiredOn', date(contract.acquiredOn)], ['price', contract.price == null ? '' : formatMoney(contract.price, contract.currency)], ['expected', expectedCount(contract.positions) === null ? '–' : formatNumber(expectedCount(contract.positions))], ['received', formatNumber(contract.positions.reduce((sum, item) => sum + count(item), 0))], ['notes', contract.notes]]), button('remove-contract', t('cask.deleteContract'), contract, '', {variant: 'text', icon: deleteIcon}))}),
      positions: renderTemplate('stack', {items: composeMarkup(sectionHeader({title: t('cask.positions') + ' (' + formatNumber(contract.positions.length) + ')', actions: button('add-position', t('cask.addPosition'), contract, '', {icon: plusIcon, responsive: true})}), contract.positions.length ? contract.positions.map(position => positionCard(contract, position)) : emptyState({description: t('cask.emptyPositions')}))}),
      documents: panel({content: composeMarkup(sectionHeader({title: t('cask.documents'), actions: button('add-file', t('cask.addFile'), contract, '', {icon: plusIcon, responsive: true})}), contract.files.length ? contract.files.map(file => renderTemplate('document', {name: file.name, size: formatFileSize(file.size), actions: composeMarkup(actionLink({href: endpoint + '/' + contract.id + '/files/' + file.id, label: t('cask.download'), icon: downloadIcon, iconOnly: true}), button('remove-file', t('cask.delete'), contract, file.id, {icon: deleteIcon, iconOnly: true}))})) : emptyState({description: t('cask.emptyFiles')}))}),
    });
  }

  /** Paints the active overview or selected contract.
   * @return {void} No return value.
   */
  function render() {
    const contract = data().contracts.find(item => item.id === state.selected);
    shell(renderTemplate('page', {
      header: contract ? pageHeader({title: contract.name, preTitle: backNavigation('goto-casks', t('cask.title')), intro: contract.provider}) : pageHeader({title: t('cask.title'), eyebrow: t('cask.eyebrow'), intro: t('cask.intro'), preTitle: backNavigation('goto-home', t('cask.collection')), actions: button('add-contract', t('cask.addContract'), {}, '', {icon: plusIcon, variant: 'primary'})}),
      body: contract ? detail(contract) : composeMarkup(data().contracts.length ? renderTemplate('summary', {count: t('cask.contractCount', {count: data().contracts.length}), positions: t('cask.positionCount', {count: data().contracts.reduce((sum, item) => sum + item.positions.length, 0)})}) : '', renderTemplate('stack', {items: data().contracts.length ? composeMarkup(data().contracts.map(card)) : emptyState({description: t('cask.emptyContracts')})})),
    }));
  }

  /** Constructs form controls for one editor.
   * @param {string} mode Editor mode.
   * @param {!Object} contract Owning contract.
   * @param {!Object} position Existing position, if applicable.
   * @return {import('../ui/render-plan.js').RenderPlan|string} Controls.
   */
  function editorFields(mode, contract, position) {
    const editingPosition = mode.includes('position');
    const record = editingPosition ? position : contract;
    /** Returns an input for the selected editor record.
     * @param {string} key Field identifier.
     * @param {!Object=} options Input options.
     * @return {!import('../ui/render-plan.js').RenderPlan} Labeled input.
     */
    const field = (key, options = {}) => textInput(label(key), key, record[key] ?? '', options);
    const numeric = {type: 'number', min: 0, step: 'any'};
    const approximate = {description: t('cask.dateHint')};
    if (mode === 'add-file') return renderTemplate('fileInput', {attributes: {accept: fileAccept}});
    if (mode === 'receive') return composeMarkup(
      selectInput(t('cask.targetBottling'), 'bottlingId', [['', t('cask.newBottling')], ...data().bottlings.map(b => [b.id, b.name])]),
      textInput(t('cask.name'), 'name', position.name, {description: t('cask.newNameHint')}),
      textInput(t('cask.count'), 'count', position.expected == null ? 1 : Math.min(1000, position.expected - count(position)), {type: 'number', min: 1, max: Math.min(1000, position.expected == null ? 1000 : position.expected - count(position)), step: 1, required: true}),
      textInput(t('cask.bottleVolume'), 'volumeMl', 700, {...numeric, min: 1}),
      textInput(t('cask.bottlePrice'), 'price', '', {...numeric, disabled: !contract.currency}));
    if (!editingPosition) return composeMarkup(field('name', {required: true, full: true}), field('provider'), field('reference'), field('acquiredOn', {type: 'date'}), field('price', numeric), field('currency', {maxlength: 3, placeholder: 'EUR'}), areaInput(t('cask.notes'), 'notes', record.notes || ''));
    return composeMarkup(field('name', {required: true, full: true}), selectInput(t('cask.kind'), 'kind', kinds.map(kind => [kind, kindLabel(kind)]), record.kind || 'bottles'),
      field('percent', {...numeric, max: 100, description: t('cask.percentHint')}), field('expected', {...numeric, min: 1, step: 1, description: t('cask.expectedHint')}),
      selectInput(t('cask.status'), 'phase', phases.map(value => [value, phaseLabel(value)]), record.phase || 'maturing'),
      selectInput(t('cask.distillery'), 'distilleryId', [['', '–'], ...data().distilleries.map(item => [item.id, item.name])], record.distilleryId),
      field('caskNumber'), field('caskType'), field('distilledOn', approximate), field('expectedOn', approximate), field('bottledOn', {type: 'date'}), field('price', {...numeric, disabled: !contract.currency}), field('volume', numeric), field('fill', numeric), field('fillAbv', {...numeric, max: 100}), field('storage'), areaInput(t('cask.notes'), 'notes', record.notes || ''));
  }

  /** Opens an editor with a stable retry identifier and snapshot revision.
   * @param {string} mode Editor mode.
   * @param {!Object=} contract Owning contract.
   * @param {!Object=} position Position.
   * @return {void} No return value.
   */
  function openEditor(mode, contract = {}, position = {}) {
    const title = {'add-contract': 'addContract', 'edit-contract': 'edit', 'add-position': 'addPosition', 'edit-position': 'edit', 'add-file': 'addFile', receive: 'receive'}[mode];
    showModal(label(title), renderTemplate('form', {
      attributes: {'data-operation': mode, 'data-id': contract.id || '', 'data-position': position.id || '', 'data-revision': contract.revision || '', 'data-creation-id': newCreationId()},
      fields: editorFields(mode, contract, position),
      footer: modalFooter(composeMarkup(actionButton({label: t('common.actions.cancel'), action: 'close-modal'}), actionButton({label: t('cask.save'), icon: successIcon, variant: 'primary', type: 'submit'}))),
    }), true);
  }

  /** Dispatches a scoped control without accepting identifiers from another contract.
   * @param {*} control Delegated control.
   * @return {*} Navigation or modal result.
   */
  function handleAction(control) {
    const {mode, id, child} = control.dataset;
    const contract = data().contracts.find(item => item.id === id);
    if (mode === 'add-contract') return openEditor(mode);
    if (!contract) return;
    if (mode === 'open') return navigate('casks', id);
    const position = contract.positions.find(item => item.id === child);
    if (mode.startsWith('remove-')) {
      const suffix = mode === 'remove-contract' ? '' : mode === 'remove-file' ? '/files/' + child : '/positions/' + child;
      return confirmAction(t('cask.delete'), t(mode === 'remove-file' ? 'cask.deleteFileHint' : 'cask.deleteHint'), async () => {
        const outcome = await action(() => request(endpoint + '/' + id + suffix, {method: 'DELETE', headers: {'If-Match': contract.revision}}));
        if (outcome.ok && mode === 'remove-contract') await navigate('casks', null);
        return outcome.ok;
      });
    }
    return openEditor(mode, contract, position);
  }

  /** Persists the active editor using the revision captured at open time.
   * @param {HTMLFormElement} form Active modal form.
   * @param {boolean=} leave Navigation guard is saving before leaving.
   * @return {Promise<boolean>} Whether durable persistence succeeded.
   */
  async function save(form, leave = false) {
    if (!form.reportValidity()) return false;
    const {operation, id, position, revision, creationId} = form.dataset;
    const submit = /** @type {HTMLButtonElement} */ (form.querySelector('[type=submit]'));
    if (submit.disabled) return false;
    submit.disabled = true;
    try {
      const input = /** @type {Record<string, *>} */ (Object.fromEntries(new FormData(form)));
      for (const key of ['price', 'percent', 'expected', 'volume', 'fill', 'fillAbv', 'count', 'volumeMl']) {
        if (Object.hasOwn(input, key)) input[key] = input[key] === '' ? null : Number(input[key]);
      }
      input.creationId = creationId;
      const base = endpoint + (id ? '/' + id : '');
      const suffix = operation === 'add-position' ? '/positions' : operation === 'edit-position' ? '/positions/' + position : operation === 'receive' ? '/positions/' + position + '/deliveries' : operation === 'add-file' ? '/files' : '';
      const result = await action(async () => {
        if (operation === 'add-file') {
          const file = /** @type {File} */ (input.file);
          validateFile(file);
          input.filename = file.name;
          input.data = await readBlobAsDataUrl(file, () => Error(t('cask.fileReadError')));
          delete input.file;
        }
        return request(base + suffix, {method: operation.startsWith('edit-') ? 'PATCH' : 'POST', headers: revision ? {'If-Match': revision} : {}, body: JSON.stringify(input)});
      });
      if (result.ok && !leave) {
        closeModal();
        if (operation === 'add-contract') await navigate('casks', result.value.id);
      }
      return result.ok;
    } finally {submit.disabled = false;}
  }

  return {render, handleAction, save};
}
