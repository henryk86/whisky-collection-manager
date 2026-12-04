import test from 'node:test';
import assert from 'node:assert/strict';
import {createState} from '../../public/js/state.js';
import {createSavedViewsController} from '../../public/js/views/collection-saved-views-controller.js';

const revision = `"${'a'.repeat(64)}"`;
const saved = {
  id: 'existing', name: 'Existing',
  filters: {search: 'Malt', status: 'all', completion: 'all', distillery: 'all', rating: 'all', volumeType: 'all', flavorCriteria: [], profileMissing: false},
  display: {sort: 'nameDesc', view: 'cards', mode: 'bottles', columns: {bottlings: ['name'], bottles: ['name']}},
};

function setup(t, send, refresh = async () => {}) {
  const state = createState({page: 'home', selected: null});
  state.collection = {settings: {editRevision: revision, savedViews: [structuredClone(saved)]}};
  state.personalCollectionView = 'table';
  state.personalCollectionMode = 'bottlings';
  state.view = 'table';
  const personalColumns = {bottlings: ['name', 'abv'], bottles: ['name', 'status']};
  const columns = structuredClone(personalColumns);
  const field = {value: 'New view', reportValidity: () => true};
  const notices = [], urls = [];
  const old = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', {configurable: true, value: {querySelector: () => field, querySelectorAll: () => []}});
  t.after(() => {
    if (old) Object.defineProperty(globalThis, 'document', old);
    else delete globalThis.document;
  });
  const controller = createSavedViewsController({state, columnSelection: columns, personalColumns, refresh, send,
    home: () => {}, notify: message => notices.push(message),
    showModal: () => {state.modal = {};}, closeModal: () => {state.modal = null;},
    confirmModal: async () => true, updatePageUrl: replace => urls.push(replace)});
  return {state, field, notices, urls, columns, personalColumns, controller};
}

test('failed creation retains dialog, name, selection and stable retry ID', async t => {
  const writes = [];
  const ctx = setup(t, async (url, options) => {
    if (!options) return {settings: {savedViews: [saved]}};
    writes.push(JSON.parse(options.body).views);
    if (writes.length === 1) throw Error('network');
    return {savedViews: writes.at(-1), editRevision: revision};
  });
  ctx.controller.openSaveView();
  const modal = ctx.state.modal;
  assert.equal(await ctx.controller.saveCurrentView(), false);
  assert.equal(ctx.state.modal, modal);
  assert.equal(ctx.field.value, 'New view');
  assert.equal(ctx.state.activeSavedViewId, null);
  assert.equal(await ctx.controller.saveCurrentView(), true);
  assert.equal(ctx.state.modal, null);
  assert.equal(writes[0].at(-1).id, writes[1].at(-1).id);
  assert.equal(ctx.state.activeSavedViewId, writes[1].at(-1).id);
});

test('lost response after commit is reconciled without a duplicate PUT', async t => {
  let list, count = 0;
  const ctx = setup(t, async (url, options) => {
    if (!options) return {settings: {savedViews: list, editRevision: revision}};
    count++;
    list = JSON.parse(options.body).views;
    throw Error('lost response');
  }, async () => {throw Error('refresh failed');});
  ctx.controller.openSaveView();
  assert.equal(await ctx.controller.saveCurrentView(), true);
  assert.equal(count, 1);
  assert.equal(ctx.state.modal, null);
  assert.equal(ctx.state.activeSavedViewId, list.at(-1).id);
  assert.equal(ctx.notices.length, 1);
});

test('rename and delete failures leave current view and original revision intact', async t => {
  const requests = [];
  const ctx = setup(t, async (url, options) => {
    if (!options) return {settings: {savedViews: [saved]}};
    requests.push(options);
    throw Object.assign(Error('conflict'), {status: 412});
  });
  ctx.controller.applySavedView(saved.id);
  ctx.controller.renameCurrentView();
  const modal = ctx.state.modal;
  ctx.state.collection.settings.editRevision = `"${'b'.repeat(64)}"`;
  assert.equal(await ctx.controller.confirmRenameView(), false);
  assert.equal(ctx.state.modal, modal);
  assert.equal(ctx.field.value, 'New view');
  assert.equal(requests[0].headers['If-Match'], revision);
  ctx.state.modal = null;
  assert.equal(await ctx.controller.deleteCurrentView(), false);
  assert.equal(ctx.state.activeSavedViewId, saved.id);
});

test('standard restores independent layout, mode and columns, and resets filters and URL', t => {
  const ctx = setup(t, async () => {throw Error('no write expected');});
  ctx.controller.applySavedView(saved.id);
  assert.equal(ctx.state.view, 'cards');
  assert.equal(ctx.state.overviewMode, 'bottles');
  assert.deepEqual(ctx.columns.bottlings, ['name']);
  ctx.columns.bottlings.push('age');
  ctx.state.pageNumber = 3;
  ctx.controller.applySavedView(null);
  assert.equal(ctx.state.view, 'table');
  assert.equal(ctx.state.overviewMode, 'bottlings');
  assert.deepEqual(ctx.columns, ctx.personalColumns);
  assert.equal(ctx.state.search, '');
  assert.equal(ctx.state.sort, 'name');
  assert.equal(ctx.state.pageNumber, 1);
  assert.equal(ctx.urls.at(-1), true);
});
