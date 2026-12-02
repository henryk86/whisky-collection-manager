import {t} from '../../i18n/index.js';
import {composeMarkup} from '../../ui/render-plan.js';
import {propertyLabel, propertyOptions, propertyValueLabel} from '../../domain/bottling-properties.js';
import {loadTemplates} from '../../ui/templates.js';

const renderTemplate = await loadTemplates('import/choice-template.html');


/**
 * One accessible, clickable import option; checkbox and its text stay in the
 * same grid row.
 *
 * @param {!Object} options Optional configuration for the operation.
 * @return {!import('../../ui/render-plan.js').RenderPlan} Import checkbox with its incoming value and existing-value comparison.
 */
export function importChoice({
  field,
  label,
  value,
  currentValue,
  checked = false,
  disabled = false,
  distillery = false,
  distilleryId = null
}) {
  const attribute = distillery ? {name: 'import-distillery', value: distilleryId || null} :
    {'data-import-field': field};
  const existing = currentValue === null || currentValue === undefined || currentValue === ''
    ? '' : renderTemplate('importChoiceCurrent', {
      currentValue: t("imports.preview.currentValue", {value: String(currentValue)}),
    });
  return renderTemplate('importChoice', {
    attribute: attribute,
    checkedAttributes: checked ? {"checked": true} : {},
    disabledAttributes: disabled ? {"disabled": true} : {},
    label: label,
    value: String(value),
    existing: existing,
    importChoiceCurrent: disabled ? renderTemplate('importChoiceCurrent2') : '',
  });
}

/**
 * Renders an independently editable incoming property. Known stored values and
 * unknown incoming values are never selected for replacement by default.
 * @param {string} key Release attribute name.
 * @param {boolean|null} incoming Source value, null when unknown.
 * @param {boolean|null} current Current form value.
 * @return {!import('../../ui/render-plan.js').RenderPlan} Accessible checkbox and three-state select.
 */
export function importPropertyChoice(key, incoming, current) {
  const label = propertyLabel(key);
  return renderTemplate('propertyChoice', {
    key, label, applyLabel: t('imports.preview.applyProperty', {label}),
    checked: incoming !== null && current === null ? {checked: true} : {},
    options: composeMarkup(propertyOptions(key).map(([value, caption]) => renderTemplate('propertyChoiceOption', {
      value, caption, selected: value === String(incoming ?? '') ? {selected: true} : {},
    }))),
    current: t('imports.preview.currentValue', {value: propertyValueLabel(key, current)}),
  });
}
