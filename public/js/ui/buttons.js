import {chevronDownIcon, downloadIcon} from './action-icons.js';
import {composeMarkup} from './render-plan.js';
import {loadTemplates} from './templates.js';

const renderTemplate = await loadTemplates('components/buttons.html');

/**
 * Design-system action button configuration. Icons and custom content are
 * structured render plans, not HTML strings; scalar labels render as text.
 * @typedef {Object} ButtonOptions
 * @property {string} [label] User-facing action label.
 * @property {string} [href] Link destination for the shared action-link variant.
 * @property {import('./render-plan.js').RenderContent} [trustedContent] Optional replacement for the icon and label.
 * @property {string} [action] Delegated data-act identifier.
 * @property {'primary'|'secondary'|'destructive'|'text'|'icon'} [variant] Visual emphasis.
 * @property {'default'|'small'|'large'} [size] Button size; defaults to small for icon-only actions and default otherwise.
 * @property {'button'|'submit'|'reset'} [type] Native form behavior.
 * @property {import('./render-plan.js').RenderContent} [icon] Optional icon.
 * @property {boolean} [iconOnly] Hide visible label while retaining the accessible name.
 * @property {boolean} [responsive] Hide the visible label at the mobile breakpoint, keeping the full accessible name.
 * @property {string} [mobileLabel] Short visible label at the mobile breakpoint, instead of an icon-only action.
 * @property {boolean} [wrapLabel] Wrap the visible label for styling.
 * @property {Record<string, import('./render-plan.js').BindingScalar>} [data] Additional data attributes, without the data- prefix.
 * @property {string} [title] Optional tooltip.
 * @property {string} [ariaLabel] Explicit accessible name.
 * @property {boolean} [disabled] Disable activation.
 * @property {boolean} [loading] Disable activation and mark the button busy.
 * @property {string} [className] Additional CSS class names.
 * @property {import('./render-plan.js').AttributeMap} [attributes] Additional validated attributes.
 */


/**
 * Renders a shared button with text and delegated actions.
 *
 * @param {!ButtonOptions=} options Button label, content, delegated action and visual state.
 * @return {!import('./render-plan.js').RenderPlan} Accessible action button in the requested design-system variant.
 * @throws {RangeError} If a variant, size, button type or data attribute name is unsupported.
 */
export function actionButton({
  label = '',
  href,
  trustedContent = '',
  action = '',
  variant = 'secondary',
  type = 'button',
  icon = '',
  iconOnly = false,
  size = iconOnly || variant === 'icon' ? 'small' : 'default',
  responsive = false,
  mobileLabel,
  wrapLabel = false,
  data = {},
  title = '',
  ariaLabel = '',
  disabled = false,
  loading = false,
  className = '',
  attributes = {}
} = {}) {
  const variants = {
    primary: 'primary',
    secondary: '',
    destructive: 'danger',
    text: 'ds-button--text',
    icon: 'ds-button--icon',
  };
  if (!Object.hasOwn(variants, variant)) throw new RangeError('Invalid button variant');
  if (!['default', 'small', 'large'].includes(size)) throw new RangeError('Invalid button size');
  if (!['button', 'submit', 'reset'].includes(type)) throw new RangeError('Invalid button type');
  const safe = String(label);
  const classes = [
    'btn',
    'ds-button',
    variants[variant],
    size === 'small' ? 'small' : '',
    size === 'large' ? 'ds-button--large' : '',
    iconOnly || variant === 'icon' ? 'ds-button--icon' : '',
    responsive && mobileLabel === undefined ? 'ds-button--responsive' : '',
    mobileLabel !== undefined ? 'ds-button--mobile-label' : '',
    size === 'default' && !iconOnly && variant !== 'icon' && variant !== 'text' &&
      (!responsive || mobileLabel !== undefined) && icon && safe && !trustedContent ? 'ds-action--labelled' : '',
    className,
  ].filter(Boolean).join(' ');
  const dataAttributes = Object.fromEntries(Object.entries(data).map(([key, value]) => {
    if (!/^[a-z][a-z0-9-]*$/.test(key)) {
      throw new RangeError('Invalid button data attribute');
    }
    return [`data-${key}`, String(value)];
  }));
  // Additional attributes are validated by the shared binding contract.
  return renderTemplate('actionButtonButton', {
    classes: classes,
    tag: href === undefined ? 'button' : 'a',
    typeAttributes: href === undefined ? {type} : disabled || loading ? {} : {href},
    dataActAttributes: action ? {"data-act": action} : {},
    ariaLabelAttributes: ariaLabel || iconOnly || responsive || mobileLabel !== undefined ? {"aria-label": String(ariaLabel || label)} : {},
    disabledAttributes: disabled || loading ? (href === undefined ? {disabled: true} : {'aria-disabled': 'true', tabindex: -1}) : {},
    ariaBusyAttributes: loading ? {"aria-busy": "true"} : {},
    dataAttributes: dataAttributes,
    titleAttributes: title || responsive || mobileLabel !== undefined ? {"title": String(title || ariaLabel || label)} : {},
    attributes: attributes,
    trustedContent: trustedContent || icon,
    buttonLabel: trustedContent || iconOnly ? '' : mobileLabel !== undefined ?
      renderTemplate('responsiveButtonLabels', {label: safe, mobileLabel}) :
      responsive ? renderTemplate('responsiveButtonLabel', {label: safe}) :
        wrapLabel ? renderTemplate('actionButtonSpan', {label: safe, }) : safe,
  });
}

