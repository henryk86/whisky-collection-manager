import {DEFAULT_PHOTO_DISPLAY_MAX_SIDE, MIN_PHOTO_DISPLAY_MAX_SIDE, MAX_PHOTO_DISPLAY_MAX_SIDE} from '../../../shared/photo-images.js';
import {getWarehouseRenderPreferences, WAREHOUSE_TEXTURE_LIMITS, WAREHOUSE_TEXTURE_SIDES} from '../domain/warehouse-render-preferences.js';
import {createSettingsViewModel} from './models/settings.js';
import {composeMarkup} from '../ui/render-plan.js';
import {actionButton, actionLink, exportActionGroup} from '../ui/buttons.js';
import {checkboxInput} from '../ui/fields.js';
import {WHISKY_TYPE_LABELS} from '../../../shared/bottle-status.js';
import {tagManagement} from '../ui/tags.js';
import {headingTitle, pageHeader} from '../ui/headers.js';
import {newBottlingIcon, downloadIcon, editIcon, successIcon, transferIcon} from '../ui/action-icons.js';
import {currentLanguage, t} from '../i18n/index.js';
import {settingsInsuranceControls} from './insurance-export-controls.js';
import {renderBackupSection} from './backups.js';
import {sectionWorkspace, activateSectionWorkspace} from '../ui/section-navigation.js';
import {loadTemplates} from '../ui/templates.js';

const renderTemplate = await loadTemplates('settings/settings.html');

/**
 * Creates the settings renderer with optional user-management content.
 *
 * @param {!Object} state Current application state.
 * @param {!Object=} auth Authentication state and actions used to render the security settings.
 * @return {!Object} Settings view rendering operations.
 */
