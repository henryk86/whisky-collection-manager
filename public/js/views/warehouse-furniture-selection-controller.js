import {t} from '../i18n/index.js';
import {eyeIcon, eyeOffIcon} from '../ui/action-icons.js';
import {WAREHOUSE_CAMERAS} from '../domain/warehouse-3d-model.js';

/**
 * Owns furniture selection, visibility and their mounted controls.
 * @param {!Object} options Warehouse state and scene update callbacks.
 * @return {!Object} Selection and visibility operations.
 */
export function createWarehouseFurnitureSelection({state, currentRoom, mountContent, setSceneVisibility, setSceneVisibilities, focusGroup, clearGroupFocus}) {
  let focusSnapshot = null;
  /**
   * Returns selected furniture IDs that still exist in the supplied room.
   *
   * @param {*} room Warehouse room being inspected or modified.
   * @return {*} Valid selected furniture IDs in that room.
   */
  const selectedFurniture = room => (state.warehouseSelectedFurnitureIds || []).filter(id => room?.furniture.some(f => f.id === id));

  /**
   * Synchronizes the furniture visibility controls and the visible room scene.
   *
   * @param {*} furniture Warehouse furniture record being modified.
   * @param {boolean} visible Whether the selected furniture is visible in the room views.
   */
  function setFurnitureVisibility(furniture, visible) {
    for (const button of /** @type {Iterable<HTMLElement>} */ (document.querySelectorAll('.warehouse-bulk-visibility'))) {
      if (button.dataset.id !== furniture.id) continue;
      const label = t(
        "warehouse.visibility.accessibleLabel",
        {
          name: furniture.name,
          action: t(visible ? "warehouse.visibility.hide" : "warehouse.visibility.show"),
        }
      );
      button.setAttribute('aria-pressed', String(visible));
      button.setAttribute('aria-label', label);
      button.title = label;
      mountContent(button, visible ? eyeIcon : eyeOffIcon);
      button.closest('.warehouse-bulk-item')?.classList.toggle('is-hidden', !visible);
    }
  }

  /**
   * Enables the show-all action only if the current room contains hidden furniture.
   *
   * @param {*} room Warehouse room being inspected or modified.
   */
  function updateShowAllButton(room) {
    const button = /** @type {HTMLButtonElement} */ (document.querySelector?.('.warehouse-show-all'));
    if (button) button.disabled = !state.warehouseFocusedGroupId && !room.furniture.some(item => (state.warehouseHiddenFurnitureIds || []).includes(item.id));
  }

  /**
   * Updates group buttons and the focus status without replacing the live canvas.
   * @param {!Object} room Current room.
   */
  function syncGroupControls(room) {
    if (!room.groups?.length) return;
    const hidden = new Set(state.warehouseHiddenFurnitureIds || []);
    for (const button of /** @type {Iterable<HTMLElement>} */ (document.querySelectorAll('[data-act="warehouse-group-visibility"], [data-act="warehouse-group-focus"]'))) {
      const group = room.groups.find(item => item.id === button.dataset.id);
      if (!group) continue;
      const members = room.furniture.filter(item => item.groupId === group.id);
      const visibleCount = members.filter(item => !hidden.has(item.id)).length;
      if (button.dataset.act === 'warehouse-group-focus') {
        const active = state.warehouseFocusedGroupId === group.id;
        const label = active ? t('warehouse.groups.endFocus') : t('warehouse.groups.focusLabel', {name: group.name});
        button.setAttribute('aria-pressed', String(active));
        button.setAttribute('aria-label', label); button.title = label;
      } else {
        const label = t('warehouse.visibility.accessibleLabel', {name: group.name, action: t(visibleCount ? 'warehouse.visibility.hide' : 'warehouse.visibility.show')});
        button.setAttribute('aria-pressed', visibleCount === members.length && visibleCount ? 'true' : visibleCount ? 'mixed' : 'false');
        button.setAttribute('aria-label', label); button.title = label;
        mountContent(button, visibleCount ? eyeIcon : eyeOffIcon);
      }
    }
    const banner = /** @type {HTMLElement} */ (document.querySelector('.warehouse-group-focus-banner'));
    if (banner) {
      const group = room.groups.find(item => item.id === state.warehouseFocusedGroupId);
      banner.hidden = !group;
      banner.querySelector('.warehouse-group-focus-name').textContent = group?.name || '';
      banner.querySelector('.warehouse-group-focus-count').textContent = group ? t('warehouse.groups.count', {count: room.furniture.filter(item => item.groupId === group.id).length}) : '';
    }
  }

  /**
   * Updates room visibility in one transaction on the live scene and preserves other rooms.
   * @param {!Object} room Current room.
   * @param {Set<string>} hidden Desired hidden IDs, including other rooms.
   * @return {number} Count of changed furniture items.
   */
  function applyHidden(room, hidden) {
    const before = new Set(state.warehouseHiddenFurnitureIds || []);
    const changes = room.furniture.filter(item => before.has(item.id) !== hidden.has(item.id));
    state.warehouseHiddenFurnitureIds = [...hidden];
    if (typeof document !== 'undefined') {
      for (const furniture of changes) setFurnitureVisibility(furniture, !hidden.has(furniture.id));
      syncGroupControls(room);
      updateShowAllButton(room);
    }
    const updates = changes.map(item => [item.id, !hidden.has(item.id)]);
    if (updates.length) {
      if (setSceneVisibilities) setSceneVisibilities(updates);
      else for (const [id, visible] of updates) setSceneVisibility(id, visible);
    }
    return changes.length;
  }

  /**
   * Ends focus, restores the exact pre-focus visibility and camera.
   * @param {boolean=} restoreScene Whether the current room is still mounted.
   * @param {boolean=} returnFocus Whether the banner action should restore keyboard focus.
   */
  function endGroupFocus(restoreScene = true, returnFocus = false) {
    if (!focusSnapshot) return;
    const room = currentRoom();
    const snapshot = focusSnapshot;
    const groupId = state.warehouseFocusedGroupId;
    focusSnapshot = null; state.warehouseFocusedGroupId = null;
    state.warehouseGroupManualCorner = false;
    state.warehousePlanZoom = snapshot.zoom;
    state.warehousePlanCorner = snapshot.corner;
    if (restoreScene && room?.id === snapshot.roomId) applyHidden(room, new Set(snapshot.hiddenIds));
    else state.warehouseHiddenFurnitureIds = snapshot.hiddenIds;
    clearGroupFocus?.();
    if (restoreScene && room?.id === snapshot.roomId && typeof document !== 'undefined') {
      syncCameraControls();
      if (returnFocus) for (const button of /** @type {Iterable<HTMLElement>} */ (document.querySelectorAll('[data-act="warehouse-group-focus"]'))) {
        if (button.dataset.id === groupId) {button.focus(); break;}
      }
    }
  }

  /**
   * Records an explicit camera choice, overriding automatic frontal framing until the next group focus.
   * @param {string} corner Requested room corner.
   * @return {boolean} Whether the camera choice is valid.
   */
  function selectCameraCorner(corner) {
    if (!WAREHOUSE_CAMERAS.some(([id]) => id === corner)) return false;
    state.warehousePlanCorner = corner;
    state.warehouseGroupManualCorner = Boolean(state.warehouseFocusedGroupId);
    return true;
  }

  /** Synchronizes the existing camera toolbar with the restored view preferences. */
  function syncCameraControls() {
    const zoom = /** @type {HTMLSelectElement} */ (document.querySelector('#warehouse-plan-zoom'));
    if (zoom) zoom.value = String(state.warehousePlanZoom);
    const corner = /** @type {HTMLSelectElement} */ (document.querySelector('#warehouse-plan-corner'));
    if (corner) corner.value = state.warehousePlanCorner;
    for (const button of /** @type {Iterable<HTMLElement>} */ (document.querySelectorAll('[data-act="warehouse-camera"]'))) {
      button.setAttribute('aria-pressed', String(button.dataset.corner === state.warehousePlanCorner));
    }
  }

  /**
   * Restores normal visibility when leaving the 3D room or when a group disappears.
   * @param {?Object} room Current room.
   * @param {boolean} enabled Whether the current section is a 3D room plan.
   */
  function prepareGroupFocus(room, enabled) {
    if (!focusSnapshot) return;
    const members = room?.furniture.filter(item => item.groupId === state.warehouseFocusedGroupId).map(item => item.id) || [];
    const valid = enabled && room?.id === focusSnapshot.roomId && room.groups?.some(group => group.id === state.warehouseFocusedGroupId) &&
      members.length === focusSnapshot.members.length && members.every(id => focusSnapshot.members.includes(id));
    if (!valid) endGroupFocus(false);
    else {
      const hidden = new Set(state.warehouseHiddenFurnitureIds || []);
      for (const item of room.furniture) if (item.groupId !== state.warehouseFocusedGroupId) hidden.add(item.id);
      state.warehouseHiddenFurnitureIds = [...hidden];
    }
  }

  /**
   * Isolates a group and frames its members, or restores the previous view.
   * @param {string} id Group identifier.
   */
  function toggleGroupFocus(id) {
    const room = currentRoom();
    if (!room?.groups?.some(group => group.id === id)) return;
    const members = room.furniture.filter(item => item.groupId === id);
    if (!members.length) return;
    if (state.warehouseFocusedGroupId === id) {endGroupFocus(); return;}
    if (!focusSnapshot) focusSnapshot = {roomId: room.id, hiddenIds: [...(state.warehouseHiddenFurnitureIds || [])],
      zoom: state.warehousePlanZoom || 100, corner: state.warehousePlanCorner || 'nw', members: []};
    focusSnapshot.members = members.map(item => item.id);
    state.warehouseFocusedGroupId = id;
    state.warehouseGroupManualCorner = false;
    state.warehousePlanZoom = 100;
    if (typeof document !== 'undefined') syncCameraControls();
    const hidden = new Set(state.warehouseHiddenFurnitureIds || []);
    for (const item of room.furniture) if (item.groupId === id) hidden.delete(item.id); else hidden.add(item.id);
    applyHidden(room, hidden);
    focusGroup?.(members.map(item => item.id), focusSnapshot.zoom, focusSnapshot.corner);
  }

  /**
   * Changes an item or group. Revealing a different group exits focus first.
   * @param {!Object} room Current room.
   * @param {!Array<!Object>} members Furniture affected by the action.
   * @param {boolean} visible Desired visibility.
   * @return {number} Count of changed items.
   */
  function changeVisibility(room, members, visible) {
    if (visible && state.warehouseFocusedGroupId && members.some(item => item.groupId !== state.warehouseFocusedGroupId)) endGroupFocus();
    const hidden = new Set(state.warehouseHiddenFurnitureIds || []);
    for (const item of members) if (visible) hidden.delete(item.id); else hidden.add(item.id);
    return applyHidden(room, hidden);
  }

  /**
   * Switches the visibility of the specified furniture and updates the room presentation.
   * @param {string} id Furniture identifier.
   * @return {boolean} Whether the item is visible after toggling.
   */
  function toggleFurnitureVisibility(id) {
    const room = currentRoom();
    const furniture = room?.furniture.find(item => item.id === id);
    if (!furniture) return false;
    const visible = (state.warehouseHiddenFurnitureIds || []).includes(id);
    changeVisibility(room, [furniture], visible);
    return visible;
  }

  /**
   * Hides all members of a visible or mixed group; reveals a fully hidden group.
   * @param {string} id Group identifier.
   */
  function toggleGroupVisibility(id) {
    const room = currentRoom();
    if (!room?.groups?.some(group => group.id === id)) return;
    const members = room.furniture.filter(item => item.groupId === id);
    if (!members.length) return;
    changeVisibility(room, members, members.every(item => (state.warehouseHiddenFurnitureIds || []).includes(item.id)));
  }

  /**
   * Renders all furniture in the current room.
   * @return {number} Count of previously hidden furniture items in this room.
   */
  function showAllFurniture() {
    const room = currentRoom();
    if (!room) return 0;
    const count = room.furniture.filter(item => (state.warehouseHiddenFurnitureIds || []).includes(item.id)).length;
    if (focusSnapshot) endGroupFocus();
    changeVisibility(room, room.furniture, true);
    return count;
  }

  /**
   * Updates the DOM elements managed by sync bulk controls.
   *
   * @param {*=} room Warehouse room being inspected or modified.
   */
  function syncBulkControls(room = currentRoom()) {
    const count = selectedFurniture(room).length;
    document.querySelectorAll('.warehouse-bulk-count').forEach(label => {
      label.textContent = t('warehouse.selection.count', {selected: count, total: room?.furniture.length ?? 0});
    });
    document.querySelectorAll('.warehouse-bulk-edit-btn').forEach((/** @type {HTMLButtonElement} */ edit) => {
      edit.disabled = count === 0;
      const label = t('warehouse.bulk.editAction', {count});
      edit.querySelector(':scope > span').textContent = label;
      edit.setAttribute('aria-label', label);
      edit.title = label;
    });
    document.querySelectorAll('.warehouse-bulk-delete-btn').forEach((/** @type {HTMLButtonElement} */ remove) => {
      remove.disabled = count === 0;
      const label = t('warehouse.bulk.deleteAction', {count});
      remove.querySelector(':scope > span').textContent = label;
      remove.setAttribute('aria-label', label);
      remove.title = label;
    });
    document.querySelectorAll('.warehouse-bulk-clear-btn').forEach((/** @type {HTMLButtonElement} */ clear) => {
      clear.disabled = count === 0;
    });
    document.querySelectorAll('.warehouse-group-assign-btn').forEach((/** @type {HTMLButtonElement} */ assign) => {assign.disabled = count === 0;});
    const selected = new Set(selectedFurniture(room));
    document.querySelectorAll('.warehouse-bulk-pick').forEach((/** @type {HTMLElement} */ button) => {
      const pressed = selected.has(button.dataset.id);
      button.setAttribute('aria-pressed', String(pressed));
      button.closest('.warehouse-bulk-item')?.classList.toggle('is-selected', pressed);
    });
  }

  /**
   * Updates the bulk furniture selection and synchronizes the selection panel.
   *
   * @param {*} id Identifier of the affected record.
   * @param {boolean} checked Whether the furniture should be included in the selection.
   */
  function toggleFurnitureSelection(id, checked) {
    const room = currentRoom();
    if (!room?.furniture.some(item => item.id === id)) return;
    const set = new Set(selectedFurniture(room));
    if (checked) set.add(id); else set.delete(id);
    state.warehouseSelectedFurnitureIds = [...set];
    syncBulkControls(room);
  }

  /**
   * Toggles the specified furniture item in the current room selection.
   *
   * @param {*} id Identifier of the affected record.
   */
  function toggleFurnitureBulkSelection(id) {
    toggleFurnitureSelection(id, !selectedFurniture(currentRoom()).includes(id));
  }

  /**
   * Selects all furniture matching the input.
   */
  function selectAllFurniture() {
    const room = currentRoom();
    if (!room) return;
    state.warehouseSelectedFurnitureIds = room.furniture.map(item => item.id);
    syncBulkControls(room);
  }

  /**
   * Removes or resets furniture selection.
   */
  function clearFurnitureSelection() {
    state.warehouseSelectedFurnitureIds = [];
    syncBulkControls();
  }

  return {selectedFurniture, toggleFurnitureSelection, toggleFurnitureBulkSelection, selectAllFurniture, clearFurnitureSelection, toggleFurnitureVisibility, showAllFurniture, toggleGroupVisibility, toggleGroupFocus, endGroupFocus, prepareGroupFocus, selectCameraCorner};
}