/**
 * Renders a real anchor using the shared action appearance and safe URL binding.
 * Downloads and navigation retain native link semantics.
 * @param {ButtonOptions & {href: string}} options Action link configuration.
 * @return {!import('./render-plan.js').RenderPlan} Styled anchor.
 */
export function actionLink(options) {
  return actionButton(options);
}

/**
 * Renders an accessible native file chooser using the standard control height.
 * Photo and document actions share the same label/input structure; the caller
 * supplies the existing delegated data attributes and file constraints.
 * @param {{label: import('./render-plan.js').RenderContent, className: string, attributes: import('./render-plan.js').AttributeMap, icon?: import('./render-plan.js').RenderContent, responsive?: boolean, mobileLabel?: string}} options Visible content and file input attributes.
 * @return {!import('./render-plan.js').RenderPlan} Native upload control.
 */
export function fileAction({label, className, attributes, icon = '', responsive = false, mobileLabel}) {
  const adapt = responsive || mobileLabel !== undefined;
  const classes = ['ds-file-action', className, responsive ? 'ds-file-action--responsive' : '', mobileLabel !== undefined ? 'ds-button--mobile-label' : '',
    icon && label && !responsive ? 'ds-action--labelled' : ''].filter(Boolean).join(' ');
  return renderTemplate('fileAction', {
    classes,
    label: icon ? renderTemplate('fileActionLabel', {icon, label: mobileLabel !== undefined ? renderTemplate('responsiveButtonLabels', {label, mobileLabel}) :
      responsive ? renderTemplate('responsiveButtonLabel', {label}) : label}) : label,
    titleAttributes: adapt ? {title: String(label)} : {},
    attributes: adapt ? {...attributes, 'aria-label': String(label)} : attributes,
  });
}

/**
 * Combines a primary action with an independently opened secondary-action disclosure.
 * The menu content consists of ordinary action buttons in the normal tab order.
 * @param {{id: string, label: string, primary: !ButtonOptions, menu: import('./render-plan.js').RenderContent}} options Unique menu ID, accessible disclosure label and actions.
 * @return {!import('./render-plan.js').RenderPlan} Shared split-button render plan.
 */
export function splitActionButton({id, label, primary, menu}) {
  const size = primary.size === undefined ? 'default' : primary.size;
  return renderTemplate('splitActionButton', {
    primary: actionButton({...primary, size}),
    toggle: actionButton({
      label, size, icon: chevronDownIcon(), iconOnly: true, className: 'ds-split-toggle',
      attributes: {'aria-expanded': 'false', 'aria-controls': id, 'data-split-toggle': ''},
    }),
    id, menu,
  });
}

/**
 * Opens or closes the secondary-action disclosure without changing its primary action.
 * @param {!Element} group Split-button container.
 * @param {boolean} open Whether the disclosure should be visible.
 * @param {boolean=} restoreFocus Return keyboard focus to the disclosure button on close.
 */
function setSplitOpen(group, open, restoreFocus = false) {
  const toggle = /** @type {HTMLButtonElement} */ (group.querySelector('[data-split-toggle]'));
  const menu = /** @type {HTMLElement} */ (group.querySelector('.ds-split-menu'));
  if (!toggle || !menu) return;
  menu.hidden = !open;
  toggle.setAttribute('aria-expanded', String(open));
  if (restoreFocus) toggle.focus();
}

/**
 * Delegates disclosure interactions so split buttons also work after a view rerender.
 * @param {!Element} root Application root containing the split buttons.
 */
