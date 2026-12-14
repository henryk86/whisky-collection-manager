import {domElements, domText, domMatches, domIndex, domScope, assertDom} from './component-dom.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createWarehouseView} from '../../public/js/views/warehouse.js';

test(
  'warehouse view renders room plan, separate bottle assignment and responsive shelf elevation without HTML injection',
  async () => {
    const state = {
      warehouse: {
        schemaVersion: 1,
        rooms: [{
          id: 'r',
          name: 'Test <Room>',
          width: 4,
          height: 4,
          furniture: [{
            id: 'f',
            name: 'Regal A',
            type: 'regal',
            x: 0,
            y: 0,
            width: 1,
            depth: .5,
            rotation: 0,
            shelves: [{id: 's', name: 'Fach 1', capacity: 10}],
          }],
        }],
        assignments: {b: 's'},
        bottles: [{
          id: 'b',
          name: 'Ardbeg & Co',
          number: '00001',
          volumeType: 'standard',
        }],
      },
      selected: 'shelves',
      warehouseRoomId: 'r',
      warehouseFurnitureId: 'f',
      warehouseSearch: '',
      warehouseUnassigned: false,
      warehousePlanMode: '2d',
    };
    let html = '';
    const view = createWarehouseView({
      state,
      /**
       * Captures the rendered page in the fixture for later assertions.
       *
       * @param {import('../../public/js/ui/render-plan.js').RenderContent} output Page content passed by the view.
       */
      shell: output => {html = output;},
      /**
       * Suppresses navigation so the scenario can inspect the current view.
       */
      navigate: () => {},
      modal: {},
      /**
       * Performs the refresh lifecycle action.
       * @return {!Promise<*>} Promise for the asynchronous operation.
       */
      refresh: async () => {},
    });
    const originalDocument = globalThis.document;
    try {
      globalThis.document = {
        /**
         * Simulates an element lookup that finds nothing.
         * @return {null} Null to represent a missing element.
         */
        querySelector: () => null,
      }; view.render();
      assert.match(await domText(html), new RegExp("Regale & Fächer"));
      await assertDom(html, ".warehouse-shelf");
      state.selected = 'rooms'; view.render();
    }
    finally {
      if (originalDocument === undefined) delete globalThis.document; else globalThis.document = originalDocument;
    }
    assert.ok((await domElements(html, '[class="warehouse-floor"]')).length > 0);
    assert.match(await domText(html), /Regal A/);
    assert.match(await domText(html), new RegExp("Test <Room>"));
    assert.equal((await domElements(html, 'Room')).length, 0);
  }
);

test(
  'warehouse uses the same page header and section sidebar as analytics on every subsection',
  async () => {
    const state = {
      warehouse: {schemaVersion: 1, rooms: [], bottles: [], assignments: {}},
      selected: 'overview', warehouseSearch: '', warehouseUnassigned: false,
    };
    let html = '';
    const view = createWarehouseView({
      state,
      /**
       * Captures the rendered page in the fixture for later assertions.
       *
       * @param {import('../../public/js/ui/render-plan.js').RenderContent} output Page content passed by the view.
       */
      shell: output => {html = output;},
      /**
       * Suppresses navigation so the scenario can inspect the current view.
       */
      navigate: () => {},
      modal: {},
      /**
       * Performs the refresh lifecycle action.
       * @return {!Promise<*>} Promise for the asynchronous operation.
       */
      refresh: async () => {},
    });
    const expectedTabs = {
      overview: 'Übersicht',
      rooms: 'Raumpläne',
      shelves: 'Regale & Fächer',
      find: 'Flaschen finden',
    };
    const previousDocument = globalThis.document;
    globalThis.document = {
      /**
       * Simulates an element lookup that finds nothing.
       * @return {null} Null to represent a missing element.
       */
      querySelector: () => null,
      /**
       * Simulates an element query with no matches.
       * @return {Array<never>} Empty match list; the simulated root has no matching elements.
       */
      querySelectorAll: () => [],
      /**
       * Retrieves element by id from the available state.
       * @return {*} Result computed from the supplied inputs.
       */
      getElementById: () => null,
    };
    try {
      for (const [id, title] of Object.entries(expectedTabs)) {
        state.selected = id;
        view.render();
        assert.ok((await domElements(html, '[class="analytics-page warehouse-page"]')).length > 0);
        await assertDom(html, "header.section-head.ds-page-header.warehouse-heading > .page-heading-copy:has(> span.eyebrow.dark) > h2:has(> span.heading-period[aria-hidden=\"true\"])", {text: "Lagerverwaltung.", previousText: "DEINE FLASCHEN IM BLICK"});
        assert.ok((await domElements(html, '[class="section-nav-desktop warehouse-tabs"]')).length > 0);
        assert.ok((await domElements(html, '[data-section-switch="warehouse"]')).length > 0);
        const active = await domElements(html, 'button.section-nav-item.active');
        assert.equal(active.length, 1, `exactly one active warehouse section for ${id}`);
        assert.equal(active[0].attributes['data-section'], id);
        assert.equal(active[0].attributes['aria-current'], 'page');
        await assertDom(html, `[data-section="${id}"][aria-current="page"]`, {text: title});
      }
    } finally {
      if (previousDocument === undefined) delete globalThis.document;
      else globalThis.document = previousDocument;
    }
  }
);

