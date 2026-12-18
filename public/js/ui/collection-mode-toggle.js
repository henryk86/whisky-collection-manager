import {loadTemplates} from './templates.js';
import {formatNumber} from '../i18n/index.js';
import {bottlingTagIcon, bottleTagIcon, tagIcon} from './action-icons.js';

const renderTemplate = await loadTemplates('components/collection-mode-toggle.html');

/**
 * Renders the shared navigation between bottlings, physical bottles and cask shares.
 * Cask shares open their existing overview; the two collection modes retain their
 * personal-view behavior and do not become cask-specific filters.
 *
 * @param {{mode: string, bottlings: number, bottles: number, casks: number}} options Counts and active section.
 * @return {!import('./render-plan.js').RenderPlan} Segmented navigation.
 */
export function collectionModeToggle({mode, bottlings, bottles, casks}) {
  return renderTemplate('collectionModeToggle', {
    bottlingsIcon: bottlingTagIcon,
    ariaPressed: mode === 'bottlings',
    length: formatNumber(bottlings),
    bottlesIcon: bottleTagIcon,
    bottlesModePressed: mode === 'bottles',
    total: formatNumber(bottles),
    casksIcon: tagIcon,
    casksModePressed: mode === 'casks',
    caskCount: formatNumber(casks),
  });
}
