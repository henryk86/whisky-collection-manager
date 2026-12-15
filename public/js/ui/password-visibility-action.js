import {t} from '../i18n/index.js';
import {eyeIcon, eyeOffIcon} from './action-icons.js';
import {replaceContent} from './dom-renderer.js';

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
