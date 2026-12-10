import {BOTTLING_PROPERTIES, distillationDatesOf, distillationYearOnlyOf} from '../../../../shared/bottling-properties.js';
import {propertyLabel, propertyOptions} from '../../domain/bottling-properties.js';
import {composeMarkup} from '../../ui/render-plan.js';
import {actionButton} from '../../ui/buttons.js';
import {t} from '../../i18n/index.js';
import {addActionLabel} from '../../ui/action-icons.js';
import {textInput, selectInput, areaInput} from '../../ui/fields.js';
import {bottleStatusLabels, whiskyTypeLabels}
  from '../../domain/labels.js';
import {renderBottleMediaFields} from '../../ui/bottle-photos.js';
import {loadTemplates} from '../../ui/templates.js';

const renderTemplate = await loadTemplates('forms/bottling.html');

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
        trustedContent: addActionLabel(t("forms.common.createButton")),
        action: 'add-distillery',
      }),
      bottlerField: textInput(t("forms.bottling.bottler"), 'bottler', bottling.bottler),
      ageYearsField: textInput(t("forms.bottling.ageYears"), 'ageYears', bottling.ageYears, {type: 'number', min: 0}),
      abvField: textInput(t("forms.bottling.abv"), 'abv', bottling.abv, {
        type: 'number', min: 0, step: '0.01',
      }),
      volumeMlField: textInput(t("forms.bottling.nominalVolume"), 'volumeMl', bottling.volumeMl, {type: 'number', min: 1}),
      releaseYearField: textInput(t("forms.bottling.releaseYear"), 'releaseYear', bottling.releaseYear, {type: 'number', min: 1}),
      distillationDateField: textInput(t("forms.bottling.distillationDate"), 'distillationDate', distillationDatesOf(bottling)[0], {type: 'date', }),
      distillationYearField: textInput(
        t("forms.bottling.distillationYear"),
        'distillationYear',
        distillationYearOnlyOf(bottling)[0],
        {
          type: 'number', min: 1,
        }
      ),
      distillationDatesField: textInput(t('forms.bottling.additionalDistillationDates'), 'distillationDates', distillationDatesOf(bottling).slice(1).join(', '), {placeholder: '2012-05-04, 2012-06-08', description: t('forms.bottling.additionalDatesHint')}),
      distillationYearsField: textInput(t('forms.bottling.additionalDistillationYears'), 'distillationYears', distillationYearOnlyOf(bottling).slice(1).join(', '), {placeholder: '2012, 2014', description: t('forms.bottling.additionalYearsHint')}),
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
        label: t("common.actions.cancel"),
        action: 'close-modal',
      }),
      actionButton: actionButton({variant: 'primary', type: 'submit', label: t('common.actions.save')}),
    });
  }
  return bottlingForm;
}
