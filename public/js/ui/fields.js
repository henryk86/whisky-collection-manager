import {composeMarkup} from './render-plan.js';
import {loadTemplates} from './templates.js';

const renderTemplate = await loadTemplates('components/fields.html');
const boundInputSuggestions = new WeakSet();
const boundSuggestionDocuments = new WeakSet();

/**
 * Options shared by the design-system form controls.
 * @typedef {Object} FieldOptions
 * @property {boolean} [required] Require a value before native form submission.
 * @property {boolean} [disabled] Disable the control.
 * @property {boolean} [full] Use the full grid width.
 * @property {string} [description] Accessible field hint.
 * @property {string} [error] Validation error linked to the control.
 * @property {string} [type] Native input type (text input only).
 * @property {string|number} [step] Numeric step (text input only).
 * @property {string|number} [min] Native numeric minimum (text input only).
 * @property {string|number} [max] Native numeric maximum (text input only).
 * @property {number} [maxlength] Maximum text input length.
 * @property {string} [placeholder] Empty text-input placeholder.
 * @property {string[]} [suggestions] Known values for an editable select-and-type field.
 * @property {string} [autocomplete] Browser autofill policy for text inputs.
 */

/**
 * Builds accessible input attributes with stable hint and error references.
 *
 * @param {string} name Form field name, used literally for binding.
 * @param {FieldOptions=} options Validation state and hint/error text.
 * @return {!Object} Accessible control attributes.
 */
function props(name, options = {}) {
  const messages = [options.description ? `ds-${name}-hint` : '', options.error ? `ds-${name}-error` : '',].filter(Boolean);
  return {
    name,
    required: options.required || null,
    disabled: options.disabled || null,
    'aria-invalid': options.error ? 'true' : null,
    autocomplete: options.autocomplete ?? null,
    'aria-describedby': messages.length ? messages.join(' ') : null,
  };
}

/**
 * Renders optional hint and error elements referenced by the input.
 *
 * @param {string} name Field name used for unique element identifiers.
 * @param {FieldOptions=} options Description and optional validation error.
 * @return {import('./render-plan.js').RenderPlan|string} Help and error content, or empty text if neither is set.
 */
function help(name, options = {}) {
  return composeMarkup(options.description ?
    renderTemplate('dsFieldDescription', {
      name: String(name ?? ''),
      description: String(options.description ?? ''),
    }) : '', options.error ?
    renderTemplate('dsFieldError', {
      name: String(name ?? ''),
      error: String(options.error ?? ''),
    }) : '');
}

/**
 * Groups a trusted control and its text label and accessible messages.
 *
 * @param {string} label User-facing field label.
 * @param {string} name Field name used by the associated help elements.
 * @param {import('./render-plan.js').RenderPlan|string} control Prepared input control.
 * @param {FieldOptions=} options Layout and message settings.
 * @return {!import('./render-plan.js').RenderPlan} Labeled field with optional accessible messages.
 */
function wrapper(label, name, control, options = {}) {
  return renderTemplate('formField', {
    full: options.full ? ' full' : '',
    label: String(label ?? ''),
    control: control,
    help: help(name, options),
  });
}

/**
 * Renders a labeled text input with accessible hints and errors.
 *
 * @param {string} label User-facing control label.
 * @param {string} name Form input name.
 * @param {string|number|null=} value Initial input value; nullish values render empty.
 * @param {FieldOptions=} options Validation, type, hint and layout settings.
 * @return {!import('./render-plan.js').RenderPlan} Labeled input control.
 */
export const textInput = (label, name, value = '', options = {}) => {
  const input = renderTemplate('textInputInput', {
    props: {...props(name, options), ...(Array.isArray(options.suggestions) ? {id: `ds-${name}-input`, role: 'combobox', 'aria-autocomplete': 'list', 'aria-expanded': 'false', 'aria-controls': `ds-${name}-choices`} : {}), maxlength: options.maxlength ?? null, min: options.min ?? null, max: options.max ?? null},
    type: String((options.type || 'text') ?? ''),
    stepAttributes: options.step != null ? {step: options.step} : {},
    value: String(value ?? ''),
    placeholderAttributes: options.placeholder ? {placeholder: options.placeholder} : {},
    listAttributes: {},
  });
  if (!Array.isArray(options.suggestions)) return wrapper(label, name, input, options);
  return renderTemplate('formFieldCombo', {
    full: options.full ? ' full' : '',
    id: `ds-${name}-input`,
    label: String(label ?? ''),
    control: renderTemplate('inputSuggestions', {
      input,
      label: String(label ?? ''),
      name: String(name ?? ''),
      options: composeMarkup(options.suggestions.map(item => renderTemplate('inputSuggestionOption', {value: item}))),
    }),
    help: help(name, options),
  });
};

/**
 * Closes a mounted editable combobox without retaining its form after removal.
 *
 * @param {Element} root Current combobox container.
 */
function closeInputSuggestions(root) {
  const input = /** @type {HTMLInputElement|null} */ (root.querySelector('input'));
  const toggle = /** @type {HTMLButtonElement|null} */ (root.querySelector('[data-combo-toggle]'));
  const list = /** @type {HTMLElement|null} */ (root.querySelector('[data-combo-list]'));
  if (!input || !toggle || !list) return;
  list.hidden = true;
  input.setAttribute('aria-expanded', 'false');
  toggle.setAttribute('aria-expanded', 'false');
}

/**
 * Handles outside clicks for all currently mounted comboboxes. A single
 * document listener replaces per-form closures, including forms removed by
 * the quick-capture view without a modal disposal event.
 *
 * @param {PointerEvent} event Pointer press dispatched on the document.
 */
