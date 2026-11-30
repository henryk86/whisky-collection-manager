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
    /**
     * Resolves the manager by its original ID, even if the selection changes.
     * @return {{title: string, content: import('../ui/render-plan.js').RenderContent}} Current manager or missing-record notice.
     */
    const read = () => {
      const current = w();
      const entry = current && findFurniture(current, id);
      if (!entry) return {title: found.furniture.name, content: t('warehouse.furniture.notFound')};
      return {title: entry.furniture.name, content: renderTemplate('warehouseFurnitureManager', {
        furnitureId: String(entry.furniture.id ?? ''),
        shelfPanel: shelfPanel(current, entry.room, entry.furniture, {managementOnly: true}),
      })};
    };
    const {title, content} = read();
    modal.showModal(title, content, true, true, '', '', {read, afterRender: attachBottlePhotos});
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
    /**
     * Reads the original room and its current selection and occupancy.
     * @return {{title: string, content: import('../ui/render-plan.js').RenderContent}} Current bulk manager.
     */
    const read = () => {
      const data = w();
      const current = data?.rooms.find(entry => entry.id === room.id);
      return {title: t('warehouse.bulk.manageAction'), content: current ?
        renderTemplate('warehouseFurnitureBulkManager', {selectionPanel: renderWarehouseSelectionPanel(createWarehouseSelectionModel(data, state, current))}) :
        t('warehouse.selection.noFurniture')};
    };
    const {title, content} = read();
    modal.showModal(title, content, true, true, '', '', {read});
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
    /**
     * Recomputes the shelf contents from the latest assignments, not saved DOM.
     * @return {{title: string, content: import('../ui/render-plan.js').RenderContent}} Current shelf contents or unavailable notice.
     */
    const read = () => {
      const current = w() && shelfContents(w(), id, state.collection?.bottlings);
      return current && !current.unavailable ? {title: current.title, content: current.html} :
        {title: contents.title, content: t(current?.unavailable ? 'warehouse.shelves.unavailable' : 'warehouse.shelves.notFound')};
    };
    modal.showModal(contents.title, contents.html, true, true, '', '', {read, afterRender: attachBottlePhotos});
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
    /**
     * Resolves the same physical bottle after any warehouse or collection update.
     * @return {{title: string, content: import('../ui/render-plan.js').RenderContent}} Current bottle facts or missing-record notice.
     */
    const read = () => {
      const current = w()?.bottles.find(entry => entry.id === id);
      return {title: t('warehouse.bottles.detailsTitle'), content: current ? previewContent(current) : t('features.errors.bottleNotFound')};
    };
    const {title, content} = read();
    modal.showModal(title, content, false, true, '', '', {read});
  }

  /**
   * Builds the read-only bottle dialog using the current resource snapshots.
   * @param {!Object} bottle Physical bottle from the current warehouse projection.
   * @return {!import('../ui/render-plan.js').RenderPlan} Current bottle preview.
   */
  function previewContent(bottle) {
    const bottling = Object.hasOwn(bottle, 'rating') ? null : state.collection?.bottlings.find(entry => entry.id === bottle.bottlingId);
    const physicalBottle = bottling?.bottles.find(entry => entry.id === bottle.id);
    return bottlePreview(w(), bottle, bottling, physicalBottle);
  }

  return {openFurnitureManager, openFurnitureBulkManager, openShelfDetails, openOccupiedShelfDetails, openBottlePreview};
}
