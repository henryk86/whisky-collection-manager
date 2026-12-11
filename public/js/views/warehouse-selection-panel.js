import {actionButton} from '../ui/buttons.js';
import {t} from '../i18n/index.js';
import {composeMarkup} from '../ui/render-plan.js';
import {eyeIcon, eyeOffIcon, closeIcon, deleteIcon, editIcon, successIcon} from '../ui/action-icons.js';
import {typeName} from './warehouse-presentation.js';
import {loadTemplates} from '../ui/templates.js';
const renderTemplate = await loadTemplates('warehouse/warehouse.html');

/**
 * Aggregates input values for the selection panel calculation.
 *
 * @param {!Object} model Prepared furniture selection data.
 * @param {!Object=} options Options controlling the operation.
 * @return {!import('../ui/render-plan.js').RenderPlan} Furniture selection panel.
 */
export function renderWarehouseSelectionPanel(model, {isolate = false, compact = false, layoutOnly = false} = {}) {
  const {items, selectedCount, hasHidden} = model;
  if (!items.length) return renderTemplate('hint');
  return renderTemplate('warehouseBulkPanel', {
    compact: compact ? ' warehouse-bulk-panel--sidebar' : '',
    layoutOnly: layoutOnly ? t("warehouse.furniture.plural") : t("warehouse.selection.instructions"),
    span: layoutOnly ?
      renderTemplate('selectionPanelSpan', {length: items.length, }) :
      renderTemplate('warehouseBulkCount', {
        count: t("warehouse.selection.count", {selected: selectedCount, total: items.length}),
      }),
    warehouseShowAll: isolate ?
      actionButton({icon: eyeIcon, responsive: true, action: 'warehouse-show-all', className: 'warehouse-show-all', label: t('warehouse.visibility.showAll'), disabled: !(hasHidden)}) :
      '',
    furniture: composeMarkup(items.map(({furniture, occupied, visible, selected, current}) => {
      const actionLabel = t(
        "warehouse.visibility.accessibleLabel",
        {
          name: furniture.name,
          action: t(visible ? "warehouse.visibility.hide" : "warehouse.visibility.show"),
        }
      );
      const name = String(furniture.name ?? '');
      const summary = t(
        "warehouse.furniture.summary",
        {
          type: String(typeName(furniture.type) ?? ''),
          shelves: furniture.shelves.length,
          bottles: occupied,
        }
      );
      const furnitureControl = layoutOnly
        ? renderTemplate('warehouseSelectFurniture', {
          id: String(furniture.id ?? ''),
          name: name,
          ariaCurrentAttributes: current ? {"aria-current": "true"} : {},
          furnitureName: name,
          summary: summary,
        })
        : renderTemplate('warehouseToggleFurniture', {
          id: String(furniture.id ?? ''),
          has: selected,
          ariaLabel: t('warehouse.furniture.selectForBulkEdit', {name: furniture.name}),
          name: name,
          summary: summary,
        });
      return renderTemplate('warehouseBulkItem', {
        itemId: String(furniture.id ?? ''),
        content: !layoutOnly && selected ? ' is-selected' : '',
        warehouseFurnitureId: current && layoutOnly ? ' is-current' : '',
        isolate: isolate && !visible ? ' is-hidden' : '',
        furnitureControl: furnitureControl,
        warehouseVisibilityToggle: isolate ?
          renderTemplate('warehouseVisibilityToggle', {
            id: String(furniture.id ?? ''),
            visible: visible,
            title: String(actionLabel ?? ''),
            ariaLabel: String(actionLabel ?? ''),
            visibilityIcon: visible ? eyeIcon : eyeOffIcon,
          }) : '',
      });
    })),
    selectionControls: layoutOnly ? '' :
      renderTemplate('warehouseBulkSelectAll', {
        warehouseBulkSelectAllButton: actionButton({icon: successIcon, responsive: true, action: 'warehouse-bulk-select-all', label: t('warehouse.selection.selectAll')}),
        warehouseBulkClearButton: actionButton({icon: closeIcon, responsive: true, action: 'warehouse-bulk-clear', className: 'warehouse-bulk-clear-btn', label: t('warehouse.selection.clear'), disabled: !(selectedCount)}),
        warehouseBulkDeleteButton: actionButton({icon: deleteIcon, mobileLabel: String(selectedCount), action: 'warehouse-bulk-delete', variant: 'destructive', className: 'warehouse-bulk-delete-btn', label: t("warehouse.bulk.deleteAction", {count: selectedCount}), disabled: !(selectedCount)}),
        warehouseBulkEditButton: actionButton({icon: editIcon, mobileLabel: String(selectedCount), action: 'warehouse-bulk-edit', variant: 'primary', className: 'warehouse-bulk-edit-btn', label: t("warehouse.bulk.editAction", {count: selectedCount}), disabled: !(selectedCount)}),
      }),
  });
}
