import {t} from '../i18n/index.js';
import {eyeIcon, eyeOffIcon} from './action-icons.js';
import {replaceContent} from './dom-renderer.js';
import {loadTemplates} from './templates.js';

const renderTemplate = await loadTemplates('components/password-visibility.html');

/**
 * Renders the initially concealed password control with optional field-specific labels.
 *
 * @param {string} id Unique identifier of the adjacent password input.
 * @param {{show: string, hide: string}=} labels Translated accessible action labels.
 * @return {!import('./render-plan.js').RenderPlan} Password visibility control.
 */
export function passwordVisibilityToggle(id, labels = {show: t('auth.showPassword'), hide: t('auth.hidePassword')}) {
  return renderTemplate('passwordVisibilityToggle', {
    id,
    showLabel: labels.show,
    hideLabel: labels.hide,
    visibilityIcon: eyeIcon,
  });
}

/**
 * Changes only the adjacent password input and synchronizes its control without rerendering the form.
 *
 * @param {!HTMLElement} button Password visibility control.
 */
export function togglePasswordVisibility(button) {
  const input = /** @type {HTMLInputElement|null} */ (button.closest('.auth-password-input')?.querySelector('input'));
  if (!input || input.id !== button.dataset.target || !['password', 'text'].includes(input.type)) return;
  const reveal = input.type === 'password';
  input.type = reveal ? 'text' : 'password';
  replaceContent(button, reveal ? eyeOffIcon : eyeIcon);
  const label = reveal ? button.dataset.hideLabel : button.dataset.showLabel;
  button.setAttribute('aria-label', label || t(reveal ? 'auth.hidePassword' : 'auth.showPassword'));
  button.setAttribute('title', label || t(reveal ? 'auth.hidePassword' : 'auth.showPassword'));
  button.setAttribute('aria-pressed', reveal ? 'true' : 'false');
}
