import {latestTasting} from '../../../shared/tasting-records.js';
import {qualitySites} from '../domain/analytics.js';
import {t} from '../i18n/index.js';
import {editIcon} from '../ui/action-icons.js';
import {actionButton} from '../ui/buttons.js';
import {composeMarkup} from '../ui/render-plan.js';
import {loadTemplates} from '../ui/templates.js';

const renderTemplate = await loadTemplates('analytics/analytics.html');

/** Opens the latest tasting or lets the user choose a missing contributor.
 * @param {*} state Current filtered analysis.
 * @param {HTMLElement} button Invoking row action.
 * @param {Function} navigate Route controller.
 * @param {*} modal Shared modal controller.
 * @return {*} Navigation or dialog result.
 */
export function openQualityEditor(state, button, navigate, modal) {
  const b = state.collection.bottlings.find(item => item.id === button.dataset.id);
  if (!b) return;
  if (button.dataset.mode === 'rating') {
    const id = b.id;
    const index = Array.from(document.querySelectorAll('.quality-work-list [data-mode="rating"]')).indexOf(button);
    state.qualityReturn = () => {
      delete state.qualityReturn;
      const rows = Array.from(document.querySelectorAll('.quality-work-list [data-mode="rating"]'));
      const target = rows.find(el => el.getAttribute('data-id') === id) ||
        rows[Math.min(index, rows.length - 1)] || document.querySelector('.quality-work-list button');
      if (target instanceof HTMLElement) {
        target.focus({preventScroll: true});
        target.scrollIntoView({block: 'center'});
      }
    };
    return navigate('tasting', b.id, {tastingId: latestTasting(b)?.id || 'new'});
  }
  const sites = new Map(state.collection.distilleries.map(site => [site.id, site]));
  const targets = qualitySites(b, sites, state.qualityField);
  const label = t('features.distilleries.edit');
  return modal.showModal(label, renderTemplate('qualityResults', {
    label, rows: composeMarkup(targets.map(site => renderTemplate('qualityRow', {
      link: site.name, exception: '',
      edit: actionButton({action: 'rename-distillery', data: {id: site.id}, icon: editIcon, responsive: true,
        label: t('common.actions.edit'), ariaLabel: t('common.actions.editNamed', {name: site.name})}),
    }))),
  }));
}
