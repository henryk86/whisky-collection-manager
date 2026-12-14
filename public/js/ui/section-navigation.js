import {composeMarkup} from './render-plan.js';
import {loadTemplates} from './templates.js';

const renderTemplate = await loadTemplates('components/section-navigation.html');


/**
 * Shared desktop sidebar and mobile selector for multi-section content pages.
 *
 * @param {!Object} options Optional configuration for the operation.
 * @param {*} content Render content of the active workspace section.
 * @return {!import('./render-plan.js').RenderPlan} Section workspace with desktop navigation and a mobile selector.
 */
export function sectionWorkspace(
  {
    sections,
    activeId,
    action,
    itemAttribute,
    label,
    switchKind,
    desktopClass = ''
  },
  content
) {
  const items = sections.map(section => ({id: String(section.id), label: String(section.label)}));
  const selected = items.some(item => item.id === activeId) ? activeId : items[0]?.id;
  const desktop = composeMarkup(items.map(item =>
    renderTemplate('sectionNavItem', {
      id: item.id === selected ? ' active' : '',
      act: String(action ?? ''),
      itemAttributes: {[itemAttribute]: item.id, 'data-section-id': item.id},
      ariaCurrentAttributes: item.id === selected ? {"aria-current": "page"} : {},
      label: String(item.label ?? ''),
    })));
  const options = composeMarkup(items.map(item =>
    renderTemplate('optionsOption', {
      value: String(item.id ?? ''),
      selectedAttributes: item.id === selected ? {"selected": true} : {},
      label: String(item.label ?? ''),
    })));
  return renderTemplate('sectionWorkspace', {
    desktopClass: desktopClass ? ` ${String(desktopClass ?? '')}` : '',
    ariaLabel: String(label ?? ''),
    desktop: desktop,
    label: String(label ?? ''),
    sectionSwitch: String(switchKind ?? ''),
    navigationLabel: String(label ?? ''),
    options: options,
    content: content,
  });
}


/**
 * Activates an already rendered workspace section in place. A section must
 * have both a navigation item and a content panel (permission-limited panels
 * may be absent). The selector, aria-current and panel visibility stay in sync
 * without replacing any form or resetting its values.
 * @param {string} id Requested section ID.
 * @param {Element|null} container Page containing the workspace.
 * @param {string} switchKind Application-owned selector kind.
 * @return {boolean} True if the requested section was activated.
 */
export function activateSectionWorkspace(id, container, switchKind) {
  if (!container) return false;
  const buttons = Array.from(container.querySelectorAll('.section-nav-item[data-section-id]'));
  const panels = Array.from(container.querySelectorAll('[data-section-panel]'));
  const selector = /** @type {HTMLSelectElement|null} */(container.querySelector(`[data-section-switch="${switchKind}"]`));
  if (!selector || !buttons.some(button => button.getAttribute('data-section-id') === id) ||
    !panels.some(panel => panel.getAttribute('data-section-panel') === id)) return false;
  for (const button of buttons) {
    const active = button.getAttribute('data-section-id') === id;
    button.classList.toggle('active', active);
    if (active) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }
  selector.value = id;
  for (const panel of panels) panel.toggleAttribute('hidden', panel.getAttribute('data-section-panel') !== id);
  return true;
}
