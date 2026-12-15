import {actionButton} from '../ui/buttons.js';
import {t} from '../i18n/index.js';
import {composeMarkup} from '../ui/render-plan.js';
import {eyeIcon, eyeOffIcon, closeIcon, deleteIcon, editIcon, successIcon, newBottlingIcon, tagIcon, warehouseFocusIcon} from '../ui/action-icons.js';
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
  const {items, groups = [], focusedGroupId, selectedCount, hasHidden} = model;
  if (!items.length && layoutOnly && (!isolate || !groups.length)) return renderTemplate('hint');
  const selectAllLabel = t('warehouse.selection.selectAll');
  const clearLabel = t('warehouse.selection.clear');
  const deleteLabel = t('warehouse.bulk.deleteAction', {count: selectedCount});
  const editLabel = t('warehouse.bulk.editAction', {count: selectedCount});
  /**
   * Renders one existing furniture selection control.
   * @param {!Object} item Prepared furniture data.
   * @return {!import('../ui/render-plan.js').RenderPlan} Furniture tile.
   */
  const renderItem = ({furniture, occupied, visible, selected, current}) => {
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
  };
  const grouped = groups.length > 0 && (isolate || !layoutOnly);
  const groupSections = grouped ? composeMarkup(groups.map(group => {
    const members = items.filter(item => item.furniture.groupId === group.id);
    const visibleCount = members.filter(item => item.visible).length;
    const visible = visibleCount > 0;
    const visibilityLabel = t('warehouse.visibility.accessibleLabel', {name: group.name, action: t(visible ? 'warehouse.visibility.hide' : 'warehouse.visibility.show')});
    const focusLabel = focusedGroupId === group.id ? t('warehouse.groups.endFocus') : t('warehouse.groups.focusLabel', {name: group.name});
    return renderTemplate('warehouseGroupSection', {
      id: group.id,
      name: group.name,
      count: t('warehouse.groups.count', {count: members.length}),
      actions: isolate ? composeMarkup(
        actionButton({icon: visible ? eyeIcon : eyeOffIcon, iconOnly: true, label: visibilityLabel, title: visibilityLabel, action: 'warehouse-group-visibility', data: {id: group.id}, attributes: {'aria-pressed': visibleCount === members.length && visible ? 'true' : visible ? 'mixed' : 'false'}, disabled: !members.length}),
        actionButton({icon: warehouseFocusIcon, iconOnly: true, label: focusLabel, title: focusLabel, action: 'warehouse-group-focus', data: {id: group.id}, attributes: {'aria-pressed': String(focusedGroupId === group.id)}, disabled: !members.length})
      ) : composeMarkup(
        actionButton({icon: editIcon, iconOnly: true, label: t('warehouse.groups.editLabel', {name: group.name}), title: t('warehouse.groups.edit'), action: 'warehouse-group-edit', data: {id: group.id}}),
        actionButton({icon: deleteIcon, iconOnly: true, label: t('warehouse.groups.deleteLabel', {name: group.name}), title: t('common.actions.delete'), variant: 'destructive', action: 'warehouse-group-delete', data: {id: group.id}})
      ),
      members: composeMarkup(members.map(renderItem)),
    });
  }), items.some(item => !item.furniture.groupId) ? renderTemplate('warehouseUngrouped', {members: composeMarkup(items.filter(item => !item.furniture.groupId).map(renderItem))}) : '') : composeMarkup(items.map(renderItem));
  return renderTemplate('warehouseBulkPanel', {
    compact: compact ? ' warehouse-bulk-panel--sidebar' : '',
    layoutOnly: layoutOnly ? t("warehouse.furniture.plural") : t("warehouse.selection.instructions"),
    span: layoutOnly ?
      renderTemplate('selectionPanelSpan', {length: items.length, }) :
      renderTemplate('warehouseBulkCount', {
        count: t("warehouse.selection.count", {selected: selectedCount, total: items.length}),
      }),
    warehouseShowAll: isolate ?
      actionButton({icon: eyeIcon, responsive: true, action: 'warehouse-show-all', className: 'warehouse-show-all', label: t('warehouse.visibility.showAll'), disabled: !hasHidden && !focusedGroupId}) :
      '',
    grouped: grouped ? ' warehouse-bulk-list--grouped' : '',
    furniture: groupSections,
    selectionControls: layoutOnly ? '' :
      renderTemplate('warehouseBulkSelectAll', {
        warehouseBulkSelectAllButton: actionButton({icon: successIcon, action: 'warehouse-bulk-select-all', label: selectAllLabel, title: selectAllLabel}),
        warehouseBulkClearButton: actionButton({icon: closeIcon, action: 'warehouse-bulk-clear', className: 'warehouse-bulk-clear-btn', label: clearLabel, title: clearLabel, disabled: !(selectedCount)}),
        warehouseBulkDeleteButton: actionButton({icon: deleteIcon, wrapLabel: true, action: 'warehouse-bulk-delete', variant: 'destructive', className: 'warehouse-bulk-delete-btn', label: deleteLabel, title: deleteLabel, ariaLabel: deleteLabel, disabled: !(selectedCount)}),
        warehouseGroupNewButton: actionButton({icon: newBottlingIcon, action: 'warehouse-group-new', label: t('warehouse.groups.create')}),
        warehouseGroupAssignButton: actionButton({icon: tagIcon, action: 'warehouse-group-assign', className: 'warehouse-group-assign-btn', label: t('warehouse.groups.assign'), disabled: !selectedCount}),
        warehouseBulkEditButton: actionButton({icon: editIcon, wrapLabel: true, action: 'warehouse-bulk-edit', variant: 'primary', className: 'warehouse-bulk-edit-btn', label: editLabel, title: editLabel, ariaLabel: editLabel, disabled: !(selectedCount)}),
      }),
  });
}
