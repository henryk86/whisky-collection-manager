import {domElements, assertDom} from './component-dom.js';
import {captureContent, captureAppend} from '../helpers/capture-rendering.js';
import {createBottleForm} from '../../public/js/features/forms/bottle.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createExternalImport} from '../../public/js/features/import/controller.js';

/**
 * A different source can feed the import UI without Whiskybase fields or
 * selectors.
 */
test(
  'generic import preview applies fields and matches distilleries without provider coupling',
  async () => {
    const previous = {
      document: globalThis.document, setTimeout: globalThis.setTimeout,
    };
    const state = {
      collection: {
        bottlings: [], distilleries: [{
          id: 'local-d',
          name: 'Test Distillery',
        }],
      },
    };
    let panel = null;
    const choices = [{dataset: {importField: 'name'}}, {dataset: {importField: 'abv'}}, {dataset: {importField: 'coloured'}}, {dataset: {importField: 'label'}}, {dataset: {importField: 'bottledFor'}}, {dataset: {importField: 'market'}}];
    const propertyChoices = {coloured: {value: 'false'}, chillFiltered: {value: ''}, coreRange: {value: 'true'}};
    const distilleryChoice = {value: 'local-d', checked: false};
    const form = {
      dataset: {},
      elements: {
        name: {value: ''}, label: {value: ''}, bottledFor: {value: ''}, market: {value: ''}, coreRange: {value: 'false'}, bottleNumber: {value: '001'}, abv: {value: ''}, coloured: {value: ''}, chillFiltered: {value: 'false'}, caskStrength: {value: 'true'}, singleCask: {value: ''},
        whiskyType: {value: ''}, compositionComplete: {value: 'false'},
        namedItem(name) {return this[name] ?? null;},
      },
      /**
       * Derives the query selector result from the supplied values.
       *
       * @param {function(...*): *} selector Selector used to obtain matching
       *     values.
       * @return {*} Result computed from the supplied inputs.
       */
      querySelector(selector) {
        return selector === '.forms' ?
          {
            /**
             * Updates the prepend state for its caller.
             *
             * @param {*} element DOM element involved in the operation.
             */
            prepend(element) {panel = element;},
          } : selector === '#import-panel' ? panel : null;
      },
      /**
       * Derives the query selector all result from the supplied values.
       *
       * @param {function(...*): *} selector Selector used to obtain matching
       *     values.
       * @return {!Array<*>} Resulting entries in their output order.
       */
      querySelectorAll(selector) {
        if (selector === 'input[name=distilleryIds]:checked') return distilleryChoice.checked ? [distilleryChoice] : [];
        return selector === 'input[name=distilleryIds]' ? [distilleryChoice] : [];
      },
    };
    const calls = [];
    globalThis.document = {
      /**
       * Derives the query selector result from the supplied values.
       *
       * @param {function(...*): *} selector Selector used to obtain matching
       *     values.
       * @return {*} Result computed from the supplied inputs.
       */
      querySelector(selector) {
        return selector === '#bottling-form' ? form : selector === '#import-panel' ? panel : null;
      },
      /**
       * Constructs element from the supplied data.
       * @return {!Array<*>} Resulting entries in their output order.
       */
      createElement() {
        return {
          /**
           * Updates attribute in the current state.
           */
          setAttribute() {},
          /**
           * Ignores removal in the simulated DOM.
           */
          remove() {},
          /**
           * Simulates an element lookup that finds nothing.
           * @return {null} Null to represent a missing element.
           */
          querySelector(selector) {
            for (const [key, choice] of Object.entries(propertyChoices)) if (selector === `[data-import-property="${key}"]`) return choice;
            return null;
          },
          /**
           * Updates the insert adjacent html state for its caller.
           */
          insertAdjacentHTML() {},
          /**
           * Derives the query selector all result from the supplied values.
           *
           * @param {function(...*): *} selector Selector input for this
           * operation.
           * @return {!Array<*>} Resulting entries in their output order.
           */
          querySelectorAll(selector) {
            if (selector === '[data-import-field]:checked') return choices;
            if (selector === '[name=import-distillery]:checked') return [{value: 'local-d'}];
            return [];
          },
        };
      },
      body: {
        /**
         * Updates the append state for its caller.
         *
         * @param {*} el Value used by this operation.
         */
        append(el) {calls.push(el.textContent);},
      },
    };
    globalThis.setTimeout = () => 0;
    try {
      const controller = createExternalImport({
        mountContent: captureContent, mountAppend: captureAppend,
        state,
      });
      controller.previewImport({
        version: 2, source: 'external', referenceId: 'LC-12',
        distilleryName: 'Test Distillery',
        imageToken: null,
        fields: {name: 'Example', abv: 48, coloured: false, chillFiltered: null, caskStrength: false, label: 'Red Label', bottledFor: 'Club', market: 'DE', coreRange: true, bottleNumber: '999'},
      });
      assert.equal(panel.id, 'import-panel');
      assert.ok((await domElements(panel.renderedContent, '[data-import-field="name"]')).length > 0);
      assert.ok((await domElements(panel.renderedContent, '[name="import-distillery"][value="local-d"]')).length > 0);
      assert.equal((await domElements(panel.renderedContent, '[data-import-field="coloured"]'))[0].checked, true);
      assert.equal((await domElements(panel.renderedContent, '[data-import-field="chillFiltered"]'))[0].checked, false);
      assert.equal((await domElements(panel.renderedContent, '[data-import-field="caskStrength"]'))[0].checked, false);
      assert.equal((await domElements(panel.renderedContent, '[data-import-field="singleCask"]'))[0].checked, false);
      assert.equal((await domElements(panel.renderedContent, '[data-import-field="coreRange"]'))[0].checked, false);
      choices.push({dataset: {importField: 'coreRange'}});
      assert.equal((await domElements(panel.renderedContent, '[data-import-field="bottleNumber"]')).length, 0);
      controller.applyImport();
      assert.equal(form.elements.label.value, 'Red Label');
      assert.equal(form.elements.bottledFor.value, 'Club');
      assert.equal(form.elements.market.value, 'DE');
      assert.equal(form.elements.coreRange.value, 'true');
      assert.equal(form.elements.bottleNumber.value, '001');
      assert.equal(form.elements.coloured.value, 'false');
      assert.equal(form.elements.chillFiltered.value, 'false');
      assert.equal(form.elements.caskStrength.value, 'true');
      choices.push({dataset: {importField: 'chillFiltered'}});
      controller.applyImport();
      assert.equal(form.elements.chillFiltered.value, '');
      assert.equal(form.elements.name.value, 'Example');
      assert.equal(form.elements.abv.value, 48);
      assert.equal(distilleryChoice.checked, true);
      assert.equal(form.elements.compositionComplete.value, 'false');
      assert.ok(calls.some(message => /Importdaten/.test(message)));
    } finally {
      if (previous.document === undefined) delete globalThis.document;
      else globalThis.document = previous.document;
      globalThis.setTimeout = previous.setTimeout;
    }
  }
);

