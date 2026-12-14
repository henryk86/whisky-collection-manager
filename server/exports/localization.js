import fs from 'node:fs';
import {validDistillationDate} from '../../shared/bottling-properties.js';

const LOCALES = new URL('../../public/locales/', import.meta.url);
const registry = JSON.parse(fs.readFileSync(new URL('index.json', LOCALES), 'utf8'));
const german = JSON.parse(fs.readFileSync(new URL('de.json', LOCALES), 'utf8'));
const english = JSON.parse(fs.readFileSync(new URL('en.json', LOCALES), 'utf8'));

/**
 * Resolves the explicitly selected application locale against the same registry
 * as the UI. Never use an unvalidated request value as a catalog path.
 * @param {string|null=} requested Selected language; German for legacy clients.
 * @return {{language: string, t: (key: string) => string, number: (value: number) => string, date: (value: string|null|undefined) => string|null|undefined}} Export-local translation and presentation functions.
 */
export function exportLocalization(requested = 'de') {
  let language = typeof requested === 'string' && /^[a-z]{2}(?:-[A-Z]{2})?$/u.test(requested) && Object.hasOwn(registry, requested) ? requested : 'de';
  let messages = language === 'en' ? english : german;
  if (language !== 'de' && language !== 'en') {
    try {messages = JSON.parse(fs.readFileSync(new URL(`${language}.json`, LOCALES), 'utf8'));}
    catch {language = 'en'; messages = english;}
  }
  const dates = new Intl.DateTimeFormat(language, {day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC'});
  const decimal = new Intl.NumberFormat(language).formatToParts(1.1).find(part => part.type === 'decimal').value;
  return {
    language,
    /**
     * Resolves a plain export label.
     * @param {string} key Catalog key.
     * @return {string} Localized text.
     */
    t: key => Object.hasOwn(messages, key) && typeof messages[key] === 'string' && messages[key].trim() ? messages[key] : english[key] || key,
    /**
     * Preserves all stored digits without grouping or rounding.
     * @param {number} value Stored numeric value.
     * @return {string} Localized decimal representation.
     */
    number: value => String(value).replace('.', decimal),
    /**
     * Localizes complete calendar dates, preserving other precision levels.
     * @param {string|null|undefined} value Stored date or year text.
     * @return {string|null|undefined} Localized date or unchanged value.
     */
    date: value => validDistillationDate(value) ? dates.format(new Date(`${value}T00:00:00Z`)) : value,
  };
}
