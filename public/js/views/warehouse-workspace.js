import {actionButton} from '../ui/buttons.js';
import {t, formatNumber} from '../i18n/index.js';
import {composeMarkup} from '../ui/render-plan.js';
import {headerActions, headingTitle, pageHeader, sectionHeader} from '../ui/headers.js';
import {sectionWorkspace} from '../ui/section-navigation.js';
import {WAREHOUSE_CAMERAS} from '../domain/warehouse-3d-model.js';
import {deleteIcon, editIcon, newBottlingIcon, searchIcon, closeIcon} from '../ui/action-icons.js';
import {renderWarehouseRoomWall} from './warehouse-room-wall.js';
import {renderWarehouseFinder} from './warehouse-finder.js';
import {renderWarehouseSelectionPanel} from './warehouse-selection-panel.js';
import {ROOM_SECTION_KEYS, typeName, num, capacityLabel, bottleLabel, roomDiagram} from './warehouse-presentation.js';
import {loadTemplates} from '../ui/templates.js';
const renderTemplate = await loadTemplates('warehouse/warehouse.html');

/**
 * Renders the focused furniture information and actions independently of the room canvas.
 * @param {?Object=} furniture Selected furniture, if any.
 * @return {!import('../ui/render-plan.js').RenderPlan} Contents of the room plan boundary.
 */
export function renderWarehousePlanFocus(furniture) {
  return renderTemplate('warehouseSectionBoundaryContent', {
    warehousePlanFocusInfo: furniture ? renderTemplate('warehousePlanFocusInfo', {
      name: String(furniture.name ?? ''),
      furnitureType: String(typeName(furniture.type) ?? ''),
      num: num(furniture.x),
      positionY: num(furniture.y),
      bottomElevation: num(furniture.elevation ?? 0),
    }) : '',
    warehouseFurnitureManage: furniture ? actionButton({action: 'warehouse-furniture-manage', label: t('warehouse.furniture.manageShelves'), data: {'id': String(furniture.id ?? '')}}) : '',
    warehouseOpenShelvesButton: actionButton({action: 'warehouse-open-shelves', variant: 'primary', label: t('warehouse.navigation.shelves')}),
  });
}

/**
 * Renders the warehouse workspace using prepared room, selection and finder data.
 * @param {!Object} model Current warehouse workspace model.
 * @return {!import('../ui/render-plan.js').RenderPlan} Warehouse page.
 */