export function createSettingsView(state, auth = {
  /**
   * Omits the user-management section from this settings view.
   * @return {string} Empty section; this view does not render a user-management section.
   */
  usersSection: () => '',
}) {
  /**
   * Prepares settings workspace with navigation and active panel.
   * @return {!import('../ui/render-plan.js').RenderPlan} Settings workspace with navigation and active panel.
   */
  function settings() {
    const {tabs, active, canManageBackups, languages, distillerySearch, distilleries,
      matchCount, establishedYear} = createSettingsViewModel(state);
    /**
     * Prepares settings section with visibility derived from the selected tab.
     *
     * @param {*} id Identifier of the affected record.
     * @param {*} content Content to render, store or examine.
     * @return {!import('../ui/render-plan.js').RenderPlan} Settings section with visibility derived from the selected tab.
     */
    const panel = (id, content) =>
      renderTemplate('settingsSection', {
        id: id,
        hiddenAttributes: id === active ? {} : {"hidden": true},
        headingTitle: headingTitle({
          title: t(`settings.navigation.${id}`),
          level: 2,
          className: 'analytics-section-title',
        }),
        content: content,
      });
    const preferences = (state.settingsResource || state.collection).settings;
    const categorySearch = state.categorySearch || '';
    const categoryQuery = categorySearch.trim().toLocaleLowerCase('de');
    const builtInCategories = Object.values(WHISKY_TYPE_LABELS);
    const customCategories = preferences?.customCategories || [];
    const visibleCategories = [...builtInCategories, ...customCategories.map(category => category.name)]
      .filter(name => name.toLocaleLowerCase('de').includes(categoryQuery)).length;
    const warehouseRender = getWarehouseRenderPreferences();
    const general = renderTemplate('panel', {
      headingTitle: headingTitle({title: t('settings.language.label'), }),
      entries: composeMarkup(languages.map(({code, name, selected}) =>
        renderTemplate('generalOption', {
          code, selectedAttributes: selected ? {"selected": true} : {}, name,
        }))),
      collectionHeading: headingTitle({title: t('settings.collection.title')}),
      fullYear: new Date().getFullYear(),
      establishedYear,
      editRevision: preferences?.editRevision || '',
      photoHeading: headingTitle({title: t('settings.photoAutomation.title')}),
      photoMaxSide: preferences?.photoMaxSide ?? '',
      photoDisplayMaxSide: preferences?.photoDisplayMaxSide ?? DEFAULT_PHOTO_DISPLAY_MAX_SIDE,
      photoDisplayMin: MIN_PHOTO_DISPLAY_MAX_SIDE,
      photoDisplayMax: MAX_PHOTO_DISPLAY_MAX_SIDE,
      photoCutout: checkboxInput(t('settings.photoAutomation.cutout'), 'cutout', preferences?.photoAutomation?.cutout === true),
      warehouseRenderHeading: headingTitle({title: t('settings.warehouseRendering.title')}),
      textureLimits: composeMarkup(WAREHOUSE_TEXTURE_LIMITS.map(limit => renderTemplate('generalOption', {
        code: String(limit), selectedAttributes: limit === warehouseRender.limit ? {selected: true} : {},
        name: limit === 0 ? t('settings.warehouseRendering.unlimited') : String(limit),
      }))),
      textureSides: composeMarkup(WAREHOUSE_TEXTURE_SIDES.map(side => renderTemplate('generalOption', {
        code: String(side), selectedAttributes: side === warehouseRender.side ? {selected: true} : {}, name: `${side} px`,
      }))),
      warehouseDynamic: checkboxInput(t('settings.warehouseRendering.dynamic'), 'warehouse-texture-dynamic', warehouseRender.dynamic),
      photoAdjustments: checkboxInput(t('settings.photoAutomation.adjustments'), 'adjustments', preferences?.photoAutomation?.adjustments === true),
      saveFoundingYearButton: actionButton({icon: successIcon, variant: 'primary', type: 'submit', label: t('settings.collection.saveFoundingYear')}),
      savePhotoSettingsButton: actionButton({icon: successIcon, variant: 'primary', type: 'submit', label: t('common.actions.save')}),
    });
    const transfer = renderTemplate('exports', {
      headingTitle: headingTitle({title: t('settings.exports.collectionLists')}),
      collectionExports: exportActionGroup({id: 'settings-collection-export-formats', label: t('common.actions.export'),
        accessibleLabel: t('common.actions.exportNamed', {name: t('settings.exports.collectionLists')}),
        actions: composeMarkup(
          actionLink({href: `/api/export/csv?lang=${encodeURIComponent(currentLanguage())}`, icon: downloadIcon, variant: 'primary', label: t('settings.exports.downloadCsv'), attributes: {download: ''}}),
          actionLink({href: `/api/export/xlsx?lang=${encodeURIComponent(currentLanguage())}`, icon: downloadIcon, label: t('settings.exports.downloadXlsx'), attributes: {download: ''}}),
        )}),
      roomHeading: headingTitle({title: t('settings.exports.rooms')}),
      roomTransfer: actionButton({icon: transferIcon, action: 'warehouse-rooms-transfer', label: t('warehouse.transfer.action')}),
      insuranceHeading: headingTitle({title: t('insurance.export')}),
      insuranceControls: settingsInsuranceControls(state),
    });
    const distilleryPanel = renderTemplate('distillerySearch', {
      distillerySearch,
      resultCount: t('settings.distilleries.resultCount', {count: matchCount, total: distilleries.length}),
      addDistilleryButton: actionButton({
        icon: newBottlingIcon, label: t("settings.distilleries.add").replace(/^\+\s*/, ''),
        action: 'add-distillery',
      }),
      sort: composeMarkup(distilleries.map(distillery =>
        renderTemplate('distilleryRow', {
          hiddenAttributes: distillery.visible ? {} : {"hidden": true},
          name: distillery.name,
          renameDistilleryButton: actionButton({icon: editIcon, responsive: true, action: 'rename-distillery', ariaLabel: t('common.actions.editNamed', {name: String(distillery.name)}), label: t('common.actions.edit'), data: {'id': distillery.id}}),
        }))),
      hiddenAttributes: matchCount ? {"hidden": true} : {},

    });
    const workspace = sectionWorkspace(
      {
        sections: tabs, activeId: active,
        action: 'settings-section', itemAttribute: 'data-settings-section',
        label: t('settings.navigation.label'), switchKind: 'settings',
      },
      composeMarkup(
        panel('general', general),
        canManageBackups ? panel('backups', renderBackupSection(state)) : '',
        panel('transfer', transfer),
        panel('distilleries', distilleryPanel),
        panel('categories', renderTemplate('categoriesPanel', {
          categorySearch,
          resultCount: t('settings.categories.resultCount', {count: visibleCategories,
            total: builtInCategories.length + customCategories.length}),
          noResultsAttributes: visibleCategories ? {hidden: true} : {},
          builtins: composeMarkup(builtInCategories.map(name => renderTemplate('categoryBuiltin', {
            name, hiddenAttributes: name.toLocaleLowerCase('de').includes(categoryQuery) ? {} : {hidden: true},
          }))),
          customs: composeMarkup(customCategories.map(category => renderTemplate('categoryCustom', {
            id: category.id, name: category.name,
            hiddenAttributes: category.name.toLocaleLowerCase('de').includes(categoryQuery) ? {} : {hidden: true},
            editButton: actionButton({icon: editIcon, responsive: true, action: 'rename-category',
              ariaLabel: t('common.actions.editNamed', {name: category.name}),
              label: t('common.actions.edit'), data: {id: category.id}}),
          }))),
          createButton: actionButton({icon: newBottlingIcon, action: 'add-category', label: t('settings.categories.add')}),
        })),
        panel('tags', tagManagement(state.collection, state.settingsResource?.tags)),
        (state.auth?.canManageUsers ?
          renderTemplate('settingsSection2', {
            usersAttributes: active === 'users' ? {} : {"hidden": true},
            headingTitle: headingTitle({
              title: t('auth.users'),
              level: 2,
              className: 'analytics-section-title',
            }),
            usersSection: auth.usersSection(),
          }) : '')
      )
    );
    return renderTemplate('analyticsPage', {
      pageHeader: pageHeader({
        title: t('settings.page.title'),
        eyebrow: t('settings.page.eyebrow'),
        intro: t('settings.page.intro'),
        className: 'settings-heading',
      }),
      workspace: workspace,
    });
  }
  return settings;
}

/**
 * Show a settings area without replacing forms or losing unsaved field values.
 *
 * @param {string} id Identifier used to select the relevant record.
 * @param {*} container Settings workspace containing section navigation and panels.
 * @return {boolean} True if the requested settings section was found and activated.
 */
export function activateSettingsSection(id, container) {
  return activateSectionWorkspace(id, container, 'settings');
}