test(
  'warehouse shelf rendering includes copy controls and thumbnails only where a physical bottle photo exists',
  async () => {
    const state = {
      warehouse: {
        schemaVersion: 1,
        rooms: [{
          id: 'r',
          name: 'Whiskyzimmer',
          width: 4,
          height: 4,
          furniture: [{
            id: 'f',
            name: 'Regal A',
            type: 'regal',
            x: 0,
            y: 0,
            width: 1,
            depth: 0.5,
            rotation: 0,
            shelves: [{id: 's', name: 'Fach 1', capacity: null}],
          }],
        }],
        assignments: {b1: 's', b2: 's'},
        bottles: [
          {
            id: 'b1',
            name: 'Whisky mit Foto',
            number: '1',
            photoPath: 'images/b1/sample.jpg',
          },
          {id: 'b2', name: 'Whisky ohne Foto', number: '2', photoPath: null},
        ],
      }, selected: 'shelves', warehouseRoomId: 'r', warehouseFurnitureId: 'f',
    };
    let html = '';
    const forms = [];
    const view = createWarehouseView({
      state,
      /**
       * Captures the rendered page in the fixture for later assertions.
       *
       * @param {import('../../public/js/ui/render-plan.js').RenderContent} output Page content passed by the view.
       */
      shell: output => {html = output;},
      /**
       * Suppresses navigation so the scenario can inspect the current view.
       */
      navigate: () => {},
      modal: {
        /**
         * Renders modal in the current view.
         *
         * @param {*} title Title displayed or stored by this operation.
         * @param {*} content Content to render, store or examine.
         * @return {number} Calculated numeric value.
         */
        showModal: (title, content) => forms.push({title, content}),
      },
      /**
       * Performs the refresh lifecycle action.
       * @return {!Promise<*>} Promise for the asynchronous operation.
       */
      refresh: async () => {},
    });
    const savedDocument = globalThis.document;
    globalThis.document = {
      /**
       * Simulates an element lookup that finds nothing.
       * @return {null} Null to represent a missing element.
       */
      querySelector: () =>
        null,
      /**
       * Simulates an element query with no matches.
       * @return {Array<never>} Empty match list; the simulated root has no matching elements.
       */
      querySelectorAll: () => [],
    };
    try {
      view.render();
      assert.equal((await domElements(html, '[data-act="warehouse-furniture-copy"][data-id="f"]')).length, 0);
      view.openFurnitureManager('f');
      assert.ok((await domElements(forms.at(-1).content, '[data-act="warehouse-furniture-copy"][data-id="f"]')).length > 0);
      assert.ok((await domElements(forms.at(-1).content, '[data-act="warehouse-shelf-copy"][data-id="s"]')).length > 0);
      assert.equal((await domElements(html, 'img.warehouse-bottle-photo[src="/images/b1/sample.jpg?variant=thumb"]')).length, 1);
      assert.equal(
        (await domElements(html, '[class="warehouse-bottle-photo"]')).length,
        1,
        'the permanently visible wall displays the photo only once'
      );
      await assertDom(html, "span.hint", {text: /\|\|/}, true, 'no unrendered template suffixes');
      assert.equal(
        (await domElements(html, '[class="warehouse-bottle-symbol"]')).length,
        2,
        'the page renders each bottle silhouette once'
      );
      assert.equal((await domMatches(html, ".warehouse-furniture-panel")) || (await domMatches(html, ".warehouse-management-drawer")), false);
      assert.equal(
        (await domElements(forms.at(0).content, '.warehouse-bottle-symbol')).length,
        2,
        'single furniture modal shows its assigned bottles'
      );
      await assertDom(forms.at(0).content, ".warehouse-bottle-symbol[data-act=\"warehouse-bottle-preview\"][data-id=\"b1\"]");
      assert.equal((await domElements(forms.at(0).content, 'img.warehouse-bottle-photo[src="/images/b1/sample.jpg?variant=thumb"]')).length, 1);
      assert.ok((await domElements(forms.at(0).content, '[data-act="warehouse-bottle-preview"][data-id="b2"]')).length > 0);
      await assertDom(forms.at(0).content, "button", {"text": new RegExp("^Flaschen anzeigen$")}, true);
      view.openBottlePreview('b1');
      await assertDom(forms.at(-1).content, ".warehouse-bottle-preview");
      assert.ok((await domElements(forms.at(-1).content, '[data-act="warehouse-assign"][data-id="b1"]')).length > 0);
      view.openShelfDetails('s');
      assert.match(await domText(forms.at(-1).content), /Whisky mit Foto/);
      assert.ok((await domElements(forms.at(-1).content, '[data-act="warehouse-assign"][data-id="b1"]')).length > 0);
      assert.ok((await domElements(html, '[data-act="warehouse-bottles-preview-selected"]')).length > 0);
      assert.ok((await domElements(html, '[data-act="warehouse-bottle-select"][data-id="b1"]')).length > 0);
      assert.equal((await domElements(html, '[data-act="warehouse-assign"][data-id="b1"]')).length, 0);
      view.openForm('furniture-copy', 'f');
      assert.ok((await domElements(forms.at(-1).content, '[name="withShelves"][checked]')).length > 0);
      assert.ok((await domElements(forms.at(-1).content, '[data-endpoint="/api/warehouse/furniture/f/copy"]')).length > 0);
      view.openForm('shelf-copy', 's');
      assert.ok((await domElements(forms.at(-1).content, '[name="furnitureId"]')).length > 0);
      assert.ok((await domElements(forms.at(-1).content, '[data-endpoint="/api/warehouse/shelves/s/copy"]')).length > 0);
    } finally {
      if (savedDocument === undefined) delete globalThis.document;
      else globalThis.document = savedDocument;
    }
  }
);

test(
  'shelf bottle opens a read-only details modal with the exact bottle link and separate relocation action',
  async () => {
    const bottleId = 'bottle-123';
    const bottlingId = 'bottling-456';
    const state = {
      warehouse: {
        rooms: [{
          id: 'room',
          name: 'Raum',
          furniture: [{
            id: 'shelf',
            name: 'Regal',
            shelves: [{id: 'slot', name: 'Fach 1'}],
          }],
        }],
        assignments: {[bottleId]: 'slot'}, bottles: [{
          id: bottleId,
          bottlingId,
          name: 'A&B <Whisky>',
          number: '123<&',
          volumeType: 'sample',
          volumeMl: 50,
          status: 'open',
          photoPath: 'images/bottle-123/photo.jpg',
        }],
      },
      collection: {
        bottlings: [{
          id: bottlingId, ageYears: 12, abv: 46, bottles: [{
            id: bottleId,
            purchaseDate: '2026-01-02',
            purchasePrice: 45,
            currency: 'EUR',
            merchant: 'Shop <City>',
            comment: 'My <comment>',
          }],
        }],
      },
    };
    let dialog;
    const view = createWarehouseView({
      state,
      /**
       * Discards page content in this scenario; no real DOM is mounted.
       */
      shell: () => {},
      /**
       * Suppresses navigation so the scenario can inspect the current view.
       */
      navigate: () => {},
      modal: {
        /**
         * Renders modal in the current view.
         *
         * @param {*} title Title displayed or stored by this operation.
         * @param {*} html Captured render content to inspect.
         */
        showModal: (title, html) => {dialog = {title, html};},
      },
      /**
       * Performs the refresh lifecycle action.
       * @return {!Promise<*>} Promise for the asynchronous operation.
       */
      refresh: async () => {},
    });
    view.openBottlePreview(bottleId);
    assert.equal(dialog.title, 'Flaschendetails');
    assert.match(await domText(dialog.html), new RegExp("A&B <Whisky>"));
    assert.match(await domText(dialog.html), new RegExp("123<&"));
    assert.match(await domText(dialog.html), /Raum \/ Regal \/ Fach 1/);
    assert.match(await domText(dialog.html), /50 ml/);
    assert.match(await domText(dialog.html), /46 % Vol\./);
    assert.match(await domText(dialog.html), new RegExp("Shop <City>"));
    assert.match(await domText(dialog.html), new RegExp("My <comment>"));
    await assertDom(dialog.html, "Whisky, City, comment", {}, true);
    assert.ok((await domElements(dialog.html, '[class="warehouse-bottle-preview-photo"]')).length > 0);
    await assertDom(dialog.html, "a", {"text": new RegExp("^Zu den Flaschendetails$")});
    assert.ok((await domElements(dialog.html, '[data-act="warehouse-assign"][data-id="bottle-123"]')).length > 0);
    assert.equal((await domElements(dialog.html, 'a[href="/?bottling=bottling-456"][data-act="open"][data-id="bottling-456"][data-bottle-id="bottle-123"]')).length, 1);
  }
);