function closeOutsideInputSuggestions(event) {
  const doc = /** @type {Document} */ (event.currentTarget);
  const target = /** @type {Node|null} */ (event.target);
  for (const root of doc.querySelectorAll('[data-input-suggestions]')) {
    if (!root.contains(target)) closeInputSuggestions(root);
  }
}

/**
 * Binds a single editable combobox with a filtered list of known values.
 * Only its text input has a form name; selecting a suggestion is optional.
 *
 * @param {HTMLFormElement} form Mounted form containing editable selections.
 */
export function bindInputSuggestions(form) {
  if (!form || typeof form.querySelectorAll !== 'function') return;
  for (const root of form.querySelectorAll('[data-input-suggestions]')) {
    if (!(root instanceof HTMLElement) || boundInputSuggestions.has(root)) continue;
    const input = /** @type {HTMLInputElement|null} */ (root.querySelector('input'));
    const toggle = /** @type {HTMLButtonElement|null} */ (root.querySelector('[data-combo-toggle]'));
    const list = /** @type {HTMLElement|null} */ (root.querySelector('[data-combo-list]'));
    if (!input || !toggle || !list) continue;
    boundInputSuggestions.add(root);
    const doc = root.ownerDocument;
    if (!boundSuggestionDocuments.has(doc)) {
      doc.addEventListener('pointerdown', closeOutsideInputSuggestions);
      boundSuggestionDocuments.add(doc);
    }
    const choices = /** @type {HTMLButtonElement[]} */ ([...list.querySelectorAll('button[data-combo-value]')]);
    /** Closes the suggestion list and updates its expanded state. */
    const close = () => {
      closeInputSuggestions(root);
    };

    /**
     * Filters known merchant suggestions and synchronizes their visibility.
     *
     * @param {string} filter User-entered text, or empty to show all options.
     */
    const show = (filter) => {
      const needle = filter.trim().toLocaleLowerCase();
      let visible = 0;
      for (const option of choices) {
        option.hidden = Boolean(needle) && !option.textContent.toLocaleLowerCase().includes(needle);
        if (!option.hidden) visible++;
      }
      list.hidden = !visible;
      input.setAttribute('aria-expanded', String(Boolean(visible)));
      toggle.setAttribute('aria-expanded', String(Boolean(visible)));
    };
    input.addEventListener('input', () => show(input.value));
    input.addEventListener('focus', () => {if (input.value) show(input.value);});
    toggle.addEventListener('click', () => {
      if (!list.hidden) {close(); return;}
      input.focus();
      show('');
    });
    for (const option of choices) option.addEventListener('click', () => {
      input.value = option.dataset.comboValue || '';
      input.dispatchEvent(new Event('input', {bubbles: true}));
      close();
      input.focus();
    });
    root.addEventListener('keydown', event => {
      if (event.key === 'Escape') {close(); return;}
      if (event.key === 'ArrowDown' && !list.hidden && event.target === input) {
        const first = choices.find(option => !option.hidden);
        if (first) {event.preventDefault(); first.focus();}
      }
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        const index = choices.indexOf(/** @type {HTMLButtonElement} */ (event.target));
        if (index < 0) return;
        const available = choices.filter(option => !option.hidden);
        const at = available.indexOf(choices[index]);
        const next = available[at + (event.key === 'ArrowDown' ? 1 : -1)];
        if (next) {event.preventDefault(); next.focus();}
      }
    });
    root.addEventListener('focusout', event => {
      if (!root.contains(/** @type {Node|null} */ (event.relatedTarget))) close();
    });
  }
}

/**
 * Renders a labeled select with literal option values and captions.
 *
 * @param {string} label User-facing control label.
 * @param {string} name Form input name.
 * @param {!Array<!Array<(string|number)>>} options Value/caption option
 * pairs.
 * @param {string|number|null=} value Initially selected value, compared as text.
 * @param {FieldOptions=} config Validation, hint and layout settings.
 * @return {!import('./render-plan.js').RenderPlan} Labeled select control.
 */
export const selectInput =
  (label, name, options, value = '', config = {}) => wrapper(
    label,
    name,
    renderTemplate('select', {
      props: props(name, config),
      options: composeMarkup(options.map(([v, t]) =>
        renderTemplate('selectInputOption', {
          v: String(v ?? ''),
          selectedAttributes: String(v) === String(value ?? '') ? {"selected": true} : {},
          t: String(t ?? ''),
        }))),
    }),
    config
  );

/**
 * Renders a multiline input with linked hints and error text.
 *
 * @param {string} label User-facing control label.
 * @param {string} name Form field name.
 * @param {string=} value Initial textarea text.
 * @param {FieldOptions=} options Validation and layout settings.
 * @return {!import('./render-plan.js').RenderPlan} Labeled textarea control.
 */
export const areaInput = (label, name, value = '', options = {}) => wrapper(
  label,
  name,
  renderTemplate('textarea', {
    props: props(name, options),
    value: String(value ?? ''),
  }),
  {...options, full: options.full !== false}
);

/**
 * Renders a checkbox with accessible description and error state.
 *
 * @param {string} label User-facing control label.
 * @param {string} name Form input name.
 * @param {boolean=} checked Initial checkbox state.
 * @param {!Object=} options Validation, hint and layout settings.
 * @return {!import('./render-plan.js').RenderPlan} Labeled checkbox control.
 */
export const checkboxInput = (label, name, checked = false, options = {}) =>
  renderTemplate('formField2', {
    full: options.full ? ' full' : '',
    props: props(name, options),
    checkedAttributes: checked ? {"checked": true} : {},
    label: String(label ?? ''),
    help: help(name, options),
  });
