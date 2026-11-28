

import {composeMarkup} from '../ui/render-plan.js';

import {FLAVOR_AXES} from '../../../shared/flavor-profile.js';
import {normalizeFlavorCriteria}
  from '../../../shared/collection-saved-views.js';
import {t} from '../i18n/index.js';
import {loadTemplates} from '../ui/templates.js';
import {closeIcon} from '../ui/action-icons.js';

const renderTemplate = await loadTemplates('collection/home.html');

/**
 * Renders and updates active flavor criteria directly.
 * @param {!Object} options Controller dependencies.
 * @return {!Object} Public controller actions and presentation.
 */
export function createCollectionFlavorController({state, applyFilters}) {

  /**
   * Derives the profile-presence filter from the current collection filter flags.
   * @return {'without'|'with'|'all'} Selected profile-presence filter.
   */
  function profileStatus() {
    return state.profileMissing ? 'without' : state.profilePresent ? 'with' : 'all';
  }

  /**
   * Reads a normalized snapshot of the active flavor filter settings.
   * @return {{status: 'without'|'with'|'all', criteria: import('../../../shared/collection-saved-views.js').FlavorCriterion[]}} Active filter snapshot.
   */
  function currentFlavor() {
    return {
      status: profileStatus(),
      criteria: normalizeFlavorCriteria(state.flavorCriteria || []),
    };
  }

  /**
   * Prepares flavor criteria and profile-status filtering controls.
   * @return {!import('../ui/render-plan.js').RenderPlan} Flavor criteria and profile-status filtering controls.
   */
  function flavorEditorContent() {
    const current = currentFlavor();
    const available = FLAVOR_AXES.filter(axis => !current.criteria.some(item => item.axis === axis));
    const statusOptions = [
      ['all', 'collection.flavor.any'],
      ['with', 'collection.flavor.with'],
      ['without', 'collection.flavor.without'],
    ];
    /**
     * Calculates options from the inputs.
     *
     * @param {*} selected Currently selected item or identifier.
     * @return {import('../ui/render-plan.js').RenderPlan|string} Selectable minimum and maximum sensory-axis scores (or scalar/empty text when no plan is needed).
     */
    const scoreOptions = (selected) => composeMarkup(Array.from(
      {length: 11},
      (_, i) => renderTemplate('scoreOptionsOption', {
        i: i,
        selectedAttributes: selected === i ? {"selected": true} : {},
        scoreLabel: i,
      })
    ));
    return renderTemplate('collectionFlavorStatus', {
      missing: t('collection.flavor.missing'),
      statusOptions: composeMarkup(statusOptions.map((
        [value, label]) =>
        renderTemplate('flavorEditorContentLabel', {
          value: value,
          checkedAttributes: current.status === value ? {"checked": true} : {},
          t: t(label),
        }))),
      withoutAttributes: current.status === 'without' ? {"hidden": true} : {},
      criteria: composeMarkup(current.criteria.map(item => renderTemplate(
        'collectionFlavorRow',
        {
          t: t(`flavor.axis.${item.axis}`),
          axis: item.axis,
          remove: t('collection.flavor.remove', {name: t(`flavor.axis.${item.axis}`)}),
          closeIcon: closeIcon,
          min: t('collection.flavor.min'),
          flavorAxis: item.axis,
          scoreOptions: scoreOptions(item.min),
          max: t('collection.flavor.max'),
          maxAxis: item.axis,
          maxScoreOptions: scoreOptions(item.max),
        }
      ))),
      collectionAddFlavorAxis: available.length ?
        renderTemplate('collectionAddFlavorAxis', {
          axis: t('collection.flavor.axis'),
          selectAxis: t('collection.flavor.selectAxis'),
          available: composeMarkup(available.map(axis => renderTemplate(
            'flavorEditorContentOption',
            {
              axis: axis,
              t: t(`flavor.axis.${axis}`),
            }
          ))),
          add: t('collection.flavor.add'),
        }) : '',
    });
  }

  /**
   * Prepares expandable collection flavor-filter editor.
   * @return {!import('../ui/render-plan.js').RenderPlan} Expandable collection flavor-filter editor.
   */
  function flavorEditorHtml() {
    return renderTemplate('collectionFlavorEditor', {flavorEditorContent: flavorEditorContent(), });
  }

  /** Adds the selected unused flavor axis and applies the filter immediately. */
  function addFlavorCriterion() {
    const axis = /** @type {HTMLSelectElement|null} */ (document.querySelector('#collection-add-flavor-axis'))?.value;
    if (!FLAVOR_AXES.includes(axis) || state.profileMissing || (state.flavorCriteria || []).some(item => item.axis === axis)) return;
    state.flavorCriteria = [...(state.flavorCriteria || []), {axis, min: 0, max: 10}];
    applyFilters(`[data-flavor-axis="${axis}"][data-flavor-part="min"]`);
  }

  /**
   * Removes one active axis and restores focus to the remaining controls.
   * @param {string} axis Axis to remove.
   */
  function removeFlavorCriterion(axis) {
    state.flavorCriteria = (state.flavorCriteria || []).filter(item => item.axis !== axis);
    applyFilters('#collection-add-flavor-axis');
  }

  /**
   * Updates an inclusive score range without allowing inverted bounds.
   * @param {*} input Changed range select.
   */
  function changeFlavorCriterion(input) {
    const {flavorAxis: axis, flavorPart: part} = input.dataset;
    const value = Number(input.value);
    if (!['min', 'max'].includes(part) || !Number.isInteger(value) || value < 0 || value > 10) return;
    state.flavorCriteria = (state.flavorCriteria || []).map(item => item.axis !== axis ? item : {
      ...item,
      [part]: part === 'min' ? Math.min(value, item.max) : Math.max(value, item.min),
    });
    applyFilters(`[data-flavor-axis="${axis}"][data-flavor-part="${part}"]`);
  }

  /**
   * Changes profile presence immediately; missing profiles cannot have axis constraints.
   * @param {string} value Profile presence filter.
   */
  function changeFlavorStatus(value) {
    if (!['all', 'with', 'without'].includes(value)) return;
    state.profileMissing = value === 'without';
    state.profilePresent = value === 'with';
    if (state.profileMissing) state.flavorCriteria = [];
    applyFilters(`[data-flavor-profile-status][value="${value}"]`);
  }

  return {flavorEditorHtml, addFlavorCriterion, removeFlavorCriterion, changeFlavorCriterion, changeFlavorStatus};
}
