import {request, editCondition} from '../api.js';
import {t} from '../i18n/index.js';
import {toast} from '../ui/notifications.js';
import {openTagPicker, openTagRename} from '../ui/tags.js';
import {createSelectors} from '../domain/selectors.js';
import {collectionTags, normalizeTags, tagKey} from '../../../shared/collection-tags.js';

/**
 * Creates tag editing and global-management actions using existing mutation and modal contracts.
 * @param {!Object} options Current UI state, modal, collection refresh action.
 * @return {!Object} Delegated actions.
 */
export function createTagActions({state, modal, action}) {
  const pending = new Set();
  const {findBottle} = createSelectors(state);
  /**
   * Opens a tag editor for the exact inventory entity selected in the split menu.
   * @param {HTMLElement} button Originating control with entity level and ID.
   */
  function edit(button) {
    const physical = button.dataset.kind === 'bottle';
    const kind = physical ? 'bottles' : 'bottlings';
    const id = button.dataset.id;
    const key = `${kind}:${id}`;
    const owner = physical ? findBottle(id) : null;
    const bottling = physical ? owner?.bottling : state.collection.bottlings.find(item => item.id === id);
    const record = physical ? owner?.bottle : bottling;
    if (!record || !bottling || pending.has(key)) return;
    const revision = record.editRevision;
    const name = bottling.fullName || bottling.name;
    const inventory = physical ? record.inventoryNumber ? `#${record.inventoryNumber}` : t('imports.bottles.noInventoryNumber') : '';
    const context = [t(physical ? 'tags.bottle' : 'tags.bottling'), name, inventory].filter(Boolean).join(' · ');
    openTagPicker({modal, state, names: record.tags || [], context,
      /**
       * Persists only the selected entity's tag array and refreshes the collection.
       * @param {!Object} draft Local tag draft.
       * @return {Promise<boolean>} True once committed.
       */
      onSave: async ({tags}) => {
        if (pending.has(key)) return false;
        pending.add(key);
        try {
          const result = await action(() => request(`/api/${kind}/${encodeURIComponent(id)}`, {method: 'PATCH', headers: editCondition(revision), body: JSON.stringify({tags})}), {scope: 'collection'});
          if (result.ok && !result.refreshError) toast(t('tags.saved'));
          return result.ok;
        } finally {pending.delete(key);}
      },
    });
  }

  /**
   * Applies a global rename, merge or deletion, including currently active filter names.
   * @param {string} oldName Previously stored name.
   * @param {?string} newName Replacement, or null to delete.
   * @return {Promise<boolean>} True once committed.
   */
  async function update(oldName, newName) {
    const result = await action(async () => {
      const response = await request('/api/tags', {method: 'PATCH', body: JSON.stringify({oldName, newName})});
      state.tags = normalizeTags((state.tags || []).flatMap(name => tagKey(name) !== tagKey(oldName) ? [name] : response.name === null ? [] : [response.name]));
      return response;
    }, {scope: 'collection'});
    if (result.ok && !result.refreshError) toast(t('tags.saved'));
    return result.ok;
  }

  return {
    /** @param {HTMLElement} button Selected entity. */
    'edit-tags': edit,
    /**
     * Opens the global rename dialog for a currently used name.
     * @param {HTMLElement} button Selected label control.
     */
    'rename-tag': button => {
      const tag = (state.settingsResource?.tags || collectionTags(state.collection)).find(item => tagKey(item.name) === tagKey(button.dataset.name));
      if (tag) openTagRename({modal, state, tag,
        /**
         * Commits the edited name globally.
         * @param {string} name Replacement name.
         * @return {Promise<boolean>} True on commit.
         */
        onSave: name => update(tag.name, name),
      });
    },
    /**
     * Confirms and deletes a label from all entities and saved filters.
     * @param {HTMLElement} button Selected label control.
     * @return {Promise<void>} Completion of confirmed deletion.
     */
    'delete-tag': async button => {
      const tag = (state.settingsResource?.tags || collectionTags(state.collection)).find(item => tagKey(item.name) === tagKey(button.dataset.name));
      if (!tag) return;
      const savedViews = ((state.settingsResource || state.collection).settings?.savedViews || []).filter(view =>
        view.filters.tags?.some(name => tagKey(name) === tagKey(tag.name))).length;
      if (await modal.confirm(t('tags.delete'), t('tags.deleteConfirm', {...tag, savedViews}), t('common.actions.delete'))) await update(tag.name, null);
    },
  };
}
