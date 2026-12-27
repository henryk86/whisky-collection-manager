import {bottlingDistilleryIds} from '../../../../shared/collection-selectors.js';
import {newBottlingIcon, successIcon} from '../../ui/action-icons.js';
import {composeMarkup} from '../../ui/render-plan.js';
import {actionButton} from '../../ui/buttons.js';
import {replaceContent} from '../../ui/dom-renderer.js';
import {t, formatNumber} from '../../i18n/index.js';
import {loadTemplates} from '../../ui/templates.js';

const renderTemplate = await loadTemplates('forms/bottling-choice.html');


/**
 * Find existing bottlings without changing their data or creating duplicates.
 *
 * @param {!Object} collection Collection data being processed.
 * @param {string=} value Input value to process.
 * @return {*} Existing bottlings matching the normalized search text.
 */
export function matchingBottlings(collection, value = '') {
  const distilleries = new Map((collection.distilleries || []).map(item => [item.id, item.name]));
  const tokens = String(value).trim().toLocaleLowerCase('de').split(/\s+/).filter(Boolean);
  return (collection.bottlings || []).filter(bottling => {
    const ids = bottlingDistilleryIds(bottling);
    const terms = [
      bottling.name,
      bottling.subtitle,
      bottling.fullName,
      bottling.brand,
      bottling.bottler,
      ...ids.map(id => distilleries.get(id)),
    ]
      .filter(Boolean).join(' ').toLocaleLowerCase('de');
    return tokens.every(token => terms.includes(token));
  }).sort((left, right) => (left.fullName ?? left.name).localeCompare(right.fullName ?? right.name, 'de', {numeric: true}) || left.id.localeCompare(right.id));
}

/**
 * Builds the same labeled search, feedback and explicit release choice for both forms.
 * @param {boolean=} capture Whether empty selection means creating a new release.
 * @return {!import('../../ui/render-plan.js').RenderPlan} Search and release selector.
 */
export function bottlingPicker(capture = false) {
  return renderTemplate('picker', {
    search: capture ? {name: 'existingSearch'} : {id: 'bottling-choice-search'},
    feedback: capture ? {'data-capture-search-count': ''} : {id: 'bottling-choice-count'},
    select: capture ? {name: 'existingBottlingId'} : {id: 'bottling-choice-select', name: 'bottlingId', required: true},
    options: bottlingChoiceOptions([], capture),
  });
}

/**
 * Builds selectable bottling choices from a single search result.
 * @param {!Array<*>} matches Existing releases in display order.
 * @param {boolean=} capture Allow creating a new release through the empty option.
 * @return {import('../../ui/render-plan.js').RenderPlan|string} Escaped options with explicit empty choice.
 */
export function bottlingChoiceOptions(matches, capture = false) {
  const placeholder = renderTemplate('placeholderOption', {
    length: capture ? t('capture.createRelease') : t('forms.bottling.selectPlaceholder'),
  });
  return composeMarkup(placeholder, matches.map(bottling => {
    const quantity = bottling.bottles?.length;
    const details = [bottling.abv == null ? '' : formatNumber(bottling.abv) + ' % Vol.', bottling.bottler,
      quantity == null ? '' : quantity + ' ' + (quantity === 1 ? t("forms.bottle.title") : t("forms.bottle.plural"))].filter(Boolean).join(' · ');
    return renderTemplate('bottlingChoiceOptionsOption', {
      id: bottling.id,
      name: bottling.fullName ?? bottling.name,
      details: details ? ' · ' + details : '',
    });
  }));
}

/** Updates only the current form, keeping a deliberate selection while it still matches.
 * @param {!HTMLSelectElement} select Mounted release selector.
 * @param {!Object} collection Available release catalog.
 * @param {string} value Current search text.
 */
export function updateBottlingPicker(select, collection, value) {
  const previous = select.value;
  const term = value.trim();
  const ready = Array.from(term).length >= 3;
  const matches = ready ? matchingBottlings(collection, term) : [];
  const feedback = /** @type {HTMLElement|null} */ (select.form?.querySelector('[data-bottling-feedback]'));
  if (feedback) {
    feedback.hidden = !term;
    feedback.textContent = !term ? '' : !ready ? t('capture.searchMinLength') :
      matches.length ? t('capture.searchMatches', {count: matches.length}) : t('capture.searchNoMatches');
  }
  replaceContent(select, bottlingChoiceOptions(matches, !select.required));
  if (matches.some(item => item.id === previous)) select.value = previous;
}

/**
 * Prepares existing-bottling selection dialog.
 *
 * @param {!Object} collection Collection data being processed.
 * @return {import('../../ui/render-plan.js').RenderPlan|string} Existing-bottling selection dialog (or scalar/empty text when no plan is needed).
 */
export function bottlingChoiceDialog(collection) {
  const count = (collection.bottlings || []).length;
  if (!count) return '';
  return renderTemplate('bottlingChoice', {
    picker: bottlingPicker(),
    newBottlingDirectButton: actionButton({
      icon: newBottlingIcon,
      label: t("collection.actions.newBottling"),
      action: 'new-bottling-direct',
    }),
    actionButton: actionButton({icon: successIcon, variant: 'primary', type: 'submit', label: t('forms.bottle.addToBottling')}),
  });
}