test(
  'warehouse overview and room views show room capacity and distinguish elevated wall shelves',
  async () => {
    const state = {
      warehouse: {
        schemaVersion: 1, rooms: [{
          id: 'r', name: 'Whiskyzimmer', width: 4, height: 3, furniture: [
            {
              id: 'cab',
              name: 'Schrank',
              type: 'schrank',
              x: 0.1,
              y: 0.2,
              width: 1.2,
              depth: 0.5,
              rotation: 0,
              elevation: 0,
              itemHeight: 1.8,
              shelves: [{id: 's1', name: 'Fach 1', capacity: 8}],
            },
            {
              id: 'wall',
              name: 'Hängeregal',
              type: 'haengeregal',
              x: 0.1,
              y: 0.2,
              width: 1.2,
              depth: 0.5,
              rotation: 0,
              elevation: 1.9,
              itemHeight: 0.35,
              shelves: [{id: 's2', name: 'Fach 1', capacity: null}],
            },
          ],
        }], assignments: {b: 's2'}, bottles: [{id: 'b', name: 'Ardbeg'}],
      },
      selected: 'overview',
      warehouseRoomId: 'r',
      warehouseSearch: '',
      warehouseUnassigned: false,
      warehousePlanMode: '2d',
    };
    let html = ''; let dialog = '';
    const view = createWarehouseView({
      state,
      /**
       * Captures the rendered page in the fixture for later assertions.
       *
       * @param {import('../../public/js/ui/render-plan.js').RenderContent} output Page content passed by the view.
       */
      shell: output => {html = output;},
      /**
       * Suppresses navigation so the scenario can inspect the current view.
       */
      navigate: () => {},
      modal: {
        /**
         * Captures the dialog body without mounting the modal overlay.
         *
         * @param {string} _title Dialog title ignored by this fixture.
         * @param {import('../../public/js/ui/render-plan.js').RenderContent} content Dialog content captured for assertions.
         */
        showModal: (_title, content) => {dialog = content;},
      },
      /**
       * Performs the refresh lifecycle action.
       * @return {!Promise<*>} Promise for the asynchronous operation.
       */
      refresh: async () => {},
    });
    const oldDocument = globalThis.document;
    globalThis.document = {
      /**
       * Simulates an element lookup that finds nothing.
       * @return {null} Null to represent a missing element.
       */
      querySelector: () =>
        null,
      /**
       * Simulates an element query with no matches.
       * @return {Array<never>} Empty match list; the simulated root has no matching elements.
       */
      querySelectorAll: () => [],
    };
    try {
      view.render();
      assert.match(await domText(html), /Gesamtkapazität: mind\. 8 Plätze · 1 Fach ohne Limit/);
      assert.match(await domText(html), /Belegt: 1 Flasche/);
      state.selected = 'rooms';
      view.render();
      assert.ok((await domElements(html, '[id="warehouse-plan-layer"]')).length > 0);
      await assertDom(html, ".warehouse-drag.warehouse-elevated");
      assert.match(await domText(html), /ab 1,9 m/);
      state.warehousePlanLevel = 'floor';
      view.render();
      assert.ok((await domElements(html, '[data-id="cab"]')).length > 0);
      assert.equal((await domElements(html, 'g[data-id="wall"]')).length, 0);
      state.warehousePlanLevel = 'elevated';
      view.render();
      assert.ok((await domElements(html, '[data-id="wall"]')).length > 0);
      assert.equal((await domElements(html, 'g[data-id="cab"]')).length, 0);
      view.openForm('furniture', 'wall');
      assert.match(await domText(dialog), /Unterkante über Boden/);
      assert.match(await domText(dialog), /Möbelhöhe/);
      await assertDom(dialog, "[value=\"1.9\"]");
    } finally {
      if (oldDocument === undefined) delete globalThis.document;
      else globalThis.document = oldDocument;
    }
  }
);

test(
  '2D room plan grid uses 0.1 m subdivisions, 0.5 m guides and 1 m major lines beneath furniture',
  async () => {
    const state = {
      warehouse: {
        schemaVersion: 1, rooms: [{
          id: 'r', name: 'Raum', width: 2, height: 1.5,
          furniture: [{
            id: 'f',
            name: 'Regal',
            type: 'regal',
            x: 0,
            y: 0,
            width: 1,
            depth: .5,
            rotation: 0,
            shelves: [],
          }],
        }],
        bottles: [], assignments: {},
      }, selected: 'rooms', warehouseRoomId: 'r', warehousePlanMode: '2d',
    };
    let html = '';
    const savedDocument = globalThis.document;
    globalThis.document = {
      /**
       * Simulates an element lookup that finds nothing.
       * @return {null} Null to represent a missing element.
       */
      querySelector: () => null,
      /**
       * Simulates an element query with no matches.
       * @return {Array<never>} Empty match list; the simulated root has no matching elements.
       */
      querySelectorAll: () => [],
      /**
       * Retrieves element by id from the available state.
       * @return {*} Result computed from the supplied inputs.
       */
      getElementById: () => null,
    };
    try {
      createWarehouseView({
        state,
        /**
         * Captures the rendered page in the fixture for later assertions.
         *
         * @param {import('../../public/js/ui/render-plan.js').RenderContent} content Page content passed by the view.
         */
        shell: content => {html = content;},
        /**
         * Suppresses navigation so the scenario can inspect the current view.
         */
        navigate: () => {},
        modal: {},
        /**
         * Performs the refresh lifecycle action.
         * @return {!Promise<*>} Promise for the asynchronous operation.
         */
        refresh: async () => {},
      }).render();
    }
    finally {
      if (savedDocument === undefined) delete globalThis.document; else globalThis.document = savedDocument;
    }
    assert.ok((await domElements(html, '[class="warehouse-plan-grid"][aria-hidden="true"]')).length > 0);
    assert.ok((await domElements(html, '[class="warehouse-grid-fine"][x1="30"][y1="0"][x2="30"][y2="450"]')).length > 0);
    assert.ok((await domElements(html, '[class="warehouse-grid-fine"][x1="60"][y1="0"][x2="60"][y2="450"]')).length > 0);
    assert.ok((await domElements(html, '[class="warehouse-grid-minor"][x1="150"][y1="0"][x2="150"][y2="450"]')).length > 0);
    assert.ok((await domElements(html, '[class="warehouse-grid-major"][x1="300"][y1="0"][x2="300"][y2="450"]')).length > 0);
    assert.ok((await domElements(html, '[class="warehouse-grid-major"][x1="0"][y1="300"][x2="600"][y2="300"]')).length > 0);
    assert.ok((await domElements(html, '[class="warehouse-grid-fine"][x1="0"][y1="30"][x2="600"][y2="30"]')).length > 0);
    assert.ok(
      await domIndex(html, '.warehouse-plan-grid') < await domIndex(html, '.warehouse-drag'),
      'grid must be under furniture'
    );
  }
);

