#!/usr/bin/env node
/**
 * Static registry check. Translation is always by keys, never by source
 * phrases.
 */
import fs from 'node:fs';
import path from 'node:path';
import {parseJavaScript, forEachChild} from './javascript-ast.js';

/** Validate the same keys and placeholders across both loading scopes.
 * @param {string} code Registered language.
 * @return {Record<string, string>} Combined catalog for static checks only.
 */
function readCatalog(code) {
  const main = JSON.parse(fs.readFileSync(`public/locales/${code}.json`, 'utf8'));
  const help = JSON.parse(fs.readFileSync(`public/locales/help/${code}.json`, 'utf8'));
  if (Object.keys(main).some(key => key.startsWith('help.')) || Object.keys(help).some(key => !key.startsWith('help.'))) {
    throw new Error(`Invalid help catalog scope: ${code}`);
  }
  return {...main, ...help};
}
const catalog = readCatalog('de');
const english = readCatalog('en');
const germanDisplayValues = new Set(Object.keys(catalog).filter(key => catalog[key] !== english[key]).map(key => catalog[key].trim()));

/**
 * Rejects known German display strings in frontend code, including template literal parts.
 * This intentionally detects catalog values and German umlauts, not arbitrary natural language.
 * Country input aliases and the original-bottling alias are compatibility data; the
 * distillery location table contains proper names. Backend diagnostic and fixed export
 * formats are separate contracts and are not part of this frontend check.
 * @param {string} file Source path.
 * @param {string} source JavaScript module.
 * @param {Set<string>} keys Referenced catalog keys.
 */
function checkDisplayLiterals(file, source, keys) {
  const relative = file.replaceAll(path.sep, '/');
  const {program} = parseJavaScript(file, source);
  /**
   * Visits syntax nodes, skipping only the explicit country alias data and location names.
   * @param {*} node Current syntax node.
   */
  function visit(node) {
    if (relative === 'public/js/domain/countries.js' && node.type === 'Property' && node.key.name === 'aliases') return;
    const value = node.type === 'Literal' && typeof node.value === 'string' ? node.value : node.type === 'TemplateElement' ? node.value.cooked : null;
    if (typeof value === 'string') {
      const text = value.trim();
      const inputAlias = relative === 'public/js/domain/analytics.js' && text === 'originalabfüllung';
      const locationData = relative === 'public/js/domain/distillery-locations.js' && node.type === 'TemplateElement' && /\|[-\d.]+\|[-\d.]+/.test(text);
      if (!inputAlias && !locationData && (germanDisplayValues.has(text) || /[äöüßÄÖÜ]/u.test(text))) {
        throw new Error(`Hardcoded localized text in ${file}:${node.loc.start.line}: ${JSON.stringify(text.slice(0, 100))}`);
      }
      if (/^(?:analytics\.(?:category|quality)|countries|home\.badges|warehouse\.camera|map\.bottling)\.[a-zA-Z0-9]+$/u.test(text)) keys.add(text);
    }
    forEachChild(node, visit);
  }
  visit(program);
}

/**
 * Discovers JavaScript and HTML files whose translation references must be checked.
 * @param {string} directory Directory to search recursively.
 * @return {string[]} Discovered source paths.
 */
const walk = directory => fs.readdirSync(directory, {withFileTypes: true}).flatMap(entry => {
  const file = path.join(directory, entry.name);
  return entry.isDirectory() ? walk(file) : (/\.(?:js|html)$/.test(file)) ? [file] : [];
});
const files = walk('public/js').concat(walk('public/templates'), 'public/app.js');
const keys = new Set();
for (const file of files) {
  if (file.includes(`${path.sep}i18n${path.sep}`)) continue;
  // A JavaScript line continuation does not change a literal key.
  const source = fs.readFileSync(file, 'utf8').replace(/\\\r?\n/g, '');
  if (file.endsWith('.js')) checkDisplayLiterals(file, source, keys);
  for (const [, key] of source.matchAll(/\{\{t:([\w.]+)\}\}/g)) {
    keys.add(key);
  }
  // Translation identifiers are domain keys, never concatenated pieces of
  // source text.
  if (/\bt\(\s*['"][^'"]+['"]\s*\+/u.test(source)) {
    throw new Error(`Dynamically assembled translation key in ${file}`);
  }
  for (const match of source.matchAll(/\b(?:t|helpText)\(\s*(['"])([a-zA-Z][a-zA-Z0-9.]*)\1/gu)) {
    if (!match[2].endsWith('.')) keys.add(match[2]);
  }
}
for (const key of keys) {
  if (!Object.hasOwn(catalog, key)) throw new Error(`Missing German translation key: ${key}`);
}
for (const key of Object.keys(catalog)) {
  if (!/^[a-z][a-zA-Z0-9]*(?:\.[a-zA-Z0-9]+)+$/u.test(key)) {
    throw new Error(`Invalid translation key: ${key}`);
  }
  if (/[äöüß]/iu.test(key) || /(?:\.[a-z]{1,2}){3,}/u.test(key) || /\.[a-z0-9]{40,}/u.test(key)) {
    throw new Error(`Unstable/generated translation key: ${key}`);
  }
}
// Explicit lookup tables for persisted type/front/camera IDs must also point to
// valid keys.
const warehouseSource = fs.readFileSync('public/js/views/warehouse.js', 'utf8').replace(/\\\r?\n/g, '');
for (const [, key] of warehouseSource.matchAll(
  new RegExp('[\'"](warehouse\\.(?:furniture\\.types|fro' + 'nt|camera|navigation)\\.[a-zA-Z]+)[\'"]', 'gu'))) {
  if (!Object.hasOwn(catalog, key)) throw new Error(`Missing dynamic warehouse translation key: ${key}`);
}
const registry = JSON.parse(fs.readFileSync('public/locales/index.json', 'utf8'));
for (const code of Object.keys(registry)) {
  if (code === 'de') continue;
  const other = readCatalog(code);
  const sourceKeys = Object.keys(catalog).sort();
  const translatedKeys = Object.keys(other).sort();
  if (JSON.stringify(translatedKeys) !== JSON.stringify(sourceKeys)) {
    const missing = sourceKeys.filter(key => !Object.hasOwn(other, key));
    const extra = translatedKeys.filter(key => !Object.hasOwn(catalog, key));
    throw new Error(`Incomplete ${code} catalog: missing ${missing.join(', ') || '-'}, extra ${extra.join(', ') || '-'}`);
  }
  for (const [key, value] of Object.entries(other)) {
    if (typeof value !== 'string' || !value.trim()) {
      throw new Error(`Invalid translated text in ${code}: ${key}`);
    }
    /**
     * Orders the params records using the configured comparison.
     *
     * @param {*} message Message to display or use for diagnostics.
     * @return {string} Sorted comma-separated placeholder names, including plural selectors.
     */
    const params = message => [
      ...[...message.matchAll(/\{([a-zA-Z]\w*)\}/gu)].map(match => match[1]),
      ...[...message.matchAll(/\{([a-zA-Z]\w*),\s*plural,/gu)].map(match => match[1]),
    ].sort().join(',');
    if (params(value) !== params(catalog[key])) {
      throw new Error(`Translation placeholders differ (${code}): ${key}`);
    }
  }
}
console.log(`${keys.size} referenced translation keys, ${Object.keys(catalog).length} German entries: OK`);
