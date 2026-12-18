/**
 * Shared headings, back navigation and help actions.
 * Returns render plans; layout and visual states live in styles/headers.css.
 * Action slots accept composed application content, never dynamic HTML.
 */
import {arrowLeftIcon, helpCircleIcon} from './action-icons.js';
import {loadTemplates} from './templates.js';
import {composeMarkup} from './render-plan.js';

const renderTemplate = await loadTemplates('components/headers.html');


/**
 * Renders a shared action container, leaving event delegation untouched.
 *
 * @param {import('./render-plan.js').RenderContent} content Composed button content.
 * @param {{className?: string}=} options2 Optional additional CSS class.
 * @return {import('./render-plan.js').RenderPlan|string} Action container, or empty text when no actions are supplied.
 */
export function headerActions(content, {className = ''} = {}) {
  if (!content) return '';
  return renderTemplate('actions', {
    className: className ? ` ${String(className ?? '')}` : '',
    content: content,
  });
}

/**
 * Renders a text heading with an optional secondary title line and trusted action markup.
 *
 * @param {!Object} options Heading text, level and presentation settings.
 * @return {!import('./render-plan.js').RenderPlan} Heading with optional punctuation and action.
 * @throws {RangeError} If the heading level is unsupported.
 */
export function headingTitle({
  title,
  subtitle = '',
  level = 3,
  className = '',
  id = '',
  trailingAction = '',
  period = false
}) {
  if (![2, 3].includes(level)) throw new RangeError('Heading level must be 2 or 3');
  const classes = `${className}${trailingAction ? `${className ? ' ' : ''}ds-heading-with-action` : ''}`;
  return renderTemplate('h', {
    level: `h${level}`,
    classAttributes: classes ? {"class": classes} : {},
    idAttributes: id ? {"id": id} : {},
    title: String(title),
    headingPeriod: period ? renderTemplate('headingPeriod') : '',
    subtitle: subtitle ? composeMarkup(' ', renderTemplate('headingSubtitle', {subtitle: String(subtitle)})) : '',
    trailingAction: trailingAction || '',
    closingHeadingTag: `h${level}`,
  });
}

/**
 * Renders a section heading with an optional description and actions.
 *
 * @param {!Object=} options Heading and layout configuration.
 * @return {!import('./render-plan.js').RenderPlan} Section heading, optional description and action area.
 * @throws {RangeError} If the layout or heading level is unsupported.
 */
export function sectionHeader({
  title,
  actions = '',
  trailingAction = '',
  className = '',
  titleClass = '',
  titleId = '',
  level = 3,
  layout = 'section-head',
  description = '',
  descriptionClass = 'hint',
  copyClass = '',
  actionsClass = '',
  actionsBare = false
} = {}) {
  if (!['section-head', 'tasting-panel-heading', 'dialog-head'].includes(layout)) throw new RangeError('Invalid section header layout');
  const heading = headingTitle({
    title, level, className: titleClass,
    id: titleId, trailingAction,
  });
  const copy = description || copyClass ? renderTemplate('copyDiv', {
    copyClass: copyClass ? String(copyClass ?? '') : 'ds-section-heading-copy',
    heading: heading,
    p: description ?
      renderTemplate('copyP', {
        descriptionClass: descriptionClass,
        description: description,
      }) : '',
  }) : heading;
  return renderTemplate('sectionHeaderDiv', {
    layout: layout,
    className: className ? ` ${String(className ?? '')}` : '',
    copy: copy,
    actionsBare: actionsBare ? actions : headerActions(actions, {className: actionsClass}),
  });
}

/**
 * Renders the shared page heading with an optional subtitle within the same heading element.
 *
 * @param {!Object=} options Page heading and optional application-owned
 * markup.
 * @return {!import('./render-plan.js').RenderPlan} Accessible page header, with punctuation controlled by the period option.
 */
export function pageHeader({
  title,
  subtitle = '',
  eyebrow = '',
  intro = '',
  className = '',
  preTitle = '',
  actions = '',
  copyClass = 'page-heading-copy',
  period = true
} = {}) {
  const classes = `section-head ds-page-header${className ? ` ${String(className ?? '')}` : ''}`;
  return renderTemplate('header', {
    classes: classes,
    classAttributes: copyClass ? {"class": copyClass} : {},
    eyebrow: eyebrow ? renderTemplate('eyebrow', {eyebrow: eyebrow, }) : '',
    preTitle: preTitle,
    headingTitle: headingTitle({title, subtitle, level: 2, period}),
    intro: intro ? renderTemplate('intro', {intro: intro, }) : '',
    actions: actions,
  });
}

/**
 * Renders the shared detail title metadata used above bottling and participation names.
 * Only supplied information is shown; the separator appears between two values.
 *
 * @param {{kicker?: string, status?: string}=} options Known origin names and optional status.
 * @return {import('./render-plan.js').RenderPlan|string} Title metadata or empty content.
 */
export function headingMeta({kicker = '', status = ''} = {}) {
  if (!kicker && !status) return '';
  return renderTemplate('detailHeadingMeta', {
    cardKicker: kicker ? renderTemplate('cardKicker', {originLabel: kicker}) : '',
    separator: kicker && status ? renderTemplate('detailHeadingSeparator') : '',
    status: status ? renderTemplate('detailHeadingStatus', {statusText: status}) : '',
  });
}

/**
 * Renders the shared back button with a single accessible arrow.
 *
 * @param {string} action Delegated data-act identifier.
 * @param {string} label Translated label; old arrow glyphs are
 * removed.
 * @param {string=} region Optional data-region attribute.
 * @param {string=} variant Inline or page-action placement.
 * @return {!import('./render-plan.js').RenderPlan} Back button in the requested placement.
 * @throws {RangeError} If the navigation variant is unsupported.
 */
export function backNavigation(action, label, region = '', variant = 'inline') {
  if (!['inline', 'page-action'].includes(variant)) throw new RangeError('Invalid back-navigation variant');
  const text = String((String(label).replace(/^\s*(?:(?:←|⟵|⬅)\s*)+/u, '')) ?? '');
  const attr = {'data-act': action, 'data-region': region || null};
  if (variant === 'page-action') {
    return renderTemplate('dsBackNav', {
      text: text,
      attr: attr,
      arrowLeftIcon: arrowLeftIcon,
      buttonLabel: text,
    });
  }
  return renderTemplate('pageBackNav', {
    text: text,
    attr: attr,
    arrowLeftIcon: arrowLeftIcon,
    buttonLabel: text,
  });
}

/**
 * Renders an accessible help button without changing heading height.
 *
 * @param {!Object=} options Help action configuration.
 * @return {!import('./render-plan.js').RenderPlan} Accessible help button with the requested disabled state.
 */
export function helpIconButton({label, action = 'flight-plan-help',
  disabled = false} = {}) {
  const text = String(label ?? '');
  return renderTemplate('dsHelpIconButton', {
    action: action,
    text: text,
    title: text,
    disabledAttributes: disabled ? {"disabled": true} : {},
    helpCircleIcon: helpCircleIcon,
  });
}