test(
  'room creation/edit/delete controls appear only in Raumpläne, not Regale & Fächer',
  async () => {
    const state = {
      warehouse: {
        schemaVersion: 1, rooms: [{
          id: 'raum', name: 'Raum', width: 3, height: 3,
          furniture: [],
        }], bottles: [], assignments: {},
      }, selected: 'shelves', warehouseRoomId: 'raum',
    };
    let html = '';
    const savedDocument = globalThis.document;
    globalThis.document = {
      /**
       * Simulates an element lookup that finds nothing.
       * @return {null} Null to represent a missing element.
       */
      querySelector: () =>
        null,
      /**
       * Simulates an element query with no matches.
       * @return {Array<never>} Empty match list; the simulated root has no matching elements.
       */
      querySelectorAll: () => [],
    };
    try {
      const view = createWarehouseView({
        state,
        /**
         * Captures the rendered page in the fixture for later assertions.
         *
         * @param {import('../../public/js/ui/render-plan.js').RenderContent} output Page content passed by the view.
         */
        shell: output => {html = output;},
        /**
         * Suppresses navigation so the scenario can inspect the current view.
         */
        navigate: () => {},
        modal: {},
        /**
         * Performs the refresh lifecycle action.
         * @return {!Promise<*>} Promise for the asynchronous operation.
         */
        refresh: async () => {},
      });
      view.render();
      assert.ok((await domElements(html, '[id="warehouse-room-select"]')).length > 0, 'room selection remains available while editing shelves');
      for (const action of ['warehouse-room-new', 'warehouse-room-edit',
        'warehouse-room-delete']) {
        await assertDom(html, `[data-act="${action}"]`, {}, true, `${action} must be absent from Regale & Fächer`);
      }
      state.selected = 'rooms';
      view.render();
      for (const action of ['warehouse-room-new', 'warehouse-room-edit',
        'warehouse-room-delete']) {
        await assertDom(html, `[data-act="${action}"]`, {}, false, `${action} must remain in Raumpläne`);
      }
    } finally {
      if (savedDocument === undefined) delete globalThis.document;
      else globalThis.document = savedDocument;
    }
  }
);

test(
  'bulk furniture edit uses the same standard button size as the other warehouse bulk actions',
  async () => {
    const state = {
      warehouse: {
        schemaVersion: 1, rooms: [{
          id: 'r', name: 'Raum', width: 3, height: 3,
          furniture: [{
            id: 'f',
            name: 'Regal',
            type: 'regal',
            x: 0,
            y: 0,
            width: 1,
            depth: .5,
            rotation: 0,
            shelves: [],
          }],
        }], bottles: [], assignments: {},
      },
      selected: 'shelves',
      warehouseRoomId: 'r',
      warehousePlanMode: '3d',
      warehouseSelectedFurnitureIds: ['f'],
    };
    let html = '', manager = '';
    const savedDocument = globalThis.document;
    globalThis.document = {
      /**
       * Simulates an element lookup that finds nothing.
       * @return {null} Null to represent a missing element.
       */
      querySelector: () => null,
      /**
       * Simulates an element query with no matches.
       * @return {Array<never>} Empty match list; the simulated root has no matching elements.
       */
      querySelectorAll: () => [],
      /**
       * Retrieves element by id from the available state.
       * @return {*} Result computed from the supplied inputs.
       */
      getElementById: () => null,
    };
    try {
      const view = createWarehouseView({
        state,
        /**
         * Captures the rendered page in the fixture for later assertions.
         *
         * @param {import('../../public/js/ui/render-plan.js').RenderContent} output Page content passed by the view.
         */
        shell: output => {html = output;},
        /**
         * Suppresses navigation so the scenario can inspect the current view.
         */
        navigate: () => {},
        modal: {
          /**
           * Captures the dialog body without mounting the modal overlay.
           *
           * @param {string} _title Dialog title ignored by this fixture.
           * @param {import('../../public/js/ui/render-plan.js').RenderContent} content Dialog content captured for assertions.
           */
          showModal: (_title, content) => {manager = content;},
        },
        /**
         * Performs the refresh lifecycle action.
         * @return {!Promise<*>} Promise for the asynchronous operation.
         */
        refresh: async () => {},
      });
      view.render();
      await assertDom(html, "[data-act=\"warehouse-bulk-edit\"]", {}, true);
      view.openFurnitureBulkManager();
    } finally {
      if (savedDocument === undefined) delete globalThis.document;
      else globalThis.document = savedDocument;
    }
    const actionButtons = await domElements(manager, 'button[data-act="warehouse-bulk-select-all"], button[data-act="warehouse-bulk-clear"], button[data-act="warehouse-bulk-delete"], button[data-act="warehouse-bulk-edit"]');
    assert.equal(actionButtons.length, 4);
    for (const button of actionButtons) {
      const classes = button.attributes.class.split(/\s+/);
      assert.ok(classes.includes('btn') && classes.includes('ds-button') && !classes.includes('small'));
    }
  }
);

test(
  'room plan shows dominant room name, metrics and a single compact tools bar',
  async () => {
    const state = {
      warehouse: {
        schemaVersion: 1,
        rooms: [{
          id: 'r',
          name: 'Whiskyzimmer',
          width: 3,
          height: 4,
          furniture: [{
            id: 'f',
            name: 'Regal',
            type: 'regal',
            x: 0,
            y: 0,
            width: 1,
            depth: .5,
            rotation: 0,
            shelves: [],
          }],
        }],
        bottles: [],
        assignments: {},
      },
      selected: 'rooms',
      warehouseRoomId: 'r',
      warehousePlanMode: '3d',
    };
    let html = ''; const previous = globalThis.document;
    globalThis.document = {
      /**
       * Simulates an element lookup that finds nothing.
       * @return {null} Null to represent a missing element.
       */
      querySelector: () =>
        null,
      /**
       * Simulates an element query with no matches.
       * @return {Array<never>} Empty match list; the simulated root has no matching elements.
       */
      querySelectorAll: () => [],
    };
    try {
      createWarehouseView({
        state,
        /**
         * Captures the rendered page in the fixture for later assertions.
         *
         * @param {import('../../public/js/ui/render-plan.js').RenderContent} value Page content passed by the view.
         */
        shell: value => {html = value;},
        /**
         * Suppresses navigation so the scenario can inspect the current view.
         */
        navigate: () => {},
        modal: {},
        /**
         * Performs the refresh lifecycle action.
         * @return {!Promise<*>} Promise for the asynchronous operation.
         */
        refresh: async () => {},
      }).render();
    }
    finally {
      if (previous === undefined) delete globalThis.document; else globalThis.document = previous;
    }
    assert.equal((await domElements(html, 'header.warehouse-room-summary > .warehouse-room-identity > h3'))[0].text.trim(), 'Whiskyzimmer');
    assert.equal((await domElements(html, 'header.warehouse-room-summary > .warehouse-room-identity > span'))[0].text.trim(), '3 × 4 m');
    assert.equal(((await domText(html)).match(/Gesamtkapazität:/g) || []).length, 1);
    const toolbar = domScope(html, '.warehouse-plan-tools');
    assert.ok((await domElements(toolbar, '[data-mode="2d"]')).length > 0);
    assert.ok((await domElements(toolbar, '[data-mode="3d"]')).length > 0);
    await assertDom(toolbar, ".warehouse-camera-toolbar");
    assert.ok((await domElements(toolbar, '[id="warehouse-plan-zoom"]')).length > 0);
    assert.ok(await domIndex(html, '.warehouse-plan-tools') < await domIndex(html, '.warehouse-three-viewport'));
    await assertDom(html, ".warehouse-subtitle", {text: /^Whiskyzimmer/}, true);
  }
);