export function renderWarehouseWorkspace(model) {
  const {data, summary, roomModel, room, furniture, section, selection, selectedBottleIds, tray, focus, withoutShelves, finder} = model;
  const {total, assigned, overallCapacity, roomCount, furnitureCount} = summary;
  /** @type {import('../ui/render-plan.js').RenderPlan|string} */
  let content = '';
  if (section === 'overview') {
    content =
      renderTemplate('stats', {
        length: formatNumber(roomCount),
        reduce: formatNumber(furnitureCount),
        assigned: formatNumber(assigned),
        total: formatNumber(total),
        unlimited: overallCapacity.unlimited ? ` ${t('warehouse.capacity.unlimitedExtra', {count: overallCapacity.unlimited})}` : '',
        shelves: overallCapacity.shelves === 0 ? '–' :
          overallCapacity.unlimited && overallCapacity.defined === 0 ?
            t('warehouse.capacity.open') :
            `${formatNumber(overallCapacity.defined)}${overallCapacity.unlimited ? '+' : ''}`,
        headingTitle: sectionHeader({title: t('warehouse.rooms.yourRooms'), actions: composeMarkup(
          actionButton({action: 'warehouse-find', icon: searchIcon, label: t('warehouse.bottles.unassignedCount', {count: total - assigned})}),
          actionButton({action: 'warehouse-room-new', variant: 'primary', icon: newBottlingIcon, label: t('warehouse.rooms.create')}),
        ), className: 'warehouse-overview-heading ds-heading-actions-stack-mobile'}),
        rooms: composeMarkup(roomModel.rooms.map(({room, capacity: cap}) => {
          return renderTemplate('warehouseSelectRoom', {
            id: String(room.id ?? ''),
            previewRoomId: String(room.id ?? ''),
            name: String(room.name ?? ''),
            furnitureAndDimensions: t(
              "warehouse.rooms.furnitureAndDimensions",
              {
                count: room.furniture.length,
                width: num(room.width),
                depth: num(room.height),
              }
            ),
            summary: t("warehouse.capacity.summary", {capacity: capacityLabel(cap)}),
            count: t("warehouse.occupancy.count", {count: cap.occupied}),
          });
        })) ||
          renderTemplate('hint3'),
      });
  } else if (section === 'rooms' || section === 'shelves') {
    const roomManagementActions = section === 'rooms'
      ? actionButton({action: 'warehouse-room-new', icon: newBottlingIcon, label: t('warehouse.rooms.create')})
      : '';
    content = renderTemplate('warehouseRoomToolbar', {
      rooms: composeMarkup(data.rooms.map(r => renderTemplate('renderOption', {
        value: String(r.id ?? ''),
        selectedAttributes: r.id === room?.id ? {"selected": true} : {},
        name: String(r.name ?? ''),
      }))),
      roomManagementActions: roomManagementActions,
    });
    if (room) {
      const cap = roomModel.rooms.find(item => item.room.id === room.id).capacity;
      const roomSummary =
        renderTemplate('warehouseRoomSummary', {
          name: String(room.name ?? ''),
          roomActions: section === 'rooms' ? renderTemplate('warehouseRoomEdit', {
            warehouseRoomEditButton: actionButton({action: 'warehouse-room-edit', icon: editIcon, iconOnly: true, size: 'default', label: t('warehouse.rooms.edit'), title: t('warehouse.rooms.edit'), data: {id: String(room.id ?? '')}}),
            warehouseRoomDeleteButton: actionButton({action: 'warehouse-room-delete', icon: deleteIcon, iconOnly: true, size: 'default', variant: 'destructive', label: t('warehouse.rooms.delete'), title: t('warehouse.rooms.delete'), data: {id: String(room.id ?? '')}}),
          }) : '',
          gridDimensions: t("warehouse.rooms.gridDimensions", {width: num(room.width), height: num(room.height)}),
          capacityLabel: capacityLabel(cap),
          occupied: cap.occupied,
          bottleUnit: cap.occupied === 1 ? t("forms.bottle.title") : t("forms.bottle.plural"),
        });
      const {level, planMode, planCorner, zoom} = roomModel;
      const viewSwitch =
        renderTemplate('warehouseViewSwitch', {
          ariaPressed: planMode === '2d',
          threeDimensionalPressed: planMode === '3d',
        });
      const planFilter = planMode === '2d' ?
        renderTemplate('warehousePlanFilter', {
          allAttributes: level === 'all' ? {"selected": true} : {},
          floorAttributes: level === 'floor' ? {"selected": true} : {},
          elevatedAttributes: level === 'elevated' ? {"selected": true} : {},
        }) : renderTemplate('warehousePlanFilter2', {
          content: composeMarkup([100, 150, 200].map(z => renderTemplate(
            'planFilterOption',
            {
              z: z,
              selectedAttributes: z === zoom ? {"selected": true} : {},
              zoomLabel: z,
            }
          ))),
        });
      const cornerButtons = planMode === '3d' ?
        renderTemplate('warehouseCameraToolbar', {
          cameraOptions: composeMarkup(WAREHOUSE_CAMERAS.map(([id, labelKey]) => renderTemplate('renderOption', {
            value: id, selectedAttributes: planCorner === id ? {selected: true} : {}, name: t(labelKey),
          }))),
          cameraButtons: composeMarkup(WAREHOUSE_CAMERAS.map(([id, labelKey]) => renderTemplate('smallButton', {
              id: id,
              ariaPressed: planCorner === id,
              t: t(labelKey),
            }))),
        }) : '';
      const planToolbar =
        renderTemplate('warehousePlanTools', {
          viewSwitch: viewSwitch,
          cornerButtons: cornerButtons,
          planFilter: planFilter,
          warehouseFurnitureNew: section === 'rooms' ?
            actionButton({icon: newBottlingIcon, mobileLabel: t('warehouse.furniture.placeShort'), action: 'warehouse-furniture-new', variant: 'primary', label: t('warehouse.furniture.place').replace(/^\+\s*/, '')}) : '',
        });
      const plan = planMode === '3d' ?
        renderTemplate('warehouseThreeViewport') : roomDiagram(room, {...data, focusFurnitureId: furniture?.id}, level);
      if (section === 'rooms') {
        // Room plans own spatial layout only: 2D/3D positioning,
        // camera and visibility. All furniture/shelf editing and
        // physical bottle work lives in Regale & Fächer.
        content = composeMarkup(content,
          roomSummary,
          planToolbar,
          (planMode === '3d'
            ? renderTemplate('warehousePlanWorkspace', {
              plan: plan,
              groupFocus: selection.groups?.length ? renderTemplate('warehouseGroupFocusBanner', {
                hiddenAttributes: selection.focusedGroupId ? {} : {hidden: true},
                name: selection.groups.find(group => group.id === selection.focusedGroupId)?.name || '',
                count: t('warehouse.groups.count', {count: selection.items.filter(item => item.furniture.groupId === selection.focusedGroupId).length}),
                endButton: actionButton({icon: closeIcon, action: 'warehouse-group-focus-end', label: t('warehouse.groups.endFocus'), responsive: true}),
              }) : '',
              selectionPanel: renderWarehouseSelectionPanel(selection, {isolate: true, compact: true, layoutOnly: true}),
            })
            : composeMarkup(plan, renderWarehouseSelectionPanel(selection, {layoutOnly: true}))),
          renderTemplate(
            'warehouseSectionBoundary',
            {
              furniture: furniture ? ' warehouse-plan-focus' : '',
              focusContent: renderWarehousePlanFocus(furniture),
            }
          )
        );
      } else {
        const createButton =
          actionButton({icon: newBottlingIcon, action: 'warehouse-furniture-new', variant: 'primary', label: t('warehouse.furniture.place').replace(/^\+\s*/, ''), data: {'id': String(room.id ?? '')}});
        const manageButton = actionButton({icon: editIcon, responsive: true, action: 'warehouse-furniture-bulk', label: t('warehouse.bulk.manageAction')});
        const {focusBottle, focusPlace, inRoom, canReturn, returnLabelKey} = focus;
        const findReturn = canReturn
          ? renderTemplate('warehouseReturnFind', {
            warehouseFindReturnLabel: inRoom ?
              renderTemplate('warehouseFindReturnLabel', {
                highlighted: t('warehouse.find.highlighted', {name: bottleLabel(focusBottle), location: focusPlace.label}),
              }) :
              '',
            warehouseReturnFindButton: actionButton({size: 'small', action: 'warehouse-return-find', trustedContent: t(returnLabelKey)}),
            warehouseFindClearButton: actionButton({action: 'warehouse-find-clear', variant: 'text', className: 'warehouse-find-clear', title: t('warehouse.find.clearHighlight'), ariaLabel: t('warehouse.find.clearHighlight'), trustedContent: renderTemplate('warehouseReturnFind-warehouseFindClearButton-content'), iconOnly: true}),
          }) : '';
        // The physical wall intentionally omits furniture without shelves.
        // Provide
        // a direct first-shelf action so a newly placed unit is not stranded.
        const firstShelfActions = withoutShelves.length
          ? renderTemplate('warehouseUnconfiguredFurniture', {
            withoutShelves: composeMarkup(withoutShelves.map(item =>
              renderTemplate(
                'warehouseUnconfiguredItem',
                {
                  name: String(item.name ?? ''),
                  warehouseShelfNewButton: actionButton({icon: newBottlingIcon, action: 'warehouse-shelf-new', label: t('warehouse.shelves.addWithPlus').replace(/^\+\s*/, ''), data: {'id': String(item.id ?? '')}}),
                }
              ))),
          })
          : '';
        content = composeMarkup(content,
          roomSummary,
          findReturn,
          renderTemplate(
            'warehouseShelvesToolbar',
            {
              headingTitle: headingTitle({title: t('warehouse.navigation.shelves'), }),
              headerActions: headerActions(composeMarkup(manageButton, createButton)),
            }
          ),
          firstShelfActions,
          renderWarehouseRoomWall(
            room,
            data,
            selectedBottleIds,
            {
              ...tray,
              focusBottleId: inRoom ? focusBottle.id : null,
            }
          )
        );
      }
    } else content = composeMarkup(content, renderTemplate('hint4'));
  } else {
    content = renderWarehouseFinder({
      ...finder,
    });
  }
  const warehouseTabs = ['overview', 'rooms', 'shelves', 'find'].map(id => [id, t(ROOM_SECTION_KEYS[id])]);
  const workspace = sectionWorkspace(
    {
      sections: warehouseTabs.map(([id, label]) => ({id, label})),
      activeId: section,
      action: 'warehouse-section',
      itemAttribute: 'data-section',
      label: t('warehouse.rooms.storageAreas'),
      switchKind: 'warehouse',
      desktopClass: 'warehouse-tabs',
    },
    composeMarkup(headingTitle({
      title: t(ROOM_SECTION_KEYS[section] || ROOM_SECTION_KEYS.overview),
      level: 2,
      className: 'analytics-section-title',
    }), content)
  );
  return renderTemplate('analyticsPage', {
    pageHeader: pageHeader({
      title: t('warehouse.page.title'),
      eyebrow: t('warehouse.page.eyebrow'),
      intro: t('warehouse.page.intro'),
      className: 'warehouse-heading',
    }),
    workspace: workspace,
  });
}
