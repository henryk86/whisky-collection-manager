import {t} from '../i18n/index.js';
import {toast} from '../ui/notifications.js';
import {bottlePreview, findFurniture, shelfPanel} from './warehouse-presentation.js';
import {shelfContents} from './warehouse-shelf-details.js';
import {renderWarehouseSelectionPanel} from './warehouse-selection-panel.js';
import {createWarehouseSelectionModel} from './models/warehouse.js';
import {loadTemplates} from '../ui/templates.js';

const renderTemplate = await loadTemplates('warehouse/warehouse.html');

/**
 * Coordinates inspection and management dialogs without mounting the workspace.
 * @param {!Object} options Warehouse state, navigation context and modal services.
 * @return {!Object} Inspection dialog actions.
 */
export function createWarehouseInspectionController({w, state, currentRoom, modal, attachBottlePhotos}) {
  /**
   * The single-furniture dialog deliberately has no navigation or bulk
   * selection.
   *
   * @param {string=} id Identifier used to select the relevant record.
   * @return {boolean} True if the requested furniture manager could be opened.
   */
  function openFurnitureManager(id = state.warehouseFurnitureId) {
    const data = w();
    const found = id ? findFurniture(data, id) : null;
    if (!found) return false;
    state.warehouseRoomId = found.room.id;
    state.warehouseFurnitureId = found.furniture.id;
    modal.showModal(
      found.furniture.name,
      renderTemplate('warehouseFurnitureManager', {
        furnitureId: String(found.furniture.id ?? ''),
        shelfPanel: shelfPanel(data, found.room, found.furniture, {managementOnly: true}),
      }),
      true
    );
    attachBottlePhotos();
    return true;
  }

  /**
   * Batch changes are a separate workflow, never part of the shelf editor.
   *
   * @return {boolean} True if bulk management could be opened for the selected furniture.
   */
  function openFurnitureBulkManager() {
    const room = currentRoom();
    if (!room) return false;
    modal.showModal(
      t('warehouse.bulk.manageAction'),
      renderTemplate('warehouseFurnitureBulkManager', {selectionPanel: renderWarehouseSelectionPanel(createWarehouseSelectionModel(w(), state, room)), }),
      true
    );
    return true;
  }

  /**
   * Opens the shelf contents dialog and attaches its bottle photos.
   *
   * @param {*} id Identifier of the affected record.
   * @return {*} Whether the required condition is satisfied.
   */
  function openShelfDetails(id) {
    const contents = shelfContents(w(), id, state.collection?.bottlings);
    if (!contents) return toast(t('warehouse.shelves.notFound'), true);
    if (contents.unavailable) return false;
    modal.showModal(contents.title, contents.html, true, true);
    attachBottlePhotos();
    return true;
  }

  /**
   * In the 3D room plan, only occupied bays open the existing shelf modal. In
   * particular, this must neither navigate nor open furniture editing.
   *
   * @param {string} id Identifier used to select the relevant record.
   * @return {(boolean|void)} Result of the open occupied shelf details
   * operation.
   */
  function openOccupiedShelfDetails(id) {
    const contents = shelfContents(w(), id, state.collection?.bottlings);
    if (!contents || contents.unavailable || contents.count === 0) return false;
    return openShelfDetails(id);
  }

  /**
   * Resolves a physical bottle and opens its detailed warehouse preview.
   *
   * @param {*} id Identifier of the affected record.
   * @return {*} Notification if the bottle or its bottling is missing; otherwise opens its preview.
   */
  function openBottlePreview(id) {
    const bottle = w()?.bottles.find(entry => entry.id === id);
    if (!bottle) return toast(t('features.errors.bottleNotFound'), true);
    modal.showModal(t('warehouse.bottles.detailsTitle'), previewContent(bottle));
  }

  /**
   * Builds the read-only bottle dialog using the current resource snapshots.
   * @param {!Object} bottle Physical bottle from the current warehouse projection.
   * @return {!import('../ui/render-plan.js').RenderPlan} Current bottle preview.
   */
  function previewContent(bottle) {
    const bottling = state.collection?.bottlings.find(entry => entry.id === bottle.bottlingId);
    const physicalBottle = bottling?.bottles.find(entry => entry.id === bottle.id);
    return bottlePreview(w(), bottle, bottling, physicalBottle);
  }

  /**
   * Refreshes a restored bottle preview after the warehouse mutation has been
   * persisted and the resource snapshots have been updated. Other dialogs,
   * including assignment forms, retain their own content and focus.
   */
  function refreshBottlePreview() {
    const preview = /** @type {?HTMLElement} */ (document.querySelector('#modal-root .warehouse-bottle-preview'));
    if (!preview) return;
    const bottle = w()?.bottles.find(entry => entry.id === preview.dataset.bottleId);
    if (bottle) modal.updateContent(previewContent(bottle), true);
  }

  return {openFurnitureManager, openFurnitureBulkManager, openShelfDetails, openOccupiedShelfDetails, openBottlePreview, refreshBottlePreview};
}