test(
  'furniture wall switches render independently with accessible labels and preserved states',
  async () => {
    const state = {
      warehouse: {
        schemaVersion: 1,
        rooms: [{
          id: 'r',
          name: 'Raum',
          width: 4,
          height: 4,
          furniture: [{
            id: 'f',
            name: 'Schrank',
            type: 'schrank',
            x: 0,
            y: 0,
            width: 1,
            depth: .5,
            rotation: 0,
            leftSidePanel: true,
            rightSidePanel: false,
            backPanel: true,
            shelves: [],
          }],
        }],
        bottles: [],
        assignments: {},
      },
      selected: 'rooms',
      warehouseRoomId: 'r',
    };
    let html = ''; const previous = globalThis.document;
    globalThis.document = {
      /**
       * Simulates an element lookup that finds nothing.
       * @return {null} Null to represent a missing element.
       */
      querySelector: () =>
        null,
      /**
       * Simulates an element query with no matches.
       * @return {Array<never>} Empty match list; the simulated root has no matching elements.
       */
      querySelectorAll: () => [],
    };
    try {
      createWarehouseView({
        state,
        /**
         * Discards page content in this scenario; no real DOM is mounted.
         */
        shell: () => {},
        /**
         * Suppresses navigation so the scenario can inspect the current view.
         */
        navigate: () => {},
        modal: {
          /**
           * Captures the dialog body without mounting the modal overlay.
           *
           * @param {string} _title Dialog title ignored by this fixture.
           * @param {import('../../public/js/ui/render-plan.js').RenderContent} value Dialog content captured for assertions.
           */
          showModal: (_title, value) => {html = value;},
        },
        /**
         * Performs the refresh lifecycle action.
         * @return {!Promise<*>} Promise for the asynchronous operation.
         */
        refresh: async () => {},
      }).openForm('furniture',
        'f'
      );
    }
    finally {
      if (previous === undefined) delete globalThis.document; else globalThis.document = previous;
    }
    await assertDom(html, "fieldset.warehouse-wall-options");
    assert.equal((await domElements(html, '[class="warehouse-wall-toggle"]')).length, 3);
    assert.ok((await domElements(html, '[name="leftSidePanel"][checked]')).length > 0);
    assert.equal((await domElements(html, 'input[name="rightSidePanel"]'))[0].checked, false);
    assert.ok((await domElements(html, '[name="backPanel"][checked]')).length > 0);
  }
);

test(
  'Raumpläne are limited to spatial layout, while Regale & Fächer owns wall, editing and bottle actions',
  async () => {
    const room = {
      id: 'r', name: 'Lager', width: 4, height: 3, furniture: [{
        id: 'f',
        name: 'Regal 1',
        type: 'regal',
        x: 0,
        y: 0,
        width: 1,
        depth: .5,
        elevation: 0,
        itemHeight: 1.5,
        rotation: 0,
        shelves: [{id: 's', name: 'Fach', capacity: 3}],
      }],
    };
    const state = {
      warehouse: {
        rooms: [room],
        bottles: [{id: 'b', name: 'Bottle'}],
        assignments: {b: 's'},
      },
      selected: 'rooms',
      warehouseRoomId: 'r',
      warehouseFurnitureId: 'f',
      warehousePlanMode: '2d',
    };
    let html = '';
    const original = globalThis.document;
    globalThis.document = {
      /**
       * Simulates an element lookup that finds nothing.
       * @return {null} Null to represent a missing element.
       */
      querySelector: () => null,
      /**
       * Simulates an element query with no matches.
       * @return {Array<never>} Empty match list; the simulated root has no matching elements.
       */
      querySelectorAll: () => [],
      /**
       * Retrieves element by id from the available state.
       * @return {*} Result computed from the supplied inputs.
       */
      getElementById: () => null,
    };
    try {
      const view = createWarehouseView({
        state,
        /**
         * Captures the rendered page in the fixture for later assertions.
         *
         * @param {import('../../public/js/ui/render-plan.js').RenderContent} value Page content passed by the view.
         */
        shell: value => {html = value;},
        /**
         * Suppresses navigation so the scenario can inspect the current view.
         */
        navigate: () => {},
        modal: {},
        /**
         * Performs the refresh lifecycle action.
         * @return {!Promise<*>} Promise for the asynchronous operation.
         */
        refresh: async () => {},
      });
      view.render();
      assert.ok((await domElements(html, '[class="warehouse-floor"]')).length > 0);
      assert.ok((await domElements(html, '[data-act="warehouse-open-shelves"]')).length > 0);
      assert.ok((await domElements(html, '[data-act="warehouse-furniture-new"]')).length > 0, 'place furniture without leaving the room plan');
      assert.ok((await domElements(html, '[data-act="warehouse-furniture-manage"]')).length > 0, 'selected furniture can manage compartments in a modal');
      assert.equal((await domMatches(html, ".warehouse-room-wall, .warehouse-furniture-panel, [data-act=\"warehouse-shelf-new\"], [data-act=\"warehouse-bulk-edit\"], .warehouse-bottle-symbol, [data-mode=\"wall\"]")), false);
      state.selected = 'shelves';
      state.warehouseFurnitureId = 'f';
      view.render();
      assert.ok((await domElements(html, '[class="warehouse-room-wall"]')).length > 0);
      assert.ok((await domElements(html, '[data-act="warehouse-furniture-new"]')).length > 0);
      assert.ok((await domElements(html, '[data-act="warehouse-furniture-bulk"]')).length > 0);
      assert.ok((await domElements(html, '[data-act="warehouse-furniture-manage"]')).length > 0);
      assert.equal((await domMatches(html, "[data-act=\"warehouse-bulk-edit\"], .warehouse-furniture-panel")), false);
      await assertDom(html, '[data-act="warehouse-bottle-select"]');
      assert.equal((await domMatches(html, ".warehouse-floor, .warehouse-three-viewport, .warehouse-plan-tools, [data-act=\"warehouse-room-new\"]")), false);
    } finally {
      if (original === undefined) delete globalThis.document;
      else globalThis.document = original;
    }
  }
);

