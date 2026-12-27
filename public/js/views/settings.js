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
import {paginate, SETTINGS_LIST_PAGE_SIZE} from '../domain/pagination.js';
import {paginationControls} from '../ui/pagination-controls.js';
import {materialize} from '../ui/dom-renderer.js';

const renderTemplate = await loadTemplates('settings/settings.html');

/**
 * Renders the shared compact pagination controls for settings lists.
 * @param {string} list Stable list key.
 * @param {{page: number, pageCount: number, from: number, to: number, total: number}} data Paginated list metadata and visible range.
 * @return {!import('../ui/render-plan.js').RenderPlan} Compact navigation controls.
 */
function settingsListPager(list, data) {
  return renderTemplate('settingsListPager', {
    list,
    ariaLabel: t('settings.pagination.label'),
    hiddenAttributes: data.pageCount > 1 ? {} : {hidden: true},
    rangeSummary: t('home.pagination.rangeSummary', {
      from: data.from, to: data.to, total: data.total, label: list === 'builtin' ? t('settings.categories.builtins') :
        list === 'custom' ? t('settings.categories.custom') : t('settings.navigation.distilleries'),
    }),
    controls: paginationControls({page: data.page, pageCount: data.pageCount,
      action: 'settings-list-page', data: {list}, pageAttribute: 'page'}),
  });
}

/**
 * Updates a settings list without replacing its search input or changing focus.
 * Filtering always precedes pagination. The page is clamped after deletions.
 *
 * @param {!Object} state Current list page and search state.
 * @param {string} list Distillery, built-in category or custom category list.
 * @param {number=} requestedPage Explicit page number; zero retains the current page.
 * @return {void} Updates only matching rows and compact navigation controls.
 */
export function updateSettingsListPage(state, list, requestedPage = 0) {
  const category = list !== 'distillery';
  const panel = document.querySelector(`[data-settings-panel="${category ? 'categories' : 'distilleries'}"]`);
  if (!panel) return;
  const listElement = category ? panel.querySelectorAll('.distillery-list')[list === 'builtin' ? 0 : 1] : panel.querySelector('.distillery-list');
  if (!listElement) return;
  const key = list === 'distillery' ? 'distilleryPage' : list === 'builtin' ? 'categoryBuiltinPage' : 'categoryCustomPage';
  const term = String(category ? state.categorySearch || '' : state.distillerySearch || '').trim().toLocaleLowerCase('de');
  const rows = [...listElement.querySelectorAll('.distillery-row')];
  const matching = rows.filter(row => row.querySelector('strong')?.textContent.toLocaleLowerCase('de').includes(term));
  const pageCount = Math.max(1, Math.ceil(matching.length / SETTINGS_LIST_PAGE_SIZE));
  const page = Math.max(1, Math.min(pageCount, requestedPage || Number(state[key]) || 1));
  state[key] = page;
  const visible = new Set(matching.slice((page - 1) * SETTINGS_LIST_PAGE_SIZE, page * SETTINGS_LIST_PAGE_SIZE));
  rows.forEach(row => {row.toggleAttribute('hidden', !visible.has(row));});
  const pager = panel.querySelector(`[data-list-pager="${list}"]`);
  if (pager) {
    const data = {page, pageCount, from: matching.length ? (page - 1) * SETTINGS_LIST_PAGE_SIZE + 1 : 0,
      to: Math.min(page * SETTINGS_LIST_PAGE_SIZE, matching.length), total: matching.length};
    pager.replaceWith(materialize(settingsListPager(list, data), panel.ownerDocument, pager.parentElement));
  }
  if (category) {
    const count = panel.querySelector('#category-count');
    if (count) {
      const total = panel.querySelectorAll('[data-category-row]').length;
      const matches = [...panel.querySelectorAll('[data-category-row]')]
        .filter(row => row.querySelector('strong')?.textContent.toLocaleLowerCase('de').includes(term)).length;
      count.textContent = t('settings.categories.resultCount', {count: matches, total});
      const noMatches = panel.querySelector('.panel.section > .distillery-no-results');
      if (noMatches) noMatches.toggleAttribute('hidden', matches > 0);
    }
  } else {
    const counter = panel.querySelector('#distillery-count');
    if (counter) counter.textContent = t('settings.distilleries.resultCount', {count: matching.length, total: rows.length});
    const empty = listElement.querySelector('.distillery-no-results');
    if (empty) empty.toggleAttribute('hidden', matching.length > 0);
  }
}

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
    const builtInMatches = builtInCategories.filter(name => name.toLocaleLowerCase('de').includes(categoryQuery));
    const customMatches = customCategories.filter(category => category.name.toLocaleLowerCase('de').includes(categoryQuery));
    const builtInPage = paginate(builtInMatches, state.categoryBuiltinPage, SETTINGS_LIST_PAGE_SIZE);
    const customPage = paginate(customMatches, state.categoryCustomPage, SETTINGS_LIST_PAGE_SIZE);
    const distilleryMatches = distilleries.filter(distillery => distillery.visible);
    const distilleryPage = paginate(distilleryMatches, state.distilleryPage, SETTINGS_LIST_PAGE_SIZE);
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
      distilleryPager: settingsListPager('distillery', distilleryPage),
      sort: composeMarkup(distilleries.map(distillery =>
        renderTemplate('distilleryRow', {
          hiddenAttributes: distillery.visible && distilleryPage.items.includes(distillery) ? {} : {"hidden": true},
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
        panel('maintenance', composeMarkup(canManageBackups ? renderTemplate('inventoryCheck', {
          title: headingTitle({title: t('audit.title')}),
          deep: checkboxInput(t('audit.deep'), 'deep-check'),
          start: actionButton({action: 'inventory-check', label: t('audit.start'), icon: successIcon}),
        }) : '', renderTemplate('photoWork', {
          title: headingTitle({title: t('photoWork.title')}),
          start: actionButton({action: 'photo-work', label: t('photoWork.inspect'), icon: editIcon}),
        }))),
        canManageBackups ? panel('backups', renderBackupSection(state)) : '',
        panel('transfer', transfer),
        panel('distilleries', distilleryPanel),
        panel('categories', renderTemplate('categoriesPanel', {
          categorySearch,
          resultCount: t('settings.categories.resultCount', {count: visibleCategories,
            total: builtInCategories.length + customCategories.length}),
          noResultsAttributes: visibleCategories ? {hidden: true} : {},
          builtinsPager: settingsListPager('builtin', builtInPage),
          customsPager: settingsListPager('custom', customPage),
          noCustomAttributes: customCategories.length ? {hidden: true} : {},
          builtins: composeMarkup(builtInCategories.map(name => renderTemplate('categoryBuiltin', {
            name, hiddenAttributes: builtInPage.items.includes(name) ? {} : {hidden: true},
          }))),
          customs: composeMarkup(customCategories.map(category => renderTemplate('categoryCustom', {
            id: category.id, name: category.name,
            hiddenAttributes: customPage.items.includes(category) ? {} : {hidden: true},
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
