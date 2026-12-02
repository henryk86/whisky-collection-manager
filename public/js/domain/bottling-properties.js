import {bottlingPropertyToken} from '../../../shared/bottling-properties.js';
import {t} from '../i18n/index.js';

/**
 * Resolves the release attribute's localized field label.
 * @param {string} key Release attribute name.
 * @return {string} Localized attribute label.
 */
export function propertyLabel(key) {
  return t(`bottling.properties.${key}.label`);
}

/**
 * Resolves a localized label for a known or unknown attribute.
 * @param {string} key Release attribute name.
 * @param {*} value Boolean, null or absent attribute.
 * @return {string} Localized state label.
 */
export function propertyValueLabel(key, value) {
  const token = bottlingPropertyToken(value);
  return t(token === 'unknown' ? 'bottling.properties.unknown' : `bottling.properties.${key}.${token}`);
}

/**
 * Provides the three explicit editor states without truthiness coercion.
 * @param {string} key Release attribute name.
 * @return {Array<[string, string]>} Native select choices.
 */
export function propertyOptions(key) {
  return [['', propertyValueLabel(key, null)], ['true', propertyValueLabel(key, true)], ['false', propertyValueLabel(key, false)]];
}