test(
  'a selected furniture in Raumpläne presents an actionable position summary, not a shelf editor',
  async () => {
    const room = {
      id: 'r',
      name: 'Plan room',
      width: 4,
      height: 3,
      furniture: [{
        id: 'f',
        name: 'Top unit',
        type: 'haengeregal',
        x: 1.2,
        y: .4,
        elevation: 1.9,
        width: 1,
        depth: .4,
        rotation: 0,
        shelves: [{id: 's', name: 'Fach'}],
      }],
    };
    const state = {
      warehouse: {rooms: [room], bottles: [], assignments: {}},
      selected: 'rooms',
      warehousePlanMode: '2d',
      warehouseRoomId: room.id,
      warehouseFurnitureId: 'f',
    };
    let html = ''; const previous = globalThis.document;
    globalThis.document = {
      /**
       * Simulates an element lookup that finds nothing.
       * @return {null} Null to represent a missing element.
       */
      querySelector: () =>
        null,
      /**
       * Simulates an element query with no matches.
       * @return {Array<never>} Empty match list; the simulated root has no matching elements.
       */
      querySelectorAll: () => [],
    };
    try {
      createWarehouseView({
        state,
        /**
         * Captures the rendered page in the fixture for later assertions.
         *
         * @param {import('../../public/js/ui/render-plan.js').RenderContent} markup Page content passed by the view.
         */
        shell: markup => {html = markup;},
        /**
         * Suppresses navigation so the scenario can inspect the current view.
         */
        navigate: () => {},
        modal: {},
        /**
         * Performs the refresh lifecycle action.
         * @return {!Promise<*>} Promise for the asynchronous operation.
         */
        refresh: async () => {},
      }).render();
    }
    finally {
      if (previous === undefined) delete globalThis.document; else globalThis.document = previous;
    }
    assert.ok((await domElements(html, '[class="warehouse-section-boundary warehouse-plan-focus"]')).length > 0);
    assert.match(await domText(html), /Top unit/);
    assert.match(await domText(html), /X: 1,2 m/);
    assert.equal(await domText(domScope(html, ".warehouse-plan-focus-info span")), "Hängeregal · X: 1,2 m · Y: 0,4 m · Unterkante über Boden: 1,9 m");
    assert.ok((await domElements(html, '[data-act="warehouse-open-shelves"]')).length > 0);
    assert.equal((await domMatches(html, "[class=\"warehouse-management-drawer\"], .warehouse-furniture-panel")), false);
  }
);

test(
  'shelf management shows bottles in its modal without duplicating the wall on the page',
  async () => {
    const room = {
      id: 'r',
      name: 'Storage',
      width: 5,
      height: 4,
      furniture: [{
        id: 'f',
        name: 'Shelf',
        type: 'regal',
        width: 1,
        depth: .5,
        itemHeight: 1.5,
        shelves: [{id: 's', name: 'One', capacity: 2}],
      }],
    };
    const state = {
      warehouse: {
        rooms: [room],
        bottles: [{id: 'b', name: 'Bottle'}],
        assignments: {b: 's'},
      },
      selected: 'shelves',
      warehouseRoomId: 'r',
      warehouseFurnitureId: 'f',
    };
    let html = '', manager = '', wide = false; const previous = globalThis.document;
    globalThis.document = {
      /**
       * Simulates an element lookup that finds nothing.
       * @return {null} Null to represent a missing element.
       */
      querySelector: () =>
        null,
      /**
       * Simulates an element query with no matches.
       * @return {Array<never>} Empty match list; the simulated root has no matching elements.
       */
      querySelectorAll: () => [],
    };
    try {
      const view = createWarehouseView({
        state,
        /**
         * Captures the rendered page in the fixture for later assertions.
         *
         * @param {import('../../public/js/ui/render-plan.js').RenderContent} markup Page content passed by the view.
         */
        shell: markup => {html = markup;},
        /**
         * Suppresses navigation so the scenario can inspect the current view.
         */
        navigate: () => {},
        modal: {
          /**
           * Renders modal in the current view.
           *
           * @param {*} _title Value used by this operation.
           * @param {*} content Content to render, store or examine.
           * @param {*} isWide Value used by this operation.
           */
          showModal: (_title, content, isWide) => {
            manager = content; wide = isWide;
          },
        },
        /**
         * Performs the refresh lifecycle action.
         * @return {!Promise<*>} Promise for the asynchronous operation.
         */
        refresh: async () => {},
      });
      view.render();
      assert.ok((await domElements(html, '[data-act="warehouse-furniture-manage"]')).length > 0);
      assert.equal((await domMatches(html, ".warehouse-furniture-panel, [data-act=\"warehouse-shelf-edit\"]")) || (await domMatches(html, ".warehouse-management-drawer")), false);
      assert.equal((await domElements(html, '[class="warehouse-bottle-symbol"]')).length, 1);
      view.openFurnitureManager('f');
      assert.equal(wide, true);
      assert.ok((await domElements(manager, '[class="warehouse-furniture-manager warehouse-shelves-management"]')).length > 0);
      assert.ok((await domElements(manager, '[data-act="warehouse-shelf-edit"]')).length > 0);
      assert.ok((await domElements(manager, '[data-act="warehouse-furniture-edit"]')).length > 0);
      assert.ok((await domElements(manager, '[data-act="warehouse-bottle-preview"][data-id="b"]')).length > 0);
      const actionIndex = await domIndex(manager, '.actions.warehouse-furniture-actions');
      const photosIndex = await domIndex(manager, '.warehouse-furniture-photos.bottle-entry-gallery');
      assert.ok(
        actionIndex >= 0 && photosIndex > actionIndex,
        'shelf and assignment controls precede furniture photos'
      );
      await assertDom(manager, ".warehouse-furniture-photo-actions.bottle-photo-add-actions > label.photo-add");
      assert.equal(
        (await domElements(manager, '[data-furniture-photos="f"]')).length,
        2,
        'upload and camera inputs remain available'
      );
      assert.equal((await domElements(manager, '[class="photo-edit-trigger"]')).length, 0, 'furniture photos have no photo editor icon');
      assert.equal(
        (await domElements(manager, '.warehouse-bottle-symbol')).length,
        1,
        'only bottles from the selected furniture are shown'
      );
    } finally {
      if (previous === undefined) delete globalThis.document; else globalThis.document = previous;
    }
  }
);

