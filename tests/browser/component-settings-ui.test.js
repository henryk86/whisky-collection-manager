import {domElements, domText, domMatches, assertDom} from './component-dom.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createSettingsView} from '../../public/js/views/settings.js';

test(
  'distillery management is fully scrollable as a page, searchable and keeps names escaped',
  async () => {
    const state = {
      distillerySearch: 'Port',
      collection: {
        bottlings: [],
        distilleries: [
          {id: 'a', name: 'Ardbeg'}, {id: 'b', name: 'Port Ellen'},
          {id: 'c', name: 'A <script>alert(1)</script>'},
        ],
      },
    };
    const view = createSettingsView(state)();
    assert.ok((await domElements(view, '[id="distillery-search"]')).length > 0);
    assert.match(await domText(view), /1 von 3/);
    assert.match(await domText(view), /Port Ellen/);
    assert.ok((await domElements(view, '[data-act="rename-distillery"]')).length > 0);
    assert.ok((await domElements(view, '[class="distillery-list"]')).length > 0);
    assert.equal((await domElements(view, 'script')).length, 0);
    assert.match(await domText(view), new RegExp("A <script>"));
    assert.ok((await domElements(view, '[role="list"]')).length > 0);
    assert.equal((await domMatches(view, ".distillery-management-head") || await domMatches(view, "h3", {text: "Destillerien"})), false);
    assert.equal((await domElements(view, 'h2.analytics-section-title')).filter(node => node.text === "Destillerien").length, 1);
  }
);

test(
  'exports offer CSV, XLSX and the existing insurance actions, not JSON import',
  async () => {
    const state = {
      backupUnlocked: false, backupDashboard: null,
      collection: {distilleries: [], bottlings: []}, distillerySearch: '',
    };
    const view = createSettingsView(state)();
    assert.ok((await domElements(view, 'header[class="section-head ds-page-header settings-heading"]')).length > 0);
    await assertDom(view, "span[class=\"eyebrow dark\"]", {"text": new RegExp("^DEINE SAMMLUNG VERWALTEN$")});
    await assertDom(view, "h2:has(> span.heading-period[aria-hidden=\"true\"])", {directText: "Einstellungen & Datensicherung"});
    await assertDom(view, "p.intro", {"text": new RegExp("^Die Sammlung wird lokal gespeichert")}, true);
    assert.equal((await domElements(view, '[data-act="goto-home"]')).length, 0);
    const english = JSON.parse(fs.readFileSync('public/locales/en.json', 'utf8'));
    assert.equal(english['settings.page.eyebrow'], 'MANAGE YOUR COLLECTION');
    assert.ok((await domElements(view, '[data-settings-panel="transfer"][hidden]')).length > 0, 'import/export is not shown in General settings');
    assert.ok((await domElements(view, '[data-settings-section="transfer"]')).length > 0, 'import/export is reachable from the sidebar');
    state.settingsSection = 'transfer';
    const exports = createSettingsView(state)();
    await assertDom(exports, '[data-settings-panel="transfer"]:not([hidden]) a[href="/api/export/csv?lang=de"][download]');
    await assertDom(exports, '[data-settings-panel="transfer"]:not([hidden]) a[href="/api/export/xlsx?lang=de"][download]');
    assert.equal((await domElements(exports, '[data-settings-panel="transfer"] [data-act="insurance-export"]')).length, 3);
    assert.equal((await domElements(exports, '[data-settings-panel="transfer"] [data-act="insurance-samples"]')).length, 1);
    assert.equal((await domElements(exports, '[data-act="warehouse-rooms-transfer"]')).length, 1);
    await assertDom(exports, '[data-settings-panel="transfer"] [data-act="warehouse-rooms-transfer"]');
    assert.equal((await domElements(exports, '#import-file, [data-act="import"], a[href="/api/export/json"]')).length, 0);
  }
);

test('backup administration is only shown to app administrators when login is required', async () => {
  const state = {collection: {distilleries: [], bottlings: []}, settingsSection: 'backups', auth: {required: true, user: {role: 'user'}, canManageUsers: false}};
  const render = createSettingsView(state);
  const restricted = render();
  assert.equal((await domElements(restricted, '[data-settings-section="backups"]')).length, 0);
  assert.equal((await domElements(restricted, '[data-settings-panel="backups"]')).length, 0);
  assert.equal((await domElements(restricted, '[data-settings-panel="general"]:not([hidden])')).length, 1);
  state.auth = {required: true, user: {role: 'admin'}, canManageUsers: true};
  assert.equal((await domElements(render(), '[data-settings-panel="backups"]:not([hidden])')).length, 1);
  state.auth = {required: false, user: null, canManageUsers: false};
  assert.equal((await domElements(render(), '[data-settings-panel="backups"]:not([hidden])')).length, 1);
});

test('category management lists immutable whisky categories and editable custom categories', async () => {
  const state = {
    settingsSection: 'categories',
    collection: {
      distilleries: [], bottlings: [],
      settings: {customCategories: [{id: 'custom_17219328-2e95-47fb-9142-9088ed91cc6a', name: 'Vodka'}]},
    },
  };
  const view = createSettingsView(state)();
  assert.equal((await domElements(view, '[data-settings-panel="categories"]:not([hidden])')).length, 1);
  assert.equal((await domElements(view, '[data-act="add-category"]')).length, 1);
  assert.equal((await domElements(view, '#custom-category-form')).length, 0);
  assert.equal((await domElements(view, '[data-act="rename-category"]')).length, 1);
  assert.equal((await domElements(view, '[data-act="remove-category"]')).length, 0);
  const rendered = await domText(view);
  assert.match(rendered, /Single Malt Scotch Whisky/);
  assert.match(rendered, /Single Pot Still Irish Whiskey/);
  assert.match(rendered, /Vodka/);
  assert.equal((await domElements(view, '[data-settings-panel="general"]:not([hidden])')).length, 0);
});
