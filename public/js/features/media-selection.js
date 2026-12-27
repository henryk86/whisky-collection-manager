import {t} from '../i18n/index.js';
import {checkboxInput} from '../ui/fields.js';
import {replaceContent} from '../ui/dom-renderer.js';
import {loadTemplates} from '../ui/templates.js';

const renderTemplate = await loadTemplates('settings/maintenance.html');

/** A checkbox in a standard list row. It selects a record without executing an action.
 * @param {string} key Report image handle or physical photo key.
 * @param {string} name Accessible file or photo name.
 * @param {Set<string>} selected Selection across all pages in this list.
 * @return {*} Native checkbox with an accessible label.
 */
export function mediaCheck(key, name, selected) {
  return renderTemplate('mediaCheck', {key, label: t('common.actions.select') + ' · ' + name,
    checkedAttributes: selected.has(key) ? {checked: true} : {}});
}

/** Provides a page-scoped master checkbox and a place for the current batch action.
 * @return {*} Shared toolbar for the two maintenance lists.
 */
export function mediaSelectionBar() {
  return renderTemplate('mediaSelectionBar', {page: checkboxInput(t('audit.selectPage'), 'media-page')});
}

/** Listens only on the newly mounted controls. Updating the action leaves focus,
 * scroll position, thumbnails and native checkbox state intact.
 * @param {HTMLElement} host Mounted report or photo list.
 * @param {Set<string>} selected Stable keys across pages.
 * @param {Function} renderAction Creates the action for the current total.
 */
export function bindMediaSelection(host, selected, renderAction) {
  const page = host.querySelector('input[name="media-page"]');
  const action = host.querySelector('[data-media-action]');
  if (!(page instanceof HTMLInputElement) || !action) return;
  const boxes = Array.from(host.querySelectorAll('input[data-command="select"]')).filter(el => el instanceof HTMLInputElement);
  /** Updates only the summary and the mixed state of the visible page. */
  const update = () => {
    const count = boxes.filter(box => box.checked).length;
    page.disabled = !boxes.length;
    page.checked = count > 0 && count === boxes.length;
    page.indeterminate = count > 0 && count < boxes.length;
    replaceContent(action, renderAction(selected.size));
  };
  for (const box of boxes) box.addEventListener('change', () => {
    if (box.checked) selected.add(box.value);
    else selected.delete(box.value);
    update();
  });
  page.addEventListener('change', () => {
    for (const box of boxes) {
      box.checked = page.checked;
      if (box.checked) selected.add(box.value);
      else selected.delete(box.value);
    }
    update();
  });
  update();
}
