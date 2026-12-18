import {newCreationId} from '../domain/creation-id.js';
import {validateFile} from '../features/files.js';
import {request} from '../api.js';
import {t, formatNumber} from '../i18n/index.js';
import {loadTemplates} from '../ui/templates.js';
import {composeMarkup} from '../ui/render-plan.js';
import {replaceContent} from '../ui/dom-renderer.js';
import {pageHeader, sectionHeader, backNavigation, headingMeta} from '../ui/headers.js';
import {actionButton, actionLink} from '../ui/buttons.js';
import {plusIcon, editIcon, deleteIcon, closeIcon, successIcon, chevronRightIcon, locationIcon} from '../ui/action-icons.js';
import {panel, detailField, detailGrid, emptyState, divider, actionToolbar} from '../ui/content.js';
import {renderDocumentAttachments} from '../ui/bottle-attachments.js';
import {renderBottleDocumentAction} from '../ui/bottle-photos.js';
import {toast} from '../ui/notifications.js';
import {areaInput, textInput, selectInput} from '../ui/fields.js';
import {modalFooter} from '../ui/modal-layout.js';
import {formatDate, formatMoney, formatPartialDate} from '../ui/format.js';
import {readBlobAsDataUrl} from '../features/media-io.js';
import {metric, metricGrid} from './analytics-components.js';
import {collectionModeToggle} from '../ui/collection-mode-toggle.js';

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

/** Preserves the stored precision of a calendar date.
 * @param {string} value ISO calendar date or prefix.
 * @return {string} Display date, or empty content if unset.
 */
function date(value) {return value ? formatPartialDate(value) : '';}

/** Returns today's date in the user's local calendar for the shared native date input.
 * @return {string} YYYY-MM-DD in the browser's local time zone.
 */