test(
  'new physical bottle uses a source-independent photo opt-in only for pending imports',
  async () => {
    const {createEditors} = await import('../../public/js/features/editor-controller.js');
    const modals = [];
    const editor = createEditors({
      state: {
        selected: 'bottling-1',
        collection: {bottlings: [{id: 'bottling-1', name: 'Test'}]},
      },
      selectors: {
        /**
         * Selects bottle matching the input.
         * @return {*} Result computed from the supplied inputs.
         */
        findBottle: () => null,
      },
      /**
       * Uses the real physical-bottle form builder for the external import scenario.
       */
      bottleForm: createBottleForm({
        state: {collection: {bottlings: [{id: 'bottling-1', name: 'Test'}]}},
        selectors: {
          /**
           * Returns the test bottling's distillery label.
           * @return {string} Empty label for this fixture.
           */
          distilleryNames: () => '',
        },
      }),
      /**
       * Renders modal in the current view.
       *
       * @param {*} title Title displayed or stored by this operation.
       * @param {*} html Captured render content to inspect.
       * @return {number} Calculated numeric value.
       */
      showModal: (title, html) => modals.push({title, html}),
      /**
       * Retrieves pending image token from the available state.
       * @return {string} Fixed pending-image token accepted by the test fixture.
       */
      getPendingImageToken: () => 'valid-pending-token',
    });
    editor.newBottle(true);
    assert.ok((await domElements(modals[0].html, '[name="importReferencePhoto"][checked]')).length > 0);
    assert.ok((await domElements(modals[0].html, '[class="import-photo form-field full"]')).length > 0);
    editor.newBottle(false);
    await assertDom(modals[1].html, "[name=\"importReferencePhoto\"]", {}, true);
  }
);