test(
  'single furniture modal stays scoped to the clicked cabinet; batch edit has a separate dialog',
  async () => {
    const room = {
      id: 'room', name: 'Room', width: 5, height: 4, furniture: [
        {
          id: 'a',
          name: 'Left cabinet',
          type: 'schrank',
          x: 0,
          y: 0,
          width: 1,
          depth: .5,
          itemHeight: 1.5,
          shelves: [{id: 'sa', name: 'Left shelf'}],
        },
        {
          id: 'b',
          name: 'Right cabinet',
          type: 'schrank',
          x: 1,
          y: 0,
          width: 1,
          depth: .5,
          itemHeight: 1.5,
          shelves: [{id: 'sb', name: 'Right shelf'}],
        },
      ],
    };
    const state = {
      warehouse: {
        rooms: [room],
        bottles: [{id: 'left-bottle', name: 'Left whisky'}, {id: 'right-bottle', name: 'Right whisky'},],
        assignments: {'left-bottle': 'sa', 'right-bottle': 'sb'},
      },
      selected: 'shelves',
      warehouseRoomId: 'room',
      warehouseFurnitureId: 'a',
    };
    const oldDocument = globalThis.document;
    let page = '', dialog = '', title = '';
    const viewport = {
      dataset: {roomId: 'room'}, scrollLeft: 0, isConnected: true,
    };
    globalThis.document = {
      /**
       * Derives the query selector result from the supplied values.
       *
       * @param {function(...*): *} selector Selector used to obtain matching
       *     values.
       * @return {!Object} Result computed from the supplied inputs.
       */
      querySelector(selector) {
        return selector === '.warehouse-wall-scroll' ? viewport : null;
      },
      /**
       * Simulates an element query with no matches.
       * @return {Array<never>} Empty match list; the simulated root has no matching elements.
       */
      querySelectorAll: () => [],
    };
    try {
      const view = createWarehouseView({
        state,
        /**
         * Captures the rendered page in the fixture for later assertions.
         *
         * @param {import('../../public/js/ui/render-plan.js').RenderContent} html Page content passed by the view.
         */
        shell: html => {page = html;},
        modal: {
          /**
           * Renders modal in the current view.
           *
           * @param {*} label Label shown to the user.
           * @param {*} content Content to render, store or examine.
           */
          showModal: (label, content) => {
            title = label; dialog = content;
          },
        },
        /**
         * Suppresses navigation so the scenario can inspect the current view.
         */
        navigate: () => {},
        /**
         * Performs the refresh lifecycle action.
         * @return {!Promise<*>} Promise for the asynchronous operation.
         */
        refresh: async () => {},
      });
      view.render();
      view.openFurnitureManager('a');
      assert.equal(title, 'Left cabinet');
      assert.match(await domText(dialog), /Left shelf/);
      assert.ok((await domElements(dialog, '[data-act="warehouse-bottle-preview"][data-id="left-bottle"]')).length > 0);
      assert.equal((await domMatches(dialog, ".warehouse-bulk-list, .warehouse-bulk-pick")) || (await domMatches(dialog, "[data-id=\"right-bottle\"], [value=\"right-bottle\"], .warehouse-bulk-check") || new RegExp("Right shelf").test(await domText(dialog))), false);
      viewport.scrollLeft = 275;
      view.openFurnitureManager('b');
      assert.equal(title, 'Right cabinet');
      assert.match(await domText(dialog), /Right shelf/);
      assert.ok((await domElements(dialog, '[data-act="warehouse-bottle-preview"][data-id="right-bottle"]')).length > 0);
      assert.equal((await domMatches(dialog, ".warehouse-bulk-list")) || (await domMatches(dialog, "[data-id=\"left-bottle\"], [value=\"left-bottle\"]") || new RegExp("Left shelf").test(await domText(dialog))), false);
      assert.equal(viewport.scrollLeft, 275);
      view.openFurnitureBulkManager();
      await assertDom(dialog, ".warehouse-furniture-bulk-manager");
      assert.ok((await domElements(dialog, '[data-act="warehouse-toggle-furniture"]')).length > 0);
      assert.equal((await domMatches(dialog, ".warehouse-furniture-panel, [data-act=\"warehouse-shelf-edit\"], [type=\"checkbox\"]")), false);
      view.toggleFurnitureBulkSelection('a');
      view.openFurnitureBulkManager();
      assert.ok((await domElements(dialog, '[aria-pressed="true"]')).length > 0);
      assert.equal((await domMatches(page, ".warehouse-furniture-panel")) || (await domMatches(page, ".warehouse-management-drawer")), false);
    } finally {
      if (oldDocument === undefined) delete globalThis.document; else globalThis.document = oldDocument;
    }
  }
);

test(
  'deleting an occupied room asks to unassign bottles before deletion; empty room offers normal removal',
  async () => {
    const room = {
      id: 'r',
      name: 'My <Room>',
      width: 4,
      height: 3,
      furniture: [{id: 'f', name: 'Shelf', shelves: [{id: 's1'}, {id: 's2'}]}],
    };
    const state = {
      warehouse: {
        rooms: [
          room,
          {
            id: 'other',
            name: 'Other',
            furniture: [{shelves: [{id: 'other-shelf'}]}],
          },
        ],
        assignments: {b1: 's1', b2: 's2', b3: 'other-shelf'}, bottles: [],
      },
    };
    const dialogs = [];
    const view = createWarehouseView({
      state,
      /**
       * Discards page content in this scenario; no real DOM is mounted.
       */
      shell: () => {},
      /**
       * Suppresses navigation so the scenario can inspect the current view.
       */
      navigate: () => {},
      modal: {
        /**
         * Renders modal in the current view.
         *
         * @param {*} title Title displayed or stored by this operation.
         * @param {*} html Captured render content to inspect.
         * @return {number} Calculated numeric value.
         */
        showModal: (title, html) => dialogs.push({title, html}),
      },
      /**
       * Performs the refresh lifecycle action.
       * @return {!Promise<*>} Promise for the asynchronous operation.
       */
      refresh: async () => {},
    });
    view.askDelete('room', 'r');
    assert.match(dialogs.at(-1).title, /Raum/);
    assert.match(await domText(dialogs.at(-1).html), /2 Flaschen/);
    assert.match(await domText(dialogs.at(-1).html), new RegExp("My <Room>"));
    assert.equal((await domElements(dialogs.at(-1).html, 'Room')).length, 0);
    assert.ok((await domElements(dialogs.at(-1).html, '[data-act="close-modal"]')).length > 0);
    assert.ok((await domElements(dialogs.at(-1).html, '[data-act="warehouse-confirm-delete-unassign"]')).length > 0);
    assert.equal((await domElements(dialogs.at(-1).html, '[data-act="warehouse-confirm-delete"]')).length, 0);
    state.warehouse.assignments = {b3: 'other-shelf'};
    view.askDelete('room', 'r');
    assert.ok((await domElements(dialogs.at(-1).html, '[data-act="warehouse-confirm-delete"]')).length > 0);
    await assertDom(dialogs.at(-1).html, "[data-act=\"warehouse-confirm-delete-unassign\"]", {}, true);
  }
);

