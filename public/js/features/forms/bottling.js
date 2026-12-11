import {BOTTLING_PROPERTIES, distillationDatesOf, distillationYearOnlyOf} from '../../../../shared/bottling-properties.js';
import {propertyLabel, propertyOptions} from '../../domain/bottling-properties.js';
import {composeMarkup} from '../../ui/render-plan.js';
import {actionButton} from '../../ui/buttons.js';
import {t} from '../../i18n/index.js';
import {newBottlingIcon, closeIcon, plusIcon, sparkleIcon, successIcon} from '../../ui/action-icons.js';
import {appendContent, replaceContent} from '../../ui/dom-renderer.js';
import {textInput, selectInput, areaInput} from '../../ui/fields.js';
import {bottleStatusLabels, whiskyTypeLabels}
  from '../../domain/labels.js';
import {renderBottleMediaFields} from '../../ui/bottle-photos.js';
import {loadTemplates} from '../../ui/templates.js';

const renderTemplate = await loadTemplates('forms/bottling.html');

/**
 * Renders a native date or year field, with an optional removal action.
 * @param {string} key Plural list name.
 * @param {string|number} value Initial value.
 * @param {boolean} additional Whether this is an additional entry.
 * @return {!import('../../ui/render-plan.js').RenderPlan} Editor row.
 */
function distillationRow(key, value, additional) {
  const date = key === 'distillationDates';
  const singular = date ? 'distillationDate' : 'distillationYear';
  const label = t(`forms.bottling.${singular}`);
  const field = textInput(label, additional ? key : singular, value, date ? {type: 'date', min: '0001-01-01', max: '9999-12-31'} : {type: 'number', min: 1, max: 9999, step: 1});
  const action = additional ? 'distillation-remove' : 'distillation-add';
  const actionLabel = additional ? t(date ? 'forms.bottling.removeDistillationDate' : 'forms.bottling.removeDistillationYear') : t(date ? 'forms.bottling.addDistillationDate' : 'forms.bottling.addDistillationYear');
  return renderTemplate('distillationRow', {
    field,
    rowButton: actionButton({action, label: actionLabel, title: actionLabel, icon: additional ? closeIcon : plusIcon, iconOnly: true, size: 'default'}),
  });
}

/**
 * Builds all rows, keeping one optional native input even for an empty list.
 * @param {string} key Plural list name.
 * @param {Array<string|number>} values Known dates or years.
 * @return {import('../../ui/render-plan.js').RenderContent} Initial list rows.
 */
function distillationRows(key, values) {
  return composeMarkup((values.length ? values : ['']).map((value, index) => distillationRow(key, value, index > 0)));
}

/**
 * Renders an independently expandable group in the existing editor grid.
 * @param {string} key Plural list name.
 * @param {Array<string|number>} values Known dates or years.
 * @return {!import('../../ui/render-plan.js').RenderPlan} Field group.
 */
function distillationList(key, values) {
  return renderTemplate('distillationList', {
    key,
    rows: distillationRows(key, values),
  });
}

/**
 * Replaces a complete list after import or concurrent edit resolution.
 * @param {HTMLFormElement} form Mounted bottling editor.
 * @param {string} key Plural list name.
 * @param {Array<string|number>} values Full imported or rebased list.
 */
export function setDistillationFormList(form, key, values) {
  const rows = form.querySelector(`[data-distillation-list="${key}"] [data-distillation-rows]`);
  if (rows) replaceContent(rows, distillationRows(key, values));
}

/**
 * Adds or removes one row without rebuilding existing inputs or other draft fields.
 * @param {HTMLElement} button Delegated action button.
 */
export function editDistillationRows(button) {
  const group = /** @type {HTMLElement|null} */ (button.closest('[data-distillation-list]'));
  const rows = group?.querySelector('[data-distillation-rows]');
  if (!group || !rows || group.closest('form')?.getAttribute('data-saving') === '1') return;
  if (button.dataset.act === 'distillation-add') {
    if (rows.children.length >= 100) return;
    appendContent(rows, distillationRow(group.dataset.distillationList, '', true));
    /** @type {HTMLInputElement|null} */ (rows.lastElementChild?.querySelector('input'))?.focus();
  } else {
    button.closest('[data-distillation-row]')?.remove();
    /** @type {HTMLButtonElement|null} */ (group.querySelector('[data-act="distillation-add"]'))?.focus();
  }
}

