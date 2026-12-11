import test from 'node:test';
import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';
import {createEditors} from '../../public/js/features/editor-controller.js';
import {runAction} from '../../public/js/ui/action-result.js';

/**
 * Builds a lookup map for the fake form data.
 *
 * @param {*} id Identifier of the affected record.
 * @return {!Array<*>} Resulting entries in their output order.
 */
function fakeForm(id) {
  const button = {disabled: false, dataset: {}, closest: () => null, matches: () => true};
  return {
    id, dataset: id === 'bottle-form' ? {bottlingId: 'parent'} : {},
    elements: {
      // HTMLFormControlsCollection returns null for an absent named control.
      namedItem: () => null,
    },
    button,
    /** Native form validation succeeds in this fixture. @return {boolean} Valid. */
    reportValidity() {return true;},
    /** No destruction is triggered by this fixture. */
    addEventListener() {},
    attributes: new Map(),
    /**
     * Updates attribute in the current state.
     *
     * @param {*} name Environment variable or setting name.
     * @param {*} value Value to process.
     */
    setAttribute(name, value) {this.attributes.set(name, value);},
    /**
     * Retrieves attribute from the available state.
     *
     * @param {*} name Environment variable or setting name.
     * @return {*} Result computed from the supplied inputs.
     */
    getAttribute(name) {return this.attributes.get(name);},
    /**
     * Removes or resets attribute.
     *
     * @param {*} name Environment variable or setting name.
     */
    removeAttribute(name) {this.attributes.delete(name);},
    /**
     * Derives the query selector all result from the supplied values.
     *
     * @param {function(...*): *} selector Selector used to obtain matching
     *     values.
     * @return {!Array<*>} Resulting entries in their output order.
     */
    querySelectorAll(selector) {
      return selector === 'button, input, select, textarea' || selector === 'input, select, textarea, button' ? [button] : [];
    },
    /**
     * Simulates an element lookup that finds nothing.
     * @return {null} Null to represent a missing element.
     */
    querySelector() {return null;},
  };
}

/**
 * Derives the editors result from the supplied values.
 * @return {*} Structured result assembled from the input data.
 */
function editors() {
  return createEditors({
    state: {collection: {bottlings: []}},
    selectors: {
      /**
       * Selects bottle matching the input.
       * @return {*} Result computed from the supplied inputs.
       */
      findBottle: () => null,
    },
    /**
     * Derives the bottling form result from the supplied values.
     * @return {string} Empty editor placeholder; form rendering is not under test.
     */
    bottlingForm: () => '',
    /**
     * Derives the bottle form result from the supplied values.
     * @return {string} Empty editor placeholder; form rendering is not under test.
     */
    bottleForm: () => '',
    /**
     * Renders modal in the current view.
     */
    showModal: () => {},
    /**
     * Performs the close modal lifecycle action.
     */
    closeModal: () => {},
    /**
     * Suppresses navigation so the scenario can inspect the current view.
     */
    navigate: () => {},
    /**
     * Derives the action result from the supplied values.
     *
     * @param {*} task Task to execute or examine.
     * @return {!Promise<*>} Promise for the asynchronous operation.
     */
    action: task => runAction(task, async () => {}, () => {}),
  });
}

for (const id of ['bottling-form', 'bottle-form']) {
  test(
    `editor: ${id} accepts one concurrent POST and unlocks after HTTP failure`,
    async () => {
      const documentBefore = globalThis.document;
      globalThis.document = {
        /**
         * Simulates an element lookup that finds nothing.
         * @return {null} Null to represent a missing element.
         */
        querySelector: () => null,
        /**
         * Constructs element from the supplied data.
         * @return {!Object} Result computed from the supplied inputs.
         */
        createElement: () => ({
          /**
           * Ignores removal in the simulated DOM.
           */
          remove() {},
        }),
        body: {
          /**
           * Updates the append state for its caller.
           */
          append() {},
        },
      };
      const fetchBefore = globalThis.fetch;
      const formDataBefore = globalThis.FormData;
      globalThis.FormData =
        class {
          /**
           * Initializes the instance and its state.
           */
          constructor() {}

          /**
           * Derives the entries result from the supplied values.
           * @return {!Array<*>} Resulting entries in their output order.
           */
          entries() {
            return [['name', 'Saved once'], ['inventoryNumber', '000004']][Symbol.iterator]();
          }
        };
      let posts = 0, failNext = false;
      const payloads = [];
      globalThis.fetch = async (url, init) => {
        const body = JSON.parse(init.body);
        payloads.push(body);
        posts++;
        await delay(35);
        if (failNext) {
          failNext = false; return Response.json({error: 'private'}, {status: 500});
        }
        return Response.json(id === 'bottling-form' ? {bottling: {id: body.creationId}, bottle: {id: body.firstBottle.creationId}} : {id: body.creationId});
      };
      try {
        const editor = editors();
        const form = fakeForm(id);
        const event = {
          target: form,
          /**
           * Accepts cancellation of the simulated event without a browser default action.
           */
          preventDefault() {},
        };
        const save = editor.handleForm(event);
        const doubleSubmit = editor.handleForm(event);
        assert.equal(form.dataset.saving, '1');
        assert.equal(form.getAttribute('aria-busy'), 'true');
        assert.equal(form.button.disabled, true);
        await Promise.all([save, doubleSubmit]);
        assert.equal(posts, 1);
        assert.equal(form.dataset.saving, undefined);
        assert.equal(form.button.disabled, false);
        // A newly opened form gets a new identity; an ambiguous failure
        // on that form must retry the exact same creation.
        const retryForm = fakeForm(id);
        const retryEvent = {...event, target: retryForm};
        failNext = true;
        await editor.handleForm(retryEvent);
        assert.equal(posts, 2);
        assert.equal(retryForm.button.disabled, false);
        await editor.handleForm(retryEvent);
        assert.equal(posts, 3, 'a failed POST must allow another submission');
        assert.notEqual(payloads[0].creationId, payloads[1].creationId);
        assert.deepEqual(payloads[1], payloads[2], 'retry reuses the same payload and creation identity');
      } finally {
        globalThis.fetch = fetchBefore;
        globalThis.FormData = formDataBefore;
        if (documentBefore === undefined) delete globalThis.document;
        else globalThis.document = documentBefore;
      }
    }
  );
}
