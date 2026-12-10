import {BOTTLING_PROPERTIES} from '../../../../shared/bottling-properties.js';
import {setDistillationFormList} from './bottling.js';
import {queryAll} from '../../ui/dom.js';
/**
 * Reads and normalizes current form-control values for saving.
 *
 * @param {HTMLFormElement} form Editor form whose controls are converted to an API payload.
 * @return {Record<string, string|number|boolean|string[]|number[]|null>} Normalized editor values; files are excluded.
 */
export function formValues(form) {
  const formData = new FormData(form);
  const entries = Object.entries(Object.fromEntries(formData.entries()));
  /** @type {Record<string, string|number|boolean|string[]|number[]|null>} */
  const data = Object.fromEntries(entries.flatMap(([key, value]) =>
    value instanceof File ? [] : [[key, value === '' ? null : value]]));
  if (form.id === 'bottling-form') {
    data.distilleryIds = queryAll('input[name=distilleryIds]:checked', form).map((/** @type {HTMLInputElement} */ x) => x.value);
    data.compositionComplete = data.compositionComplete === 'true';
    if (form.querySelector('[data-distillation-list]')) {
      data.distillationYears = [...new Set(readDistillationFormList(formData, 'distillationYears').map(Number))].sort((a, b) => a - b);
      data.distillationDates = [...new Set(readDistillationFormList(formData, 'distillationDates'))].sort();
      delete data.distillationYear;
      delete data.distillationDate;
    }
    for (const key of BOTTLING_PROPERTIES) {
      if (!Object.hasOwn(data, key)) continue;
      if (data[key] === 'true') data[key] = true;
      else if (data[key] === 'false') data[key] = false;
      else if (data[key] !== null) throw Error(`Invalid bottling property: ${key}`);
    }
  }
  for (const key of [
    'ageYears',
    'releaseYear',
    'distillationYear',
    'bottlingYear',
    'abv',
    'volumeMl',
    'firstVolumeMl',
    'limitedEditionCount',
    'purchasePrice',
    'rating',
  ]) {
    if (data[key] != null) {
      data[key] = Number(data[key]);
    }
  }
  return data;
}

/**
 * Compares normalized editor payloads with their original baseline. Only
 * concurrent changes to the same field require an explicit choice.
 * @param {Record<string, *>} base Initial normalized form values.
 * @param {Record<string, *>} draft Current unsaved values.
 * @param {Record<string, *>} current Latest server values in form representation.
 * @return {{merged: Record<string, *>, changes: Array<{key: string, draft: *, server: *, conflict: boolean}>}} Three-way merge and server-side changes to review.
 */
export function compareEditFields(base, draft, current) {
  const merged = {...draft};
  const changes = [];
  for (const key of Object.keys(base)) {
    // Contributor ordering is not meaningful in a checkbox selection.
    const original = base[key], local = draft[key], remote = current[key];
    /**
     * Compares a field value with contributor order normalized.
     * @param {*} a First value.
     * @param {*} b Second value.
     * @return {boolean} Whether the values agree.
     */
    const same = (a, b) => JSON.stringify(key === 'distilleryIds' && Array.isArray(a) ? [...a].sort() : a) === JSON.stringify(key === 'distilleryIds' && Array.isArray(b) ? [...b].sort() : b);
    if (same(original, remote)) continue;
    const conflict = !same(original, local) && !same(local, remote);
    if (!conflict) merged[key] = remote;
    changes.push({key, draft: local, server: remote, conflict});
  }
  return {merged, changes};
}

/**
 * Copies normalized values to existing controls without replacing the form
 * or file inputs. Unavailable options are reported instead of silently lost.
 * @param {HTMLFormElement} form Existing editor.
 * @param {Record<string, *>} values Chosen field values.
 * @return {boolean} Whether the controls can represent the complete result.
 */
export function applyEditFields(form, values) {
  // Validate every field first so an unsupported choice never partially rebases.
  const controls = [...form.querySelectorAll('input[name],select[name],textarea[name]')];
  for (const [key, value] of Object.entries(values)) {
    const matches = controls.filter(control => control.getAttribute('name') === key);
    if (key === 'distilleryIds' && Array.isArray(value) && value.some(id => !matches.some(control => /** @type {HTMLInputElement} */ (control).value === id))) return false;
    if (matches[0] instanceof HTMLSelectElement && ![...matches[0].options].some(option => option.value === String(value ?? ''))) return false;
  }
  for (const control of controls) {
    const input = /** @type {HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement} */ (control);
    if (!Object.hasOwn(values, input.name) || input.type === 'file') continue;
    const value = values[input.name];
    if (['distillationYears', 'distillationDates'].includes(input.name)) continue;
    if (input instanceof HTMLInputElement && input.type === 'checkbox') {
      input.checked = Array.isArray(value) ? value.includes(input.value) : Boolean(value);
    } else input.value = String(value ?? '');
  }
  for (const key of ['distillationYears', 'distillationDates']) {
    if (Array.isArray(values[key])) setDistillationFormList(form, key, values[key]);
  }
  return true;
}

/**
 * Reads all native controls in a distillation group, including its initial row.
 * @param {FormData} data Editor form data.
 * @param {string} key Plural list name.
 * @return {string[]} Nonempty entered values.
 */
export function readDistillationFormList(data, key) {
  const primary = key === 'distillationYears' ? 'distillationYear' : 'distillationDate';
  return [...data.getAll(primary), ...data.getAll(key)].filter(value => typeof value === 'string' && value !== '').map(String);
}
