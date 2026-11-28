import {t} from '../i18n/index.js';
import {composeMarkup} from './render-plan.js';
import {loadTemplates} from './templates.js';
import {actionButton} from './buttons.js';
import {closeIcon, editIcon, deleteIcon, tagIcon, analysisInventoryIcon} from './action-icons.js';
import {modalFooter} from './modal-layout.js';
import {replaceContent} from './dom-renderer.js';
import {collectionTags, normalizeTagName, normalizeTags, tagKey, TAG_LIMIT} from '../../../shared/collection-tags.js';

const renderTemplate = await loadTemplates('components/tags.html');

/**
 * Renders non-interactive tags with origin information and an optional compact limit.
 * @param {Array<{name:string,bottling:boolean,bottle:boolean}>} tags Display labels and their origins.
 * @param {number=} limit Maximum visible labels; the remainder gets a count and tooltip.
 * @return {import('./render-plan.js').RenderPlan|string} Tag row, or no content for an empty list.
 */
export function tagList(tags, limit = Infinity) {
  if (!tags.length) return '';
  const items = tags.slice(0, limit).map(tag => {
    const origin = t(tag.bottling && tag.bottle ? 'tags.both' : tag.bottling ? 'tags.bottling' : 'tags.bottle');
    return renderTemplate('tagChip', {name: tag.name, icon: tag.bottle ? composeMarkup(tag.bottling ? tagIcon : '', analysisInventoryIcon) : tagIcon, accessibleName: `${tag.name} (${origin})`});
  });
  if (tags.length > limit) items.push(renderTemplate('tagOverflow', {
    count: t('tags.more', {count: tags.length - limit}), names: tags.slice(limit).map(tag => tag.name).join(', '),
  }));
  return renderTemplate('tagList', {className: Number.isFinite(limit) ? 'tag-list tag-list-compact' : 'tag-list', items: composeMarkup(items)});
}

/**
 * Builds direct tags without inheriting labels from another inventory level.
 * @param {string[]} names Stored labels.
 * @param {boolean} physical True when these labels belong to a physical bottle.
 * @return {import('./render-plan.js').RenderContent} Direct labels at the selected level.
 */
export function directTagList(names, physical) {
  return tagList(names.map(name => ({name, bottling: !physical, bottle: physical})));
}

/**
 * Renders derived tag management without storing an independent catalog.
 * @param {import('../../../shared/types.js').Collection} collection Current collection.
 * @return {import('./render-plan.js').RenderPlan} Settings panel content.
 */
export function tagManagement(collection) {
  const tags = collectionTags(collection);
  const table = tags.length ? renderTemplate('tagManagementTable', {rows: composeMarkup(tags.map(tag => renderTemplate('tagManagementRow', {
    name: tag.name, bottlings: tag.bottlings, bottles: tag.bottles, actions: composeMarkup(
      actionButton({label: t('tags.rename'), action: 'rename-tag', icon: editIcon, size: 'small', iconOnly: true, data: {name: tag.name}}),
      actionButton({label: t('tags.delete'), action: 'delete-tag', icon: deleteIcon, size: 'small', iconOnly: true, variant: 'destructive', data: {name: tag.name}})
    ),
  })))}) : renderTemplate('tagEmpty', {message: t('tags.noneAvailable')});
  return renderTemplate('tagManagement', {table});
}

/**
 * Builds a picker draft. The only mutation of inventory is the supplied save callback.
 * @param {!Object} options Catalog, modal, initial labels and save callback.
 */
