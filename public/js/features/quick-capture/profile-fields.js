import {numberInputOptions} from '../../../../shared/collection-field-rules.js';
import {CAPTURE_FIELDS} from '../../../../shared/capture-profiles.js';
import {t} from '../../i18n/index.js';
import {textInput, selectInput, areaInput} from '../../ui/fields.js';
import {bottleStatusOptions, categoryLabels} from '../../domain/labels.js';
import {propertyOptions} from '../../domain/bottling-properties.js';
import {knownMerchants} from '../forms/bottle.js';

const specs = new Map(CAPTURE_FIELDS.map(field => [field.key, field]));

/**
 * Lists assignable compartments without rescanning all bottle assignments for
 * each shelf. Existing, occupied shelves are checked separately at save time.
 * @param {Object|null} warehouse Current warehouse snapshot.
 * @return {Array<[string, string]>} Available shelf IDs and labels.
 */
export function shelfChoices(warehouse) {
  /** @type {Array<[string, string]>} */
  const available = [['', t('warehouse.assignment.withoutLocation')]];
  const occupancy = new Map();
  for (const id of Object.values(warehouse?.assignments || {})) occupancy.set(id, (occupancy.get(id) || 0) + 1);
  for (const room of warehouse?.rooms || []) {
    for (const furniture of room.furniture || []) {
      for (const shelf of furniture.shelves || []) {
        if (shelf.capacity != null && (occupancy.get(shelf.id) || 0) >= shelf.capacity) continue;
        available.push([shelf.id, `${room.name} / ${furniture.name} / ${shelf.name}`]);
      }
    }
  }
  return available;
}

/**
 * Uses the same native field controls and selection providers as the normal
 * bottle and bottling forms. This view has no network or DOM side effects.
 * @param {Object} field Configured capture profile field.
 * @param {{catalog: Object|null, shelfChoices: Array<[string, string]>, value: string}} context Render dependencies.
 * @return {import('../../ui/render-plan.js').RenderPlan|string} Editable field or an empty photo/fixed placeholder.
 */
export function entryField(field, {catalog, shelfChoices, value}) {
  const spec = specs.get(field.key);
  if (!spec || spec.type === 'photo' || field.fixed) return '';
  const key = `entry-${field.key}`;
  const options = {required: field.required, full: ['name', 'subtitle', 'description', 'comment'].includes(field.key)};
  if (spec.type === 'shelf') return selectInput(t(spec.label), key, shelfChoices, value, options);
  if (spec.type === 'distillery') {
    const available = (catalog?.distilleries || []).map(item => [item.id, item.name]);
    available.sort((a, b) => String(a[1]).localeCompare(String(b[1])));
    return selectInput(t(spec.label), key, [['', '–'], ...available], value, options);
  }
  if (spec.type === 'status') return selectInput(t(spec.label), key, bottleStatusOptions(), value || 'closed', options);
  if (spec.type === 'category') return selectInput(t(spec.label), key,
    [['', t('forms.bottling.notProvided')], ...Object.entries(categoryLabels(catalog?.settings))], value, options);
  if (spec.type === 'property') return selectInput(t(spec.label), key, propertyOptions(spec.key), value, options);
  if (spec.type === 'composition') return selectInput(t(spec.label), key,
    [['', t('forms.bottling.notProvided')], ['true', t('forms.bottling.compositionKnown')], ['false', t('forms.bottling.compositionUnknown')]], value, options);
  if (spec.type === 'completion') return selectInput(t(spec.label), key,
    [['', t('forms.bottling.notProvided')], ['complete', t('detail.status.complete')], ['incomplete', t('detail.status.incomplete')]], value, options);
  if (spec.type === 'multiline') return areaInput(t(spec.label), key, value, options);
  if (field.key === 'merchant') return textInput(t(spec.label), key, value,
    {...options, autocomplete: 'off', suggestions: knownMerchants(catalog), maxlength: 180});
  if (spec.type === 'number') return textInput(t(spec.label), key, value, {...options, ...numberInputOptions(field.key)});
  return textInput(t(spec.label), key, value, {...options,
    type: ['date', 'url'].includes(spec.type) ? spec.type : 'text', maxlength: spec.type === 'text' ? 180 : undefined});
}

/**
 * Renders an editable profile default, keeping an unresolved historical ID
 * visible so the user can repair it rather than silently losing its value.
 * @param {Object} spec Whitelisted capture field descriptor.
 * @param {string} value Current configured default.
 * @param {{catalog: Object|null, shelfChoices: Array<[string, string]>, unresolved: boolean}} context View data and diagnostics.
 * @return {import('../../ui/render-plan.js').RenderPlan} Native editable control.
 */
export function profileDefault(spec, value, {catalog, shelfChoices, unresolved}) {
  const name = `profile-default-${spec.key}`;
  const label = t('capture.defaultValue');
  const referenceOptions = {error: unresolved ? t('capture.invalidReference') : ''};
  if (spec.type === 'shelf') {
    const choices = [...shelfChoices];
    if (value && !choices.some(([id]) => id === value)) choices.push([value, unresolved ? `${value} (${t('capture.invalidReference')})` : value]);
    return selectInput(t(spec.label), name, choices, value, referenceOptions);
  }
  if (spec.type === 'status') return selectInput(label, name, [['', '–'], ...bottleStatusOptions()], value);
  if (spec.type === 'category') {
    const choices = [['', '–'], ...Object.entries(categoryLabels(catalog?.settings))];
    if (unresolved) choices.push([value, `${value} (${t('capture.invalidReference')})`]);
    return selectInput(label, name, choices, value, referenceOptions);
  }
  if (spec.type === 'property') return selectInput(label, name, propertyOptions(spec.key), value);
  if (spec.type === 'composition') return selectInput(label, name,
    [['', '–'], ['true', t('forms.bottling.compositionKnown')], ['false', t('forms.bottling.compositionUnknown')]], value);
  if (spec.type === 'completion') return selectInput(label, name,
    [['', '–'], ['complete', t('detail.status.complete')], ['incomplete', t('detail.status.incomplete')]], value);
  if (spec.type === 'distillery' && catalog?.distilleries) {
    const choices = [['', '–'], ...catalog.distilleries.map(item => [item.id, item.name]).sort((a, b) => String(a[1]).localeCompare(String(b[1])))];
    if (unresolved) choices.push([value, `${value} (${t('capture.invalidReference')})`]);
    return selectInput(label, name, choices, value, referenceOptions);
  }
  if (spec.type === 'number') return textInput(label, name, value, numberInputOptions(spec.key));
  return textInput(label, name, value, {type: ['date', 'url'].includes(spec.type) ? spec.type : 'text', maxlength: 180});
}