function localCalendarDate() {
  const today = new Date();
  const year = String(today.getFullYear()).padStart(4, '0');
  const month = String(today.getMonth() + 1).padStart(2, '0');
  const day = String(today.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** Counts delivered physical bottles, including historical inventory.
 * @param {!Object} position Cask position.
 * @return {number} Delivered units.
 */
function count(position) {return (position.deliveries || []).reduce((sum, item) => sum + item.bottleIds.length, 0);}

/** Formats the entitlement and the recorded delivery quantity.
 * @param {!Object} position Cask position.
 * @return {string} Display quantity.
 */
function quantity(position) {return formatNumber(count(position)) + (position.expected == null ? '' : ' / ' + formatNumber(position.expected));}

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
  const theme = ({due: 'open', partial: 'open', completed: 'closed', cancelled: 'empty'})[value];
  return renderTemplate('status', {className: 'cask-status-' + value + (theme ? ' ' + theme : ''), label: phaseLabel(value)});
}

/** Formats ownership without assuming a bottle count for full or fractional casks.
 * @param {!Object} position Cask position.
 * @return {string} Entitlement label.
 */
function share(position) {
  return position.kind === 'bottles' ? t('cask.kind.bottles') : kindLabel(position.kind) + ' · ' + formatNumber(position.percent) + ' %';
}

/** Lists each known contributing distillery exactly once, in position order.
 * @param {!Object} contract Participation containing cask positions.
 * @param {!Object[]} distilleries Collection distillery catalog.
 * @return {string} Comma-separated distillery names, or empty text if unknown.
 */
function contractDistilleries(contract, distilleries) {
  const namesById = new Map(distilleries.map(item => [item.id, item.name]));
  const names = contract.positions.map(position => namesById.get(position.distilleryId)?.trim()).filter(Boolean);
  return [...new Set(names)].join(', ');
}

/** Creates an independently loaded view and its editor actions.
 * @param {!Object} options Application view dependencies.
 * @return {!Object} View interface.
 */
export function createCaskView({state, shell, navigate, showModal, closeModal, confirmAction, registerCleanup, action}) {
  /** Returns the active cask projection or a safe empty state.
   * @return {!Object} Current independent projection.
   */
  function data() {return state.caskResource || {contracts: [], distilleries: [], bottlings: []};}

  // Pending documents belong to their modal form, never a global collection record.
  const pendingDocuments = new WeakMap();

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
   * @return {import('../ui/render-plan.js').RenderPlan|string} Detail grid or empty content.
   */
  function facts(values) {
    const present = values.filter(([, value]) => value != null && !['', '–', '-'].includes(String(value).trim()));
    return present.length ? detailGrid(composeMarkup(present.map(([key, value]) => detailField({label: label(key), value}))), {columns: 2, tag: 'dl'}) : '';
  }

  /** Renders an existing selected document with the shared detail photo surface.
   * @param {!Object} contract Participation.
   * @return {import('../ui/render-plan.js').RenderPlan|string} Selected image or no content.
   */
  function cover(contract) {
    const file = contract.files.find(item => item.role === 'primaryImage');
    if (!file) return '';
    const url = `${endpoint}/${encodeURIComponent(contract.id)}/files/${encodeURIComponent(file.id)}/image`;
    return renderTemplate('cover', {imageUrl: url, alt: file.name, title: contract.name});
  }

  /** Renders the overview contract card.
   * @param {!Object} contract Contract with cask positions.
   * @return {!import('../ui/render-plan.js').RenderPlan} Contract panel.
   */
  function card(contract) {
    return panel({className: 'cask-card', content: renderTemplate('card', {
      cover: cover(contract),
      header: sectionHeader({title: contract.name, description: [contract.provider, contract.reference].filter(Boolean).join(' · '),
        layout: 'tasting-panel-heading', actions: button('open', t('cask.details'), contract, '', {icon: chevronRightIcon, responsive: true})}),
      meta: t('cask.positionCount', {count: contract.positions.length}) + ' · ' + (expectedCount(contract.positions) === null ? t('cask.unknownYield') : t('cask.expectedCount', {count: expectedCount(contract.positions)})),
      price: contract.price == null ? '' : renderTemplate('cardPrice', {price: formatMoney(contract.price, contract.currency)}),
      table: contract.positions.length ? renderTemplate('table', {
        dateHeading: contract.positions.some(position => position.expectedOn) ? renderTemplate('dateHeading', {}) : '',
        rows: composeMarkup(contract.positions.map(position => renderTemplate('row', {name: position.name, share: [position.caskNumber, position.caskType, share(position)].filter(Boolean).join(' · '), date: contract.positions.some(item => item.expectedOn) ? renderTemplate('rowDate', {date: position.expectedOn ? date(position.expectedOn) : ''}) : '', received: quantity(position), status: status(position)}))),
      }) : emptyState({description: t('cask.emptyPositions')}),
    })});
  }

  /** Renders a cask with receipt history and inventory actions.
   * @param {!Object} contract Owning contract.
   * @param {!Object} position Cask record.
   * @return {!import('../ui/render-plan.js').RenderPlan} Position surface.
   */
  function positionCard(contract, position) {
    const distillery = data().distilleries.find(item => item.id === position.distilleryId);
    const positionFacts = facts([['distillery', distillery?.name], ['caskNumber', position.caskNumber],
      ['caskType', position.caskType], ['distilledOn', date(position.distilledOn)],
      ['expectedOn', date(position.expectedOn)], ['bottledOn', date(position.bottledOn)],
      ['price', position.price == null ? '' : formatMoney(position.price, contract.currency)],
      ['volume', position.volume == null ? '' : formatNumber(position.volume) + ' l'],
      ['fill', position.fill == null ? '' : formatNumber(position.fill) + ' l'],
      ['fillAbv', position.fillAbv == null ? '' : formatNumber(position.fillAbv) + ' %'],
      ['storage', position.storage], ['notes', position.notes]]);
    const deliveries = position.deliveries.length ? renderTemplate('deliveryTable', {
      rows: composeMarkup(position.deliveries.map(item => {
        const bottling = data().bottlings.find(b => b.id === item.bottlingId);
        return renderTemplate('deliveryRow', {
          name: bottling?.name || t('cask.removedBottling'),
          received: formatNumber(item.bottleIds.length),
          date: formatDate(item.date),
          actions: bottling ? actionLink({href: '/?bottling=' + encodeURIComponent(bottling.id),
            label: t('cask.viewBottling'), icon: chevronRightIcon, responsive: true}) : '',
        });
      })),
    }) : '';
    return panel({className: 'cask-position', content: renderTemplate('position', {
      header: sectionHeader({
        title: position.name, description: share(position), layout: 'tasting-panel-heading',
        className: 'ds-heading-actions-stack-mobile', actionsBare: true,
        actions: actionToolbar(composeMarkup(
          button('receive', t('cask.receive'), contract, position.id, {icon: plusIcon, responsive: true, disabled: ['completed', 'cancelled'].includes(phase(position)) || (position.expected != null && count(position) >= position.expected)}),
          button('edit-position', t('cask.edit'), contract, position.id, {icon: editIcon, responsive: true}),
          button('remove-position', t('cask.delete'), contract, position.id, {icon: deleteIcon, variant: 'destructive', responsive: true}),
        )),
      }),
      status: status(position), received: quantity(position) + ' ' + t('cask.bottlesReceived'),
      facts: positionFacts ? composeMarkup(divider(), positionFacts) : '',
      deliveries: deliveries ? composeMarkup(divider(), deliveries) : '',
    })});
  }

  /** Renders contract metadata, casks and attachments in the same stacked
   * section/panel structure used by WCM's other detail views.
   * @param {!Object} contract Current contract.
   * @return {!import('../ui/render-plan.js').RenderPlan} Detail content.
   */
  function detail(contract) {
    const received = contract.positions.reduce((sum, item) => sum + count(item), 0);
    return renderTemplate('detail', {
      detailClass: cover(contract) ? 'two-col detail-summary-grid' : '',
      cover: cover(contract),
      contract: panel({content: composeMarkup(
        sectionHeader({
          title: t('cask.contractDetails'),
          className: 'detail-facts-heading',
          actions: composeMarkup(
            button('edit-contract', t('cask.edit'), contract, '', {icon: editIcon, responsive: true}),
            button('remove-contract', t('cask.deleteContract'), contract, '', {variant: 'destructive', icon: deleteIcon, responsive: true}),
          ),
        }),
        facts([['provider', contract.provider], ['reference', contract.reference], ['acquiredOn', date(contract.acquiredOn)],
          ['price', contract.price == null ? '' : formatMoney(contract.price, contract.currency)],
          ['expected', expectedCount(contract.positions) === null ? '' : formatNumber(expectedCount(contract.positions))],
          ['received', formatNumber(received)], ['notes', contract.notes]]),
      )}),
      positionsHeading: sectionHeader({
        title: t('cask.positions') + ' (' + formatNumber(contract.positions.length) + ')',
        className: 'ds-heading-actions-stack-mobile', actionsBare: true,
        actions: button('add-position', t('cask.addPosition'), contract, '', {icon: plusIcon, variant: 'primary'}),
      }),
      positions: renderTemplate('stack', {items: contract.positions.length ?
        composeMarkup(contract.positions.map(position => positionCard(contract, position))) :
        panel({content: emptyState({description: t('cask.emptyPositions')})})}),
      documentsHeading: sectionHeader({
        title: t('cask.documents') + ' (' + formatNumber(contract.files.length) + ')',
      }),
      documents: panel({className: 'ds-document-section', content: composeMarkup(
        renderDocumentAttachments(contract.id, contract.files, {owner: 'cask'}),
        renderBottleDocumentAction({'data-cask-files': contract.id}),
      )}),
    });
  }

  /** Paints the active overview or selected contract.
   * @return {void} No return value.
   */
  function render() {
    const contract = data().contracts.find(item => item.id === state.selected);
    const contracts = data().contracts;
    const positions = contracts.flatMap(item => item.positions);
    const knownBottles = positions.reduce((sum, item) => sum + (item.expected ?? 0), 0);
    const transferredBottles = positions.reduce((sum, item) => sum + count(item), 0);
    const overview = contract ? '' : composeMarkup(
      metricGrid([
        metric(t('cask.contracts'), formatNumber(contracts.length)),
        metric(t('cask.positions'), formatNumber(positions.length)),
        metric(t('cask.bottles'), formatNumber(knownBottles)),
        metric(t('cask.transferredBottles'), formatNumber(transferredBottles)),
      ]),
      renderTemplate('overviewSection', {
        heading: sectionHeader({
          title: t('cask.contracts'),
          className: 'ds-heading-actions-stack-mobile',
          actions: button('add-contract', t('cask.addContract'), {}, '', {icon: plusIcon, variant: 'primary'}),
        }),
        items: renderTemplate('stack', {
          items: contracts.length ? composeMarkup(contracts.map(card)) : emptyState({variant: 'collection', title: t('cask.emptyContracts')}),
        }),
      })
    );
    shell(renderTemplate('page', {
      backNavigation: contract ? backNavigation('goto-casks', t('cask.title')) : '',
      header: contract ? pageHeader({
        title: contract.name,
        preTitle: headingMeta({kicker: contractDistilleries(contract, data().distilleries)}),
        actions: contract.positions.some(item => item.distilleryId && data().distilleries.some(d => d.id === item.distilleryId)) ?
          button('map', t('detail.actions.showOnMap'), contract, '', {icon: locationIcon, responsive: true}) : '',
        intro: contract.provider,
        className: 'analytics-page-heading',
        period: false,
      }) : pageHeader({
        title: t('cask.title'),
        eyebrow: t('cask.eyebrow'),
        intro: t('cask.intro'),
        className: 'analytics-page-heading',
        actions: collectionModeToggle({
          mode: 'casks', bottlings: data().bottlingCount ?? data().bottlings.length,
          bottles: data().bottleCount ?? 0, casks: contracts.length,
        }),
      }),
      body: contract ? detail(contract) : overview,
    }));
  }

  /** Constructs standard design-system fields for a modal editor.
   * @param {string} mode Editor mode.
   * @param {!Object} contract Owning contract.
   * @param {!Object} position Existing position, if applicable.
   * @return {import('../ui/render-plan.js').RenderPlan|string} Form controls.
   */
  function editorFields(mode, contract, position) {
    const editingPosition = mode.includes('position');
    const record = editingPosition ? position : contract;
    /** Returns an input for this editor record.
     * @param {string} key Field identifier.
     * @param {!Object=} options Input options.
     * @return {!import('../ui/render-plan.js').RenderPlan} Labeled input.
     */
    const field = (key, options = {}) => textInput(label(key), key, record[key] ?? '', {
      maxlength: ['name', 'provider', 'reference', 'caskNumber', 'caskType', 'storage'].includes(key) ? 180 :
        ['distilledOn', 'expectedOn'].includes(key) ? 10 : undefined, ...options,
    });
    const numeric = {type: 'number', min: 0, step: 'any'};
    const approximate = {description: t('cask.dateHint')};
    if (mode === 'receive') {
      const remaining = position.expected == null ? 1000 : Math.max(0, position.expected - count(position));
      return composeMarkup(
        selectInput(t('cask.targetBottling'), 'bottlingId', [['', t('cask.newBottling')], ...data().bottlings.map(b => [b.id, b.name])]),
        textInput(t('cask.name'), 'name', position.name, {description: t('cask.newNameHint')}),
        textInput(t('cask.count'), 'count', 1, {type: 'number', min: 1, max: Math.min(1000, remaining), step: 1, required: true}),
        textInput(t('cask.deliveryDate'), 'date', localCalendarDate(), {type: 'date', required: true}),
        textInput(t('cask.bottleVolume'), 'volumeMl', 700, {type: 'number', min: 1, max: 100000, step: 1}),
        textInput(t('cask.bottlePrice'), 'price', '', {...numeric, disabled: !contract.currency})
      );
    }
    if (!editingPosition) return composeMarkup(
      field('name', {required: true, full: true}),
      field('provider'), field('reference'), field('acquiredOn', {type: 'date', full: true}),
      textInput(label('currency'), 'currency', record.currency || 'EUR', {maxlength: 3, required: true}),
      field('price', {...numeric, step: '0.01'}),
      areaInput(t('cask.notes'), 'notes', record.notes || ''),
      renderTemplate('editorDocuments', {
        action: renderBottleDocumentAction({'data-cask-editor-files': '', 'aria-label': t('cask.addFile')}),
      })
    );
    const kind = record.kind || 'bottles';
    return composeMarkup(
      field('name', {required: true, full: true}),
      selectInput(t('cask.kind'), 'kind', kinds.map(value => [value, kindLabel(value)]), kind),
      renderTemplate('conditionalField', {kind: 'fraction', hiddenAttributes: kind === 'fraction' ? {} : {hidden: true},
        field: textInput(label('percent'), 'percent', record.percent ?? '', {...numeric, min: 0.0001, max: 99.9999, required: kind === 'fraction',
          disabled: kind !== 'fraction', description: t('cask.percentHint')})}),
      textInput(label('expected'), 'expected', record.expected ?? '', {type: 'number', min: Math.max(1, count(position)), max: 100000, step: 1,
        required: kind === 'bottles', description: t('cask.expectedHint')}),
      selectInput(t('cask.status'), 'phase', phases.map(value => [value, phaseLabel(value)]), record.phase || 'maturing'),
      selectInput(t('cask.distillery'), 'distilleryId', [['', '–'], ...data().distilleries.map(item => [item.id, item.name])], record.distilleryId),
      field('caskNumber'), field('caskType'), field('distilledOn', approximate), field('expectedOn', approximate),
      field('bottledOn', {type: 'date'}), field('price', {...numeric, disabled: !contract.currency, step: '0.01'}),
      field('volume', {...numeric, max: 100000}), field('fill', {...numeric, max: 100000}), field('fillAbv', {...numeric, max: 100}), field('storage'),
      areaInput(t('cask.notes'), 'notes', record.notes || '')
    );
  }

  /** Keeps entitlement validation and visible fields aligned with the API.
   * @param {HTMLFormElement} form Position editor.
   * @return {void} No return value.
   */
  function syncKind(form) {
    const kind = /** @type {HTMLSelectElement|null} */ (form.querySelector('[name=kind]'))?.value;
    if (!kind) return;
    const percent = /** @type {HTMLInputElement} */ (form.querySelector('[name=percent]'));
    const expected = /** @type {HTMLInputElement} */ (form.querySelector('[name=expected]'));
    const wrapper = /** @type {HTMLElement} */ (form.querySelector('[data-cask-condition="fraction"]'));
    wrapper.hidden = kind !== 'fraction';
    percent.disabled = kind !== 'fraction';
    percent.required = kind === 'fraction';
    expected.required = kind === 'bottles';
    const completed = /** @type {HTMLOptionElement|null} */ (form.querySelector('[name=phase] option[value=completed]'));
    if (completed) {
      const position = data().contracts.find(item => item.id === form.dataset.id)?.positions.find(item => item.id === form.dataset.position);
      const received = position ? count(position) : 0;
      const target = expected.value === '' ? null : Number(expected.value);
      completed.disabled = target !== null && target !== received;
      if (completed.disabled && completed.selected) /** @type {HTMLSelectElement} */ (form.querySelector('[name=phase]')).value = 'maturing';
    }
  }

  /** Uploads selected documents using the metadata validator captured once.
   * Files are not part of that validator, so independent files never invalidate it.
   * @param {string} id Contract identifier.
   * @param {!Array<!Object>} entries File drafts.
   * @param {string=} revision Optional metadata revision of the contract.
   * @return {Promise<number>} Confirmed file uploads.
   */
  async function uploadDocuments(id, entries, revision) {
    for (const entry of entries) if (!entry.uploaded) validateFile(entry.file);
    let saved = 0;
    for (const entry of entries.filter(item => !item.uploaded)) {
      try {
        const data = await readBlobAsDataUrl(entry.file, () => Error(t('cask.fileReadError')));
        await request(`${endpoint}/${encodeURIComponent(id)}/files`, {method: 'POST',
          headers: revision ? {'If-Match': revision} : {},
          body: JSON.stringify({filename: entry.file.name, data, creationId: entry.id})});
        entry.uploaded = true;
        saved++;
      } catch (error) {
        throw Error(t('errors.files.partiallySaved', {saved, total: entries.filter(item => !item.uploaded).length + saved, error: error.message}));
      }
    }
    return saved;
  }

  /** Displays selected form documents without uploading before a valid save.
   * @param {HTMLFormElement} form Current modal form.
   * @return {void} No return value.
   */
  function renderPendingDocuments(form) {
    const target = form.querySelector('[data-cask-selected-files]');
    if (!target) return;
    const files = pendingDocuments.get(form) || [];
    const fingerprint = /** @type {HTMLInputElement|null} */ (form.querySelector('[name=pendingDocumentsFingerprint]'));
    if (fingerprint) fingerprint.value = files.map(entry => entry.id).join(',');
    const summary = form.querySelector('[data-cask-selection-summary]');
    if (summary) summary.textContent = files.length ? files.map(entry => entry.file.name).join(', ') : t('forms.bottle.noFilesSelected');
    const result = files.length ? renderDocumentAttachments('', files.map(entry => ({
      id: entry.id, name: entry.file.name, size: entry.file.size, path: entry.path, uploaded: entry.uploaded,
    })), {owner: 'cask-draft'}) : '';
    // Existing WCM render plans are inserted through the shared DOM renderer.
    replaceContent(target, result);
  }

  /** Collects repeated file selections into one form-local draft list.
   * @param {HTMLInputElement} input Shared file chooser.
   * @return {void} No return value.
   */
  function selectDraftDocuments(input) {
    const form = /** @type {HTMLFormElement|null} */ (input.closest('#cask-form'));
    const files = [...input.files];
    input.value = '';
    if (!form || !files.length || form.dataset.saving === '1') return;
    const entries = pendingDocuments.get(form) || [];
    if (!pendingDocuments.has(form)) {
      registerCleanup?.(() => {
        for (const entry of pendingDocuments.get(form) || []) URL.revokeObjectURL(entry.path);
        pendingDocuments.delete(form);
      });
    }
    for (const file of files) {
      try {validateFile(file); entries.push({id: newCreationId(), file, path: URL.createObjectURL(file), uploaded: false});}
      catch (error) {toast(error.message, true);}
    }
    pendingDocuments.set(form, entries);
    renderPendingDocuments(form);
  }

  /** Opens an editor with a stable retry identifier and snapshot revision.
   * @param {string} mode Editor mode.
   * @param {!Object=} contract Owning contract.
   * @param {!Object=} position Position.
   * @return {void} No return value.
   */
  function openEditor(mode, contract = {}, position = {}) {
    const title = {'add-contract': 'addContract', 'edit-contract': 'edit', 'add-position': 'addPosition', 'edit-position': 'edit', receive: 'receive'}[mode];
    showModal(label(title), renderTemplate('form', {
      attributes: {'data-operation': mode, 'data-id': contract.id || '', 'data-position': position.id || '', 'data-revision': mode === 'edit-position' || mode === 'receive' ? position.editRevision || '' : contract.editRevision || '', 'data-creation-id': newCreationId()},
      fields: editorFields(mode, contract, position),
      footer: modalFooter(composeMarkup(
        actionButton({label: t('common.actions.cancel'), icon: closeIcon, action: 'close-modal'}),
        actionButton({label: t('common.actions.save'), icon: successIcon, variant: 'primary', type: 'submit'}),
      ), {className: 'ds-modal-footer--form'}),
    }), true);
    // The completed option cannot be chosen before a known entitlement has
    // actually arrived. Initialize the same rule used on subsequent changes.
    if (mode.endsWith('position') && typeof document !== 'undefined') {
      const form = /** @type {HTMLFormElement|null} */ (document.querySelector('#modal-root #cask-form'));
      if (form) syncKind(form);
    }
  }

  /** Dispatches a scoped control without accepting identifiers from another contract.
   * @param {*} control Delegated control.
   * @return {*} Navigation or modal result.
   */
  function handleAction(control) {
    const {mode, id, child} = control.dataset;
    if (mode === 'remove-draft-file') {
      const form = control.closest('#cask-form');
      if (!form || form.dataset.saving === '1') return;
      const entries = pendingDocuments.get(form) || [];
      for (const entry of entries) if (entry.id === id && !entry.uploaded) URL.revokeObjectURL(entry.path);
      pendingDocuments.set(form, entries.filter(item => item.id !== id || item.uploaded));
      renderPendingDocuments(form);
      return;
    }
    const contract = data().contracts.find(item => item.id === id);
    if (mode === 'add-contract') return openEditor(mode);
    if (!contract) return;
    if (mode === 'open') return navigate('casks', id);
    if (mode === 'map') return navigate('map', id, {mapFocusType: 'cask'});
    if (mode === 'set-primary-image' || mode === 'clear-primary-image') {
      return action(() => request(`${endpoint}/${encodeURIComponent(id)}/files/${encodeURIComponent(child)}`, {
        method: 'PATCH', headers: {'If-Match': contract.editRevision},
        body: JSON.stringify({role: mode === 'set-primary-image' ? 'primaryImage' : null}),
      }));
    }
    const position = contract.positions.find(item => item.id === child);
    if (mode.startsWith('remove-')) {
      const suffix = mode === 'remove-contract' ? '' : mode === 'remove-file' ? '/files/' + child : '/positions/' + child;
      return confirmAction(t('cask.delete'), t(mode === 'remove-file' ? 'cask.deleteFileHint' : 'cask.deleteHint'), async () => {
        const outcome = await action(() => request(endpoint + '/' + id + suffix, {method: 'DELETE', headers: {'If-Match': mode === 'remove-contract' ? contract.deleteRevision :
          mode === 'remove-position' ? position.deleteRevision :
            contract.deleteRevision}}));
        if (outcome.ok && mode === 'remove-contract') await navigate('casks', null);
        return outcome.ok;
      });
    }
    return openEditor(mode, contract, position);
  }

  /** Handles either shared native file picker without an extra upload dialog.
   * @param {Event} event Delegated input change.
   * @return {Promise<boolean>} Whether upload succeeded.
   */
  async function handleUploadChange(event) {
    const input = /** @type {HTMLInputElement} */ (event.target);
    if (input.matches('input[data-cask-editor-files]')) {
      selectDraftDocuments(input);
      return true;
    }
    if (!input.matches('input[data-cask-files]')) return false;
    const files = [...input.files];
    input.value = '';
    if (!files.length) return true;
    const contract = data().contracts.find(item => item.id === input.dataset.caskFiles);
    if (!contract) return false;
    input.disabled = true;
    try {
      const entries = files.map(file => ({id: newCreationId(), file, uploaded: false}));
      const result = await action(() => uploadDocuments(contract.id, entries, contract.editRevision), {scope: 'collection'});
      if (result.ok) toast(t('detail.notifications.filesSaved', {count: result.value}));
      return result.ok;
    } finally {input.disabled = false;}
  }

  /** Synchronizes entitlement controls after the shared select changes.
   * @param {Event} event Form field change.
   * @return {void} No return value.
   */
  function handleFieldChange(event) {
    const target = /** @type {HTMLElement} */ (event.target);
    if (target.matches?.('#cask-form [name=kind], #cask-form [name=expected]')) syncKind(target.closest('#cask-form'));
  }

  /** Persists the editor and then all selected attachments, without repeating
   * a successfully created contract or uploaded files on retry.
   * @param {HTMLFormElement} form Active modal form.
   * @param {boolean=} leave Navigation guard is saving before leaving.
   * @return {Promise<boolean>} Whether persistence succeeded.
   */
  async function save(form, leave = false) {
    if (!form.reportValidity()) return false;
    const {operation, id, position, revision, creationId} = form.dataset;
    const submit = /** @type {HTMLButtonElement} */ (form.querySelector('[type=submit]'));
    if (submit.disabled) return false;
    submit.disabled = true;
    form.dataset.saving = '1';
    try {
      const input = /** @type {Record<string, *>} */ (Object.fromEntries(new FormData(form)));
      for (const key of ['price', 'percent', 'expected', 'volume', 'fill', 'fillAbv', 'count', 'volumeMl']) {
        if (Object.hasOwn(input, key)) input[key] = input[key] === '' ? null : Number(input[key]);
      }
      input.creationId = creationId;
      for (const entry of pendingDocuments.get(form) || []) if (!entry.uploaded) validateFile(entry.file);
      if (Object.hasOwn(input, 'currency')) input.currency = String(input.currency).trim().toUpperCase();
      delete input.documents;
      delete input.pendingDocumentsFingerprint;
      const contracts = operation === 'add-contract' || operation === 'edit-contract';
      const suffix = operation === 'add-position' ? '/positions' : operation === 'edit-position' ? '/positions/' + position :
        operation === 'receive' ? '/positions/' + position + '/deliveries' : '';
      const result = await action(async () => {
        let contractId = form.dataset.savedId || id;
        if (form.dataset.metadataSaved !== '1') {
          const saved = await request(endpoint + (id ? '/' + id : '') + suffix, {
            method: operation.startsWith('edit-') ? 'PATCH' : 'POST',
            headers: revision ? {'If-Match': revision} : {}, body: JSON.stringify(input),
          });
          contractId = contracts && operation === 'add-contract' ? saved.id : contractId;
          if (contracts) {
            form.dataset.savedId = contractId;
            form.dataset.metadataSaved = '1';
          }
        }
        if (contracts) await uploadDocuments(contractId, pendingDocuments.get(form) || [],
          operation === 'edit-contract' ? revision : undefined);
        return contractId;
      }, {scope: 'collection'});
      if (result.ok && !leave) {
        closeModal();
        if (operation === 'add-contract') await navigate('casks', result.value);
      }
      return result.ok;
    } finally {
      submit.disabled = false;
      delete form.dataset.saving;
      if (form.isConnected && form.dataset.metadataSaved === '1') {
        const remaining = (pendingDocuments.get(form) || []).some(entry => !entry.uploaded);
        if (remaining) {
          form.dataset.draftMetadataLocked = '1';
          for (const control of form.querySelectorAll('input:not([type=file]):not([type=hidden]), textarea, select')) {
            /** @type {HTMLInputElement|HTMLTextAreaElement|HTMLSelectElement} */ (control).disabled = true;
          }
        }
      }
      if (form.isConnected) renderPendingDocuments(form);
    }
  }

  return {render, handleAction, handleUploadChange, handleFieldChange, save};
}