export function bindSplitButtons(root) {
  root.addEventListener('click', event => {
    const target = /** @type {Element} */ (event.target);
    const toggle = target.closest?.('[data-split-toggle]');
    const group = target.closest?.('.ds-split-button');
    for (const open of root.querySelectorAll('.ds-split-button:has([aria-expanded="true"][data-split-toggle])')) {
      if (open !== group) setSplitOpen(open, false);
    }
    if (!group) return;
    if (toggle) setSplitOpen(group, toggle.getAttribute('aria-expanded') !== 'true');
    else if (target.closest?.('.ds-split-menu button:not(:disabled)')) setSplitOpen(group, false, true);
    else if (!target.closest?.('.ds-split-menu')) setSplitOpen(group, false);
  });
  root.addEventListener('focusout', (/** @type {FocusEvent} */ event) => {
    const group = /** @type {Element} */ (event.target).closest?.('.ds-split-button');
    if (group && event.relatedTarget instanceof Node && !group.contains(event.relatedTarget)) setSplitOpen(group, false);
  });
  root.addEventListener('keydown', (/** @type {KeyboardEvent} */ event) => {
    if (event.key !== 'Escape') return;
    const group = /** @type {Element} */ (event.target).closest?.('.ds-split-button');
    if (group?.querySelector('[data-split-toggle][aria-expanded="true"]')) {
      event.preventDefault();
      event.stopPropagation();
      setSplitOpen(group, false, true);
    }
  });
}

/**
 * Renders one set of export actions: inline on desktop, disclosed on mobile.
 * @param {{id: string, label: string, accessibleLabel: string, actions: import('./render-plan.js').RenderContent, disabled?: boolean}} options Group identity, translated trigger and actual export controls.
 * @return {!import('./render-plan.js').RenderPlan} Responsive export group.
 */
export function exportActionGroup({id, label, accessibleLabel, actions, disabled = false}) {
  return renderTemplate('exportActionGroup', {
    id,
    toggle: actionButton({label, ariaLabel: accessibleLabel, variant: 'primary', disabled,
      trustedContent: composeMarkup(downloadIcon, label, chevronDownIcon()),
      className: 'ds-export-toggle', attributes: {'aria-controls': id, 'aria-expanded': 'false', 'data-export-toggle': ''}}),
    actions,
  });
}

/**
 * Updates a mobile export disclosure; the desktop actions always remain available.
 * @param {!Element} group Export group container.
 * @param {boolean} open Whether to disclose the actions.
 * @param {boolean=} restoreFocus Whether to return focus to the trigger.
 */
function setExportOpen(group, open, restoreFocus = false) {
  const toggle = /** @type {HTMLButtonElement} */ (group.querySelector('[data-export-toggle]'));
  if (!toggle) return;
  group.toggleAttribute('data-open', open);
  toggle.setAttribute('aria-expanded', String(open));
  if (restoreFocus && !toggle.disabled) toggle.focus();
}

/**
 * Binds responsive export disclosures to the application root across rerenders.
 * @param {!Element} root Application root.
 */
export function bindExportGroups(root) {
  const mobile = root.ownerDocument?.defaultView?.matchMedia('(max-width: 740px)');
  if (!mobile) return;
  root.addEventListener('click', event => {
    const target = /** @type {Element} */ (event.target);
    const group = target.closest?.('.ds-export-group');
    const toggle = target.closest?.('[data-export-toggle]');
    for (const other of root.querySelectorAll('.ds-export-group[data-open]')) {
      if (other !== group) setExportOpen(other, false);
    }
    if (!mobile.matches || !group) return;
    if (toggle && !toggle.matches(':disabled')) setExportOpen(group, !group.hasAttribute('data-open'));
    else if (target.closest?.('.ds-export-items :is(button:not(:disabled), a[href])')) setExportOpen(group, false, true);
  });
  root.addEventListener('focusout', (/** @type {FocusEvent} */ event) => {
    const group = /** @type {Element} */ (event.target).closest?.('.ds-export-group');
    if (group && event.relatedTarget instanceof Node && !group.contains(event.relatedTarget)) setExportOpen(group, false);
  });
  root.addEventListener('keydown', (/** @type {KeyboardEvent} */ event) => {
    const group = /** @type {Element} */ (event.target).closest?.('.ds-export-group[data-open]');
    if (event.key === 'Escape' && group && mobile.matches) {
      event.preventDefault();
      event.stopPropagation();
      setExportOpen(group, false, true);
    }
  });
  mobile.addEventListener('change', () => {
    for (const group of root.querySelectorAll('.ds-export-group')) {
      const inside = group.contains(root.ownerDocument.activeElement);
      setExportOpen(group, false, inside && mobile.matches);
      if (inside && !mobile.matches && root.ownerDocument.activeElement?.matches('[data-export-toggle]')) {
        /** @type {HTMLElement} */ (group.querySelector('.ds-export-items :is(button:not(:disabled), a[href])'))?.focus();
      }
    }
  });
}
