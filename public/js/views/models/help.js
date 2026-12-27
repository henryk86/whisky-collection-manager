import {createTranslator, currentLanguage} from '../../i18n/index.js';

// The help route loads after language initialization. A language change reloads
// the app, so the module cache also covers repeated visits in the same tab.
const language = currentLanguage();
const {default: messages} = await import(
  `../../../locales/help/${language}.json`, {with: {type: 'json'}}
);
export const helpText = createTranslator(messages, {}, language);

/**
 * Prepares localized help topics and the active selection.
 * @param {!ReadonlyArray<!Object>} topics Available help topics.
 * @param {string} activeTopic Requested topic identifier.
 * @return {!Object} Selected topic and translated entries.
 */
export function createHelpViewModel(topics, activeTopic) {
  const current = topics.some(topic => topic.id === activeTopic) ? activeTopic : 'basics';
  return {
    current, topics: topics.map(topic => ({
      id: topic.id,
      label: helpText(`help.${topic.id}.title`),
      entries: Array.from({length: topic.items}, (_, index) => helpText(`help.${topic.id}.${index + 1}`)),
    })),
  };
}