test(
  'unassigned bottles tray shows only search and bottles without the long help paragraph',
  async () => {
    const {renderUnassignedTray} = await import('../../public/js/views/warehouse-unassigned-tray.js');
    const warehouse = {rooms: [], bottles: [], assignments: {}};
    const html = renderUnassignedTray(warehouse, [], {
      embedded: true,
      expanded: true,
    });
    assert.ok((await domElements(html, '[id="warehouse-unassigned-wall-search"]')).length > 0);
    assert.ok((await domElements(html, '[class="warehouse-unassigned-page-search"]')).length > 0);
    assert.ok((await domElements(html, '[placeholder="Flaschenname oder Inventarnummer suchen"]')).length > 0);
    const footer = domScope(html, '.warehouse-unassigned-pagination');
    await assertDom(footer, '.warehouse-unassigned-page-summary', {}, false, 'item counter must appear in footer');
    assert.ok(
      await domIndex(footer, '.warehouse-unassigned-page-summary') < await domIndex(footer, '#warehouse-unassigned-wall-search'),
      'search must follow item counter'
    );
    assert.ok(
      await domIndex(footer, '#warehouse-unassigned-wall-search') < await domIndex(footer, '.warehouse-unassigned-page-controls'),
      'search must precede pagination buttons'
    );
    await assertDom(html, ".warehouse-unassigned-search-label", {}, true);
    assert.ok((await domElements(html, '[aria-label="Flaschen suchen"]')).length > 0);
    assert.equal((new RegExp("Virtuelles Ablageregal|höchstens 24 Flaschen|unassignedHint").test(await domText(html))), false);
    const locale = JSON.parse(fs.readFileSync('public/locales/de.json', 'utf8'));
    assert.equal(Object.hasOwn(locale, 'warehouse.wall.unassignedHint'), false);
  }
);

test(
  'furniture without compartments remains reachable to add its first shelf',
  async () => {
    const room = {
      id: 'room-empty-shelves',
      name: 'Whiskyzimmer',
      width: 4,
      height: 3,
      furniture: [{
        id: 'unconfigured',
        name: 'Neue Vitrine',
        type: 'vitrine',
        x: 0,
        y: 0,
        width: 1,
        depth: .5,
        itemHeight: 1.8,
        rotation: 0,
        shelves: [],
      }],
    };
    const state = {
      warehouse: {rooms: [room], bottles: [], assignments: {}},
      page: 'warehouse',
      selected: 'shelves',
      warehouseRoomId: room.id,
    };
    let html = '';
    const original = globalThis.document;
    globalThis.document = {
      /**
       * Simulates an element lookup that finds nothing.
       * @return {null} Null to represent a missing element.
       */
      querySelector: () => null,
      /**
       * Simulates an element query with no matches.
       * @return {Array<never>} Empty match list; the simulated root has no matching elements.
       */
      querySelectorAll: () => [],
      /**
       * Retrieves element by id from the available state.
       * @return {*} Result computed from the supplied inputs.
       */
      getElementById: () => null,
    };
    try {
      const view = createWarehouseView({
        state,
        /**
         * Captures the rendered page in the fixture for later assertions.
         *
         * @param {import('../../public/js/ui/render-plan.js').RenderContent} value Page content passed by the view.
         */
        shell: value => {html = value;},
        /**
         * Suppresses navigation so the scenario can inspect the current view.
         */
        navigate: () => {},
        modal: {},
        /**
         * Performs the refresh lifecycle action.
         * @return {!Promise<*>} Promise for the asynchronous operation.
         */
        refresh: async () => {},
      });
      view.render();
      await assertDom(html, ".warehouse-unconfigured-furniture");
      assert.match(await domText(html), /Neue Vitrine/);
      assert.ok((await domElements(html, '[data-act="warehouse-shelf-new"][data-id="unconfigured"]')).length > 0);
      let form = '';
      const formView = createWarehouseView({
        state,
        /**
         * Discards page content in this scenario; no real DOM is mounted.
         */
        shell: () => {},
        /**
         * Suppresses navigation so the scenario can inspect the current view.
         */
        navigate: () => {},
        modal: {
          /**
           * Captures the dialog body without mounting the modal overlay.
           *
           * @param {string} _title Dialog title ignored by this fixture.
           * @param {import('../../public/js/ui/render-plan.js').RenderContent} value Dialog content captured for assertions.
           */
          showModal: (_title, value) => {form = value;},
        },
        /**
         * Performs the refresh lifecycle action.
         * @return {!Promise<*>} Promise for the asynchronous operation.
         */
        refresh: async () => {},
      });
      formView.openForm('shelf', 'unconfigured');
      assert.ok((await domElements(form, '[data-endpoint="/api/warehouse/furniture/unconfigured/shelves"]')).length > 0);
    } finally {
      if (original === undefined) delete globalThis.document;
      else globalThis.document = original;
    }
  }
);

test(
  'furniture photos reuse bottle-photo tiles without edit icon or move arrows',
  async () => {
    const {shelfPanel} = await import('../../public/js/views/warehouse-presentation.js');
    const furniture = {
      id: 'f',
      name: 'Photo shelf',
      type: 'regal',
      width: 1,
      depth: .5,
      itemHeight: 1.5,
      shelves: [{id: 's', name: 'Fach 1'}],
      photos: [
        {id: 'photo1', path: 'images/test/furniture-one.jpg'},
        {id: 'photo2', path: 'images/test/furniture-two.jpg'}],
    };
    const room = {
      id: 'r', name: 'Storage', width: 5, height: 4,
      furniture: [furniture],
    };
    const warehouse = {rooms: [room], bottles: [], assignments: {}};
    const html = shelfPanel(warehouse, room, furniture, {managementOnly: true});
    assert.ok((await domElements(html, '[class="warehouse-furniture-photos bottle-entry-gallery"]')).length > 0);
    assert.ok((await domElements(html, '[class="warehouse-furniture-photo-list bottle-photos"]')).length > 0);
    assert.equal((await domElements(html, '[class="warehouse-furniture-photo photo-tile"]')).length, 2);
    assert.equal((await domElements(html, '[class="warehouse-photo-open photo-open"]')).length, 2);
    assert.equal((await domElements(html, '[class="photo-remove"][data-act="warehouse-photo-delete"]')).length, 2);
    assert.equal((await domMatches(html, "[data-act=\"warehouse-photo-move\"], [class=\"photo-controls\"], [class=\"photo-move\"]")), false);
    assert.equal((await domMatches(html, ".photo-edit-trigger, [data-photo-drag]")), false);
    assert.ok((await domElements(html, '[class="warehouse-furniture-photo-actions bottle-photo-add-actions"]')).length > 0);
    assert.equal((await domElements(html, '[data-furniture-photos="f"]')).length, 2);
    assert.equal((await domElements(html, 'input[data-furniture-photos="f"][multiple][accept="image/jpeg,image/png,image/webp,image/gif"]:not([capture])')).length, 1);
    assert.equal((await domElements(html, 'input[data-furniture-photos="f"][capture="environment"][accept="image/*"]:not([multiple])')).length, 1);
    const {cameraIcon} = await import('../../public/js/ui/action-icons.js');
    const camera = domScope(html, 'label.photo-capture');
    assert.deepEqual((await domElements(camera, 'svg path, svg circle')).map(node => node.attributes),
      (await domElements(cameraIcon, 'svg path, svg circle')).map(node => node.attributes));
    await assertDom(camera, '.add-action-label', {text: /Foto aufnehmen/});
    assert.equal((await domElements(camera, 'input[type="file"][capture="environment"][data-furniture-photos="f"]')).length, 1);
  }
);
