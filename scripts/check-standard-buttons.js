/** @fileoverview Guards shared button ownership and documented compact exceptions. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {parseTemplates} from '../public/js/ui/templates.js';
import {parseJavaScript, forEachChild} from './javascript-ast.js';

// Specialty controls have their own interaction geometry. Keep this list
// action-specific: a new regular action in the same template is not exempt.
const rawButtons = new Set([
  'app.html#main:retry-connection',
  'collection/home.html#collectionFilterPanelToggle:toggle-collection-filter-panel',
  'components/headers.html#dsBackNav:back-navigation',
  'warehouse/warehouse-room-transfer.html#warehouseTransferTabButton:transfer-tab',
  'warehouse/warehouse.html#warehouseVisibilityToggle:warehouse-visibility-toggle',
  'warehouse/warehouse.html#warehouseThreeViewport:camera-reset',
  'warehouse/warehouse.html#warehouseThreeViewport:camera-fullscreen',
  ...['forward', 'left', 'back', 'right', 'up', 'down'].map(direction => `warehouse/warehouse.html#warehouseThreeViewport:camera-${direction}`),
  'warehouse/warehouse-presentation.html#warehouseShelfView:warehouse-shelf-view',
  'photo-editor/controller.html#photoEditorToggleCutout:photo-editor-toggle-cutout',
  ...['before', 'cutout', 'remove-cutout', 'brush-mode', 'brush-undo'].map(action => `photo-editor/controller.html#photoEditor:photo-editor-${action}`),
  ...['undo', 'redo'].map(action => `tastings/tastings.html#analyticsPage6:flavor-detail-${action}`),
  ...['prev', 'next'].map(action => `dialogs/photo-viewer.html#photoPrev:photo-${action}`),
  ...['out', 'reset', 'in'].map(action => `dialogs/photo-viewer.html#photoLightbox:photo-zoom-${action}`),
]);

/**
 * Discovers project-owned resources without scanning vendored JavaScript.
 * @param {string} root Directory to traverse.
 * @param {string} extension File extension to include.
 * @return {string[]} Resource paths.
 */
function files(root, extension) {
  return fs.readdirSync(root, {withFileTypes: true}).flatMap(entry => {
    const name = path.join(root, entry.name);
    if (entry.isDirectory()) return entry.name === 'vendor' ? [] : files(name, extension);
    return name.endsWith(extension) ? [name] : [];
  });
}

{
  const root = path.join('public', 'templates');
  const found = new Set();
  for (const filename of files(root, '.html')) {
    const relative = path.relative(root, filename).split(path.sep).join('/');
    for (const [fragment, markup] of parseTemplates(fs.readFileSync(filename, 'utf8'))) {
      for (const [tag] of markup.matchAll(/<(?:button|a)\b[^>]*>/g)) {
        const classes = /\bclass="([^"]*)"/.exec(tag)?.[1].split(/\s+/) || [];
        if (!classes.includes('btn')) continue;
        const action = /\bdata-act="([^"]*)"/.exec(tag)?.[1] ||
          (/\bdata-camera-reset\b/.test(tag) ? 'camera-reset' : null) ||
          (/\bdata-camera-fullscreen\b/.test(tag) ? 'camera-fullscreen' : null) ||
          (/\bdata-camera-move="([^"]*)"/.exec(tag)?.[1] ? `camera-${/\bdata-camera-move="([^"]*)"/.exec(tag)[1]}` : null) ||
          /\bid="(retry-connection)"/.exec(tag)?.[1] ||
          (classes.includes('ds-back-button') ? 'back-navigation' : null) ||
          (classes.some(value => value.startsWith('warehouse-transfer-tab')) ? 'transfer-tab' : 'unknown');
        const identity = `${relative}#${fragment}:${action}`;
        assert.ok(rawButtons.has(identity), `Use actionButton(): ${identity}`);
        found.add(identity);
      }
    }
  }
  assert.deepEqual([...found].sort(), [...rawButtons].sort(), 'keep the exception list current');
}

// Only navigation and the five compartment-row actions use compact shared
// buttons. Other actions in the same view retain the standard geometry.
const compactButtons = new Set([
  'views/collection-presentation.js:data-page-to',
  'views/home.js:data-page-to',
  'views/map.js:data-map-page',
  ...['prev', 'next'].map(action => `views/warehouse-finder.js:warehouse-find-${action}`),
  ...['prev', 'next'].map(action => `views/warehouse-unassigned-tray.js:warehouse-unassigned-${action}`),
  'views/warehouse-form-controller.js:warehouse-shelf-switch',
  'views/warehouse-workspace.js:warehouse-return-find',
  ...['up', 'down', 'copy', 'edit', 'delete'].map(action => `views/warehouse-presentation.js:warehouse-shelf-${action}`),
]);

/**
 * Reads a statically named property from a renderer options object.
 * @param {*} object ESTree object expression.
 * @param {string} name Property name.
 * @return {*} Property value expression, if present.
 */
function option(object, name) {
  return object?.type === 'ObjectExpression' ? object.properties.find(property =>
    property.type === 'Property' && !property.computed && (property.key.name ?? property.key.value) === name)?.value : undefined;
}

{
  const root = path.join('public', 'js');
  const found = new Set();
  for (const filename of files(root, '.js')) {
    const source = fs.readFileSync(filename, 'utf8');
    const relative = path.relative(root, filename).split(path.sep).join('/');
    /**
     * Enforces action-specific compact sizes without relying on line breaks.
     * @param {*} node Current syntax node.
     * @param {*=} parent Parent expression.
     */
    function visit(node, parent) {
      if (option(node, 'size')?.value === 'small') {
        assert.ok(parent?.type === 'CallExpression' && parent.callee.name === 'actionButton' && parent.arguments[0] === node,
          `Use the standard size in ${relative}:${node.loc.start.line}`);
        const action = option(node, 'action')?.value;
        const data = option(node, 'data');
        const identity = `${relative}:${action || (option(data, 'page-to') ? 'data-page-to' : option(data, 'map-page') ? 'data-map-page' : 'unknown')}`;
        assert.ok(compactButtons.has(identity), `Use the standard size: ${identity}`);
        found.add(identity);
      }
      forEachChild(node, child => visit(child, node));
    }
    visit(parseJavaScript(filename, source).program);
  }
  assert.deepEqual([...found].sort(), [...compactButtons].sort(), 'keep the compact action exceptions current');
}

console.log('Standard button ownership and compact-control exceptions OK.');
