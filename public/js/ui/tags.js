import {t} from '../i18n/index.js';
import {singleEditorSave} from './edit-guard.js';
import {composeMarkup} from './render-plan.js';
import {loadTemplates} from './templates.js';
import {actionButton} from './buttons.js';
import {closeIcon, plusIcon, editIcon, deleteIcon, bottlingTagIcon, bottleTagIcon, successIcon} from './action-icons.js';
import {modalFooter} from './modal-layout.js';
import {replaceContent} from './dom-renderer.js';
import {collectionTags, normalizeTagName, normalizeTags, tagKey, TAG_LIMIT} from '../../../shared/collection-tags.js';

const renderTemplate = await loadTemplates('components/tags.html');

/**
 * Derived, read-only labels; never part of the persisted tag catalog.
 * @typedef {{key: string, name: string, icon: import('./render-plan.js').RenderPlan}} SystemTag
 */

/**
 * Visual options for a tag row. System tags precede all user-defined labels.
 * @typedef {{outlined?: boolean, systemTags?: SystemTag[]}} TagListOptions
 */

/**
 * Renders non-interactive tags with origin information and an optional compact limit.
 * @param {Array<{name:string,bottling:boolean,bottle:boolean}>} tags Display labels and their origins.
 * @param {number=} limit Maximum visible labels; the remainder gets a count and tooltip.
 * @param {TagListOptions=} options Visual treatment and optional derived labels.
 * @return {import('./render-plan.js').RenderPlan|string} Tag row, or no content for an empty list.
 */
export function tagList(tags, limit = Infinity, {outlined = false, systemTags = []} = {}) {
  if (!tags.length && !systemTags.length) return '';
  const items = systemTags.map(tag => renderTemplate('tagChip', {
    name: tag.name, icon: tag.icon, accessibleName: tag.name,
    className: 'tag-chip tag-chip-system', attributes: {'data-system-tag': tag.key},
  }));
  items.push(...tags.slice(0, limit).map(tag => {
    const origin = t(tag.bottling && tag.bottle ? 'tags.both' : tag.bottling ? 'tags.bottling' : 'tags.bottle');
    return renderTemplate('tagChip', {
      name: tag.name, icon: tag.bottle ? composeMarkup(tag.bottling ? bottlingTagIcon : '', bottleTagIcon) : bottlingTagIcon,
      accessibleName: `${tag.name} (${origin})`, className: 'tag-chip', attributes: {},
    });
  }));
  if (tags.length > limit) items.push(renderTemplate('tagOverflow', {
    count: t('tags.more', {count: tags.length - limit}), names: tags.slice(limit).map(tag => tag.name).join(', '),
  }));
  const className = Number.isFinite(limit) ? 'tag-list tag-list-compact' : outlined ? 'tag-list tag-list-outlined' : 'tag-list';
  return renderTemplate('tagList', {className, items: composeMarkup(items)});
}

/**
 * Builds direct tags without inheriting labels from another inventory level.
 * @param {string[]} names Stored labels.
 * @param {boolean} physical True when these labels belong to a physical bottle.
 * @param {TagListOptions=} options Visual treatment and optional derived labels.
 * @return {import('./render-plan.js').RenderPlan|string} Direct labels at the selected level.
 */
export function directTagList(names, physical, options = {}) {
  return tagList(names.map(name => ({name, bottling: !physical, bottle: physical})), Infinity, options);
}

/**
 * Renders derived tag management without storing an independent catalog.
 * @param {import('../../../shared/types.js').Collection} collection Current collection.
 * @param {ReturnType<typeof collectionTags>=} tags Precomputed usage counts when no full collection is loaded.
 * @return {import('./render-plan.js').RenderPlan} Settings panel content.
 */
export function tagManagement(collection, tags = collectionTags(collection)) {
  const table = tags.length ? renderTemplate('tagManagementTable', {rows: composeMarkup(tags.map(tag => renderTemplate('tagManagementRow', {
    name: tag.name, bottlings: tag.bottlings, bottles: tag.bottles, actions: composeMarkup(
      actionButton({label: t('tags.rename'), action: 'rename-tag', icon: editIcon, iconOnly: true, data: {name: tag.name}}),
      actionButton({label: t('tags.delete'), action: 'delete-tag', icon: deleteIcon, iconOnly: true, variant: 'destructive', data: {name: tag.name}})
    ),
  })))}) : renderTemplate('tagEmpty', {message: t('tags.noneAvailable')});
  return renderTemplate('tagManagement', {table});
}

/**
 * Builds a picker draft. The only mutation of inventory is the supplied save callback.
 * @param {!Object} options Catalog, modal, initial labels and save callback.
 */
