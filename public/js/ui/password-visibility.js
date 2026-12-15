import {t} from '../i18n/index.js';
import {eyeIcon} from './action-icons.js';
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