/**
 * Creates a bottling-form builder with distillery-selection helpers.
 *
 * @param {!Object} options Optional configuration for the operation.
 * @return {Function} Functions for rendering the bottling editor and its distillery picker.
 */
export function createBottlingForm({state, selectors}) {
  const {distilleryIds} = selectors;
  /**
   * Prepares alphabetical distillery choices with the current contributors selected.
   *
   * @param {*} bottling Bottling record being inspected or updated.
   * @return {!import('../../ui/render-plan.js').RenderPlan} Alphabetical distillery choices with the current contributors selected.
   */
  function distilleryPicker(bottling) {
    const selected = new Set(distilleryIds(bottling));
    const options = state.collection.distilleries.slice().sort((a, z) => a.name.localeCompare(z.name, 'de'));
    return renderTemplate('formField', {
      options: composeMarkup(options.map(distillery =>
        renderTemplate('distilleryOption', {
          id: distillery.id,
          checkedAttributes: selected.has(distillery.id) ? {"checked": true} : {},
          name: distillery.name,
          status: distillery.status === 'closed' ? ` · ${t('home.status.closed').toLowerCase()}` : '',
        }))),
    });
  }

  /**
   * Prepares bottling metadata editor with distillery and classification controls.
   *
   * @param {!Object=} bottling Bottling record being inspected or updated.
   * @return {!import('../../ui/render-plan.js').RenderPlan} Bottling metadata editor with distillery and classification controls.
   */
  function bottlingForm(bottling = {}) {
    return renderTemplate('bottlingForm', {
      id: bottling.id || '',
      nameField: textInput(
        t("forms.bottling.whiskyNameRequired"),
        'name',
        bottling.name,
        {
          required: true,
          full: true,
          placeholder: t('forms.bottling.exampleName'),
        }
      ),
      subtitleField: textInput(t('forms.bottling.subtitle'), 'subtitle', bottling.subtitle, {
        full: true, maxlength: 180, placeholder: t('forms.bottling.exampleSubtitle'),
      }),
      labelField: textInput(t('forms.bottling.label'), 'label', bottling.label, {full: true, maxlength: 180}),
      bottledForField: textInput(t('forms.bottling.bottledFor'), 'bottledFor', bottling.bottledFor, {maxlength: 180}),
      marketField: textInput(t('forms.bottling.market'), 'market', bottling.market, {maxlength: 180}),
      whiskyTypeField: selectInput(
        t("forms.bottling.whiskyCategory"),
        'whiskyType',
        [
          ['', t('forms.bottling.notProvided')],
          ...Object.entries(whiskyTypeLabels),
        ],
        bottling.whiskyType
      ),
      brandField: textInput(
        t("forms.bottling.brandOrProductLine"),
        'brand',
        bottling.brand,
        {
          placeholder: t('forms.bottling.exampleBrand'),
        }
      ),
      distilleryPicker: distilleryPicker(bottling),
      compositionCompleteField: selectInput(
        t("forms.bottling.blendCompositionComplete"),
        'compositionComplete',
        [
          ['false', t('forms.bottling.compositionUnknown')],
          ['true', t('forms.bottling.compositionKnown')],
        ],
        String(bottling.compositionComplete === true)
      ),
      addDistilleryButton: actionButton({
        icon: newBottlingIcon, label: t("forms.common.createButton").replace(/^\+\s*/, ''),
        action: 'add-distillery',
      }),
      bottlerField: textInput(t("forms.bottling.bottler"), 'bottler', bottling.bottler),
      ageYearsField: textInput(t("forms.bottling.ageYears"), 'ageYears', bottling.ageYears, {type: 'number', min: 0}),
      abvField: textInput(t("forms.bottling.abv"), 'abv', bottling.abv, {
        type: 'number', min: 0, step: '0.01',
      }),
      volumeMlField: textInput(t("forms.bottling.nominalVolume"), 'volumeMl', bottling.volumeMl, {type: 'number', min: 1}),
      releaseYearField: textInput(t("forms.bottling.releaseYear"), 'releaseYear', bottling.releaseYear, {type: 'number', min: 1}),
      distillationDatesField: distillationList('distillationDates', distillationDatesOf(bottling)),
      distillationYearsField: distillationList('distillationYears', distillationYearOnlyOf(bottling)),
      bottlingDateField: textInput(t("forms.bottling.bottlingDate"), 'bottlingDate', bottling.bottlingDate, {type: 'date', }),
      bottlingYearField: textInput(t("forms.bottling.bottlingYear"), 'bottlingYear', bottling.bottlingYear, {type: 'number', min: 1}),
      propertyFields: composeMarkup(BOTTLING_PROPERTIES.map(key => selectInput(propertyLabel(key), key, propertyOptions(key), String(bottling[key] ?? '')))),
      caskTypeField: textInput(t("forms.bottling.caskType"), 'caskType', bottling.caskType),
      caskNumberField: textInput(t("forms.bottling.caskNumber"), 'caskNumber', bottling.caskNumber),
      limitedEditionCountField: textInput(
        t("forms.bottling.limitedBottleCount"),
        'limitedEditionCount',
        bottling.limitedEditionCount,
        {
          type: 'number', min: 0,
        }
      ),
      whiskybaseUrlField: textInput(
        t("forms.bottling.whiskybaseUrl"),
        'whiskybaseUrl',
        bottling.whiskybaseUrl,
        {
          type: 'url', full: true,
        }
      ),
      whiskybaseIdField: textInput(t("forms.bottling.whiskybaseId"), 'whiskybaseId', bottling.whiskybaseId),
      completionStatusField: selectInput(
        t("forms.bottle.editStatus"),
        'completionStatus',
        [
          ['incomplete', t('detail.status.incomplete')],
          ['complete', t('detail.status.complete')],
        ],
        bottling.completionStatus || 'incomplete'
      ),
      descriptionField: areaInput(t("forms.bottling.comment"), 'description', bottling.description),
      firstInventoryFields: bottling.id ? '' : renderTemplate('divider', {
        firstInventoryNumberField: textInput(
          t("forms.bottle.inventoryNumberOptional"),
          'firstInventoryNumber',
          '',
          {
            placeholder: t('forms.bottle.inventoryPlaceholderShort'),
          }
        ),
        suggestFirstButton: actionButton({
          icon: sparkleIcon,
          label: t("forms.bottle.suggestInventoryNumber"),
          action: 'suggest-first',
        }),
        firstBottleNumberField: textInput(t('forms.bottle.bottleNumber'), 'firstBottleNumber', '', {maxlength: 180}),
        firstVolumeTypeField: selectInput(
          t("forms.bottle.initialType"),
          'firstVolumeType',
          [
            ['standard', t('forms.bottle.normalBottle')],
            ['sample', t('forms.bottle.sampleBottle')],
          ],
          'standard'
        ),
        firstVolumeMlField: textInput(t("forms.bottle.initialSize"), 'firstVolumeMl', '', {type: 'number', min: 1, max: 100000}),
        firstStatusField: selectInput(
          t("forms.bottle.status"),
          'firstStatus',
          Object.keys(bottleStatusLabels).map(status => [
            status,
            t(({
              closed: "home.status.closed",
              open: "analytics.inventory.openedStatus",
              empty: "home.status.empty",
            })[status]),
          ]),
          'closed'
        ),
        mediaFields: renderBottleMediaFields(true),
      }),
      closeModalButton: actionButton({
        icon: closeIcon,
        label: t("common.actions.cancel"),
        action: 'close-modal',
      }),
      actionButton: actionButton({icon: successIcon, variant: 'primary', type: 'submit', label: t('common.actions.save')}),
    });
  }
  return bottlingForm;
}