export function openTagPicker({modal, state, names, context, onSave}) {
  let selected = [...names];
  const known = new Map(collectionTags(state.collection).map(item => [tagKey(item.name), item.name]));
  // Retain the display spelling of all initially assigned labels.
  for (const name of selected) if (!known.has(tagKey(name))) known.set(tagKey(name), name);
  modal.showModal(t('tags.edit'), renderTemplate('tagEditor', {
    context, searchLabel: t('tags.search'), searchHint: t('tags.searchHint'),
    footer: modalFooter(composeMarkup(
      actionButton({icon: closeIcon, label: t('common.actions.cancel'), action: 'close-modal'}),
      actionButton({icon: successIcon, label: t('common.actions.save'), variant: 'primary', attributes: {'data-tag-save': ''}})
    )),
  }));
  const modalIdentity = state.modal;
  const root = /** @type {HTMLElement} */ (document.querySelector('[data-tag-editor]'));
  if (!root) return;
  const input = /** @type {HTMLInputElement} */ (root.querySelector('#tag-editor-search'));
  const chips = root.querySelector('[data-tag-selected]');
  const suggestions = root.querySelector('[data-tag-suggestions]');
  const message = root.querySelector('[data-tag-message]');
  const save = /** @type {HTMLButtonElement} */ (root.querySelector('[data-tag-save]'));
  let busy = false;

  /**
   * Updates only the tag selection and suggestion DOM, retaining the focused input.
   */
  function renderDraft() {
    const keys = new Set(selected.map(tagKey));
    input.disabled = busy || selected.length >= TAG_LIMIT;
    replaceContent(chips, selected.length ? renderTemplate('tagList', {className: 'tag-list', items: composeMarkup(selected.map(name => renderTemplate('tagDraftChip', {
      name, removeLabel: t('tags.remove', {name}), icon: closeIcon, disabled: {disabled: busy},
    })))}) : renderTemplate('tagEmpty', {message: t('tags.empty')}));
    const text = input.value.trim();
    const key = tagKey(text);
    const options = [...known.entries()].filter(([id]) => !keys.has(id) && id.includes(key));
    const buttons = input.disabled ? [] : options.map(([, name]) => renderTemplate('tagSuggestion', {name, label: name, icon: ''}));
    if (!input.disabled && text && !known.has(key) && !keys.has(key)) {
      buttons.push(renderTemplate('tagSuggestion', {name: text, label: t('tags.createNamed', {name: text}), icon: plusIcon}));
    }
    replaceContent(suggestions, composeMarkup(buttons));
  }

  /**
   * Adds a valid draft label without persisting it or duplicating an existing label.
   * @param {string} raw Selected suggestion or new input.
   */
  function add(raw) {
    if (busy) return;
    try {
      const name = normalizeTagName(raw);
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
  root.addEventListener('click', async event => {
    const target = /** @type {HTMLElement} */ (/** @type {Element} */ (event.target).closest('button'));
    if (!target || busy) return;
    if (Object.hasOwn(target.dataset, 'tagRemove')) {
      selected = selected.filter(name => tagKey(name) !== tagKey(target.dataset.tagRemove));
      renderDraft(); input.focus(); return;
    }
    if (Object.hasOwn(target.dataset, 'tagAdd')) {add(target.dataset.tagAdd); return;}
    if (!Object.hasOwn(target.dataset, 'tagSave')) return;
    await mutation.save();
  });
  const mutation = singleEditorSave(async () => {
    if (input.value.trim()) {
      message.textContent = t('tags.chooseBeforeSave');
      return false;
    }
    busy = true; save.disabled = true; renderDraft();
    try {
      const result = await onSave({tags: [...selected]});
      if (result && state.modal === modalIdentity) modal.closeModal();
      return Boolean(result);
    } finally {
      busy = false; save.disabled = false;
      if (root.isConnected) renderDraft();
    }
  });
  modal.registerEditor?.({
    /**
     * Compares assigned labels and uncommitted tag input with the original picker.
     * @return {boolean} Whether leaving would lose input.
     */
    isDirty: () => JSON.stringify([...selected].sort()) !== JSON.stringify([...names].sort()) || Boolean(input.value.trim()),
    ...mutation,
    /** The owning modal destroys the local tag draft. */
    discard: () => {},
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
    footer: modalFooter(composeMarkup(actionButton({icon: closeIcon, label: t('common.actions.cancel'), action: 'close-modal'}),
      actionButton({icon: successIcon, label: t('common.actions.save'), variant: 'primary', attributes: {'data-tag-save': ''}}))),
  }));
  const modalIdentity = state.modal;
  const root = document.querySelector('[data-tag-rename]');
  const input = /** @type {HTMLInputElement} */ (root.querySelector('input'));
  const button = /** @type {HTMLButtonElement} */ (root.querySelector('[data-tag-save]'));
  const mutation = singleEditorSave(async () => {
    let name;
    try {name = normalizeTagName(input.value);}
    catch {root.querySelector('[data-tag-message]').textContent = t('tags.limit'); return false;}
    button.disabled = true; input.disabled = true;
    try {
      const saved = await onSave(name);
      if (saved && state.modal === modalIdentity) modal.closeModal();
      return Boolean(saved);
    } finally {button.disabled = false; input.disabled = false;}
  });
  modal.registerEditor?.({
    /**
     * Detects a changed name without treating focus as an edit.
     * @return {boolean} Whether the rename draft differs.
     */
    isDirty: () => input.value !== input.defaultValue,
    ...mutation,
    /** The owning modal discards the name field. */
    discard: () => {},
  });
  button.addEventListener('click', mutation.save);
  input.addEventListener('keydown', event => {if (event.key === 'Enter') {event.preventDefault(); button.click();}});
}
