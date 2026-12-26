import {numberInputOptions} from '../../../../shared/collection-field-rules.js';
import {composeMarkup} from '../../ui/render-plan.js';
import {actionButton} from '../../ui/buttons.js';
import {t, formatNumber} from '../../i18n/index.js';
import {inventoryScanIcon, closeIcon, sparkleIcon, successIcon} from '../../ui/action-icons.js';
import {textInput, selectInput, areaInput} from '../../ui/fields.js';
import {bottleStatusOptions, whiskyTypeName}
  from '../../domain/labels.js';
import {renderBottleMediaFields} from '../../ui/bottle-photos.js';
import {loadTemplates} from '../../ui/templates.js';

const renderTemplate = await loadTemplates('forms/bottle.html');

/**
 * Lists known merchants from physical bottles for the shared editable combobox.
 * @param {Object} collection Collection or capture catalog containing bottlings.
 * @return {string[]} Distinct nonempty merchants sorted for display.
 */
export function knownMerchants(collection) {
  return [...new Set((collection?.bottlings || []).flatMap(entry =>
    (entry.bottles || []).map(item => item.merchant?.trim()).filter(Boolean)))].sort((a, b) => a.localeCompare(b, 'de'));
}

/**
 * Renders the exact linked-bottling read-only block used by the physical bottle editor.
 * @param {Object} owner Authoritative parent bottling.
 * @param {string} distilleries Resolved parent distillery names.
 * @param {Object=} settings Current category definitions.
 * @return {import('../../ui/render-plan.js').RenderPlan} Shared read-only context.
 */
export function renderReadonlyBottlingContext(owner, distilleries, settings = {}) {
  const facts = [
      [t('analytics.filters.distillery'), distilleries],
      [t('forms.bottling.whiskyCategory'), whiskyTypeName(owner, '', settings)],
      [t('forms.bottling.bottler'), owner.bottler],
      [
        t('forms.bottling.ageYears'),
        owner.ageYears == null ? '' : t('home.facts.years', {count: owner.ageYears}),
      ],
      [t('forms.bottling.abv'), owner.abv == null ? '' : `${formatNumber(owner.abv)} % Vol.`],
      [
        t('forms.bottling.nominalVolume'),
        owner.volumeMl == null ? '' : `${formatNumber(owner.volumeMl)} ml`,
      ],
    ].filter(([, value]) => value);
  return renderTemplate('bottlingContext', {
      name: owner.fullName ?? owner.name,
      facts: composeMarkup(facts.map(([label, value]) => renderTemplate(
        'contextDiv',
        {
          label: label,
          value: value,
        }
      ))),
  });
}

/**
 * Creates a bottle-form builder bound to the collection state and selectors.
 *
 * @param {!Object} options Optional configuration for the operation.
 * @return {Function} Function that renders the physical-bottle editor for a selected parent bottling.
 */
export function createBottleForm({state, selectors}) {
  const {distilleryNames} = selectors;
  /**
   * Prepares bottle editor for an existing parent bottling, with inventory, purchase and photo controls.
   *
   * @param {!Object=} bottle Physical bottle record under consideration.
   * @param {string=} bottlingId Identifier of the parent bottling; omitted when the caller has no owner.
   * @param {!Object=} options3 Opening context and reference photo option.
   * @return {!import('../../ui/render-plan.js').RenderPlan} Bottle editor for an existing parent bottling, with inventory, purchase and photo controls.
   */
  function bottleForm(bottle = {}, bottlingId = undefined,
    {fromOverview = false, importPhoto = false} = {}) {
    const owner = state.collection.bottlings.find(entry => entry.id === bottlingId);
    if (!owner) {
      throw Error(t('features.errors.parentBottlingNotFound'));
    }
    const context = renderReadonlyBottlingContext(owner, distilleryNames(owner), state.collection?.settings);
    return renderTemplate('bottleForm', {
      dataFromOverviewAttributes: fromOverview ? {"data-from-overview": "1"} : {},
      photoOption: importPhoto ? renderTemplate('importPhoto') : '',
      id: bottle.id || '',
      bottlingId: bottlingId,
      context: context,
      bottleNumberField: textInput(t('forms.bottle.bottleNumber'), 'bottleNumber', bottle.bottleNumber, {maxlength: 180}),
      inventoryNumberField: textInput(
        t("forms.bottle.inventoryNumber"),
        'inventoryNumber',
        bottle.inventoryNumber,
        {
          placeholder: t('forms.bottle.inventoryPlaceholder'),
        }
      ),
      suggestBottleButton: actionButton({
        icon: sparkleIcon,
        label: t("forms.bottle.suggestInventoryNumber"),
        action: 'suggest-bottle',
      }),
      volumeTypeField: selectInput(
        t("forms.bottle.type"),
        'volumeType',
        [
          ['standard', t('forms.bottle.normalBottle')],
          ['sample', t('forms.bottle.sampleBottle')],
        ],
        bottle.volumeType || 'standard'
      ),
      volumeMlField: textInput(
        t("forms.bottle.size"),
        'volumeMl',
        bottle.volumeMl,
        {
          ...numberInputOptions('volumeMl'),
          placeholder: owner.volumeMl == null ? t("forms.bottle.sizeExample") :
            t("forms.bottle.ownerVolumePlaceholder", {volume: owner.volumeMl}),
        }
      ),
      statusField: selectInput(
        t("forms.bottle.statusLabel"),
        'status',
        bottleStatusOptions(),
        bottle.status || 'closed'
      ),
      purchaseDateField: textInput(t("forms.bottle.purchaseDate"), 'purchaseDate', bottle.purchaseDate, {type: 'date', }),
      purchasePriceField: textInput(
        t("forms.bottle.purchasePrice"),
        'purchasePrice',
        bottle.purchasePrice,
        {
          ...numberInputOptions('purchasePrice'),
        }
      ),
      currencyField: textInput(t("forms.bottle.currency"), 'currency', bottle.currency || 'EUR'),
      merchantField: textInput(t("forms.bottle.seller"), 'merchant', bottle.merchant, {
        full: true,
        autocomplete: 'off',
        suggestions: knownMerchants(state.collection),
      }),
      openedAtField: textInput(t("forms.bottle.openingDate"), 'openedAt', bottle.openedAt, {type: 'date', }),
      emptiedAtField: textInput(t("forms.bottle.emptyDate"), 'emptiedAt', bottle.emptiedAt, {type: 'date', }),
      commentField: areaInput(t("forms.bottle.personalComment"), 'comment', bottle.comment),
      mediaFields: renderBottleMediaFields(),
      closeModalButton: actionButton({
        icon: closeIcon,
        label: t("common.actions.cancel"),
        action: 'close-modal',
      }),
      scanIntoBottleButton: actionButton({action: 'scan-into-bottle', icon: inventoryScanIcon, label: t('forms.bottle.scanLabel'), wrapLabel: true}),
      actionButton: actionButton({icon: successIcon, variant: 'primary', type: 'submit', label: t('common.actions.save')}),
    });
  }
  return bottleForm;
}