export function openTagPicker({modal, state, names, context, filter = false, onSave}) {
  let selected = [...names];
  const known = new Map(collectionTags(state.collection).map(item => [tagKey(item.name), item.name]));
  // Saved filters may reference a label whose last assignment was removed.
  for (const name of selected) if (!known.has(tagKey(name))) known.set(tagKey(name), name);
  const filterControls = filter ? renderTemplate('tagFilterControls', {
    all: {selected: state.tagMatch !== 'any'}, any: {selected: state.tagMatch === 'any'},
    both: {selected: !state.tagScope || state.tagScope === 'both'}, bottling: {selected: state.tagScope === 'bottling'}, bottle: {selected: state.tagScope === 'bottle'},
    without: {checked: !!state.tagsMissing},
  }) : '';
  modal.showModal(t(filter ? 'tags.filter' : 'tags.edit'), renderTemplate('tagEditor', {
    context, filterControls, searchLabel: t(filter ? 'tags.choose' : 'tags.search'),
    searchHint: t(filter ? 'tags.filterHint' : 'tags.searchHint'),
    footer: modalFooter(composeMarkup(
      actionButton({label: t('common.actions.cancel'), action: 'close-modal'}),
      actionButton({label: t(filter ? 'tags.apply' : 'common.actions.save'), variant: 'primary', attributes: {'data-tag-save': ''}})
    )),
  }));
  const modalIdentity = state.modal;
  const root = /** @type {HTMLElement} */ (document.querySelector('[data-tag-editor]'));
  if (!root) return;
  const input = /** @type {HTMLInputElement} */ (root.querySelector('#tag-editor-search'));
  const chips = root.querySelector('[data-tag-selected]');
  const suggestions = root.querySelector('[data-tag-suggestions]');
  const message = root.querySelector('[data-tag-message]');
  const without = /** @type {HTMLInputElement} */ (root.querySelector('[data-tag-without]'));
  const save = /** @type {HTMLButtonElement} */ (root.querySelector('[data-tag-save]'));
  let busy = false;

  /**
   * Updates only the tag selection and suggestion DOM, retaining the focused input.
   */
  function renderDraft() {
    const keys = new Set(selected.map(tagKey));
    input.disabled = busy || !!without?.checked || selected.length >= TAG_LIMIT;
    replaceContent(chips, selected.length ? renderTemplate('tagList', {className: 'tag-list', items: composeMarkup(selected.map(name => renderTemplate('tagDraftChip', {
      name, removeButton: actionButton({label: t('tags.remove', {name}), icon: closeIcon, iconOnly: true, size: 'small', variant: 'text', attributes: {'data-tag-remove': name}, disabled: busy}),
    })))}) : renderTemplate('tagEmpty', {message: t('tags.empty')}));
    const text = input.value.trim();
    const key = tagKey(text);
    const options = [...known.entries()].filter(([id]) => !keys.has(id) && id.includes(key));
    const buttons = input.disabled ? [] : options.map(([, name]) => actionButton({label: name, attributes: {'data-tag-add': name}, size: 'small'}));
    if (!input.disabled && !filter && text && !known.has(key) && !keys.has(key)) {
      buttons.push(actionButton({label: t('tags.createNamed', {name: text}), attributes: {'data-tag-add': text}, size: 'small'}));
    }
    replaceContent(suggestions, composeMarkup(buttons));
  }

  /**
   * Adds a valid draft label without persisting it or duplicating an existing label.
   * @param {string} raw Selected suggestion or new input.
   */
  function add(raw) {
    if (busy || without?.checked) return;
    try {
      const name = normalizeTagName(raw);
      if (filter && !known.has(tagKey(name))) return;
      if (!selected.some(value => tagKey(value) === tagKey(name))) selected = normalizeTags([...selected, name], known);
      input.value = '';
      message.textContent = '';
      renderDraft();
      input.focus();
    } catch {message.textContent = t('tags.limit');}
  }

  input.addEventListener('input', renderDraft);
  input.addEventListener('keydown', event => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    if (input.value.trim()) add(input.value);
  });
  without?.addEventListener('change', () => {
    if (without.checked) selected = [];
    renderDraft();
  });
  root.addEventListener('click', async event => {
    const target = /** @type {HTMLElement} */ (/** @type {Element} */ (event.target).closest('button'));
    if (!target || busy) return;
    if (Object.hasOwn(target.dataset, 'tagRemove')) {
      selected = selected.filter(name => tagKey(name) !== tagKey(target.dataset.tagRemove));
      renderDraft(); input.focus(); return;
    }
    if (Object.hasOwn(target.dataset, 'tagAdd')) {add(target.dataset.tagAdd); return;}
    if (!Object.hasOwn(target.dataset, 'tagSave')) return;
    if (input.value.trim() && !filter && !without?.checked) {
      message.textContent = t('tags.chooseBeforeSave');
      return;
    }
    busy = true; save.disabled = true; renderDraft();
    try {
      const result = await onSave({tags: [...selected], tagMatch: /** @type {HTMLSelectElement} */ (root.querySelector('[data-tag-match]'))?.value || 'all',
        tagScope: /** @type {HTMLSelectElement} */ (root.querySelector('[data-tag-scope]'))?.value || 'both', tagsMissing: !!without?.checked});
      if (result && state.modal === modalIdentity) modal.closeModal();
    } finally {
      busy = false; save.disabled = false;
      if (root.isConnected) renderDraft();
    }
  });
  renderDraft();
}

/**
 * Opens a global rename or merge dialog with the affected usage counts.
 * @param {!Object} options Modal, current state, tag usage and mutation callback.
 */
export function openTagRename({modal, state, tag, onSave}) {
  modal.showModal(t('tags.rename'), renderTemplate('tagRename', {
    name: tag.name, message: t('tags.renameConfirm', tag),
    footer: modalFooter(composeMarkup(actionButton({label: t('common.actions.cancel'), action: 'close-modal'}),
      actionButton({label: t('common.actions.save'), variant: 'primary', attributes: {'data-tag-save': ''}}))),
  }));
  const modalIdentity = state.modal;
  const root = document.querySelector('[data-tag-rename]');
  const input = /** @type {HTMLInputElement} */ (root.querySelector('input'));
  const button = /** @type {HTMLButtonElement} */ (root.querySelector('[data-tag-save]'));
  button.addEventListener('click', async () => {
    let name;
    try {name = normalizeTagName(input.value);}
    catch {root.querySelector('[data-tag-message]').textContent = t('tags.limit'); return;}
    button.disabled = true; input.disabled = true;
    try {
      if (await onSave(name) && state.modal === modalIdentity) modal.closeModal();
    } finally {button.disabled = false; input.disabled = false;}
  });
  input.addEventListener('keydown', event => {if (event.key === 'Enter') {event.preventDefault(); button.click();}});
}
