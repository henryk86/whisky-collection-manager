import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {bindEvents} from '../../public/js/events.js';
import {createEditors} from '../../public/js/features/editor-controller.js';
import {routeUrl} from '../../public/js/navigation/routes.js';
import {
  createTranslator, initializeLanguage, currentLanguage,
  t
} from '../../public/js/i18n/index.js';

/**
 * Reads read data from the local filesystem.
 *
 * @param {*} file File resource to read, write or inspect.
 * @return {*} Parsed JSON value.
 */
const read = (file) => JSON.parse(fs.readFileSync(new URL(`../../public/locales/${file}`, import.meta.url), 'utf8'));
const german = read('de.json');
const english = read('en.json');
const registry = read('index.json');

/**
 * Orders the parameters records using the configured comparison.
 *
 * @param {*} message Message to display or use for diagnostics.
 * @return {!Array<*>} Resulting entries in their output order.
 */
const parameters = (message) => [
  ...[...message.matchAll(/\{([a-zA-Z]\w*)\}/gu)].map(([, name]) => name),
  ...[...message.matchAll(/\{([a-zA-Z]\w*),\s*plural,/gu)].map(([, name]) => name),
].sort();

test(
  'English locale is selectable and contains precisely the same keys and parameters as German',
  () => {
    assert.equal(registry.en, 'English');
    assert.deepEqual(Object.keys(english).sort(), Object.keys(german).sort());
    assert.ok(Object.keys(english).length >= 790, 'full locale catalog must not shrink');
    for (const [key, original] of Object.entries(german)) {
      assert.equal(typeof english[key], 'string', `missing English text: ${key}`);
      assert.ok(english[key].trim().length > 0, `empty English text: ${key}`);
      assert.deepEqual(parameters(english[key]), parameters(original), `parameter mismatch: ${key}`);
    }
  }
);

test(
  'English translates storage labels, dynamic placeholders, plurals and leaves user names intact',
  () => {
    const t = createTranslator(english, german, 'en');
    assert.equal(t('warehouse.page.title'), 'Storage management');
    assert.equal(t('common.actions.save'), 'Save');
    assert.equal(t('warehouse.occupancy.count', {count: 1}), 'Occupied: 1 bottle');
    assert.equal(t('warehouse.occupancy.count', {count: 8}), 'Occupied: 8 bottles');
    assert.equal(t('warehouse.furniture.placedCount', {count: 1}), '1 furniture item');
    assert.equal(t('warehouse.furniture.placedCount', {count: 3}), '3 furniture items');
    assert.equal(
      t('warehouse.shelves.showForFurniture', {name: 'Whiskyzimmer'}),
      'Show compartments of Whiskyzimmer'
    );
    assert.equal(t('warehouse.selection.count', {selected: 2, total: 5}), '2 of 5 selected');
  }
);


test(
  'English language selection loads the registered English JSON catalog',
  async () => {
    const previousLocation = globalThis.location;
    globalThis.location = {search: '?lang=en'};
    try {
      /**
       * Derives the load result from the supplied values.
       *
       * @param {*} url URL of the resource being processed.
       * @return {!Promise<*>} Promise for the asynchronous operation.
       */
      const load = async (url) => {
        const file = url === '/locales/index.json' ? 'index.json' : url === '/locales/en.json' ? 'en.json' : null;
        if (!file) return {ok: false};
        return {
          ok: true,
          /**
           * Derives the json result from the supplied values.
           * @return {!Promise<*>} Promise for the asynchronous operation.
           */
          json: async () => read(file),
        };
      };
      assert.equal(await initializeLanguage(load), 'en');
      assert.equal(currentLanguage(), 'en');
      assert.equal(t('warehouse.page.title'), 'Storage management');
    } finally {
      if (previousLocation === undefined) delete globalThis.location;
      else globalThis.location = previousLocation;
    }
  }
);


test('destructive confirmations, bottle editor titles and navigation errors use the active language', async () => {
  const previous = {location: globalThis.location, document: globalThis.document, FormData: globalThis.FormData};
  const revision = `"${'a'.repeat(64)}"`;
  const bottle = {id: 'p1', inventoryNumber: '000123', deleteRevision: revision};
  const bottling = {id: 'b1', name: 'Islay Reserve', bottles: [bottle], deleteRevision: revision};
  const form = {id: 'bottle-form', dataset: {}};
  const titles = [];
  const listeners = new Map();
  const dialogs = [];
  const root = {
    /** Captures the delegated event handlers. */
    addEventListener(name, fn) {listeners.set(name, fn);},
    /** No menus are open in the test fixture. */
    querySelectorAll: () => [],
  };
  try {
    globalThis.document = {
      documentElement: {},
      /** Simulates the mounted editor form; no metadata element exists. */
      querySelector: selector => selector === '#bottle-form' ? form : null,
      /** Ignores document-wide keyboard listeners. */
      addEventListener() {},
    };
    globalThis.FormData = class {
      /** Returns the empty editor baseline. */
      entries() {return [];}
    };
    const editors = createEditors({
      state: {selected: 'b1', collection: {bottlings: [bottling]}},
      selectors: {/** Returns the selected physical bottle. */ findBottle: () => ({bottling, bottle})},
      /** Returns a placeholder editor body. */
      bottleForm: () => '',
      /** Captures the title supplied by the actual editor controller. */
      showModal: title => titles.push(title),
    });
    bindEvents(root, {
      state: {page: 'detail', selected: 'b1', collection: {bottlings: [bottling]}},
      modal: {
        /** Captures the actual confirmation render plan. */
        showModal(title, body) {dialogs.push({title, body});},
      },
    });
    for (const [lang, label, title, routeErrors] of [
      ['en', 'Delete permanently', 'Delete photo', ['Invalid bottling ID', 'Invalid tasting ID', 'Invalid flight ID']],
      ['de', 'Endgültig löschen', 'Foto löschen', ['Ungültige Abfüllungs-ID', 'Ungültige Verkostungs-ID', 'Ungültige Flight-ID']],
    ]) {
      globalThis.location = {search: `?lang=${lang}`};
      await initializeLanguage(async () => ({ok: true, /** Returns the available locales. */ json: async () => registry}));
      for (const act of ['delete-photo', 'delete-file', 'delete-bottle', 'delete-bottling']) {
        const button = {
          tagName: 'BUTTON', dataset: {act, id: 'p1', photoId: 'photo-1', fileId: 'file-1'},
          /** Matches only the delegated action selector. */
          closest(selector) {return selector === '[data-act]' ? this : null;},
        };
        await listeners.get('click')({target: button});
        const dialog = dialogs.pop();
        assert.ok(dialog, `${lang}: ${act} opens a confirmation`);
        if (act === 'delete-photo') assert.equal(dialog.title, title);
        const buttons = dialog.body.values.destructiveFooter.values.actions.parts;
        assert.equal(buttons[1].values.dataActAttributes['data-act'], 'confirm-action');
        assert.equal(buttons[1].values.buttonLabel, label);
        assert.equal(buttons[0].values.buttonLabel, lang === 'en' ? 'Cancel' : 'Abbrechen');
      }
      editors.newBottle();
      editors.editBottle('p1');
      bottle.inventoryNumber = '';
      editors.editBottle('p1');
      bottle.inventoryNumber = '000123';
      assert.deepEqual(titles.splice(0), lang === 'en' ?
        ['Add another bottle · Islay Reserve', 'Edit bottle 000123', 'Edit bottle'] :
        ['Weitere Flasche · Islay Reserve', 'Flasche 000123 bearbeiten', 'Flasche bearbeiten']);
      assert.throws(() => routeUrl('detail', '../invalid'), {message: routeErrors[0]});
      assert.throws(() => routeUrl('tasting', 'b1'), {message: routeErrors[1]});
      assert.throws(() => routeUrl('external-tasting', '../invalid'), {message: routeErrors[1]});
      assert.throws(() => routeUrl('tasting-flight', '../invalid'), {message: routeErrors[2]});
    }
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete globalThis[key];
      else globalThis[key] = value;
    }
  }
});
