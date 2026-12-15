import {isOutdatedBuild} from '../ui/resource-url.js';
import {reportLoadFailure} from '../ui/notifications.js';
import {t} from '../i18n/index.js';
import {WAREHOUSE_CAMERAS} from '../domain/warehouse-3d-model.js';
import {mountWarehouseThree} from '../ui/warehouse-three-scene.js';
import {createWarehouseFullscreen} from '../ui/warehouse-fullscreen.js';
import {mountWarehouseRoomPreviews} from '../ui/warehouse-room-previews.js';

/**
 * Owns the mounted room previews and WebGL scene, including stale mounts.
 * @param {!Object} options Navigation callbacks and scene preferences.
 * @return {!Object} Scene lifecycle and interaction methods.
 */
export function createWarehouseSceneController({state, currentRoom, selectFurniture, openOccupiedShelfDetails}) {
  let threeHandle = null;
  let mountedViewport = null;
  let roomPreviews = null;
  let threeTicket = 0;
  let pendingMount = null;
  let poseKey = null;
  let freePose = null;
  let previousGroupCamera = null;
  let pendingGroupRestore = null;
  let groupRoomId = null;
  let previousGroupZoom = null;
  let previousGroupCorner = null;
  const fullscreen = typeof document !== 'undefined' && document.documentElement ? createWarehouseFullscreen(document) : null;

  /** Disposes the previous scene and invalidates pending asynchronous mounts. */
  function dispose() {
    threeTicket++;
    pendingMount?.abort();
    pendingMount = null;
    if (threeHandle) freePose = threeHandle.getCameraState?.() || null;
    threeHandle?.dispose();
    threeHandle = null;
    mountedViewport = null;
    roomPreviews?.dispose();
    roomPreviews = null;
  }

  /**
   * Applies a visibility change to the mounted scene.
   * @param {string} id Furniture identifier.
   * @param {boolean} visible Desired visibility.
   */
  function setSceneVisibility(id, visible) {threeHandle?.setFurnitureVisible?.(id, visible);}

  /**
   * Applies all visibility changes together to the mounted scene.
   * @param {!Array<!Array>} changes Furniture identifiers and visibility.
   */
  function setSceneVisibilities(changes) {threeHandle?.setFurnitureVisibilities?.(changes);}

  /**
   * Fits the camera to the current group, keeping the original pose across group switches.
   * @param {!Array<string>} ids Group members.
   * @param {number=} priorZoom Zoom selected before focus, including pending mounts.
   * @param {string=} priorCorner Corner selected before focus, including pending mounts.
   */
  function focusGroup(ids, priorZoom, priorCorner) {
    if (previousGroupZoom === null && priorZoom !== undefined) previousGroupZoom = priorZoom;
    if (previousGroupCorner === null && priorCorner !== undefined) previousGroupCorner = priorCorner;
    if (!previousGroupCamera) {
      previousGroupCamera = pendingGroupRestore?.roomId === currentRoom()?.id ? pendingGroupRestore.pose : threeHandle?.captureCameraPose?.() || null;
      pendingGroupRestore = null;
      groupRoomId = currentRoom()?.id;
    }
    threeHandle?.frameGroup?.(ids, state.warehousePlanZoom || 100, state.warehousePlanCorner || 'nw', !state.warehouseGroupManualCorner);
  }

  /** Restores the camera saved before entering group focus. */
  function clearGroupFocus() {
    if (previousGroupCamera) {
      if (threeHandle) {
        threeHandle.restoreCameraPose?.(previousGroupCamera);
        poseKey = `${groupRoomId}:${previousGroupCamera.corner}`;
      } else pendingGroupRestore = {roomId: groupRoomId, pose: previousGroupCamera};
    }
    previousGroupCamera = null; groupRoomId = null; previousGroupZoom = null; previousGroupCorner = null;
  }

  /**
   * Mounts the visual scene for the selected warehouse section.
   * @param {string} section Active warehouse section.
   * @param {!Object} data Warehouse inventory.
   */
  function mount(section, data) {
    const currentTicket = threeTicket;
    if (section !== 'rooms') {poseKey = null; freePose = null;}
    if (section === 'overview') roomPreviews = mountWarehouseRoomPreviews({rooms: data.rooms, warehouse: data});
    const threeViewport = typeof document === 'undefined' ? null : document.querySelector('.warehouse-three-viewport');
    if (!threeViewport) {poseKey = null; freePose = null;}
    if (!threeViewport || section !== 'rooms') fullscreen?.bind(null);
    if (threeViewport && section === 'rooms') {
      const room = currentRoom();
      if (pendingGroupRestore && pendingGroupRestore.roomId !== room.id) pendingGroupRestore = null;
      mountedViewport = threeViewport;
      fullscreen?.bind(/** @type {HTMLElement} */(threeViewport), room.id);
      const corner = WAREHOUSE_CAMERAS.some(([id]) => id === state.warehousePlanCorner) ? state.warehousePlanCorner : 'nw';
      // If focus was entered before the scene finished mounting, capture the
      // pre-focus corner first. The group's requested corner is applied below.
      const initialCorner = state.warehouseFocusedGroupId && !previousGroupCamera ? previousGroupCorner || corner : corner;
      const nextKey = `${room.id}:${initialCorner}`;
      if (poseKey !== nextKey) freePose = null;
      poseKey = nextKey;
      const restoredPose = freePose;
      const initialHidden = new Set(state.warehouseHiddenFurnitureIds || []);
      pendingMount = new AbortController();
      mountWarehouseThree(
        threeViewport,
        {
          room,
          warehouse: data,
          corner: initialCorner,
          zoom: state.warehousePlanZoom || 100,
          hiddenIds: [...initialHidden],
          focusedId: state.warehouseFurnitureId,
          cameraState: restoredPose,
          signal: pendingMount.signal,
          onSelect: selectFurniture,
          onOpenShelf: openOccupiedShelfDetails,
        }
      )
        .then(handle => {
          if (threeTicket === currentTicket && threeViewport.isConnected) {
            threeHandle = handle;
            handle?.setFocusedFurniture?.(state.warehouseFurnitureId);
            if (!threeViewport.querySelector('.warehouse-three-canvas')) fullscreen?.bind(null);
            else fullscreen?.focusCanvas();
            if (!restoredPose) handle?.setZoom?.(state.warehousePlanZoom || 100);
            const changes = room.furniture.filter(furniture => initialHidden.has(furniture.id) !== (state.warehouseHiddenFurnitureIds || []).includes(furniture.id))
              .map(furniture => [furniture.id, !(state.warehouseHiddenFurnitureIds || []).includes(furniture.id)]);
            if (changes.length) handle?.setFurnitureVisibilities?.(changes);
            if (state.warehouseFocusedGroupId) {
              if (!previousGroupCamera && previousGroupZoom !== null) handle?.setZoom?.(previousGroupZoom);
              focusGroup(room.furniture.filter(item => item.groupId === state.warehouseFocusedGroupId).map(item => item.id));
            }
            else if (pendingGroupRestore?.roomId === room.id) {
              handle?.restoreCameraPose?.(pendingGroupRestore.pose);
              pendingGroupRestore = null;
            }
            const hovered = document.querySelector('.warehouse-bulk-item:hover');
            if (hovered) handle?.setHighlightedFurniture?.(/** @type {HTMLElement} */(hovered.querySelector('.warehouse-bulk-open'))?.dataset.id);
          }
          else handle?.dispose?.();
        })
        .catch(async error => {
          console.error('Three.js-Lageransicht konnte nicht gestartet werden:', error);
          const outdated = await isOutdatedBuild();
          if (threeTicket !== currentTicket || !threeViewport.isConnected) return;
          fullscreen?.bind(null);
          threeViewport.textContent = t(outdated ? 'ui.errors.applicationUpdated' : 'warehouse.view.threeUnavailable');
          if (outdated) await reportLoadFailure(Object.assign(error, {code: 'WCM_BUILD_EXPIRED'}));
        });
    }
  }

  /**
   * Registers furniture hover for warehouse.
   *
   * @param {*} withPlan Whether the room plan is mounted and can reflect hover state.
   */
  function attachFurnitureHover(withPlan) {
    // The list is re-created on render; keep hover handlers local to its
    // lifetime.
    // Only the pointer/focus visual state changes: no selection, navigation or
    // WebGL rebuild.
    const list = document.querySelector('.warehouse-bulk-list');
    if (!list?.querySelectorAll) return;
    /**
     * Highlights the same furniture in the 3D scene and the 2D plan.
     *
     * @param {*} id Identifier of the affected record.
     */
    function highlight(id) {
      if (withPlan) {
        threeHandle?.setHighlightedFurniture?.(id);
        document.querySelectorAll('.warehouse-drag').forEach((/** @type {SVGGElement} */ node) => {
          node.classList.toggle('warehouse-hovered', node.dataset.id === id);
        });
      }
    }
    for (const tile of list.querySelectorAll('.warehouse-bulk-item')) {
      const id = /** @type {HTMLElement} */ (tile.querySelector('.warehouse-bulk-open'))?.dataset.id;
      if (!id) continue;
      tile.addEventListener('pointerenter', () => highlight(id));
      tile.addEventListener('pointerleave', () => highlight(null));
      tile.addEventListener('focusin', () => highlight(id));
      tile.addEventListener('focusout', (/** @type {MouseEvent} */ event) => {
        if (!tile.contains(/** @type {Node} */(event.relatedTarget))) highlight(null);
      });
    }
  }

  /**
   * Applies the requested zoom to the mounted WebGL scene, if available.
   *
   * @param {*} value Value to process.
   * @return {*} True if the mounted scene accepted the requested zoom.
   */
  function update3DZoom(value) {return threeHandle?.setZoom(value) ?? false;}

  /**
   * Changes the texture priority without restarting the current or pending scene.
   * @param {string} id Selected furniture identifier.
   * @param {!Element} viewport Viewport belonging to the current room.
   * @return {boolean} Whether the selection can be applied without remounting.
   */
  function updateFocusedFurniture(id, viewport) {
    if (mountedViewport !== viewport || !viewport.isConnected) return false;
    threeHandle?.setFocusedFurniture?.(id);
    return true;
  }

  return {dispose, mount, attachFurnitureHover, setSceneVisibility, setSceneVisibilities, focusGroup, clearGroupFocus, update3DZoom, updateFocusedFurniture};
}
